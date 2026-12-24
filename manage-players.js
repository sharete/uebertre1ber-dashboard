#!/usr/bin/env node
// manage-players.js — Add, remove, or list FACEIT players by nickname
// Usage:
//   FACEIT_API_KEY=xxx node manage-players.js add <nickname>
//   FACEIT_API_KEY=xxx node manage-players.js remove <nickname>
//   node manage-players.js list

const fs = require("fs");
const path = require("path");

const PLAYERS_FILE = path.join(__dirname, "players.txt");
const API_BASE = "https://open.faceit.com/data/v4";
const API_KEY = (process.env.FACEIT_API_KEY || "").trim();

// ─── Helpers ───────────────────────────────────────────────

function getHeaders() {
    return {
        Authorization: `Bearer ${API_KEY}`,
        "User-Agent": "FaceitDashboard/1.0",
        Accept: "application/json",
    };
}

async function requestPlayer(query) {
    const res = await fetch(`${API_BASE}/players${query}`, {
        headers: getHeaders(),
        signal: AbortSignal.timeout(15000)
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`FACEIT-Anfrage fehlgeschlagen (HTTP ${res.status}).`);
    const data = await res.json();
    if (!data.player_id || !data.nickname || /[\s#]/.test(data.player_id + data.nickname)) {
        throw new Error("Unvollständige Spielerdaten von FACEIT.");
    }
    return data;
}

function fetchPlayer(nickname) {
    return requestPlayer(`?nickname=${encodeURIComponent(nickname)}`);
}

function readPlayers() {
    if (!fs.existsSync(PLAYERS_FILE)) return [];
    return fs
        .readFileSync(PLAYERS_FILE, "utf-8")
        .split("\n")
        .map((line) => line.trim())
        .map((line, index) => {
            const [id, ...rest] = line.split("#");
            return {
                id: id.trim(),
                comment: rest.join("#").trim(),
                index,
            };
        })
        .filter(player => player.id);
}

function writePlayers(players, replace = false) {
    const format = p => `${p.id} # ${p.comment}`;
    const original = !replace && fs.existsSync(PLAYERS_FILE) ? fs.readFileSync(PLAYERS_FILE, "utf8") : "";
    const newline = original.includes("\r\n") ? "\r\n" : "\n";
    const lines = original ? original.replace(/\r?\n$/, "").split(/\r?\n/) : [];
    const retained = new Map(players.map(p => [p.index, p]));
    const output = lines.flatMap((line, i) => {
        if (!line.trim() || line.trim().startsWith("#")) return [line];
        const player = retained.get(i);
        return player ? [player.updated ? format(player) : line] : [];
    });
    output.push(...players.filter(p => p.index == null).map(format));
    const temp = `${PLAYERS_FILE}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(temp, output.length ? output.join(newline) + newline : "", "utf8");
        fs.renameSync(temp, PLAYERS_FILE);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}

// ─── Commands ──────────────────────────────────────────────

async function addPlayer(nickname) {
    if (!API_KEY) {
        console.error("❌ FACEIT_API_KEY ist nicht gesetzt!");
        console.error("   Nutzung: FACEIT_API_KEY=xxx node manage-players.js add <nickname>");
        process.exit(1);
    }

    console.log(`🔍 Suche Spieler "${nickname}" auf FACEIT...`);

    const player = await fetchPlayer(nickname);
    if (!player || !player.player_id) {
        console.error(`❌ Spieler "${nickname}" wurde auf FACEIT nicht gefunden.`);
        process.exit(1);
    }

    const { player_id, nickname: realNick, games, country } = player;
    const cs2 = games?.cs2;

    console.log(`✅ Gefunden: ${realNick}`);
    console.log(`   🆔 ID:      ${player_id}`);
    console.log(`   🌍 Land:    ${country?.toUpperCase() || "?"}`);
    if (cs2) {
        console.log(`   🎮 CS2:     Level ${cs2.skill_level} — ${cs2.faceit_elo} ELO`);
    } else {
        console.log(`   ⚠️  Kein CS2-Profil gefunden (wird trotzdem hinzugefügt)`);
    }

    // Check for duplicates
    const existing = readPlayers();
    const dup = existing.find((p) => p.id.toLowerCase() === player_id.toLowerCase());
    if (dup) {
        console.log(`\n⚠️  "${realNick}" ist bereits im Dashboard! (${dup.comment})`);
        process.exit(0);
    }

    // Add player
    existing.push({ id: player_id, comment: realNick });
    writePlayers(existing);

    console.log(`\n🎉 "${realNick}" wurde zum Dashboard hinzugefügt!`);
    console.log(`   📄 ${PLAYERS_FILE}`);
    console.log(`   → Insgesamt ${existing.length} Spieler im Dashboard`);
}

async function removePlayer(nickname) {
    const existing = readPlayers();
    const lower = nickname.toLowerCase();

    // 1. Try local match by comment or UUID
    let idx = existing.findIndex(p => p.id.toLowerCase() === lower);
    if (idx === -1) {
        const candidates = existing.filter(p => p.comment.toLowerCase() === lower);
        if (candidates.length > 1) throw new Error("Mehrdeutiger Spielername. Bitte die UUID verwenden.");
        idx = existing.indexOf(candidates[0]);
    }

    // 2. If not found locally, try resolving via API (handles renamed players)
    if (idx === -1 && API_KEY) {
        console.log(`🔍 Lokal nicht gefunden, suche "${nickname}" auf FACEIT...`);
        const player = await fetchPlayer(nickname);
        if (player && player.player_id) {
            idx = existing.findIndex(p => p.id.toLowerCase() === player.player_id.toLowerCase());
            if (idx !== -1) {
                console.log(`✅ Gefunden! Spieler hat sich umbenannt: ${existing[idx].comment} → ${player.nickname}`);
            }
        }
    }

    if (idx === -1) {
        console.error(`❌ Spieler "${nickname}" nicht im Dashboard gefunden.`);
        console.log("\n📋 Aktuelle Spieler:");
        existing.forEach((p) => console.log(`   • ${p.comment} (${p.id})`));
        process.exit(1);
    }

    const removed = existing.splice(idx, 1)[0];
    writePlayers(existing);

    console.log(`🗑️  "${removed.comment}" wurde aus dem Dashboard entfernt.`);
    console.log(`   🆔 ${removed.id}`);
    console.log(`   → Verbleibend: ${existing.length} Spieler`);
}

async function listPlayers(sync = false) {
    const players = readPlayers();

    if (players.length === 0) {
        console.log("📋 Keine Spieler im Dashboard.");
        return;
    }

    // Sync nicknames via API if requested
    if (sync) {
        if (!API_KEY) {
            console.error("❌ FACEIT_API_KEY wird für --sync benötigt!");
            process.exit(1);
        }
        console.log(`🔄 Synchronisiere Nicknames für ${players.length} Spieler...\n`);
        let updated = 0;
        for (const p of players) {
            const data = await requestPlayer(`/${encodeURIComponent(p.id)}`);
            if (!data || data.player_id.toLowerCase() !== p.id.toLowerCase()) {
                throw new Error(`Spieler ${p.id} konnte nicht abgeglichen werden. Liste unverändert.`);
            }
            if (data.nickname !== p.comment) {
                console.log(`   🔄 ${p.comment} → ${data.nickname}`);
                p.comment = data.nickname;
                p.updated = true;
                updated++;
            }
        }
        if (updated > 0) {
            writePlayers(players);
            console.log(`\n✅ ${updated} Nickname(s) aktualisiert!\n`);
        } else {
            console.log(`   ✅ Alle Nicknames sind aktuell!\n`);
        }
    }

    console.log(`📋 Dashboard Spieler (${players.length}):\n`);
    console.log("   #  Nickname            UUID");
    console.log("   ─  ──────────────────  ────────────────────────────────────");
    players.forEach((p, i) => {
        const num = String(i + 1).padStart(2, " ");
        const nick = (p.comment || "???").padEnd(18, " ");
        console.log(`   ${num}  ${nick}  ${p.id}`);
    });
    console.log("");
}

// Resolve the entire list before replacing players.txt, including the last
// link when the input file has no trailing newline.
async function importLinks() {
    if (!API_KEY) throw new Error("FACEIT_API_KEY wird zum Import benötigt.");
    const links = fs.readFileSync(path.join(__dirname, "faceit_links.txt"), "utf8")
        .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#"));
    if (!links.length) throw new Error("Keine FACEIT-Links gefunden. Liste unverändert.");
    const roster = new Map();
    for (const link of links) {
        const url = new URL(link);
        const match = url.pathname.match(/\/players\/([^/]+)/);
        if (!match || !/^(?:www\.)?faceit\.com$/i.test(url.hostname)) {
            throw new Error(`Ungültiger FACEIT-Link: ${link}`);
        }
        const name = decodeURIComponent(match[1]);
        const player = await fetchPlayer(name);
        if (!player) throw new Error(`Spieler "${name}" nicht gefunden. Liste unverändert.`);
        roster.set(player.player_id.toLowerCase(), { id: player.player_id, comment: player.nickname });
    }
    writePlayers([...roster.values()], true);
    console.log(`✅ ${roster.size} Spieler importiert.`);
}

// ─── Main ──────────────────────────────────────────────────

async function main() {
    const [, , action, ...args] = process.argv;
    const nickname = args.join(" ").trim();
    if (/[\r\n]/.test(nickname)) throw new Error("Ungültiger Spielername.");

    switch (action) {
        case "import-links":
            await importLinks();
            break;
        case "add":
            if (!nickname) {
                console.error("❌ Nutzung: node manage-players.js add <nickname>");
                process.exit(1);
            }
            await addPlayer(nickname);
            break;

        case "remove":
        case "rm":
        case "delete":
            if (!nickname) {
                console.error("❌ Nutzung: node manage-players.js remove <nickname>");
                process.exit(1);
            }
            await removePlayer(nickname);
            break;

        case "list":
        case "ls":
            await listPlayers(process.argv.includes("--sync"));
            break;

        default:
            if (action) process.exitCode = 1;
            console.log(`
🎮 FACEIT Dashboard — Spielerverwaltung

Befehle:
  node manage-players.js add <nickname>      Spieler hinzufügen
  node manage-players.js remove <nickname>   Spieler entfernen
  node manage-players.js list                Alle Spieler anzeigen
  node manage-players.js list --sync         Nicknames mit FACEIT abgleichen
  node manage-players.js import-links        Liste aus faceit_links.txt ersetzen

Umgebungsvariablen:
  FACEIT_API_KEY    Benötigt für add, import-links und list --sync

Beispiel:
  FACEIT_API_KEY=xxx node manage-players.js add noxq
      `);
            break;
    }
}

main().catch((err) => {
    console.error("❌ Fehler:", err.message);
    process.exit(1);
});
