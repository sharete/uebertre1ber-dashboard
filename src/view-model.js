// Shared by dashboard.js and node tests. Input arrays are never sorted in place.
const DashboardModel = (() => {
  const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
  const germanTime = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
  // Match the production dashboard's elapsed-time thresholds, in seconds.
  const timeUnits = [
    [365 * 86400, "year"],
    [30 * 86400, "month"],
    [7 * 86400, "week"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  function relativeTime(timestamp, now = Date.now() / 1000) {
    const seconds = num(timestamp);
    if (!seconds || seconds < 0) return "Keine Aktivität";
    const elapsed = now - seconds;
    for (const [duration, unit] of timeUnits) {
      if (elapsed >= duration) return germanTime.format(-Math.floor(elapsed / duration), unit);
    }
    return "gerade eben";
  }
  function matchSeries(matches, period) {
    const window = matches.slice(0, period).reverse();
    // Keep the correct horizontal slot even when a match has no confirmed ELO.
    return window
      .map((match, index) => ({ x: period - window.length + index + 1, y: num(match.elo), match }))
      .filter((point) => point.y > 0);
  }
  function rowsFor(data, period, range) {
    const baseline = new Map((data.snapshots[range] || []).map((p) => [p.playerId, num(p.elo)]));
    let rank = 0,
      last;
    return [...data.players]
      .sort((a, b) => b.elo - a.elo || a.nickname.localeCompare(b.nickname, "de"))
      .map((p, i) => {
        if (p.elo !== last) rank = i + 1;
        last = p.elo;
        const start = baseline.get(p.id),
          stats = p.periods[period] || {};
        const form = (stats.last5 || []).filter((r) => r === "W" || r === "L");
        return {
          ...p,
          ...stats,
          rank,
          diff: start > 0 ? p.elo - start : null,
          form: form.length ? form.filter((r) => r === "W").length / form.length : null,
        };
      });
  }
  function radarMaps(maps) {
    return maps.filter(({ map, winrate }) => {
      const rate = num(winrate);
      return map && map !== "Unknown" && rate !== null && rate >= 0 && rate <= 100;
    });
  }
  // Radar axes run clockwise from the top. Even overlapping 0% points have distinct sectors.
  function radarIndex(dx, dy, count) {
    const turns = Math.atan2(dx, -dy) / (2 * Math.PI);
    return (Math.round(turns * count) + count) % count;
  }
  function sorted(rows, key, order) {
    return [...rows].sort((a, b) => {
      let d;
      if (key === "nickname") d = a.nickname.localeCompare(b.nickname, "de", { sensitivity: "base" });
      else {
        const first = num(a[key]),
          second = num(b[key]);
        if (first === null || second === null) return (first === null) - (second === null) || a.rank - b.rank;
        d = first - second;
      }
      return (order === "asc" ? d : -d) || a.rank - b.rank;
    });
  }
  function together(details, n) {
    if (details.length < 2) return null;
    // The two teams in the archived CS2 matches have opposite results.
    // For current exports use the explicit teammate roster instead.
    if (details.every((d) => d.version === 1)) {
      const outcomes = details.map(
        (d) =>
          new Map(
            d.matches
              .slice(0, n)
              .filter((m) => m.matchId && ["W", "L"].includes(m.result))
              .map((m) => [m.matchId, m.result]),
          ),
      );
      return [...outcomes[0]].filter(([id, result]) => outcomes.every((map) => map.get(id) === result)).length;
    }
    const ids = details.map((d) => d.profile.id);
    const sets = details.map(
      (d) =>
        new Set(
          d.matches
            .slice(0, n)
            .filter((m) => m.matchId && ids.every((id) => id === d.profile.id || m.teammateIds?.includes(id)))
            .map((m) => m.matchId),
        ),
    );
    return [...sets[0]].filter((id) => sets.every((s) => s.has(id))).length;
  }
  function summary(rows, timestamp) {
    const gain = Math.max(0, ...rows.map((p) => p.diff ?? 0));
    const active = rows.filter(
      (p) => p.lastMatchTs > 0 && timestamp >= p.lastMatchTs && timestamp - p.lastMatchTs <= 604800,
    ).length;
    return {
      gain,
      active,
      leaders: rows.filter((p) => p.rank === 1),
      movers: gain ? rows.filter((p) => p.diff === gain) : [],
      average: rows.length ? Math.round(rows.reduce((total, p) => total + p.elo, 0) / rows.length) : null,
    };
  }
  return { num, rowsFor, sorted, together, summary, relativeTime, matchSeries, radarMaps, radarIndex };
})();
if (typeof module !== "undefined") module.exports = DashboardModel;
