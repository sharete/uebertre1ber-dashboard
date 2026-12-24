const fs = require("node:fs");
const path = require("node:path");
const { DateTime } = require("luxon");

const ZONE = "Europe/Berlin";
const ANALYSIS_PERIODS = [30, 60, 100];
const PERIODS = { daily: "day", weekly: "week", monthly: "month", yearly: "year" };
const dataDirectory = path.resolve(__dirname, "../data");

const seconds = value => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n >= 1e12 ? n / 1000 : n) : 0;
};
const rating = value => (typeof value === "number" || typeof value === "string")
    && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

/** Repeated API responses may be partial, out of order or corrections of cached records.
 * The legacy local observations use milliseconds and often have no match ID. */
function mergeHistory(cached, fresh, latest, currentElo) {
    const byId = new Map();
    const anonymous = new Map();
    const observedDates = new Set();
    for (const point of [...(cached || []), ...(fresh || [])]) {
        const date = seconds(point?.date ?? point?.created_at ?? point?.updated_at);
        if (!date) continue;
        const matchId = point.matchId || point.match_id;
        const old = byId.get(matchId) || anonymous.get(date);
        const merged = { ...old, ...point, date: date * 1000 };
        if (!rating(point.elo) && rating(old?.elo)) merged.elo = old.elo;
        if (matchId) {
            merged.matchId = matchId;
            byId.set(matchId, merged);
            observedDates.add(date);
            anonymous.delete(date);
        } else if (!observedDates.has(date)) {
            anonymous.set(date, merged);
        }
    }

    // A profile rating is a fallback for the latest finished match only. Never
    // invent a match at poll time or replace a confirmed historical value.
    const date = seconds(latest?.finished_at);
    if (date && latest.match_id && rating(currentElo)) {
        const point = byId.get(latest.match_id) || anonymous.get(date) || { date: date * 1000 };
        if (!rating(point.elo)) point.elo = String(currentElo);
        point.matchId = latest.match_id;
        byId.set(latest.match_id, point);
        anonymous.delete(date);
    }
    return [...byId.values(), ...anonymous.values()].sort((a, b) => a.date - b.date).slice(-300);
}

function periodStart(range, now) {
    return now.setZone(ZONE).startOf(PERIODS[range]);
}

function baseline(player, points, threshold, saved) {
    const last = seconds(player.lastMatchTs);
    if (last && last < threshold) return rating(player.elo);

    // Prefer the actual final match before the boundary. A gap must not turn a
    // previous match's rating into a new baseline, especially on sparse feeds.
    const matches = player.periodStats?.[100]?.matchHistory ?? player.stats?.matchHistory ?? [];
    const before = matches.find(m => seconds(m.date) && seconds(m.date) < threshold);
    if (before) {
        const point = points.find(p => p.matchId ? p.matchId === before.matchId : seconds(p.date) === seconds(before.date));
        const value = rating(before.elo) ?? rating(point?.elo);
        if (value) return value;
        const first = matches[matches.indexOf(before) - 1];
        if (rating(first?.elo) && first.eloDiffSource === "faceit" && Number.isFinite(first.eloDiff)) {
            return rating(Number(first.elo) - first.eloDiff);
        }
        return rating(saved);
    }
    const historical = points.findLast(point => seconds(point.date) < threshold);
    // When the time series no longer reaches January, keep the same year's
    // archived baseline only. A point from February is never a January baseline.
    return rating(historical?.elo) ?? rating(saved);
}

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

/** Pure with respect to the input arrays and files. Missing baselines are omitted. */
function getSnapshots(players, historyCache, now = DateTime.now(), dataDir = dataDirectory) {
    const histories = players.map(p => mergeHistory(historyCache[p.playerId] ?? p.stats?.eloHistory, []));
    const result = {};
    for (const range of Object.keys(PERIODS)) {
        const start = periodStart(range, now);
        const meta = readJson(path.join(dataDir, `elo-${range}-meta.json`), {});
        const prior = meta.lastUpdated === start.toISODate()
            ? readJson(path.join(dataDir, `elo-${range}.json`), []) : [];
        const saved = new Map(prior.map(row => [row.playerId, row.elo]));
        result[range] = [];
        players.forEach((p, index) => {
            const elo = baseline(p, histories[index], start.toSeconds(), saved.get(p.playerId));
            if (elo != null) result[range].push({ playerId: p.playerId, elo });
        });
    }
    return result;
}

function calculateAwards(players, period = 30) {
    const candidates = players.map(p => ({
        playerId: p.playerId, name: p.nickname, avatar: p.avatar, stats: p.periodStats?.[period] ?? p.stats
    }));
    function award(valueFor, { coverage = "matches", lowest = false } = {}) {
        let winners = [], best = lowest ? Infinity : -Infinity;
        for (const player of candidates) {
            const r = player.stats?.recent;
            if (!r || r[coverage] !== Number(period)) continue;
            const value = valueFor(player.stats);
            const n = Number.parseFloat(value);
            if (!Number.isFinite(n)) continue;
            if (lowest ? n < best : n > best) {
                winners = [];
                best = n;
            }
            if (n === best) winners.push({ playerId: player.playerId, name: player.name, avatar: player.avatar, value });
        }
        if (!winners.length) return { name: "—", value: null, playerIds: [], winners: [] };
        winners.sort((a, b) => a.name.localeCompare(b.name, "de"));
        return { ...winners[0], name: winners.map(w => w.name).join(" / "), playerIds: winners.map(w => w.playerId), winners };
    }
    return {
        bestKD: award(s => s.recent.kd),
        bestHS: award(s => s.recent.hsPercent, { coverage: "hsMatches" }),
        bestADR: award(s => s.recent.adr, { coverage: "adrMatches" }),
        bestWinrate: award(s => s.recent.winratePct, { coverage: "resultMatches" }),
        longestStreak: award(s => s.personalBests?.longestWinStreak || null, { coverage: "resultMatches" }),
        lowestDeaths: award(s => s.recent.deaths, { lowest: true })
    };
}

module.exports = {
    ZONE, ANALYSIS_PERIODS, dataDirectory, getSnapshots, periodStart,
    mergeHistory, calculateAwards, seconds, rating, readJson
};
