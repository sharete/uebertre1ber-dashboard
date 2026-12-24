// Recompute the checked-in snapshot without an API key, Discord or any state writes.
const fs = require("node:fs");
const path = require("node:path");
const { DateTime } = require("luxon");
const stats = require("./stats");
const { getSnapshots, ANALYSIS_PERIODS, ZONE } = require("./pipeline");
const renderer = require("./renderer");
const root = path.resolve(__dirname, "..");
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
const matchCache = read("match_cache.json");
const history = read("history-cache.json");
const profiles = read("elo-latest.json").map((p) => read("players/" + p.playerId + ".json"));
const lastUpdated = profiles[0].lastUpdated;
const now = DateTime.fromFormat(lastUpdated, "yyyy-MM-dd HH:mm", { zone: ZONE });
if (!now.isValid || profiles.some((p) => p.lastUpdated !== lastUpdated))
  throw Error("Uneinheitlicher Datenstand");
const players = profiles.map(({ profile, matches, periods }) => {
  const metadata = new Map(periods[100].teammates.map((p) => [p.playerId, p]));
  const playerId = profile.id;
  const items = matches.map((m) => {
    const cached = matchCache[m.matchId];
    if (!cached) {
      const roster = [playerId, ...(m.teammateIds || [])].map((player_id) => ({
        player_id,
        nickname: metadata.get(player_id)?.nickname,
      }));
      matchCache[m.matchId] = { __mapName: m.map, __score: m.score };
      return {
        match_id: m.matchId,
        finished_at: m.date,
        teams: { faction1: { players: roster } },
        results: { winner: m.result === "W" ? "faction1" : m.result === "L" ? "faction2" : null },
      };
    }
    const teams = { win: { players: [] }, loss: { players: [] } };
    for (const [id, row] of Object.entries(cached)) {
      if (!["1", "0"].includes(String(row?.Result))) continue;
      const mate = metadata.get(id);
      teams[Number(row.Result) ? "win" : "loss"].players.push({
        player_id: id,
        nickname: row.nickname || mate?.nickname,
        avatar: mate?.avatar,
        faceit_url: mate?.url,
      });
    }
    return { match_id: m.matchId, finished_at: m.date, teams, results: { winner: "win" } };
  });
  const periodStats = Object.fromEntries(
    ANALYSIS_PERIODS.map((n) => [
      n,
      stats.calculatePlayerStats(playerId, items, matchCache, history[playerId] || [], n, now.toSeconds()),
    ]),
  );
  return {
    ...profile,
    playerId,
    winrate: profile.lifetimeWinrate,
    matches: profile.lifetimeMatches,
    periodStats,
    stats: periodStats[30],
  };
});
const historyData = getSnapshots(players, history, now);
renderer.render(path.join(root, "index.template.html"), path.join(root, "index.html"), {
  players,
  historyData,
  lastUpdated,
  updatedAt: now.toISO(),
  archive: true,
});
console.log("Offline –", lastUpdated, players.length, "Spieler");
