// Exercise the real CLI against a disposable roster and a local FACEIT stub.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faceit-roster-"));
const roster = path.join(dir, "players.txt");
const links = path.join(dir, "faceit_links.txt");
const read = () => fs.readFileSync(roster, "utf8");
const cli = (...args) => {
    const result = spawnSync(process.execPath, ["--require", "./fixture.js", "manage-players.js", ...args], {
        cwd: dir,
        env: { ...process.env, FACEIT_API_KEY: "test" },
        encoding: "utf8"
    });
    if (result.error) throw result.error;
    return result;
};

try {
    fs.copyFileSync(path.join(__dirname, "..", "manage-players.js"), path.join(dir, "manage-players.js"));
    fs.writeFileSync(path.join(dir, "fixture.js"), `
        globalThis.fetch = async url => {
            const u = new URL(url);
            const nickname = u.searchParams.get("nickname") || u.pathname.split("/").pop();
            if (nickname === "error") return new Response(null, {status: 429});
            if (nickname === "unknown") return new Response(null, {status: 404});
            return Response.json({player_id: nickname.toLowerCase(), nickname: nickname.toUpperCase()});
        };
    `);
    const original = "# Roster\r\nalpha # Alpha\r\n\r\nerror # Error\r\n";
    fs.writeFileSync(roster, original);
    assert.equal(cli("list", "--sync").status, 1);
    assert.equal(read(), original);
    assert.equal(cli("add", " ALPHA ").status, 0);
    assert.equal(read(), original);
    assert.equal(cli("remove", "error").status, 0);
    assert.equal(cli("add", "Beta").status, 0);
    assert.equal(cli("list", "--sync").status, 0);
    assert.equal(read(), "# Roster\r\nalpha # ALPHA\r\n\r\nbeta # BETA\r\n");

    const before = read();
    const link = "https://www.faceit.com/de/players/";
    fs.writeFileSync(links, link + "a\n" + link + "unknown");
    assert.equal(cli("import-links").status, 1);
    assert.equal(read(), before);
    fs.writeFileSync(links, link + "a\r\n" + link + "A?tab=overview\r\n" + link + "b");
    assert.equal(cli("import-links").status, 0);
    assert.equal(read(), "a # A\nb # B\n");
    console.log("Player CLI tests passed.");
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
