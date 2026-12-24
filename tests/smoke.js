const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const renderer = require("../src/renderer");
const stats = require("../src/stats");
const model = require("../src/view-model");

const root = path.resolve(__dirname, "..");
const template = path.join(root, "index.template.html");
const read = file => fs.readFileSync(file, "utf8");
const windows = [30, 60, 100];

function payload(html) {
  const block = html.match(/<script\b[^>]*\bid="payload"[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(block, "Missing dashboard data");
  assert.doesNotMatch(block[1], /</, "Embedded JSON must never contain a raw HTML tag");
  return JSON.parse(block[1]);
}

// Verify the actual published bundle, not CSS selectors or private function names.
function testBundle() {
  const html = read(path.join(root, "index.html"));
  assert.doesNotMatch(html, /\{\{(?:payload|version|updated|fallback)\}\}/);
  const resources = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)];
  assert.ok(resources.length);
  for (const [, resource] of resources) {
    const file = resource.split("?")[0];
    assert.ok(fs.statSync(path.join(root, file)).size > 0, "Empty resource " + file);
  }
  const data = payload(html);
  assert.ok(Number.isFinite(Date.parse(data.updatedAt)));
  assert.ok(data.players.length > 0);
  const ids = new Set(data.players.map(player => player.id));
  assert.equal(ids.size, data.players.length);

  for (const range of ["daily", "weekly", "monthly", "yearly"]) {
    const baseline = data.snapshots[range];
    assert.equal(new Set(baseline.map(row => row.playerId)).size, baseline.length);
    assert.ok(baseline.every(row => ids.has(row.playerId) && row.elo > 0));
  }
  for (const player of data.players) {
    assert.match(player.id, /^[\w-]+$/);
    assert.equal(player.matches, undefined, "Detailed history should be loaded on demand");
    const file = read(path.join(root, "data", "players", player.id + ".json"));
    assert.equal(player.version, crypto.createHash("sha256").update(file).digest("hex").slice(0, 12));
    const saved = JSON.parse(file);
    const {profile, matches, periods} = stats.readArchive(saved,player,require("../data/history-cache.json")[player.id]);
    assert.equal(profile.id, player.id);
    assert.equal(profile.nickname, player.nickname);
    assert.equal(profile.elo, player.elo);
    assert.ok(matches.length <= 100);
    assert.equal(new Set(matches.map(m => m.matchId)).size, matches.length);
    for (const [i, match] of matches.entries()) {
      if (i) assert.ok(match.date <= matches[i - 1].date, "Expected newest match first");
      assert.ok([null, "W", "L"].includes(match.result));
      if (saved.version===2) assert.ok(Array.isArray(match.teammateIds) && !match.teammateIds.includes(player.id));
      if (match.eloDiff != null) {
        assert.ok(match.elo > 0 && Number.isInteger(match.eloDiff));
        if (match.result) assert.equal(match.eloDiff > 0, match.result === "W");
      }
    }
    for (const n of windows) {
      const shown = player.periods[n];
      const { recent, requestedMatches, mapPerformance, performanceProfile } = periods[n];
      const games = matches.slice(0, n);
      const wins = games.filter(m => m.result === "W").length;
      const results = games.filter(m => m.result !== null).length;
      assert.equal(requestedMatches, n);
      assert.equal(recent.totalMatches, games.length);
      assert.equal(recent.wins, wins);
      assert.equal(recent.resultMatches, results);
      assert.equal(shown.winrate, results ? Math.round(wins / results * 100) : null);
      assert.equal(shown.winrate, recent.winratePct);
      assert.equal(shown.matches, recent.matches);
      assert.equal(shown.results, results);
      assert.equal(shown.kd, recent.kd);
      assert.equal(shown.adr, recent.adr);
      assert.equal(shown.consistency, performanceProfile.consistency);
      assert.deepEqual(shown.last5, games.slice(0, 5).map(m => m.result));
      assert.equal(mapPerformance.reduce((sum, map) => sum + map.matches, 0), games.length);
    }
  }
  for (const n of windows) {
    for (const award of Object.values(data.awards[n])) {
      assert.ok(award.playerIds.every(id => ids.has(id)));
      assert.equal(award.value == null, award.playerIds.length === 0);
    }
  }
}

