const MAX_AGE_SECONDS = 24 * 3600;

/** Process each player's matches oldest-first. The cursor advances only after
 * delivery. A first installation or a dormant workflow seeds without a flood. */
async function notifyUpdates(players, previous, now, sender) {
    // Keep a separate cursor for each configured destination. Otherwise a
    // partial outage either loses messages or replays successful deliveries.
    // Only list positions are persisted, never tokens or webhook URLs.
    const destinations = sender.destinations?.() || [sender];
    const states = await Promise.all(destinations.map((destination, i) => {
        const prior = i === 0 ? previous : previous?.additional?.[i - 1];
        return deliverUpdates(players, prior, now, destination);
    }));
    const [main, ...additional] = states;
    return additional.length ? { ...main, additional } : main;
}

async function deliverUpdates(players, previous, now, sender) {
    const lastRun = Number(previous?.lastRunTs);
    const reset = !lastRun || lastRun > now || now - lastRun >= MAX_AGE_SECONDS;
    const names = new Map(players.map(p => [p.playerId, p.nickname]));
    const state = { lastRunTs: now, players: {} };
    for (const player of players) {
        const id = player.playerId;
        const history = player.periodStats?.[100]?.matchHistory ?? player.stats?.matchHistory ?? [];
        const cursor = previous?.players?.[id];
        const latest = history[0]?.matchId;
        if (!latest || reset || !sender.enabled || !Object.hasOwn(previous?.players ?? {}, id)) {
            // A registered player without a match must still get their first
            // notification once a subsequent poll reports their first game.
            state.players[id] = latest || cursor || null;
            continue;
        }
        state.players[id] = cursor;
        const index = history.findIndex(m => m.matchId === cursor);
        const retry = previous?.pending?.[id];
        const retryIndex = retry ? history.findIndex(m => m.matchId === retry) : -1;
        const queue = index >= 0 ? history.slice(0, index)
            : retryIndex >= 0 ? history.slice(0, retryIndex + 1)
            : history.filter(m => m.date > lastRun);
        for (const match of queue.reverse()) {
            if (match.date < now - MAX_AGE_SECONDS) {
                state.players[id] = match.matchId;
                continue;
            }
            if (!match.matchId || !match.date) continue;
            const teammates = (match.teammateIds || []).filter(pid => pid !== id && names.has(pid)).map(pid => names.get(pid));
            const sent = ["W", "L"].includes(match.result) && await sender.sendMatchNotification(
                { ...player, elo: match.elo ?? (match.matchId === latest ? player.elo : null) },
                { ...match, teammates }
            );
            if (!sent) {
                (state.pending ??= {})[id] = match.matchId;
                break;
            }
            state.players[id] = match.matchId;
        }
    }
    return state;
}

class DiscordNotifier {
    constructor() {
        this.webhookUrl = (process.env.DISCORD_WEBHOOK_URL || "").trim();
        this.token = (process.env.DISCORD_TOKEN || "").trim();
        this.channelId = (process.env.DISCORD_CHANNEL_ID || "").trim();
    }

    get enabled() {
        return Boolean(this.webhookUrl || (this.token && this.channelId));
    }

    destinations() {
        const urls = [...new Set(this.webhookUrl.split(",").map(url => url.trim()).filter(Boolean))];
        return urls.length > 1 ? urls.map(url => Object.assign(new DiscordNotifier(), { webhookUrl: url })) : [this];
    }

    /**
     * Sends a notification to Discord.
     * @param {object} player - Player profile data
     * @param {object} match - Match details/stats
     * @returns {Promise<boolean>}
     */
    async sendMatchNotification(player, match) {
        if (!this.enabled) {
            console.warn("⚠️ Discord Notifier: No credentials found (WebHook or Token/ChannelID). Skipping notification.");
            return false;
        }

        const embed = this._formatMatchEmbed(player, match);

        if (this.webhookUrl) {
            return this._sendViaWebhook(embed);
        } else {
            return this._sendViaBot(embed);
        }
    }

