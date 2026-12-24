const fs = require("node:fs");
const path = require("node:path");
const { DateTime } = require("luxon");
const api = require("./src/api");
const stats = require("./src/stats");
const renderer = require("./src/renderer");
const { normalizeMapName } = require("./src/map_utils");
const notifier = require("./src/notifier");
const {
    ZONE, ANALYSIS_PERIODS, dataDirectory, mergeHistory,
    periodStart, getSnapshots, seconds, rating, readJson
} = require("./src/pipeline");

const MAX_MATCHES = Math.max(...ANALYSIS_PERIODS);
const file = name => path.join(dataDirectory, name + ".json");

function writeJson(name, data) {
    const target = file(name);
    fs.writeFileSync(target + ".tmp", JSON.stringify(data, null, 2));
    fs.renameSync(target + ".tmp", target);
}

function completedMatches(items) {
    const unique = new Map();
    for (const item of items) {
        const finished = seconds(item?.finished_at);
        if (!item?.match_id || !finished || unique.has(item.match_id)) continue;
        unique.set(item.match_id, { ...item, finished_at: finished });
    }
    return [...unique.values()].sort((a, b) => b.finished_at - a.finished_at).slice(0, MAX_MATCHES);
}

async function processPlayer(playerId, historyCache, client = api) {
    const [profile, history, playerStats, fresh] = await Promise.all([
        client.getPlayer(playerId),
        client.getPlayerHistory(playerId, MAX_MATCHES),
        client.getPlayerStats(playerId),
        client.getEloHistory(playerId)
    ]);
    const currentElo = rating(profile?.games?.cs2?.faceit_elo);
    if (!currentElo || profile.player_id !== playerId || !profile.nickname || !Array.isArray(history?.items)) {
        throw new Error("Unvollständiges FACEIT-Profil oder fehlender Spielverlauf für " + playerId);
    }
    const items = completedMatches(history.items);
    if (!items.length && (history.items.length || historyCache[playerId]?.length)) {
        throw new Error("Unerwartet leerer Spielverlauf für " + playerId);
    }
    // A profile may have changed without a match (e.g. seasonal adjustments).
    // Only use a local observation for a match completed within the last day.
    const elapsed = Date.now() / 1000 - items[0]?.finished_at;
    const observed = elapsed >= 0 && elapsed < 86400 ? items[0] : null;
    const eloHistory = mergeHistory(historyCache[playerId], fresh, observed, currentElo);
    historyCache[playerId] = eloHistory;

    const matchStatsMap = Object.create(null);
    await Promise.all(items.map(async ({ match_id: id }) => {
        const match = await client.getMatchStats(id);
        let map = normalizeMapName(match?.__mapName);
        if (map === "Unknown") {
            const details = await client.getMatchDetails(id);
            const picked = details?.voting?.map?.pick;
            if (Array.isArray(picked) && picked.length === 1) map = normalizeMapName(picked[0]);
        }
        // Keep match identity and team results even without individual statistics.
        matchStatsMap[id] = { ...match, __mapName: map };
    }));
    const periodStats = Object.fromEntries(ANALYSIS_PERIODS.map(period => [
        period,
        // The extra match may verify a baseline. The calculator limits the
        // actual stats to the requested sample, joining ELO by match ID.
        stats.calculatePlayerStats(playerId, items.slice(0, period + 1), matchStatsMap, eloHistory, period)
    ]));
    const lastMatchTs = items[0]?.finished_at || 0;
    const lifetime = playerStats?.lifetime;
    const winrate = Number.parseFloat(lifetime?.["Win Rate %"]);
    return {
        playerId,
        nickname: profile.nickname,
        avatar: profile.avatar || "",
        country: profile.country || "",
        region: profile.games.cs2.region || "",
        memberships: Array.isArray(profile.memberships) ? profile.memberships : [],
        steamId: profile.steam_id_64 || profile.games.cs2.game_player_id || "",
        createdAt: profile.activated_at || profile.created_at || null,
        elo: currentElo,
        level: profile.games.cs2.skill_level || 0,
        faceitUrl: (profile.faceit_url || "").replace("{lang}", "de"),
        winrate: winrate >= 0 && winrate <= 100 ? winrate + "%" : null,
        matches: lifetime?.Matches ?? null,
        lastMatch: lastMatchTs ? DateTime.fromSeconds(lastMatchTs, { zone: ZONE }).toFormat("yyyy-MM-dd HH:mm") : "—",
        lastMatchTs,
        latestMatchId: items[0]?.match_id || null,
        latestMatchResult: periodStats[30].matchHistory[0]?.result ?? null,
        stats: periodStats[30],
        periodStats
    };
}

async function main() {
    await api.init();
    fs.mkdirSync(dataDirectory, { recursive: true });
    const ids = [...new Set(fs.readFileSync(path.join(__dirname, "players.txt"), "utf8")
        .split(/\r?\n/).map(line => line.split(/#|\/\//)[0].trim()).filter(Boolean))];
    if (!ids.length || ids.some(id => !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))) {
        throw new Error("players.txt enthält keine Spieler oder eine ungültige FACEIT-ID.");
    }
    const historyCache = readJson(file("history-cache"), {});
    const previous = readJson(file("discord_state"), {});
    const started = DateTime.now().setZone(ZONE);
    const players = [];
    // An unavailable profile or history fails the job before publication. Do
    // not silently drop a player or overwrite their snapshots with an empty set.
    for (const id of ids) {
        console.log("FACEIT", players.length + 1, "/", ids.length);
        players.push(await processPlayer(id, historyCache));
    }
    players.sort((a, b) => b.elo - a.elo || a.nickname.localeCompare(b.nickname, "de"));
    const now = DateTime.now().setZone(ZONE);
    const historyData = getSnapshots(players, historyCache, now);
    renderer.render(path.join(__dirname, "index.template.html"), path.join(__dirname, "index.html"), {
        players,
        lastUpdated: now.toFormat("yyyy-MM-dd HH:mm"),
        updatedAt: now.toISO(),
        historyData
    });

    api.saveMatchCache();
    writeJson("history-cache", historyCache);
    writeJson("elo-latest", players.map(({ playerId, elo }) => ({ playerId, elo })));
    for (const [range, snapshot] of Object.entries(historyData)) {
        writeJson("elo-" + range, snapshot);
        writeJson("elo-" + range + "-meta", { lastUpdated: periodStart(range, now).toISODate() });
    }

    const next = await notifier.notifyUpdates(players, previous, Math.floor(started.toSeconds()), notifier);
    writeJson("discord_state", next);
    console.log("Dashboard aktualisiert.");
}

if (require.main === module) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}

module.exports = { completedMatches, processPlayer };
