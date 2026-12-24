const assert = require("node:assert/strict");
const path = require("node:path");
const { DateTime } = require("luxon");
const { ZONE, mergeHistory, getSnapshots, calculateAwards, periodStart } = require("../src/pipeline");
const { processPlayer, completedMatches } = require("../index");
const { parseMatchStats, retryDelay } = require("../src/api");
const { normalizeMapName } = require("../src/map_utils");
const notifier = require("../src/notifier");

const now = DateTime.fromISO("2026-03-30T00:24:00", { zone: ZONE });
const start = now.startOf("day").toSeconds();
const noFiles = path.join(__dirname, "nonexistent-snapshots");
const newest = { match_id: "after", finished_at: start + 8 * 60 };
const older = { match_id: "before", finished_at: start - 40 * 60 };
const observations = [
    { date: newest.finished_at * 1000, matchId: "after", elo: "2899", elo_delta: "30" },
    { date: older.finished_at, matchId: "before", elo: "2869", elo_delta: "-30" }
];

function testHistory() {
    const old = [{ date: older.finished_at * 1000, elo: "2868" }];
    const points = mergeHistory(old, observations, newest, 2899);
    assert.deepEqual(points.map(p => p.elo), ["2869", "2899"]);
    assert.equal(old[0].elo, "2868");
    assert.deepEqual(mergeHistory(points, observations, newest, 2899), points);
    assert.equal(mergeHistory(points, [{ date: newest.finished_at + 1, matchId: "after", elo: "2901" }]).length, 2);
    assert.equal(mergeHistory([], [], null, 1234).length, 0);
    assert.equal(mergeHistory([], [], newest, 2899)[0].matchId, "after");
    const sameSecond = observations.map(p => ({ ...p, date: start }));
    assert.equal(mergeHistory([], sameSecond).length, 2);
    assert.deepEqual(completedMatches([older, newest, null, newest, { match_id: "x" }]), [newest, older]);
    const overflow = Array.from({length: 310}, (_, n) => ({ date: start - n, elo: "1500" }));
    const last300 = mergeHistory(overflow, []);
    assert.equal(last300.length, 300);
    assert.equal(last300.at(-1).date, start * 1000);
}

function testPeriods() {
    // The Berlin Monday after DST starts at 22:00 UTC on the previous day.
    assert.equal(periodStart("weekly", now.toUTC()).toUTC().toISO(), "2026-03-29T22:00:00.000Z");
    const players = [
        { playerId: "p", elo: 2899, lastMatchTs: newest.finished_at },
        { playerId: "none", elo: 2300, lastMatchTs: start + 30 },
        { playerId: "inactive", elo: 1760, lastMatchTs: start - 100 }
    ];
    const history = { p: observations, none: [{ date: start, elo: 2300 }] };
    const snapshots = getSnapshots(players, history, now, noFiles);
    assert.deepEqual(snapshots.daily, [{ playerId: "p", elo: 2869 }, { playerId: "inactive", elo: 1760 }]);
    assert.deepEqual(snapshots.weekly, snapshots.daily);
    assert.deepEqual(snapshots.yearly, []);
    const january = DateTime.fromISO("2026-01-01T00:05", { zone: ZONE });
    const midnight = january.startOf("day").toSeconds();
    const events = [{ date: midnight - 1, elo: 1800 }, { date: midnight, elo: 1825 }];
    const januarySnapshots = getSnapshots([players[0]], { p: events }, january, noFiles);
    assert.equal(januarySnapshots.monthly[0].elo, 1800);
    assert.equal(januarySnapshots.yearly[0].elo, 1800);
    assert.equal(januarySnapshots.daily[0].elo, 1800);
    const gap = { ...players[0], stats: { matchHistory: [
        { matchId: "after", date: start + 1, elo: 2899 },
        { matchId: "missing", date: start - 1 }
    ] } };
    assert.deepEqual(getSnapshots([gap], history, now, noFiles).daily, []);
    Object.assign(gap.stats.matchHistory[0], { eloDiff: 30, eloDiffSource: "faceit" });
    assert.equal(getSnapshots([gap], history, now, noFiles).daily[0].elo, 2869);
}

function testAwards() {
    const make = (name, played) => ({
        playerId: name, nickname: name,
        stats: {
            recent: { matches: played, resultMatches: played, deaths: played * 12, kd: "1.20", winratePct: 60 },
            personalBests: { longestWinStreak: 6 },
            streak: { type: "loss", count: 2 }
        }
    });
    const players = [make("Z", 30), make("A", 30), make("short", 1)];
    const awards = calculateAwards(players);
    assert.deepEqual(awards.lowestDeaths.playerIds, ["A", "Z"]);
    assert.equal(awards.lowestDeaths.value, 360);
    assert.equal(awards.longestStreak.value, 6);
    assert.equal(awards.bestHS.value, null);
    assert.deepEqual(calculateAwards(players, 100).bestKD.playerIds, []);
    Object.assign(players[0].stats.recent, { hsMatches: 1, hsPercent: "100%" });
    Object.assign(players[1].stats.recent, { hsMatches: 30, hsPercent: "52%" });
    assert.deepEqual(calculateAwards(players).bestHS.playerIds, ["A"]);
}