    /**
     * Formats the match result into a Discord embed.
     * @private
     */
    _formatMatchEmbed(player, match) {
        const isWin = match.result === "W";
        const color = isWin ? 0x00FF00 : 0xFF0000; // Green for win, Red for loss
        
        // Match Link
        const matchUrl = `https://www.faceit.com/en/cs2/room/${match.matchId}`;
        
        // Elo Diff
        const eloDiff = Number.isFinite(match.eloDiff) ? (match.eloDiff >= 0 ? ` (+${match.eloDiff})` : ` (${match.eloDiff})`) : "";
        
        let formattedScore = match.score || "—";
        if (formattedScore !== "—") {
            const [s1, s2] = formattedScore.split(/\s*[/:-]\s*/).map(Number);
            if (!isNaN(s1) && !isNaN(s2)) {
                formattedScore = isWin 
                    ? `${Math.max(s1, s2)} / ${Math.min(s1, s2)}` 
                    : `${Math.min(s1, s2)} / ${Math.max(s1, s2)}`;
            }
        }

        let title = isWin ? "🏆 Sieg für " + player.nickname : "💀 Niederlage für " + player.nickname;
        if (formattedScore !== "—") title += ` (${formattedScore})`;

        const fields = [
            { name: "Map", value: match.map || "Unknown", inline: true },
            { name: "Score", value: formattedScore, inline: true },
            { name: "Elo", value: `${player.elo ?? "—"}${eloDiff}`, inline: true },
            { name: "K/D", value: String(match.kd ?? "—"), inline: true },
            { name: "K / D / A", value: [match.kills, match.deaths, match.assists].map(n => n ?? "—").join(" / "), inline: true },
            { name: "ADR", value: Number.isFinite(match.adr) ? match.adr.toFixed(1) : "—", inline: true },
            { name: "HS %", value: match.hsPercent != null ? String(match.hsPercent).replace(/%$/, "") + "%" : "—", inline: true },
            { name: "MVPs", value: match.mvps?.toString() || "—", inline: true },
            { name: "Match Link", value: `[Room](${matchUrl})`, inline: true }
        ];

        if (match.teammates && match.teammates.length > 0) {
            fields.push({ name: "Dashboard Teammates", value: match.teammates.join(", "), inline: false });
        }

        const timestamp = match.date ? match.date * 1000 : Date.now();
        const footerDate = new Date(timestamp).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });

        return {
            title: title,
            url: player.faceitUrl,
            color: color,
            thumbnail: { url: player.avatar || "https://corporate.faceit.com/wp-content/uploads/icon-faceit-300x300.png" },
            fields: fields,
            footer: { text: "Match-Zeitpunkt • " + footerDate }
        };
    }

    /** @private */
    async _sendViaWebhook(embed) {
        const urls = [...new Set(this.webhookUrl.split(",").map(u => u.trim()).filter(Boolean))];
        
        if (urls.length === 0) return false;

        const results = await Promise.all(urls.map(async (url) => {
            try {
                const res = await fetch(url.trim(), {
                    method: "POST",
                    signal: AbortSignal.timeout(10_000),
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ embeds: [embed] })
                });
                return res.ok;
            } catch (e) {
                console.error("Discord Webhook Error:", e.name);
                return false;
            }
        }));

        return results.every(Boolean);
    }

    /** @private */
    async _sendViaBot(embed) {
        try {
            const res = await fetch(`https://discord.com/api/v10/channels/${this.channelId}/messages`, {
                method: "POST",
                signal: AbortSignal.timeout(10_000),
                headers: {
                    "Authorization": `Bot ${this.token}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ embeds: [embed] })
            });
            return res.ok;
        } catch (e) {
            console.error("❌ Discord Bot Error:", e.message);
            return false;
        }
    }
}

module.exports = new DiscordNotifier();
module.exports.notifyUpdates = notifyUpdates;
