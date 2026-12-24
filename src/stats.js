((normalizeMapName) => {

const FRESH_HOURS = 7 * 24;
const AGING_HOURS = 30 * 24;
const finite = Number.isFinite;
const numeric = value => {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const parsed = Number(value);
    return finite(parsed) ? parsed : null;
};
const stat = value => {
    const n = numeric(value);
    return n !== null && n >= 0 ? n : null;
};
const timestamp = value => {
    const n = numeric(value);
    return n > 0 ? Math.floor(n >= 1e12 ? n / 1000 : n) : null;
};
const ratio = (x, y) => finite(x) && y > 0 ? x / y : null;
const percent = (x, y) => {
    const fraction = ratio(x, y);
    return fraction === null ? null : Math.round(fraction * 100);
};
const sum = values => values.reduce((total, x) => total + x, 0);
const average = values => ratio(sum(values), values.length);
const rounded = (n, precision) => finite(n) ? Number(n.toFixed(precision)) : null;
const deviation = values => {
    if (values.length < 2) return null;
    const mean = average(values);
    return Math.sqrt(average(values.map(value => (value - mean) ** 2)));
};
const matchUrl = id => `https://www.faceit.com/de/cs2/room/${encodeURIComponent(id)}`;
const resultOf = value => {
    if (value === "W" || value === 1 || value === "1") return "W";
    if (value === "L" || value === 0 || value === "0") return "L";
    return null;
};

// A missing result is not a loss. The individual result is available even
// when FACEIT returns only a partial roster or just the cached scoreboard.
function resolveTeam(match, playerId, playerStats) {
    const teams = match.teams || {};
    const winner = match.results?.winner;
    for (const [side, team] of Object.entries(teams)) {
        const members = Array.isArray(team?.players) ? team.players : [];
        if (!members.some(p => p.player_id === playerId)) continue;
        const knownWinner = winner && (Object.hasOwn(teams, winner) || /^faction[12]$/.test(winner));
        const result = knownWinner ? (side === winner ? "W" : "L") : resultOf(playerStats?.Result);
        const mates = new Map(members.filter(p => p.player_id && p.player_id !== playerId)
            .map(p => [p.player_id, p]));
        return { result, mates };
    }
    return { result: resultOf(playerStats?.Result), mates: new Map() };
}

function addTeammates(teammates, mates, result) {
    for (const [playerId, member] of mates) {
        const mate = teammates.get(playerId) || { playerId, wins: 0, losses: 0, count: 0 };
        mate.count++;
        if (result === "W") mate.wins++;
        if (result === "L") mate.losses++;
        mate.nickname ||= member.nickname;
        mate.url ||= member.faceit_url?.replace("{lang}", "de");
        mate.avatar ||= member.avatar;
        teammates.set(playerId, mate);
    }
}

function collectMatch(match, stats, playerId, teammates) {
    const player = stats?.[playerId] || {};
    const { result, mates } = resolveTeam(match, playerId, player);
    addTeammates(teammates, mates, result);
    const kills = stat(player.Kills);
    const deaths = stat(player.Deaths);
    const score = typeof stats?.__score === "string" ? stats.__score : null;
    const scoreParts = score?.match(/^\s*(\d+)\s*[/:\-]\s*(\d+)\s*$/);
    const rounds = stat(player.__rounds) || (scoreParts && +scoreParts[1] + +scoreParts[2]) || null;
    const damage = stat(player.Damage);
    const adr = ratio(damage, rounds) ?? stat(player.ADR);
    const reportedHs = stat(player["Headshots %"]);
    const headshots = stat(player.Headshots);
    const hsPercent = headshots === null
        ? (reportedHs <= 100 ? reportedHs : null)
        : (headshots <= kills ? percent(headshots, kills) : null);
    const entryCount = stat(player["Entry Count"]);
    const entryWins = stat(player["Entry Wins"]) ?? stat(player["First Kills"]);
    const matchId = match.match_id;
    return {
        matchId, matchUrl: matchUrl(matchId), date: timestamp(match.finished_at),
        result, teammateIds: [...mates.keys()],
        map: normalizeMapName(stats?.__mapName),
        score, kills, deaths, assists: stat(player.Assists),
        kd: ratio(kills, deaths)?.toFixed(2) ?? null,
        rounds, damage, adr: rounded(adr, 1),
        kr: rounded(ratio(kills, rounds) ?? stat(player["K/R Ratio"]), 2),
        headshots, hsPercent,
        mvps: stat(player.MVPs),
        entryKills: stat(player["First Kills"]), entryWins, entryCount,
        entrySuccess: entryWins <= entryCount ? percent(entryWins, entryCount) : null,
        clutches: stat(player["Clutch Kills"]),
        doubleKills: stat(player["Double Kills"]), tripleKills: stat(player["Triple Kills"]),
        quadKills: stat(player["Quadro Kills"]), pentaKills: stat(player["Penta Kills"]),
        utilityDamage: stat(player["Utility Damage"]),
        enemiesFlashed: stat(player["Enemies Flashed"]), sniperKills: stat(player["Sniper Kills"])
    };
}

// Apply the same rules to a period and to its individual maps. For each
// quotient both terms must come from the same subset of reported matches.
function summarize(matches) {
    const detailed = matches.filter(m => finite(m.kills) && finite(m.deaths));
    const wins = matches.filter(m => m.result === "W").length;
    const losses = matches.filter(m => m.result === "L").length;
    const kills = sum(detailed.map(m => m.kills));
    const deaths = sum(detailed.map(m => m.deaths));
    const assists = detailed.map(m => m.assists).filter(finite);
    const headshots = detailed.filter(m => finite(m.hsPercent) || (m.headshots === 0 && m.kills === 0));
    const rated = detailed.filter(m => finite(m.adr));
    const ratedRounds = rated.filter(m => m.rounds > 0);
    // ADR is damage per round, so a long overtime game carries more weight.
    const adr = ratedRounds.length
        ? ratio(sum(ratedRounds.map(m => m.damage ?? m.adr * m.rounds)), sum(ratedRounds.map(m => m.rounds)))
        : average(rated.map(m => m.adr));
    const played = detailed.filter(m => m.rounds > 0);
    const kr = ratio(sum(played.map(m => m.kills)), sum(played.map(m => m.rounds)));
    const entries = detailed.filter(m => finite(m.entryWins) && finite(m.entryCount) && m.entryWins <= m.entryCount);
    const entryWins = sum(entries.map(m => m.entryWins));
    const entryCount = sum(entries.map(m => m.entryCount));
    const hs = percent(sum(headshots.map(m => m.headshots ?? m.kills * m.hsPercent / 100)),
        sum(headshots.map(m => m.kills)));
    const multikills = detailed.flatMap(m => [m.doubleKills, m.tripleKills, m.quadKills, m.pentaKills]).filter(finite);
    const clutches = detailed.map(m => m.clutches).filter(finite);
    const utilityDamage = detailed.map(m => m.utilityDamage).filter(finite);
    return {
        kills, deaths, assists: sum(assists), wins, losses,
        matches: detailed.length, resultMatches: wins + losses, totalMatches: matches.length,
        hsMatches: headshots.length, adrMatches: ratedRounds.length || rated.length,
        winratePct: percent(wins, wins + losses),
        kd: ratio(kills, deaths)?.toFixed(2) ?? null,
        adr: adr?.toFixed(1) ?? null,
        kr: kr?.toFixed(2) ?? null,
        hsPercent: hs === null ? null : hs + "%",
        entryWins, entryCount, entrySuccess: percent(entryWins, entryCount),
        clutches: clutches.length ? sum(clutches) : null,
        utilityDamage: utilityDamage.length ? sum(utilityDamage) : null,
        multikills: multikills.length ? sum(multikills) : null,
        avgKills: ratio(kills, detailed.length)?.toFixed(1) ?? null,
        avgDeaths: ratio(deaths, detailed.length)?.toFixed(1) ?? null,
        avgAssists: average(assists)?.toFixed(1) ?? null,
        kdDiff: ratio(kills - deaths, detailed.length)?.toFixed(1) ?? null,
        entryAttemptsPerMatch: rounded(average(entries.map(m => m.entryCount)), 2),
        clutchesPerMatch: rounded(average(clutches), 2),
        utilityPerMatch: rounded(average(utilityDamage), 0)
    };
}

function groupMaps(matches) {
    const maps = new Map();
    for (const match of matches) {
        if (!maps.has(match.map)) maps.set(match.map, []);
        maps.get(match.map).push(match);
    }
    return [...maps].map(([map, games]) => {
        const summary = summarize(games);
        return {
            ...summary, map, matches: games.length, analyzedMatches: summary.matches,
            winrate: summary.winratePct,
            hsPercent: summary.hsPercent === null ? null : Number.parseInt(summary.hsPercent, 10)
        };
    }).sort((a, b) => b.matches - a.matches);
}

function normalizedPoints(history) {
    const points = new Map();
    for (const item of Array.isArray(history) ? history : []) {
        const date = timestamp(item?.date ?? item?.created_at ?? item?.updated_at);
        if (!date) continue;
        // FACEIT's i20 is total damage, never an ELO fallback.
        const elo = stat(item.elo);
        const matchId = item.matchId || item.match_id;
        const rated = Number.isSafeInteger(elo) && elo > 0;
        if (!rated && !matchId) continue;
        const point = { date, elo: rated ? elo : null };
        if (matchId) {
            point.matchId = String(matchId);
            point.matchUrl = matchUrl(matchId);
        }
        const rawMap = item.map || item.i1;
        if (rawMap) point.map = normalizeMapName(rawMap);
        if (item.score || item.i18) point.score = item.score || item.i18;
        const result = resultOf(item.result ?? item.i10);
        if (result) point.result = result;
        const delta = numeric(item.elo_delta ?? item.eloDiff);
        if (rated && delta !== null) {
            point.eloDiff = delta;
            point.eloDiffSource = item.eloDiffSource === "derived" ? "derived" : "faceit";
        }
        const key = matchId ? "match:" + matchId : "time:" + date;
        const existing = points.get(key);
        if (existing?.elo && (!rated || (existing.eloDiff != null && delta == null))) continue;
        points.set(key, point);
    }
    return [...points.values()].sort((a, b) => a.date - b.date).slice(-300);
}

// Reject cached placeholder zeroes, aggregate changes and changes at odds with
// a known result. Only adjacent, independently mapped scores may supply a delta.
function validDiff(diff, result) {
    return Number.isSafeInteger(diff) && Math.abs(diff) <= 50 && diff !== 0
        && (!result || (result === "W" ? diff > 0 : diff < 0));
}

function resolveHistory(matches, rawHistory) {
    const points = normalizedPoints(rawHistory);
    const byId = new Map(points.filter(p => p.matchId).map(p => [p.matchId, p]));
    const anonymous = points.filter(p => !p.matchId);
    // Local fallback snapshots use the exact game completion time. Never use
    // someone else's match ID or assign the same snapshot to two matches.
    const anonymousAt = new Map(anonymous.map(p => [p.date, p]));
    const seenDates = new Set();
    const duplicates = new Set();
    for (const match of matches) {
        if (seenDates.has(match.date)) duplicates.add(match.date);
        seenDates.add(match.date);
    }
    const mapping = new Map();
    for (const match of matches) {
        let point = byId.get(match.matchId);
        if (!point?.elo) {
            const local = anonymousAt.get(match.date);
            if (local && !duplicates.has(match.date)) point = local;
        }
        if (point) mapping.set(match, point);
    }
    const selected = matches.length
        ? [...matches].reverse().map(match => {
            const source = mapping.get(match);
            return {
                date: match.date ?? source?.date, elo: source?.elo ?? null,
                matchId: match.matchId, matchUrl: match.matchUrl,
                map: match.map === "Unknown" ? source?.map : match.map,
                score: match.score || source?.score, result: match.result ?? source?.result,
                eloDiff: source?.eloDiff, eloDiffSource: source?.eloDiffSource
            };
        })
        : points;
    for (const [i, point] of selected.entries()) {
        const previous = selected[i - 1];
        const match = matches[matches.length - 1 - i];
        if (!validDiff(point.eloDiff, point.result)) {
            delete point.eloDiff;
            delete point.eloDiffSource;
            if (point.elo && previous?.elo && previous.date && point.date > previous.date
                && !points.some(p => p.date > previous.date && p.date < point.date
                    && p.matchId !== point.matchId && p.matchId !== previous.matchId)) {
                const delta = point.elo - previous.elo;
                if (validDiff(delta, point.result)) {
                    point.eloDiff = delta;
                    point.eloDiffSource = "derived";
                }
            }
        }
        if (match && point.elo) {
            match.elo = point.elo;
            if (point.eloDiff != null) {
                match.eloDiff = point.eloDiff;
                match.eloDiffSource = point.eloDiffSource;
            }
        }
    }
    return selected;
}

function gains(history, size) {
    // N matches mean N deltas. An unknown delta invalidates any window
    // containing that game, without moving the next older game into its place.
    return history.slice(size - 1).map((_, i) => {
        const window = history.slice(i, i + size).map(p => p.eloDiff);
        return window.every(finite) ? sum(window) : null;
    });
}

// This local indicator describes variability, not win probability. A score
// requires measured K/D and ADR. Missing ELO deltas are not synthetic zeroes.
function profile(matches, history, recent) {
    const kds = matches.map(m => numeric(m.kd)).filter(finite);
    const adrs = matches.map(m => m.adr).filter(finite);
    const deltas = history.map(p => p.eloDiff).filter(finite);
    const variation = values => ratio(deviation(values), average(values));
    const kdVariation = variation(kds);
    const adrVariation = variation(adrs);
    const eloNoise = deviation(deltas);
    const consistency = finite(kdVariation) && finite(adrVariation)
        ? Math.round(Math.max(0, 100 - kdVariation * 42 - adrVariation * 28 - Math.min(30, eloNoise ?? 0) * 0.65))
        : null;
    const { entryAttemptsPerMatch, clutchesPerMatch, utilityPerMatch } = recent;
    const hs = Number.parseFloat(recent.hsPercent);
    const kd = numeric(recent.kd);
    const adr = numeric(recent.adr);
    let role = { key: "allrounder", label: "Allrounder", description: "Kein eindeutiger Schwerpunkt" };
    // These are dashboard heuristics, expressed per recorded match.
    if (!recent.matches) {
        role = { key: "unknown", label: "—", description: "Keine Spielerstatistiken verfügbar" };
    } else if (entryAttemptsPerMatch >= 3.5 && recent.entrySuccess >= 50) {
        role = { key: "opener", label: "Opener", description: "Mindestens 3,5 Entry-Duelle pro Match und 50 % Erfolg" };
    } else if (clutchesPerMatch >= 2) {
        role = { key: "closer", label: "Closer", description: "Mindestens zwei Clutch-Kills pro Match" };
    } else if (utilityPerMatch >= 80) {
        role = { key: "support", label: "Support", description: "Mindestens 80 Utility-Schaden pro Match" };
    } else if (hs >= 55 && kd >= 1.05) {
        role = { key: "sharpshooter", label: "Sharpshooter", description: "Mindestens 55 % Headshots bei K/D ab 1,05" };
    } else if (adr >= 82 && kd >= 1.08) {
        role = { key: "fragger", label: "Fragger", description: "Mindestens 82 ADR bei K/D ab 1,08" };
    }
    return {
        consistency, eloTrend: gains(history.slice(-10), 10)[0] ?? null,
        eloVolatility: rounded(eloNoise, 1),
        role, entryAttemptsPerMatch, clutchesPerMatch, utilityPerMatch
    };
}

function summarizeStreaks(matches) {
    let winRun = 0, longestWinStreak = 0;
    const latest = matches[0]?.result;
    let count = 0;
    for (const [i, match] of matches.entries()) {
        if (latest && i === count && match.result === latest) count++;
        winRun = match.result === "W" ? winRun + 1 : 0;
        longestWinStreak = Math.max(longestWinStreak, winRun);
    }
    const type = latest === "W" ? "win" : latest === "L" ? "loss" : "none";
    return { streak: { type, count }, longestWinStreak };
}

function makeInsights(streak, bests, eloTrend, currentElo, length) {
    const insights = [];
    if (streak.type === "loss" && streak.count >= 3) insights.push({ type: "warning", icon: "↘", title: "Negativserie", text: `${streak.count} Niederlagen in Folge` });
    if (streak.type === "win" && streak.count >= 3) insights.push({ type: "positive", icon: "↗", title: "Heißer Lauf", text: `${streak.count} Siege in Folge` });
    if (currentElo && currentElo === bests.peakElo) insights.push({ type: "peak", icon: "◆", title: "Höchste gemessene ELO", text: `${currentElo} ELO im Zeitraum` });
    if (eloTrend >= 80) insights.push({ type: "positive", icon: "↑", title: "Starker Trend", text: `+${eloTrend} ELO in 10 Matches` });
    if (eloTrend <= -80) insights.push({ type: "warning", icon: "↓", title: "Formtief", text: `${eloTrend} ELO in 10 Matches` });
    const map = bests.bestMap;
    if (map) insights.push({ type: "map", icon: "⌖", title: `Beste Map · letzte ${length} Matches`, text: `${map.map} · ${map.winrate}% Winrate` });
    return insights;
}

class StatsCalculator {
    getDataFreshness(latestTimestamp, nowSeconds = Date.now() / 1000) {
        const latest = timestamp(latestTimestamp);
        if (!latest) return { status: "stale", label: "Keine Matchdaten", ageHours: Infinity };
        const ageHours = Math.max(0, (nowSeconds - latest) / 3600);
        if (ageHours <= FRESH_HOURS) return { status: "fresh", label: "Match innerhalb 1 Woche", ageHours };
        if (ageHours <= AGING_HOURS) return { status: "aging", label: "Match älter als 1 Woche", ageHours };
        return { status: "stale", label: "Match älter als 1 Monat", ageHours };
    }

    /**
     * Output matchHistory is newest first, eloHistory oldest first.
     * Retain incomplete games in both series. A preceding game supplied in
     * history is only used to recover the first selected game's missing delta.
     */
    calculatePlayerStats(playerId, history, matchStatsMap, externalEloHistory, requestedMatches = history?.length || 0, nowSeconds = Date.now() / 1000) {
        const unique = new Map();
        for (const game of Array.isArray(history) ? history : []) {
            if (playerId && game?.match_id && !unique.has(game.match_id)) unique.set(game.match_id, game);
        }
        const requested = Number(requestedMatches);
        const limit = Number.isSafeInteger(requested) && requested > 0 ? requested : unique.size;
        const games = [...unique.values()]
            .sort((a, b) => timestamp(b.finished_at) - timestamp(a.finished_at))
            .slice(0, limit + 1);
        const mates = new Map();
        const matches = games.map((game, i) => collectMatch(
            game, matchStatsMap?.[game.match_id], playerId, i < limit ? mates : new Map()
        ));
        const historyWithBaseline = resolveHistory(matches, externalEloHistory);
        const eloHistory = limit ? historyWithBaseline.slice(-limit) : historyWithBaseline;
        const matchHistory = matches.slice(0, limit);
        const recent = summarize(matchHistory);
        const last5 = matchHistory.slice(0, 5).map(match => match.result);
        const { streak, longestWinStreak } = summarizeStreaks(matchHistory);
        const mapPerformance = groupMaps(matchHistory);
        const bestMap = mapPerformance
            .filter(m => m.map !== "Unknown" && m.resultMatches >= 2 && m.analyzedMatches >= 2)
            .sort((a, b) => b.wins / b.resultMatches - a.wins / a.resultMatches
                || Number(b.kd) - Number(a.kd) || b.matches - a.matches)[0] ?? null;
        const validPoints = eloHistory.filter(p => p.elo !== null);
        const peak = validPoints.reduce((best, point) => !best || best.elo <= point.elo ? point : best, null);
        const windows = gains(eloHistory, 30).filter(finite);
        const personalBests = {
            peakElo: peak?.elo ?? null,
            peakEloDate: peak?.date ?? null,
            longestWinStreak, bestMap,
            bestThirtyGain: windows.length ? Math.max(...windows) : null
        };
        const latestTimestamp = matchHistory[0]?.date ?? eloHistory.at(-1)?.date ?? 0;
        const freshness = this.getDataFreshness(latestTimestamp, nowSeconds);
        const dataQuality = {
            status: freshness.status, label: freshness.label,
            matchCoverage: percent(recent.matches, matchHistory.length) ?? 0,
            resultCoverage: percent(recent.resultMatches, matchHistory.length) ?? 0,
            eloSamples: validPoints.length,
            requestedMatches: limit, historyMatches: matchHistory.length, analyzedMatches: recent.matches,
            latestTimestamp, ageHours: rounded(freshness.ageHours, 0)
        };
        const performanceProfile = profile(matchHistory, eloHistory, recent);
        const insights = makeInsights(streak, personalBests, performanceProfile.eloTrend, eloHistory.at(-1)?.elo, matchHistory.length);
        const teammates = [...mates.values()].map(mate => {
            const winratePct = percent(mate.wins, mate.wins + mate.losses);
            return {
                ...mate, nickname: mate.nickname || "—", url: mate.url || "#",
                winratePct, winrate: winratePct === null ? "—" : winratePct + "%"
            };
        });
        return {
            recent, teammates, eloHistory, matchHistory, streak, last5, mapPerformance,
            personalBests, dataQuality, performanceProfile, insights
        };
    }
}

// The original static export contains basic match statistics but no
// reliable per-match delta and no roster. Never treat its old ELO as input.
function readArchive(detail, summary, history) {
    if (detail.version !== 1) return detail;
    const matches = detail.matches.map(raw => {
        const { elo, eloDiff, eloDiffSource, ...m } = raw;
        m.adr = rounded(ratio(m.damage, m.rounds) ?? numeric(m.adr),1);
        m.hsPercent = numeric(m.hsPercent);
        m.headshots = m.hsPercent == null ? null : Math.round(m.kills * m.hsPercent / 100);
        m.entrySuccess = percent(m.entryWins,m.entryCount);
        return m;
    });
    resolveHistory(matches,history);
    const periods = {};
    for (const [n, totals] of Object.entries(summary.periods)) {
        const slice = matches.slice(0,Number(n));
        periods[n]={...detail.periods[n], ...totals.analysis, last5:totals.last5,
            mapPerformance:groupMaps(slice)};
    }
    return { ...detail, matches, periods };
}
if (typeof module !== "undefined") {
    module.exports = new StatsCalculator();
    module.exports.readArchive = readArchive;
} else window.readArchive = readArchive;
})(typeof module !== "undefined" ? require("./map_utils").normalizeMapName : window.normalizeMapName);