function testParsing() {
    const row = id => ({ players: [{ player_id: id, player_stats: { Kills: "10" } }] });
    const round = { teams: [row("p"), row("q")], round_stats: { Map: "de_dust2", Score: "13:10" } };
    const stats = parseMatchStats({ rounds: [round] });
    assert.equal(stats.p.__rounds, 23);
    assert.equal(stats.__score, "13 / 10");
    assert.equal(stats.__mapName, "Dust 2");
    assert.equal(normalizeMapName("Dust2"), "Dust 2");
    assert.equal(normalizeMapName("123"), "Unknown");
    assert.equal(parseMatchStats({ rounds: [] }), null);
    assert.equal(parseMatchStats({ rounds: [round, round] }), null);
    assert.equal(retryDelay("2", 500), 2000);
    assert.equal(retryDelay("invalid", 500), 500);
}

async function testGeneration() {
    const fake = {
        getPlayer: () => ({ player_id: "p", nickname: "P", games: { cs2: { faceit_elo: "2899" } } }),
        getPlayerHistory: () => ({ items: [older, newest] }),
        getPlayerStats: () => null,
        getEloHistory: () => observations,
        getMatchStats: id => ({
            __mapName: "de_mirage", __score: "13 / 9",
            p: { Kills: 15, Deaths: 15, Result: id === "after" ? "1" : "0" }
        })
    };
    const cache = {};
    const player = await processPlayer("p", cache, fake);
    assert.equal(player.winrate, null);
    assert.equal(player.latestMatchId, "after");
    assert.equal(player.lastMatch, "2026-03-30 00:08");
    assert.deepEqual(player.stats.matchHistory.map(m => m.eloDiff), [30, -30]);
    assert.equal(player.periodStats[100].recent.winratePct, 50);
    assert.equal(getSnapshots([player], cache, now, noFiles).daily[0].elo, 2869);
    await assert.rejects(() => processPlayer("p", cache, { ...fake, getPlayerHistory: () => null }));
    await assert.rejects(() => processPlayer("p", cache, { ...fake, getPlayer: () => null }));

    const events = [];
    const sender = { enabled: true, sendMatchNotification: async (p, m) => {
        events.push([m.matchId, p.elo, m.eloDiff, m.teammates]);
        return m.matchId !== "after" || events.length > 2;
    } };
    player.stats.matchHistory = player.periodStats[100].matchHistory;
    player.stats.matchHistory[0].teammateIds = ["q", "untracked"];
    player.stats.matchHistory.push({ matchId: "old", date: start - 5000 });
    const players = [player, { playerId: "q", nickname: "Q" }];
    const ts = now.toSeconds();
    const state = { lastRunTs: start - 3600, players: {p:"old"} };
    const first = await notifier.notifyUpdates(players, state, ts, sender);
    assert.equal(first.players.p, "before");
    assert.deepEqual(events, [["before", 2869, -30, []], ["after", 2899, 30, ["Q"]]]);
    const second = await notifier.notifyUpdates(players, first, ts + 1200, sender);
    assert.equal(second.players.p, "after");
    await notifier.notifyUpdates(players, second, ts + 1800, sender);
    await notifier.notifyUpdates(players, state, ts + 86400, sender);
    await notifier.notifyUpdates(players, {}, ts, sender);
    assert.equal(events.length, 3);
    const partial = { destinations: () => [sender, { enabled: true, sendMatchNotification: () => false }] };
    const split = await notifier.notifyUpdates(players, { ...state, additional: [state] }, ts, partial);
    assert.equal(split.players.p, "after");
    assert.equal(split.additional[0].players.p, "old");
    assert.equal(split.additional[0].pending.p, "before");
    const missingCursor = { lastRunTs: start - 10, players: {p:"not-in-window"} };
    const retry = await notifier.notifyUpdates(players, missingCursor, ts, partial.destinations()[1]);
    const recovered = await notifier.notifyUpdates(players, retry, ts + 1200, sender);
    assert.equal(recovered.players.p, "after");
    const empty = await notifier.notifyUpdates([{playerId:"p"}], {}, start - 60, sender);
    const firstEver = await notifier.notifyUpdates([player], empty, ts, sender);
    assert.equal(firstEver.players.p, "after");
    assert.equal(events.at(-1)[0], "after");
    const embed = notifier._formatMatchEmbed(player, { result: "W", date: ts, adr: 0, hsPercent: 0, score: "2:13" });
    assert.equal(embed.fields.find(x => x.name === "ADR").value, "0.0");
    assert.equal(embed.fields.find(x => x.name === "HS %").value, "0%");
    assert.equal(embed.fields.find(x => x.name === "Score").value, "13 / 2");
}

testHistory();
testPeriods();
testAwards();
testParsing();
testGeneration().then(() => console.log("Pipeline regression tests passed."));
