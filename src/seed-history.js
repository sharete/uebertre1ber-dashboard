// One-off reconciliation of missing ratings with a reviewed, read-only snapshot.
// Never import profiles, rosters or matches absent from our own 100-game window.
const fs = require("node:fs");
const path = require("node:path");
const { dataDirectory, mergeHistory, rating, seconds } = require("./pipeline");

function additions(detail, source) {
    const id = detail.profile.id;
    const verified = new Map(), conflicts = new Set();
    for (const point of source || []) {
        const elo = rating(point.elo);
        if (!elo || !point.matchId || point.playerId !== id) continue;
        const prior = verified.get(point.matchId);
        if (prior && Number(prior.elo) !== elo) conflicts.add(point.matchId);
        verified.set(point.matchId, point);
    }
    const result = [];
    for (const game of detail.matches) {
        const point = verified.get(game.matchId);
        if (rating(game.elo) || !point || conflicts.has(game.matchId)) continue;
        if (!seconds(game.date) || seconds(point.date) !== seconds(game.date)) continue;
        const won = String(point.i10) === "1" ? "W" : String(point.i10) === "0" ? "L" : null;
        if (!won || game.result !== won) continue;
        const entry = { matchId:game.matchId, date:seconds(game.date) * 1000, elo:Number(point.elo) };
        const delta = Number(point.elo_delta);
        if (Number.isSafeInteger(delta) && delta && Math.abs(delta) <= 50 && (delta > 0) === (won === "W")) {
            entry.elo_delta = delta;
        }
        result.push(entry);
    }
    return result;
}

function reconcile(source, history, profiles) {
    let count = 0;
    for (const detail of profiles) {
        const id = detail.profile.id;
        const existing = history[id] || [];
        const pending = additions(detail, source[id]).filter(game => !existing.some(point =>
            rating(point.elo) && ((point.matchId || point.match_id) === game.matchId
                || (!point.matchId && !point.match_id && seconds(point.date) === seconds(game.date)))
        ));
        if (!pending.length) continue;
        history[id] = mergeHistory(existing,pending);
        count += pending.length;
    }
    return count;
}

if (require.main === module) {
    const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
    const target = path.join(dataDirectory, "history-cache.json");
    const history = read(target);
    const profiles = read(path.join(dataDirectory, "elo-latest.json")).map(({playerId}) =>
        read(path.join(dataDirectory, "players", playerId + ".json")));
    const count = reconcile(read(process.argv[2]),history,profiles);
    if (count && !process.argv.includes("--dry-run")) {
        fs.writeFileSync(target + ".tmp", JSON.stringify(history,null,2));
        fs.renameSync(target + ".tmp",target);
    }
    console.log("Bestätigte Ergänzungen:",count);
}
module.exports = { additions, reconcile };
