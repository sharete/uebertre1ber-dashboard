(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const data = JSON.parse($("payload").textContent);
  const { num, sorted, rowsFor, together, summary, relativeTime, matchSeries, radarMaps, radarIndex } = DashboardModel;
  const state = {
    range: "weekly",
    period: 30,
    order: "desc",
    sort: "elo",
    query: "",
    page: "ranking",
    selected: new Map(),
  };
  const palettes = ["#ff773e", "#55dec6", "#a395ff", "#f6c552", "#ef7bac"];
  const ranges = { daily: "Heute", weekly: "Woche", monthly: "Monat", yearly: "Jahr" };
  const labels = {
    nickname: "Spieler",
    elo: "ELO",
    diff: "Trend",
    level: "Level",
    winrate: "Winrate",
    kd: "K/D",
    adr: "ADR",
    form: "Form",
    lastMatchTs: "Letztes Match",
    consistency: "Konstanz",
  };
  const pages = { ranking: "Team-Ranking", vergleich: "Spielervergleich", bestwerte: "Bestwerte" };
  const tabs = {
    overview: "Übersicht",
    matches: "Matches",
    maps: "Maps",
    mates: "Mitspieler",
    highlights: "Highlights",
  };
  const icons = {
    ranking: "M4 20V10h5v10M9 20V4h6v16M15 20v-7h5v7M2 20h20",
    compare: "M4 6h16m-4-4 4 4-4 4M20 18H4m4-4-4 4 4 4",
    cup: "M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 2v6m-5 1h10",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
    layers: "m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5",
    sort: "M7 4v16m-4-4 4 4 4-4M17 20V4m-4 4 4-4 4 4",
    down: "m6 9 6 6 6-6",
    right: "m9 6 6 6-6 6",
    close: "M6 6l12 12M6 18 18 6",
    plus: "M12 5v14M5 12h14",
    check: "m5 12 4 4L19 6",
    link: "M7 17 18 6M7 6h11v11",
    up: "M12 20V4m-7 7 7-7 7 7",
    trend: "m3 17 7-7 4 4 7-8M14 6h7v7",
    team: "M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20v-1a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v1M17 5a4 4 0 0 1 0 7m1 3q4 1 4 5",
    info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-4v.3",
    aim: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v6m0 10v6M1 12h6m10 0h6",
    bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
    shield: "M12 2 3 6v5q1 8 9 11 8-3 9-11V6Z",
    star: "m12 2 3 7 7 .5-5.5 5 1.8 7L12 18l-6.3 3.5 1.8-7-5.5-5 7-.5Z",
  };
  const icon = (key) =>
    `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`;
  document.querySelectorAll("[data-icon]").forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
  const esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  const safe = (v) => {
    try {
      const u = new URL(v);
      return /^https?:$/.test(u.protocol) ? esc(u.href) : "";
    } catch {
      return "";
    }
  };
  const fmt = (v, places = 0, unit = "") =>
    num(v) === null
      ? "–"
      : (+v).toLocaleString("de-DE", { minimumFractionDigits: places, maximumFractionDigits: places }) + unit;
  const pct = (v) => fmt(v, 0, "%");
  const signed = (n) => (num(n) === null ? "–" : n > 0 ? "+" + fmt(n) : n < 0 ? "−" + fmt(-n) : "±0");
  const tone = (n) => (n > 0 ? "gain" : n < 0 ? "loss" : "mute");
  const date = (ts, full = false) =>
    !ts
      ? "–"
      : new Date(1000 * ts).toLocaleString("de-DE", {
          timeZone: "Europe/Berlin",
          day: "2-digit",
          month: "2-digit",
          year: "2-digit",
          ...(full && { hour: "2-digit", minute: "2-digit" }),
        });
  const timestamp = Date.parse(data.updatedAt) / 1000;
  $("stamp").textContent = "Stand " + date(timestamp, true);
  $("stamp").title = "Ortszeit Berlin";
  function lastMatchTime(timestamp) {
    const seconds = num(timestamp);
    if (!seconds || seconds < 0) return relativeTime(null);
    const iso = new Date(seconds * 1000).toISOString();
    return `<time datetime="${iso}" data-last-match="${seconds}" title="${date(seconds, true)} Uhr (Berlin)">${relativeTime(seconds)}</time>`;
  }
  function refreshMatchTimes() {
    if (document.hidden || state.page !== "ranking") return;
    const now = Date.now() / 1000;
    $("rows").querySelectorAll("time[data-last-match]").forEach((time) => {
      const label = relativeTime(time.dataset.lastMatch, now);
      if (time.textContent !== label) time.textContent = label;
    });
  }
  setInterval(refreshMatchTimes, 60_000);
  document.addEventListener("visibilitychange", refreshMatchTimes);
  const avatar = (p) => {
    const hue = Array.from(p.nickname || "?").reduce((n, c) => n + c.charCodeAt(0) * 29, 0) % 360;
    return `<span class="avatar" style="--h:${hue}" aria-hidden="true">${esc((p.nickname || "?").replace(/[-_]/g, "").slice(0, 2).toUpperCase())}${safe(p.avatar) ? `<img src="${safe(p.avatar)}" alt="" loading="lazy">` : ""}</span>`;
  };
  const flag = (p) =>
    /^[a-z]{2}$/i.test(p.country || "")
      ? `<img class="flag" alt="${esc(p.country.toUpperCase())}" src="https://flagcdn.com/w40/${p.country.toLowerCase()}.png" loading="lazy">`
      : "";
  document.addEventListener(
    "error",
    (e) => {
      if (e.target instanceof HTMLImageElement) e.target.remove();
    },
    true,
  );
  const delta = (n) => `<span class="delta ${tone(n)}">${signed(n)}</span>`;
  const form = (list) =>
    `<span class="form">${(list || []).map((r) => `<i class="${r === "W" ? "win" : r === "L" ? "lost" : ""}">${["W", "L"].includes(r) ? r : "–"}</i>`).join("") || "–"}</span>`;
  const level = (p) =>
    p.level >= 1 && p.level <= 10
      ? `<span class="level l${p.level}" aria-label="FACEIT Level ${p.level}">${p.level}</span>`
      : "";
  const user = (p, mini = false) =>
    `<button class="user" data-player="${esc(p.id)}">${avatar(p)}<b>${esc(p.nickname)}</b>${mini ? `<span class="mini-form">${form(p.last5)}</span>` : ""}${flag(p)}</button>`;
  const players = () => rowsFor(data, state.period, state.range);
  const byId = (id) => players().find((p) => p.id === id);
  let timer;
  function notify(message) {
    clearTimeout(timer);
    $("notice").textContent = message;
    timer = setTimeout(() => ($("notice").textContent = ""), 3000);
  }
  function leaders(rows) {
    const { leaders, movers, average, active, gain } = summary(rows, timestamp);
    const names = (items) => esc(items.map((p) => p.nickname).join(" & "));
    const card = (style, label, main, sub, people) => {
      const tag = people?.length === 1 ? "button" : "div";
      return `<${tag} class="metric ${style}${people?.length > 1 ? " tied" : ""}" ${tag === "button" ? `data-player="${people[0].id}"` : ""}>
        <span>${label}</span><strong title="${main}">${main}</strong><small>${sub}</small>
        <img src="icons/${style}.svg" alt=""></${tag}>`;
    };
    $("leaders").innerHTML =
      card("trophy", "Spitzenreiter", names(leaders) || "–", fmt(leaders[0]?.elo) + " ELO", leaders) +
      card(
        "boost",
        "Größter Aufstieg",
        names(movers) || (rows.some((p) => p.diff !== null) ? "Kein Plus" : "Keine Basis"),
        (gain ? `<b>+${fmt(gain)} ELO</b> · ` : "") + ranges[state.range],
        movers,
      ) +
      card("team", "Team-Durchschnitt", fmt(average) + " ELO", `${active} von ${rows.length} aktiv · 7 Tage`);
  }

  const cols = ["nickname", "level", "elo", "diff", "winrate", "kd", "adr", "form", "lastMatchTs"];
  function sortedValue(p) {
    switch (state.sort) {
      case "consistency":
        return "Konstanz " + fmt(p.consistency, 0, "/100");
      case "kd":
        return "K/D " + fmt(p.kd, 2);
      case "adr":
        return "ADR " + fmt(p.adr, 1);
      case "lastMatchTs":
        return lastMatchTime(p.lastMatchTs);
      case "level":
        return "Level " + fmt(p.level);
      case "winrate":
        return pct(p.winrate) + " Siege";
      default:
        return "";
    }
  }
  const compareButton = (p) =>
    `<button data-select="${p.id}" class="add" aria-label="${esc(p.nickname)} vergleichen" aria-pressed="${state.selected.has(p.id)}">${icon(state.selected.has(p.id) ? "check" : "plus")}</button>`;
  function renderRanking() {
    const rows = players();
    const matching = sorted(
      rows.filter((p) => p.nickname.toLowerCase().includes(state.query.toLowerCase().trim())),
      state.sort,
      state.order,
    );
    leaders(rows);
    $("heading").innerHTML = `<tr><th scope="col" title="ELO-Rang">#</th>${cols
      .map((key) => {
        const active = state.sort === key;
        return `<th scope="col" class="c-${key}" ${active ? `aria-sort="${state.order === "desc" ? "descending" : "ascending"}"` : ""}>
       <button data-sort="${key}">${labels[key]}${active ? icon("up") : ""}</button></th>`;
      })
      .join("")}<th aria-label="Vergleichen"></th><th aria-label="Profil"></th></tr>`;
    $("rows").innerHTML = matching
      .map((p) => {
        const cells = {
          nickname: user(p, true) + '<small class="sortval s-' + state.sort + '">' + sortedValue(p) + "</small>",
          level: level(p),
          elo: `<b>${fmt(p.elo)}</b>`,
          diff: delta(p.diff),
          winrate: `<span class="rate" title="${fmt(p.results)} gewertete Matches">${pct(p.winrate)}${p.winrate != null ? `<i style="--value:${Math.min(100, p.winrate)}%"></i>` : ""}</span>`,
          kd: fmt(p.kd, 2),
          adr: fmt(p.adr, 1),
          form: form(p.last5),
          lastMatchTs: lastMatchTime(p.lastMatchTs),
        };
        return `<tr data-row="${p.id}"><td><span class="rank r${p.rank}">${p.rank}</span></td>${cols.map((key) => `<td class="c-${key}">${cells[key]}</td>`).join("")}
        <td>${compareButton(p)}</td><td>${icon("right")}</td></tr>`;
      })
      .join("");
    $("empty").hidden = matching.length > 0;
    $("result-count").textContent = `${matching.length} von ${rows.length} Spielern`;
    $("sort").value = state.sort + ":" + state.order;
    document
      .querySelectorAll("[data-range]")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.range === state.range));
  }
  $("sort").innerHTML = Object.entries(labels)
    .flatMap(([k, v]) =>
      ["desc", "asc"].map((dir) => `<option value="${k}:${dir}">${v} ${dir === "asc" ? "↑" : "↓"}</option>`),
    )
    .join("");
  $("sort").onchange = () => {
    [state.sort, state.order] = $("sort").value.split(":");
    renderRanking();
  };
  $("query").oninput = () => {
    state.query = $("query").value;
    renderRanking();
  };
  $("period").onchange = () => {
    state.period = +$("period").value;
    renderPage();
    $("period").focus({ preventScroll: true });
  };
  const awardNames = {
    bestKD: ["aim", "Höchste K/D", 2, ""],
    bestHS: ["star", "Headshots", 0, "%"],
    bestADR: ["bolt", "Höchster ADR", 1, ""],
    bestWinrate: ["cup", "Beste Winrate", 0, "%"],
    longestStreak: ["trend", "Längste Siegesserie", 0, " Siege"],
    lowestDeaths: ["shield", "Wenigste Tode", 0, ""],
  };
  function renderAwards() {
    $("awards").innerHTML = Object.entries(data.awards[state.period])
      .map(([key, { value, playerIds }]) => {
        const [symbol, label, digits, suffix] = awardNames[key];
        return `<article class="panel prize"><h2>${icon(symbol)} ${label}</h2><strong>${fmt(parseFloat(value), digits, suffix)}</strong>
        ${playerIds.map((id) => user(byId(id))).join("") || "<small>Keine vollständigen Daten</small>"}</article>`;
      })
      .join("");
  }

  // Load the detailed match list only for opened profiles or selected players.
  let archiveHistory;
  const cache = new Map();
  function load(p) {
    if (!cache.has(p.id)) {
      const request = fetch(`data/players/${encodeURIComponent(p.id)}.json?v=${p.version}`)
        .then((response) => {
          if (!response.ok) throw Error(response.status);
          return response.json();
        })
        .then(async (detail) => {
          if (detail.profile.id !== p.id || ![1, 2].includes(detail.version) || !Array.isArray(detail.matches))
            throw Error("Anderer Datenstand");
          if (detail.version === 1) {
            archiveHistory ??= fetch("data/history-cache.json")
              .then((res) => {
                if (!res.ok) throw Error(res.status);
                return res.json();
              })
              .catch((error) => {
                archiveHistory = null;
                throw error;
              });
            return window.readArchive(detail, p, (await archiveHistory)[p.id]);
          }
          return detail;
        })
        .catch((error) => {
          cache.delete(p.id);
          throw error;
        });
      cache.set(p.id, request);
    }
    return cache.get(p.id);
  }
  const link = (url, text) =>
    safe(url)
      ? `<a class="out" target="_blank" rel="noopener noreferrer" href="${safe(url)}">${text} ${icon("link")}</a>`
      : text;
  const graph = (id) =>
    `<div class="chart"><canvas id="${id}" aria-label="ELO je Match" role="img"></canvas></div>`;
  const charts = new Map();
  const matchDate = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", day: "numeric", month: "short", year: "2-digit",
  });
  const touchInput = window.matchMedia("(hover: none) and (pointer: coarse)");
  function matchTooltip(multiple) {
    return {
      title: ([item]) => {
        const total = item.dataset.matchCount;
        const number = item.raw.x - item.chart.scales.x.max + total;
        return (multiple ? item.dataset.label + " · " : "") + `Match ${number} / ${total}`;
      },
      label: ({ raw }) => {
        const delta = num(raw.match.eloDiff);
        return fmt(raw.y) + " ELO" + (delta === null ? "" : " · " + signed(delta));
      },
      afterLabel: ({ raw: { match } }) => [
        [match.result, match.map, match.score].filter(Boolean).join(" · "),
        match.date ? matchDate.format(match.date * 1000) : "",
      ].filter(Boolean),
      footer: ([item]) => {
        if (!safe(item?.raw.match.matchUrl)) return "";
        return touchInput.matches ? "Erneut tippen für FACEIT" : "Klicken, um das FACEIT-Match zu öffnen";
      },
    };
  }

  // In a comparison, use height only to break ties within the closest match column.
  function comparisonColumn(chart, event, options, final) {
    const hits = Chart.Interaction.modes.nearest(chart, event, options, final);
    if (hits.length < 2) return hits;
    return [hits.reduce((a, b) =>
      Math.abs(b.element.y - event.y) < Math.abs(a.element.y - event.y) ? b : a
    )];
  }

  function destroy(id) {
    charts.get(id)?.destroy();
    charts.delete(id);
  }
  function destroyProfileCharts() {
    destroy("solo");
    destroy("map-radar");
  }
  function draw(id, details, n) {
    destroy(id);
    const canvas = $(id);
    const multiple = details.length > 1;
    const sets = details.map((d) => {
      const color = id === "duel" ? state.selected.get(d.profile.id) : "#ff6a2b";
      const data = matchSeries(d.matches, n);
      return {
        label: d.profile.nickname,
        matchCount: Math.min(d.matches.length, n),
        borderColor: color,
        backgroundColor: color + "15",
        fill: multiple ? false : "start",
        pointRadius: data.length === 1 ? 3 : 0,
        pointBackgroundColor: color,
        pointHoverBackgroundColor: "#15171d",
        pointHoverBorderColor: color,
        pointHoverBorderWidth: 2,
        pointHoverRadius: 4,
        borderWidth: 2,
        tension: 0.34,
        cubicInterpolationMode: "monotone",
        segment: {
          borderDash: ({ p0, p1 }) => p1.parsed.x - p0.parsed.x > 1 ? [4, 5] : undefined,
        },
        data,
      };
    });
    if (!window.Chart || !sets.some((s) => s.data.length)) {
      canvas.parentElement.innerHTML = '<p class="empty">Kein ELO-Verlauf verfügbar.</p>';
      return;
    }
    if (multiple) Chart.Interaction.modes.comparisonColumn = comparisonColumn;
    let tapped = null;
    const ticks = { color: "#929baa", maxTicksLimit: 5, font: { size: 10, family: "Inter, sans-serif" }, precision: 0 };
    const first = Math.min(...sets.map((s) => n - s.matchCount + 1));
    charts.set(
      id,
      new Chart(canvas, {
        type: "line",
        data: { datasets: sets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: multiple ? "comparisonColumn" : "nearest", axis: "x", intersect: false },
          onHover: (_, points) => { canvas.style.cursor = points.length ? "pointer" : "default"; },
          onClick: (event, points, chart) => {
            const p = points[0];
            if (!p) return;
            const url = chart.data.datasets[p.datasetIndex].data[p.index]?.match.matchUrl;
            if (touchInput.matches && tapped !== url) {
              tapped = url;
              return;
            }
            tapped = null;
            if (safe(url)) window.open(url, "_blank", "noopener,noreferrer");
          },
          scales: {
            x: { type: "linear", min: Math.min(first, n - 1), max: n, display: false },
            y: { ticks, grid: { color: "#ffffff0e", drawBorder: false, drawTicks: false } },
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              displayColors: false,
              backgroundColor: "rgba(5, 6, 9, .94)",
              padding: 9,
              caretPadding: 5,
              cornerRadius: 6,
              bodySpacing: 4,
              footerMarginTop: 6,
              footerFont: { size: 11, weight: "600" },
              callbacks: matchTooltip(multiple),
            },
          },
        },
      }),
    );
  }

  let sequence = 0;
  const retry =
    '<div class="empty">Matchdaten nicht verfügbar. <button data-retry>Erneut versuchen</button></div>';
  function selectionCount() {
    const size = state.selected.size;
    if (size) $("compare-link").dataset.size = size;
    else delete $("compare-link").dataset.size;
    $("nav-count").textContent = String(size);
    $("nav-count").hidden = !size;
    $("compare-link").querySelector("span").textContent = size ? `Vergleichen (${size})` : "Spieler vergleichen";
  }
  function toggleSelection(id) {
    if (state.selected.has(id)) state.selected.delete(id);
    else if (state.selected.size < 5)
      state.selected.set(
        id,
        palettes.find((c) => ![...state.selected.values()].includes(c)),
      );
    else {
      notify("Maximal fünf Spieler. Entferne zuerst eine Auswahl.");
      return;
    }
    selectionCount();
    if (state.page === "vergleich") renderComparison();
    else {
      const button = $("rows").querySelector(`[data-select="${CSS.escape(id)}"]`);
      button?.setAttribute("aria-pressed", state.selected.has(id));
      if (button) button.innerHTML = icon(state.selected.has(id) ? "check" : "plus");
    }
  }
  function table(columns, rows) {
    return `<div class="scroll"><table><thead><tr>${columns.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows
      .map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join("")}</tr>`)
      .join("")}</tbody></table></div>`;
  }
  async function renderComparison() {
    const current = ++sequence,
      n = state.period,
      selected = [...state.selected.keys()].map(byId);
    destroy("duel");
    const focus = document.activeElement?.dataset.select;
    $("selection-count").textContent = selected.length + " / 5";
    document.querySelector("[data-reset]").disabled = !selected.length;
    $("chips").innerHTML = players()
      .map((p) => {
        const c = state.selected.get(p.id);
        return `<button data-select="${p.id}" style="--line:${c || "transparent"}" aria-pressed="${!!c}">${avatar(p)}${esc(p.nickname)}${icon(c ? "check" : "plus")}</button>`;
      })
      .join("");
    if (focus)
      $("chips")
        .querySelector(`[data-select="${CSS.escape(focus)}"]`)
        ?.focus({ preventScroll: true });
    const area = $("comparison");
    if (!selected.length) {
      area.innerHTML = '<div class="panel empty">Wähle bis zu fünf Spieler für den Vergleich aus.</div>';
      return;
    }
    area.innerHTML = `<div class="panel"><div class="between"><h2>ELO-Verlauf</h2><small>Letzte ${n} Matches · neuestes rechts</small></div>
      <div id="chart-area"><p class="empty">Verläufe laden …</p></div></div>
      <div class="panel">${table(
        ["Spieler", "ELO", "Matches", "Winrate", "K/D", "ADR", "HS", "Konstanz", "Form"],
        selected.map((p) => [
          `<span class="legend" style="--line:${state.selected.get(p.id)}"></span>${user(p)}`,
          fmt(p.elo),
          fmt(p.matches),
          pct(p.winrate),
          fmt(p.kd, 2),
          fmt(p.adr, 1),
          esc(p.hs) || "–",
          fmt(p.consistency, 0, "/100"),
          form(p.last5),
        ]),
      )}</div>`;
    try {
      const details = await Promise.all(selected.map(load));
      if (current !== sequence) return;
      const count = together(details, n);
      $("chart-area").innerHTML =
        graph("duel") +
        `<p class="note">Gestrichelt = fehlende ELO-Werte. ${count === null ? "" : `Gemeinsame Matches im selben Team: <b>${count}</b>`}</p>`;
      draw("duel", details, n);
    } catch {
      if (current === sequence) $("chart-area").innerHTML = retry;
    }
  }

  let detail = null,
    profileSeq = 0,
    tab = "overview",
    period = 30,
    page = 0,
    advanced = false;
  let mapSort = "matches",
    mapDir = "desc";
  const stat = (label, value, info = "") =>
    `<article><small>${label}</small><strong>${value}</strong>${info ? `<small>${info}</small>` : ""}</article>`;
  function overview(s, matches) {
    const r = s.recent,
      role = s.performanceProfile.role,
      best = s.personalBests,
      actual = matches.length;
    const streak = s.streak;
    return `<div class="kpis">${stat("K/D", fmt(r.kd, 2), fmt(r.kills) + " Kills · " + fmt(r.deaths) + " Tode")}
      ${stat("ADR", fmt(r.adr, 1), fmt(r.kr, 2) + " Kills / Runde")}
      ${stat("Winrate", pct(r.winratePct), fmt(r.wins) + " S · " + fmt(r.losses) + " N")}
      ${stat("Headshots", esc(r.hsPercent) || "–", fmt(r.assists) + " Assists")}</div>
      <div class="panel trend-panel"><div class="between"><h3>${icon("trend")} ELO-Trend · letzte ${actual} Matches</h3>
      ${matches.some((m) => !(num(m.elo) > 0)) ? '<small>Gestrichelt = fehlende ELO-Werte</small>' : ""}</div>
      ${graph("solo")}</div>
      <div class="panel"><div class="between"><h3>${esc(role?.label) || "Spielprofil"}</h3><small>Statistische Einschätzung</small></div>
      <p class="note">${esc(role?.description)}</p><div class="facts">
      ${stat("Konstanz", fmt(s.performanceProfile.consistency, 0, "/100"))}
      ${stat("Entry-Erfolg", pct(r.entrySuccess))}
      ${stat("Clutch-Kills", fmt(r.clutches))}
      ${stat("Utility-Schaden / Match", fmt(r.utilityPerMatch))}
      ${stat("Höchste ELO im Fenster", fmt(best.peakElo))}
      ${stat("Aktuelle Serie", streak?.count ? streak.count + (streak.type === "win" ? " W" : " L") : "–")}
      ${stat("Beste 30er-Phase", signed(best.bestThirtyGain))}
      ${stat("Multikills", fmt(r.multikills))}</div></div>
      <p class="note">${r.matches} von ${actual} Matches mit Detailwerten · ${fmt(detail.profile.lifetimeMatches)} Matches insgesamt · Gesamtwinrate ${esc(detail.profile.lifetimeWinrate) || "–"}</p>`;
  }
  function paged(list, cols, toCells) {
    const size = 15,
      total = Math.ceil(list.length / size);
    if (!total) return '<p class="empty">Keine Einträge vorhanden.</p>';
    const batch = list.slice(page * size, (page + 1) * size);
    return (
      table(cols, batch.map(toCells)) +
      (total > 1
        ? `<div class="pager"><button data-step="-1" ${page ? "" : "disabled"}>Zurück</button>${page + 1} / ${total}<button data-step="1" ${page + 1 === total ? "disabled" : ""}>Weiter</button></div>`
        : "")
    );
  }
  const extra = ["K/R", "HS", "Entries", "Clutch-Kills", "Utility", "Multikills"];
  const multi = (m) =>
    [m.doubleKills, m.tripleKills, m.quadKills, m.pentaKills].reduce((a, b) => a + (num(b) || 0), 0);
  const extended = (m) => [
    fmt(m.kr, 2),
    pct(m.hsPercent),
    pct(m.entrySuccess),
    fmt(m.clutches),
    fmt(m.utilityDamage),
    fmt(m.multikills ?? multi(m)),
  ];
  function matchesTable(list) {
    return paged(
      list,
      ["Match", "Map", "Score", "ELO Δ", "K / A / D", "K/D", "ADR", ...(advanced ? extra : []), "Datum"],
      (m) => [
        link(m.matchUrl, form([m.result])),
        esc(m.map),
        esc(m.score) || "–",
        delta(m.eloDiff),
        [m.kills, m.assists, m.deaths].map((v) => fmt(v)).join(" / "),
        fmt(m.kd, 2),
        fmt(m.adr, 1),
        ...(advanced ? extended(m) : []),
        date(m.date, true),
      ],
    );
  }
  function mapSector(chart, event) {
    const { xCenter, yCenter } = chart.scales.r;
    const points = chart.getDatasetMeta(0).data;
    const dx = event.x - xCenter, dy = event.y - yCenter;
    const index = dx || dy ? radarIndex(dx, dy, points.length) : chart.data.datasets[0].data.indexOf(0);
    return index < 0 ? [] : [{ element: points[index], datasetIndex: 0, index }];
  }
  function drawMapRadar(maps) {
    const canvas = $("map-radar");
    if (!canvas) return;
    Chart.Interaction.modes.mapSector = mapSector;
    const blue = "#69a9ff";
    const grid = "rgba(255,255,255,.065)";
    charts.set(canvas.id, new Chart(canvas, {
      type: "radar",
      data: {
        labels: maps.map((m) => m.map),
        datasets: [{
          label: "Winrate",
          data: maps.map((m) => Number(m.winrate)),
          borderColor: blue,
          backgroundColor: "rgba(105,169,255,.12)",
          fill: true,
          borderWidth: 2,
          pointBackgroundColor: blue,
          pointRadius: 2.5,
          pointHoverRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "mapSector", intersect: false },
        scales: {
          r: {
            min: 0, max: 100,
            ticks: { display: false, stepSize: 10 },
            grid: { color: grid },
            angleLines: { color: grid },
            pointLabels: { color: "#a0a8b7", padding: 8, font: { size: 11, family: "Inter, sans-serif" } },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            backgroundColor: "rgba(5,6,9,.94)",
            padding: 9,
            callbacks: {
              title: ([item]) => maps[item.dataIndex].map,
              label: ({ dataIndex }) => {
                const m = maps[dataIndex];
                return `${pct(m.winrate)} Winrate · ${fmt(m.wins)} S · ${fmt(m.losses)} N`;
              },
            },
          },
        },
      },
    }));
  }
  function mapsView(maps, radar) {
    const stats = mapsTable(maps);
    if (!window.Chart || radar.length < 3) {
      const reason = window.Chart ? "Das Diagramm benötigt Ergebnisse auf mindestens drei Maps." : "Diagramm nicht verfügbar.";
      return `<p class="note">${reason}</p>${stats}`;
    }
    return `<div class="map-layout">
      <section class="panel radar-panel">
        <div class="between"><h3>${icon("layers")} Winrate je Map</h3><small>0–100 %</small></div>
        <div class="map-radar-wrap"><canvas id="map-radar" role="img" aria-label="Winrate je Map in Prozent. Alle Werte stehen in der Tabelle."></canvas></div>
      </section>
      ${stats}</div>`;
  }
  function mapsTable(maps) {
    const cols = {
      map: "Map",
      matches: "Matches",
      winrate: "Winrate",
      kd: "K/D",
      adr: "ADR",
      avgKills: "Ø Kills",
    };
    const items = maps.map((m) => ({ ...m, nickname: m.map, matches: m.totalMatches ?? m.matches, rank: 0 }));
    return table(
      [
        ...Object.entries(cols).map(
          ([k, v]) =>
            `<button data-map="${k}">${v}${mapSort === k ? (mapDir === "asc" ? " ↑" : " ↓") : ""}</button>`,
        ),
        ...(advanced ? extra : []),
      ],
      sorted(items, mapSort === "map" ? "nickname" : mapSort, mapDir).map((m) => [
        esc(m.map),
        fmt(m.matches),
        pct(m.winrate),
        fmt(m.kd, 2),
        fmt(m.adr, 1),
        fmt(m.avgKills, 1),
        ...(advanced ? extended(m) : []),
      ]),
    );
  }
  function teammates(list) {
    const tracked = new Map(players().map((p) => [p.id, p]));
    return paged(
      [...list].sort((a, b) => b.count - a.count || b.wins - a.wins),
      ["Spieler", "Matches", "Siege", "Niederlagen", "Winrate"],
      (m) => {
        const p = tracked.get(m.playerId);
        return [
          p ? user(p) : link(m.url, avatar(m) + esc(m.nickname)),
          fmt(m.count),
          fmt(m.wins),
          fmt(m.losses),
          pct(m.winratePct),
        ];
      },
    );
  }
  function highlights(s, list) {
    const bestMap = s.personalBests.bestMap;
    const cards = [
      ["Beste K/D", (m) => m.kd, 2],
      ["Meiste Kills", (m) => m.kills],
      ["Höchster ADR", (m) => m.adr, 1],
      ["Clutch-Kills", (m) => m.clutches],
      ["Entry-Siege", (m) => m.entryWins],
      ["Multikills", multi],
      ["Größter ELO-Gewinn", (m) => m.eloDiff],
    ]
      .map(([label, pick, digits]) => {
        const top = list.filter((m) => num(pick(m)) > 0).sort((a, b) => pick(b) - pick(a))[0];
        return top
          ? link(top.matchUrl, stat(label, fmt(pick(top), digits), esc(top.map) + " · " + date(top.date)))
          : "";
      })
      .join("");
    return `<div class="highlights">${bestMap ? stat("Beste Map", esc(bestMap.map), pct(bestMap.winrate) + " · " + bestMap.matches + " Matches") : ""}${cards}</div>`;
  }
  function drawProfile() {
    destroyProfileCharts();
    const s = detail.periods[period],
      radar = tab === "maps" ? radarMaps(s.mapPerformance) : [],
      list = detail.matches.slice(0, period);
    $("tabs").innerHTML = Object.entries(tabs)
      .map(([key, title]) => `<button data-tab="${key}" aria-pressed="${key === tab}">${title}</button>`)
      .join("");
    $("detail").innerHTML =
      `<div class="between options"><div class="range" role="group" aria-label="Matches im Profil">${[30, 60, 100].map((n) => `<button data-n="${n}" aria-pressed="${period === n}">${n} Matches</button>`).join("")}</div>
      ${["maps", "matches"].includes(tab) ? `<button class="link" data-more>${advanced ? "Basiswerte" : "Mehr Statistiken"}</button>` : `<small>${list.length} Matches</small>`}</div>` +
      {
        overview: () => overview(s, list),
        matches: () => matchesTable(list),
        maps: () => mapsView(s.mapPerformance, radar),
        mates: () => teammates(s.teammates),
        highlights: () => highlights(s, list),
      }[tab]();
    if (tab === "overview") draw("solo", [detail], period);
    if (tab === "maps") drawMapRadar(radar);
    $("detail").scrollTop = 0;
  }
  async function openProfile(id) {
    const request = ++profileSeq,
      p = byId(id);
    if (!p) return;
    const dialog = $("profile");
    period = state.period;
    tab = "overview";
    page = 0;
    advanced = false;
    detail = null;
    $("identity").innerHTML =
      `${avatar(p)}<div><h2 id="profile-title">${esc(p.nickname)} ${flag(p)}</h2><small>#${p.rank} · ${fmt(p.elo)} ELO · Level ${fmt(p.level)}</small></div>`;
    $("identity").dataset.id = id;
    $("tabs").innerHTML = "";
    $("detail").innerHTML = '<p class="empty">Matchdaten laden …</p>';
    destroyProfileCharts();
    if (!dialog.open) dialog.showModal();
    try {
      const result = await load(p);
      if (request !== profileSeq || !dialog.open) return;
      detail = result;
      $("identity").insertAdjacentHTML("beforeend", link(result.profile.faceitUrl, "FACEIT"));
      drawProfile();
    } catch {
      if (request === profileSeq) $("detail").innerHTML = retry;
    }
  }

  function renderPage() {
    sequence++;
    destroy("duel");
    const rank = state.page === "ranking";
    $("page-title").textContent = pages[state.page];
    $("count").innerHTML = icon("team") + data.players.length + " Spieler";
    $("count").hidden = !rank;
    $("range").hidden = !rank;
    $("subtools").hidden = rank;
    $("subtitle").textContent =
      state.page === "vergleich"
        ? "Vergleiche bis zu fünf Spieler aus dem Team."
        : `Nur vollständige Auswertungen über ${state.period} Matches. Bei Gleichstand gewinnen alle Erstplatzierten.`;
    for (const key of Object.keys(pages)) $(key).hidden = key !== state.page;
    document.querySelectorAll("nav a").forEach((a) => {
      if (a.hash === "#" + state.page) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    $(rank ? "period-home" : "period-away").append($("period-box"));
    selectionCount();
    if (rank) renderRanking();
    if (state.page === "vergleich") renderComparison();
    if (state.page === "bestwerte") renderAwards();
  }
  function navigate() {
    const key = location.hash.slice(1);
    state.page = Object.hasOwn(pages, key)
      ? key
      : key === "elo-vergleich"
        ? "vergleich"
        : key === "standouts"
          ? "bestwerte"
          : "ranking";
    if ($("profile").open) $("profile").close();
    renderPage();
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", navigate);
  $("profile").onclose = () => {
    profileSeq++;
    destroyProfileCharts();
  };
  document.addEventListener("click", (event) => {
    const t = event.target;
    if (t.tagName === "DIALOG") {
      const r = t.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
        t.close();
      return;
    }
    const b = t.closest("button");
    if (!b) {
      const row = t.closest("[data-row]");
      if (row) openProfile(row.dataset.row);
      return;
    }
    const d = b.dataset;
    if (d.player) return void openProfile(d.player);
    if (d.select) return toggleSelection(d.select);
    if ("info" in d) return $("info").showModal();
    if ("close" in d) return b.closest("dialog").close();
    if ("clear" in d) {
      state.query = $("query").value = "";
      renderRanking();
      $("query").focus();
      return;
    }
    if ("retry" in d) return $("profile").open ? openProfile($("identity").dataset.id) : renderComparison();
    if ("reset" in d) {
      state.selected.clear();
      selectionCount();
      renderComparison();
      return;
    }
    if (d.range) {
      state.range = d.range;
      renderRanking();
      return;
    }
    if (d.sort) {
      state.order =
        state.sort === d.sort
          ? state.order === "desc"
            ? "asc"
            : "desc"
          : d.sort === "nickname"
            ? "asc"
            : "desc";
      state.sort = d.sort;
      renderRanking();
      $("heading").querySelector(`[data-sort="${d.sort}"]`).focus({ preventScroll: true });
      return;
    }
    if (!detail || !$("profile").open) return;
    const attr = b.getAttributeNames().find((k) => k.startsWith("data-"));
    if (d.tab) {
      tab = d.tab;
      page = 0;
      advanced = false;
    } else if (d.n) {
      period = +d.n;
      page = 0;
    } else if (d.step) page += +d.step;
    else if ("more" in d) advanced = !advanced;
    else if (d.map) {
      mapDir = mapSort === d.map && mapDir === "desc" ? "asc" : "desc";
      mapSort = d.map;
    } else return;
    if (d.map) {
      const scroller = b.closest(".scroll");
      const left = scroller.scrollLeft;
      scroller.outerHTML = mapsTable(detail.periods[period].mapPerformance);
      $("detail").querySelector(".scroll").scrollLeft = left;
    } else drawProfile();
    $("profile")
      .querySelector(`[${attr}="${b.getAttribute(attr)}"]`)
      ?.focus({ preventScroll: true });
  });
  document.addEventListener("keydown", (event) => {
    if ($("profile").open || $("info").open || state.page !== "ranking") return;
    if (
      (event.key === "/" && event.target !== $("query")) ||
      (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey))
    ) {
      event.preventDefault();
      $("query").focus();
    }
  });
  navigate();
  const id = new URL(location.href).searchParams.get("player");
  if (id) openProfile(id);
})();
