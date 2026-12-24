const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { ANALYSIS_PERIODS, calculateAwards } = require("./pipeline");
const { DateTime } = require("luxon");

const serialize = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 12);
function url(value) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}

function render(templatePath, outputPath, { players, lastUpdated, updatedAt, historyData, archive = false }) {
  const root = path.dirname(templatePath);
  const version = digest(
    ["dashboard.css", "dashboard.js", "src/view-model.js", "src/stats.js", "src/map_utils.js"]
      .map((file) => fs.readFileSync(path.join(root, file), "utf8"))
      .join("|"),
  );
  const dir = path.join(path.dirname(outputPath), "data", "players");
  const source = new Map(players.map((p) => [p.playerId, p]));
  if (source.size !== players.length) throw Error("Doppelte Spieler-ID");
  fs.mkdirSync(dir, { recursive: true });
  const entries = players.map((p) => {
    if (!/^[\w-]+$/.test(p.playerId)) throw Error("Ungültige Spieler-ID");
    const profile = {
      id: p.playerId,
      nickname: p.nickname,
      avatar: url(p.avatar),
      faceitUrl: url(p.faceitUrl),
      country: p.country,
      elo: Number(p.elo),
      level: Number(p.level),
      lifetimeWinrate: p.winrate,
      lifetimeMatches: parseInt(String(p.matches).replace(/[., ]/g, ""), 10) || null,
      lastMatch: p.lastMatch,
      lastMatchTs: p.lastMatchTs,
    };
    const periods = {},
      summary = {};
    for (const n of ANALYSIS_PERIODS) {
      const stats = p.periodStats?.[n] ?? (n === 30 ? p.stats : null);
      if (!stats) continue;
      const {
        recent,
        last5,
        streak,
        performanceProfile,
        personalBests,
        dataQuality,
        insights,
        mapPerformance,
        teammates,
      } = stats;
      const crew = (teammates || []).map((mate) => {
        const tracked = source.get(mate.playerId);
        return { ...mate, avatar: url(tracked?.avatar || mate.avatar), url: url(tracked?.faceitUrl || mate.url) };
      });
      periods[n] = {
        requestedMatches: n,
        recent,
        last5,
        streak,
        performanceProfile,
        personalBests,
        dataQuality,
        insights,
        mapPerformance,
        teammates: crew,
      };
      summary[n] = {
        kd: recent?.kd,
        adr: recent?.adr,
        winrate: recent?.winratePct,
        matches: recent?.matches,
        results: recent?.resultMatches,
        hs: recent?.hsPercent,
        consistency: performanceProfile?.consistency,
        role: performanceProfile?.role?.label,
        last5,
      };
    }
    const matches = (p.periodStats?.[100] || p.stats).matchHistory || [];
    const file = path.join(dir, p.playerId + ".json");
    const detail = archive
      ? fs.readFileSync(file, "utf8")
      : JSON.stringify({ version: 2, lastUpdated, profile, matches, periods });
    if (!archive) fs.writeFileSync(file, detail);
    // Keep existing player documents immutable on offline rebuilds. Only
    // calculated period totals go into the static ranking.
    if (archive && JSON.parse(detail).version === 1) {
      for (const n of ANALYSIS_PERIODS) {
        const { recent, performanceProfile, personalBests, streak } = periods[n];
        summary[n].analysis = {
          recent,
          performanceProfile,
          streak,
          personalBests: {
            peakElo: personalBests.peakElo,
            longestWinStreak: personalBests.longestWinStreak,
            bestThirtyGain: personalBests.bestThirtyGain,
            bestMap: personalBests.bestMap,
          },
        };
      }
    }
    const { id, nickname, avatar, country, elo, level, lastMatchTs } = profile;
    return { id, nickname, avatar, country, elo, level, lastMatchTs, periods: summary, version: digest(detail) };
  });
  const timestamp =
    updatedAt || DateTime.fromFormat(lastUpdated, "yyyy-MM-dd HH:mm", { zone: "Europe/Berlin" }).toISO();
  const awards = Object.fromEntries(
    ANALYSIS_PERIODS.map((n) => [
      n,
      Object.fromEntries(
        Object.entries(calculateAwards(players, n)).map(([key, { playerIds, value }]) => [
          key,
          { playerIds, value },
        ]),
      ),
    ]),
  );
  const payload = { updatedAt: timestamp, players: entries, snapshots: historyData, awards };
  const fallback = entries
    .slice()
    .sort((a, b) => b.elo - a.elo)
    .map((p) => `<li>${escape(p.nickname)} · ${p.elo} ELO</li>`)
    .join("");
  const html = fs
    .readFileSync(templatePath, "utf8")
    .replaceAll("{{version}}", version)
    .replaceAll("{{updated}}", escape(lastUpdated))
    .replace("{{fallback}}", () => fallback)
    .replace("{{payload}}", () => serialize(payload));
  fs.writeFileSync(outputPath, html);
}
module.exports = { render };
