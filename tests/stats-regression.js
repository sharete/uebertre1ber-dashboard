const assert = require("node:assert/strict");
const stats = require("../src/stats");

const epoch = 1_755_000_000;
const game = (i, result = "W") => ({
    match_id: "match-" + i, finished_at: epoch + i * 1200,
    teams: {
        faction1: { players: [{ player_id: "me" }, { player_id: "ally", nickname: "Mate" }] },
        faction2: { players: [{ player_id: "opponent" }] }
    },
    results: result ? { winner: result === "W" ? "faction1" : "faction2" } : {}
});
const line = (values = {}) => ({
    __mapName: "de_mirage",
    me: { Kills: "10", Deaths: "5", Headshots: 4, Assists: 2, Damage: 800, ADR: 80, __rounds: "10", ...values }
});
const calculate = (games, data = {}, elo = [], limit = games.length) =>
    stats.calculatePlayerStats("me", games, data, elo, limit, epoch + 4800);

// Missing player data must not inflate result rates or dilute map averages.
const partial = calculate([game(1), game(2)], {
    "match-1": line(),
    "match-2": { __mapName: "Mirage" }
});
assert.equal(partial.recent.winratePct, 100);
assert.equal(partial.recent.wins, 2);
assert.equal(partial.recent.matches, 1);
assert.equal(partial.recent.resultMatches, 2);
assert.equal(partial.mapPerformance[0].matches, 2);
assert.equal(partial.mapPerformance[0].avgKills, "10.0");
assert.equal(partial.mapPerformance[0].adr, "80.0");
assert.equal(partial.dataQuality.matchCoverage, 50);
assert.equal(partial.matchHistory[0].kd, null);
assert.equal(partial.matchHistory[0].adr, null);
assert.equal(partial.teammates[0].count, 2);
assert.deepEqual(partial.matchHistory[0].teammateIds, ["ally"]);
assert.equal(partial.teammates.length, 1);
assert.equal(partial.personalBests.bestMap, null);

// The newest unknown result cannot turn into a loss. Unknowns interrupt a
// streak and keep their slot in the last five and ELO timeline.
const unknown = calculate([game(2), game(3, null), game(1, "L"), game(2)]);
assert.deepEqual(unknown.last5, [null, "W", "L"]);
assert.deepEqual(unknown.streak, { count: 0, type: "none" });
assert.equal(unknown.recent.totalMatches, 3);
assert.equal(unknown.recent.winratePct, 50);
assert.equal(unknown.recent.adr, null);
assert.equal(unknown.mapPerformance[0].winrate, 50);
assert.equal(unknown.teammates[0].winratePct, 50);
assert.equal(unknown.personalBests.longestWinStreak, 1);
assert.equal(unknown.performanceProfile.consistency, null);
assert.equal(unknown.dataQuality.resultCoverage, 67);
assert.equal(unknown.dataQuality.latestTimestamp, epoch + 3600);
assert.deepEqual(unknown.eloHistory.map(p => p.elo), [null, null, null]);
assert.equal(calculate([game(1, null)]).recent.winratePct, null);
assert.equal(calculate([game(1, null)], { "match-1": line({ Result: "1" }) }).recent.winratePct, 100);

// Rounds, entries, kills and headshots are denominators, not match counts.
const weighted = calculate([game(1), game(2)], {
    "match-1": line({ "Entry Wins": 0, "First Kills": 4, "Entry Count": 4, "Clutch Kills": 2 }),
    "match-2": line({ Kills: 30, Deaths: 15, Headshots: 20, Damage: 3000, __rounds: 30,
        ADR: 100, "Entry Wins": 2, "Entry Count": 4, "Utility Damage": 80 })
});
assert.equal(weighted.recent.adr, "95.0");
assert.equal(weighted.mapPerformance[0].adr, "95.0");
assert.equal(weighted.mapPerformance[0].hsPercent, 60);
assert.equal(weighted.recent.hsPercent, "60%");
assert.equal(weighted.recent.hsMatches, 2);
assert.equal(weighted.recent.adrMatches, 2);
assert.equal(weighted.recent.kd, "2.00");
assert.equal(weighted.recent.kr, "1.00");
assert.equal(weighted.recent.entrySuccess, 25);
assert.equal(weighted.performanceProfile.clutchesPerMatch, 2);
assert.equal(weighted.performanceProfile.utilityPerMatch, 80);
assert.equal(weighted.matchHistory[1].entrySuccess, 0);
assert.equal(weighted.matchHistory[0].entrySuccess, 50);
assert.equal(weighted.personalBests.bestMap.map, "Mirage");
const noDenominator = calculate([game(1)], {
    "match-1": line({ __rounds: 0, Deaths: 0, Kills: 5, Headshots: 7, "Entry Wins": 2, "Entry Count": 1 })
});
assert.equal(noDenominator.recent.kd, null);
assert.equal(noDenominator.matchHistory[0].kd, null);
assert.equal(noDenominator.recent.kr, null);
assert.equal(noDenominator.recent.entrySuccess, null);
assert.equal(noDenominator.recent.hsPercent, null);
const mixedRounds = calculate([game(1), game(2)], {
    "match-1": line({ Kills: 99, __rounds: 0 }),
    "match-2": line()
});
assert.equal(mixedRounds.recent.kr, "1.00");
assert.equal(mixedRounds.recent.adrMatches, 1);

