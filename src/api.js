const cache = require("./cache");
const { normalizeMapName } = require("./map_utils");

const API_BASE = "https://open.faceit.com/data/v4";
const REQUEST_TIMEOUT_MS = 15_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function getHeaders() {
    return {
        Authorization: "Bearer " + process.env.FACEIT_API_KEY.trim(),
        "User-Agent": "FaceitDashboard/1.0",
        Accept: "application/json"
    };
}

function retryDelay(value, fallback) {
    if (!value) return fallback;
    const wait = Number.isFinite(Number(value)) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    return Number.isFinite(wait) ? Math.max(0, wait) : fallback;
}

/** Give each retry its own timeout, including reading and parsing the body. */
async function requestJson(url, { headers = getHeaders(), retries = 3 } = {}) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        let delay = 1000 * (2 ** attempt);
        try {
            const response = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
            if (response.ok) return await response.json();
            await response.body?.cancel();
            if (response.status === 429) {
                delay = retryDelay(response.headers.get("Retry-After"), delay);
                // Do not ignore a server-imposed cooldown or hang the entire job.
                if (delay > 60_000) return null;
            } else if (response.status < 500 && response.status !== 408) {
                return null;
            }
        } catch (error) {
            if (attempt === retries) console.warn("FACEIT request failed:", error.name);
        }
        if (attempt < retries) await sleep(delay);
    }
    return null;
}

function parseMatchStats(data) {
    // This dashboard models a single map per match. A partial response, or
    // just the first map of a series, must never be cached as a full match.
    if (!Array.isArray(data?.rounds) || data.rounds.length !== 1) return null;
    const round = data.rounds[0];
    if (!Array.isArray(round?.teams) || round.teams.length < 2) return null;
    const details = round.round_stats || {};
    const score = String(details.Score ?? "").trim();
    const parts = score.match(/^(\d+)\s*[/:-]\s*(\d+)$/);
    const rounds = parts ? Number(parts[1]) + Number(parts[2]) : Number(details.Rounds);
    const result = {
        __mapName: normalizeMapName(details.Map),
        __score: parts && rounds > 0 ? parts[1] + " / " + parts[2] : null
    };
    for (const team of round.teams) {
        if (!Array.isArray(team?.players) || !team.players.length) return null;
        for (const player of team.players) {
            if (!player?.player_id || !player.player_stats || Object.hasOwn(result, player.player_id)) return null;
            result[player.player_id] = {
                ...player.player_stats,
                __rounds: Number.isInteger(rounds) && rounds > 0 ? rounds : null,
                nickname: player.nickname
            };
        }
    }
    return result;
}

class FaceitAPI {
    async init() {
        if (!(process.env.FACEIT_API_KEY || "").trim()) throw new Error("FACEIT_API_KEY fehlt.");
        const { default: pLimit } = await import("p-limit");
        this.limit = pLimit(5);
    }

    async getPlayer(nicknameOrId) {
        const id = encodeURIComponent(nicknameOrId);
        const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(nicknameOrId);
        return requestJson(API_BASE + (uuid ? "/players/" + id : "/players?nickname=" + id));
    }

    async getPlayerHistory(playerId, limit = 30) {
        const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 30));
        const data = await requestJson(API_BASE + "/players/" + encodeURIComponent(playerId)
            + "/history?game=cs2&from=0&limit=" + safeLimit);
        return Array.isArray(data?.items) ? data : null;
    }

    async getMatchDetails(matchId) {
        const request = () => requestJson(API_BASE + "/matches/" + encodeURIComponent(matchId));
        return this.limit ? this.limit(request) : request();
    }

    async getPlayerStats(playerId) {
        return requestJson(API_BASE + "/players/" + encodeURIComponent(playerId) + "/stats/cs2");
    }

    /** This optional feed does not use the developer API key. */
    async getEloHistory(playerId) {
        const url = "https://api.faceit.com/stats/v1/stats/time/users/"
            + encodeURIComponent(playerId) + "/games/cs2?size=100";
        const data = await requestJson(url, { headers: { Accept: "application/json" }, retries: 1 });
        return Array.isArray(data) ? data : [];
    }

    async getMatchStats(matchId) {
        const cached = cache.get(matchId);
        if (cached) return cached;
        const request = async () => {
            const data = await requestJson(API_BASE + "/matches/" + encodeURIComponent(matchId) + "/stats");
            const result = parseMatchStats(data);
            if (result && result.__score && Object.entries(result).every(([key, p]) =>
                key.startsWith("__") || (p.Kills != null && p.Deaths != null && p.Result != null))) {
                cache.set(matchId, result);
            }
            return result;
        };
        return this.limit ? this.limit(request) : request();
    }

    saveMatchCache() {
        cache.save();
    }
}

module.exports = new FaceitAPI();
module.exports.parseMatchStats = parseMatchStats;
module.exports.retryDelay = retryDelay;