function testRenderer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-render-"));
  const file = path.join(dir, "index.html");
  const name = '</script><script>alert("xss")</script> & $&';
  const player = {
    playerId: "player-1", nickname: name, elo: 1500, level: 5,
    faceitUrl: "javascript:alert(1)", avatar: "data:text/html,test", matches: "1.200",
    stats: {
      recent: { matches: 5, resultMatches: 5, winratePct: 60 },
      last5: ["W", "L", "W", "W", "L"],
      matchHistory: [{ matchId: "example" }],
      teammates: [{ playerId: "other", avatar: "javascript:alert(1)", url: "file:///test" }]
    }
  };
  const publish = players => renderer.render(template, file, {
    players, lastUpdated: "2026-01-01 12:00", historyData: { daily: [] }
  });
  try {
    publish([player]);
    const html = read(file);
    assert.doesNotMatch(html, /<script>alert|javascript:alert|data:text\/html/);
    assert.match(html, /&lt;script&gt;/);
    const data = payload(html);
    assert.equal(Date.parse(data.updatedAt), Date.UTC(2026, 0, 1, 11));
    assert.equal(data.players[0].nickname, name);
    assert.equal(data.players[0].avatar, "");
    assert.equal(model.rowsFor(data, 30, "daily")[0].form, 0.6);
    const detail = JSON.parse(read(path.join(dir, "data/players/player-1.json")));
    assert.equal(detail.profile.faceitUrl, "");
    assert.equal(detail.profile.lifetimeMatches, 1200);
    assert.equal(detail.periods[30].teammates[0].avatar, "");
    assert.equal(detail.periods[30].teammates[0].url, "");
    assert.equal(detail.matches[0].matchId, "example");
    assert.equal(data.awards[30].lowestDeaths.value, null);
    assert.throws(() => publish([player, player]));
    assert.throws(() => publish([{ ...player, playerId: "../outside" }]));
    publish([]);
    assert.deepEqual(payload(read(file)).awards[30].lowestDeaths.playerIds, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function testViewModel() {
  const maps = [
    { map: "Dust 2", winrate: 17 },
    { map: "Unknown", winrate: 80 },
    { map: "Cache", winrate: null },
    { map: "Nuke", winrate: 100 },
    { map: "Inferno", winrate: 0 },
  ];
  assert.deepEqual(model.radarMaps(maps), [maps[0], maps[3], maps[4]]);
  for (const count of [3, 6, 9]) {
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * i / count;
      assert.equal(model.radarIndex(Math.sin(angle), -Math.cos(angle), count), i);
    }
  }
  assert.equal(model.radarIndex(-2, -10, 6), 0);
  assert.equal(model.radarIndex(2, -10, 6), 0);
  const series = model.matchSeries([
    { matchId: "new", elo: "1510" },
    { matchId: "gap", elo: null },
    { matchId: "old", elo: 1500 },
    { matchId: "outside", elo: 1490 },
  ], 3);
  assert.deepEqual(series.map(p => [p.x, p.y, p.match.matchId]), [[1, 1500, "old"], [3, 1510, "new"]]);
  assert.equal(model.matchSeries([{elo: 1000}], 60)[0].x, 60);
  assert.deepEqual(model.matchSeries([{elo: null}], 100), []);
  const now = 2_000_000_000;
  for (const [elapsed, label] of [
    [0, "gerade eben"],
    [59, "gerade eben"],
    [60, "vor 1 Minute"],
    [47 * 60, "vor 47 Minuten"],
    [3599, "vor 59 Minuten"],
    [3600, "vor 1 Stunde"],
    [4 * 3600, "vor 4 Stunden"],
    [86400, "gestern"],
    [14 * 86400, "vor 2 Wochen"],
    [7 * 30 * 86400, "vor 7 Monaten"],
    [365 * 86400, "letztes Jahr"],
  ]) assert.equal(model.relativeTime(now - elapsed, now), label);
  assert.equal(model.relativeTime(null, now), "Keine Aktivität");
  assert.equal(model.relativeTime(0, now), "Keine Aktivität");
  const make = (id, elo, age, kd) => ({
    id, nickname: id, elo, lastMatchTs: now - age,
    periods: { 30: { kd, last5: ["W", null, "L"] }, 60: { kd: "1.10" } }
  });
  const players = [make("C", 950, 604801, null), make("B", 1000, 604800, "0.91"), make("A", 1000, 0, "1.02")];
  const weekly = ["B","A"].map(playerId => ({ playerId, elo: 975 }));
  const data = { players, snapshots: { weekly, daily: [{ playerId: "A", elo: 1000 }] } };
  const ids = rows => rows.map(p => p.id);
  const rows = model.rowsFor(data, 30, "weekly");
  assert.deepEqual(ids(players), ["C", "B", "A"]);
  assert.deepEqual(rows.map(p => p.rank), [1, 1, 3]);
  assert.deepEqual(rows.map(p => p.diff), [25, 25, null]);
  assert.equal(rows[0].form, 0.5);
  assert.deepEqual(ids(model.sorted(rows, "kd", "asc")), ["B", "A", "C"]);
  assert.deepEqual(ids(model.sorted(rows, "kd", "desc")), ["A", "B", "C"]);
  assert.equal(model.sorted(rows, "nickname", "desc")[0].rank, 3);
  assert.deepEqual(ids(rows), ["A", "B", "C"]);
  const summary = model.summary(rows, now);
  assert.deepEqual(ids(summary.leaders), ["A", "B"]);
  assert.deepEqual(ids(summary.movers), ["A", "B"]);
  assert.equal(summary.active, 2);
  assert.equal(summary.average, 983);
  const daily = model.rowsFor(data, 60, "daily");
  assert.equal(daily[0].kd, "1.10");
  assert.equal(daily[0].diff, 0);
  assert.deepEqual(model.summary(daily, now).movers, []);
  assert.equal(model.summary([], now).average, null);

  // The match must be in everyone's window and all selected players must be teammates.
  const detail = (id, ...matches) => ({ profile: { id }, matches });
  const game = (matchId, ...teammateIds) => ({ matchId, teammateIds });
  const a = detail("A", game("duo", "B"), game("trio", "B", "C"), game("opposed", "B"));
  const b = detail("B", game("duo", "A"), game("trio", "A", "C"), game("opposed", "A"));
  const c = detail("C", game("trio", "A", "B"), game("opposed"));
  assert.equal(model.together([a], 3), null);
  assert.equal(model.together([a, b], 3), 3);
  assert.equal(model.together([a, b, c], 3), 1);
  assert.equal(model.together([a, b, c], 1), 0);
  assert.equal(model.together([c, b, a], 3), 1);
}

function testStats() {
  const points = stats.calculatePlayerStats("me", [], {}, [
    { date: 1767265200000, elo: "1480" },
    { date: 1767268800, elo: "1500", elo_delta: "20" },
    { created_at: 1767261600, elo: "1450" },
    { date: "invalid", elo: "9999" }, { date: 1767265200, i20: "9999" }
  ]).eloHistory;
  assert.deepEqual(points.map(p => [p.date, p.elo]), [
    [1767261600, 1450], [1767265200, 1480], [1767268800, 1500]
  ]);
  assert.equal(points.at(-1).eloDiffSource, "faceit");
  assert.equal(points.at(-1).eloDiff, 20);

  const match = (id, time, avatar) => ({
    match_id: id, finished_at: time, results: { winner: "faction1" },
    teams: { faction1: { players: [{ player_id: "me" }, { player_id: "mate", nickname: "Two", avatar }] } }
  });
  const line = (kills, deaths, rounds, adr, entries, clutches) => ({
    __mapName: "Mirage",
    me: { Kills: kills, Deaths: deaths, __rounds: rounds, ADR: adr, "Entry Count": 4,
      "Entry Wins": entries, "Clutch Kills": clutches, "Triple Kills": 1 }
  });
  const result = stats.calculatePlayerStats("me", [
    match("a", 1767268800), match("b", 1767265200, "https://example.com/two.jpg")
  ], {
    a: line(20, 10, 21, 92, 3, 1), b: line(18, 12, 23, 84, 2, 0)
  }, [
    { date: 1767265200, elo: 1500, elo_delta: 25, matchId: "b" },
    { date: 1767268800, elo: 1525, matchId: "a" }
  ]);
  assert.equal(result.matchHistory[0].eloDiff, 25);
  assert.equal(result.matchHistory[0].matchUrl, "https://www.faceit.com/de/cs2/room/a");
  assert.equal(result.personalBests.peakElo, 1525);
  assert.equal(result.personalBests.longestWinStreak, 2);
  assert.equal(result.personalBests.bestMap.map, "Mirage");
  assert.equal(result.dataQuality.matchCoverage, 100);
  assert.equal(result.dataQuality.requestedMatches, 2);
  assert.equal(result.recent.entrySuccess, 63);
  assert.equal(result.recent.clutches, 1);
  assert.equal(result.matchHistory[0].tripleKills, 1);
  assert.equal(result.mapPerformance[0].adr, "87.8");
  assert.equal(result.mapPerformance[0].entrySuccess, 63);
  assert.equal(result.teammates[0].avatar, "https://example.com/two.jpg");
  assert.equal(typeof result.performanceProfile.consistency, "number");
  assert.equal(result.performanceProfile.role.label, "Opener");
  assert.ok(Array.isArray(result.insights));
  assert.equal(stats.calculatePlayerStats("me", [], {}, [], 60).dataQuality.requestedMatches, 60);
}

testBundle();
testRenderer();
testViewModel();
testStats();
console.log("Dashboard smoke tests passed.");