// Every displayed period covers exactly the requested matches. A single
// previous score supplies the first delta, without entering any other metric.
const games = Array.from({ length: 31 }, (_, i) => game(i));
const points = games.map((g, i) => ({
    matchId: g.match_id, date: g.finished_at * 1000, elo: String(1000 + i * 5)
}));
const period = calculate(games, {}, [...points].reverse(), 30);
assert.equal(period.personalBests.bestThirtyGain, 150);
assert.equal(period.performanceProfile.eloTrend, 50);
assert.equal(period.matchHistory.length, 30);
assert.equal(period.eloHistory.length, 30);
assert.equal(period.eloHistory[0].elo, 1005);
assert.equal(period.eloHistory[0].eloDiff, 5);
assert.equal(period.eloHistory[0].eloDiffSource, "derived");
assert.equal(period.recent.wins, 30);
assert.equal(period.personalBests.longestWinStreak, 30);
assert.equal(period.teammates[0].count, 30);
assert.equal(period.dataQuality.eloSamples, 30);
assert.equal(calculate(games.slice(1), {}, points.slice(1)).personalBests.bestThirtyGain, null);
assert.equal(calculate([], {}, points.slice(0, 30)).personalBests.bestThirtyGain, null);
assert.equal(calculate([], {}, points).personalBests.bestThirtyGain, 150);
const explicit = points.slice(1).map(p => ({ ...p, elo_delta: 5 }));
assert.equal(calculate(games.slice(1), {}, explicit).personalBests.bestThirtyGain, 150);
const broken = [...points];
broken[22] = { ...broken[22], elo: undefined, i20: 9000 };
const sparse = calculate(games, {}, broken, 30);
assert.equal(sparse.eloHistory[21].elo, null);
assert.equal(sparse.eloHistory[22].eloDiff, undefined);
assert.equal(sparse.personalBests.bestThirtyGain, null);
assert.equal(sparse.personalBests.peakElo, 1150);
assert.equal(sparse.performanceProfile.eloTrend, null);
assert.equal(sparse.dataQuality.eloSamples, 29);
assert.deepEqual(calculate([], {}, [{ date: epoch, i20: 2500 }]).eloHistory, []);

// Match ID takes precedence over timestamps. Never infer a change from a
// different game's rating, nor across an unaccounted-for game.
const conflict = calculate([game(0), game(1), game(2)], {}, [
    { ...points[0], matchId: "different" },
    { date: game(1).finished_at, elo: "1500" },
    { date: game(1).finished_at + 10, elo: "1512", matchId: "another" },
    { ...points[2], elo: "1525" }
]);
assert.deepEqual(conflict.eloHistory.map(p => p.elo), [null, 1500, 1525]);
assert.equal(conflict.matchHistory[0].eloDiff, undefined);
const wrongSign = calculate([game(1, "L")], {}, [{ ...points[1], elo_delta: 25 }]);
assert.equal(wrongSign.matchHistory[0].eloDiff, undefined);
assert.equal(wrongSign.eloHistory[0].eloDiff, undefined);
assert.equal(calculate([game(1)], {}, [{ ...points[1], elo_delta: 0 }]).matchHistory[0].eloDiff, undefined);
assert.equal(calculate([game(1)], {}, [{ ...points[1], elo_delta: 75 }]).matchHistory[0].eloDiff, undefined);
assert.equal(calculate([game(1)], {}, [{ ...points[1], elo: "1500x" }]).eloHistory[0].elo, null);

for (const [hours, expected] of [[168, "fresh"], [169, "aging"], [720, "aging"], [721, "stale"]]) {
    assert.equal(stats.getDataFreshness(epoch * 1000, epoch + hours * 3600).status, expected);
}
assert.equal(stats.getDataFreshness(0).status, "stale");
console.log("Statistiktests bestanden.");
