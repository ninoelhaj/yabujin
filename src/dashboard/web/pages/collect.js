import { areaChart } from "../lib/charts.js";
import { avatar, fill, h } from "../lib/dom.js";
import { ago, date, day, number, stamp } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { TONES, actionButton, card, chip, emptyState, signature, statCard } from "../lib/ui.js";
import { collectReport } from "./system.js";

const KIND_LABELS = { username: "pseudo", display: "nom affiché", nickname: "surnom" };
const KIND_PLURALS = { username: "pseudos", display: "noms affichés", nickname: "surnoms" };
const SOURCE_LABELS = { message: "message", user: "profil", member: "membre", join: "arrivée", voice: "vocal", reaction: "réaction", typing: "frappe", lookup: "fiche", scan: "scan", avant: "avant" };
const STATS_EVERY_MS = 60_000;
const RECENT_EVERY_MS = 20_000;
const RECENT_SHOWN = 24;
const SEARCH_DELAY_MS = 260;

function kindLabel(entry) {
  const kind = KIND_LABELS[entry.kind] ?? entry.kind;
  return entry.kind === "nickname" && entry.scopeName ? `${kind} · ${entry.scopeName}` : kind;
}

function sourceChip(source) {
  return chip(SOURCE_LABELS[source ?? "avant"] ?? source, source === "scan" || !source ? "" : "gold");
}

function personLine(person, extra = null) {
  return h("div", { class: "person" }, avatar(person, 34), h("div", { class: "row-main" },
    h("div", { class: "person-name", text: person.name ?? person.handle ?? person.id }),
    h("div", { class: "row-sub", text: [person.handle ? `@${person.handle}` : null, extra].filter(Boolean).join(" · ") || person.id })));
}

export function createCollect(ctx) {
  let stats = null;
  let recent = [];
  let statsAt = 0;
  let recentAt = 0;
  let searchTimer = null;
  let searchToken = 0;
  let openedId = null;

  async function read(path) {
    try {
      const response = await fetch(path, { credentials: "same-origin", headers: { "x-yabujin": "1" }, cache: "no-store" });
      const result = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
      if (response.status === 401) {
        ctx.toast("Session fermée : rouvre le lien de la console.", "error");
        return null;
      }
      if (!result.ok) {
        ctx.toast(result.error ?? "Lecture impossible.", "error");
        return null;
      }
      return result;
    } catch {
      ctx.toast("Bot injoignable : il redémarre peut-être.", "error");
      return null;
    }
  }

  const tiles = {
    people: statCard({ title: "Profils suivis", sub: "Personnes avec au moins un nom", tone: TONES.accent, iconName: "users" }),
    names: statCard({ title: "Noms relevés", sub: "Pseudos, noms affichés, surnoms", tone: TONES.green, iconName: "database" }),
    today: statCard({ title: "Relevés du jour", sub: "Écrits depuis minuit", tone: TONES.orange, iconName: "chart" }),
    duplicates: statCard({ title: "Doublons évités", sub: "Déjà relevés par un autre compte ou juste avant", tone: TONES.sky, iconName: "shield" }),
  };

  const chart = areaChart({
    height: 240,
    format: (value) => number(Math.round(value)),
    describe: (index) => (stats?.daily?.[index] ? day(stats.daily[index].day) : ""),
    axis: (index) => (stats?.daily?.[index] ? day(stats.daily[index].day) : ""),
  });
  const legend = h("div", { class: "legend" },
    h("span", {}, h("span", { class: "dot", vars: { "--tone": TONES.accent } }), "Nouveaux profils"),
    h("span", {}, h("span", { class: "dot", vars: { "--tone": TONES.green } }), "Nouveaux noms"));
  legend.style.marginBottom = "14px";
  const chartTotal = h("div", { class: "value", text: "—" });
  const sourcesLine = h("div", { class: "label" });
  const growth = card({ title: "Nouveaux par jour", sub: "Profils et noms vus pour la première fois, 14 derniers jours" },
    legend, chart.element, h("div", { class: "chart-foot" },
      h("div", {}, h("div", { class: "label", text: "Sur 14 jours" }), chartTotal),
      h("div", { class: "right" }, sourcesLine)));

  const accountList = h("div", { class: "list" });
  const coverageLine = h("div", { class: "toolbar", style: { marginBottom: "6px" } });
  const accounts = card({ title: "Comptes", sub: "Ce que chaque compte apporte à la collecte commune" }, coverageLine, accountList);

  const statusHolder = h("div");
  const health = card({ title: "État", sub: "Écriture, scans et sauvegarde" }, statusHolder);

  const searchInput = h("input", { class: "field grow", type: "search", maxlength: 80, autocomplete: "off", spellcheck: "false", placeholder: "Pseudo, nom affiché, surnom ou ID Discord" });
  const searchInfo = h("div", { class: "row-sub", style: { margin: "8px 2px 0" } });
  const searchList = h("div", { class: "list" });
  const search = card({ title: "Recherche", sub: "Dans tous les noms relevés, anciens comme actuels" },
    h("label", { class: "form" }, icon("search", 18), searchInput), searchInfo, searchList);

  const detailHolder = h("div");

  const recentList = h("div", { class: "list", style: { maxHeight: "760px", overflowY: "auto", paddingRight: "4px" } });
  const latest = card({ title: "Derniers relevés", sub: "Noms vus pour la première fois, du plus récent au plus ancien" }, recentList);

  const scanButton = actionButton({ label: "Scanner maintenant", iconName: "refresh", className: "primary", run: async () => {
    if ((await ctx.act("collect.scan")).ok) {
      statsAt = 0;
      recentAt = 0;
      refresh();
    }
  } });
  const backupButton = actionButton({ label: "Sauvegarder la base", iconName: "database", run: () => ctx.act("collect.backup") });

  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Collecte" }), h("div", { class: "spacer" }), h("div", { class: "toolbar" }, backupButton, scanButton)),
    h("div", { class: "grid stats" }, Object.values(tiles).map((tile) => tile.element)),
    h("div", { class: "grid split" }, growth.element, h("div", { class: "grid" }, accounts.element, health.element)),
    h("div", { class: "grid split", style: { alignItems: "start" } }, h("div", { class: "grid", style: { alignContent: "start" } }, search.element, detailHolder), latest.element));

  function renderTiles() {
    const collect = ctx.store.snapshot?.collect;
    const totals = stats?.totals;
    if (totals) {
      const today = stats.daily?.at(-1);
      tiles.people.set({ text: number(totals.people), note: today ? `+${number(today.people)} aujourd'hui` : "" });
      tiles.names.set({ text: number(totals.names), note: Object.entries(totals.byKind ?? {}).map(([kind, total]) => `${number(total)} ${(total > 1 ? KIND_PLURALS[kind] : KIND_LABELS[kind]) ?? kind}`).join(" · ") });
    }
    if (collect) {
      const top = Object.entries(collect.bySource ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 2).map(([key, total]) => `${SOURCE_LABELS[key] ?? key} ${number(total)}`).join(" · ");
      tiles.today.set({ text: number(collect.written), note: top || "rien encore aujourd'hui" });
      tiles.duplicates.set({ text: number(collect.duplicates ?? 0), note: "depuis le lancement" });
    }
  }

  function renderChart() {
    if (!stats?.daily) return;
    chart.update([
      { name: "Nouveaux profils", color: TONES.accent, values: stats.daily.map((slot) => slot.people), fillOpacity: 0.3 },
      { name: "Nouveaux noms", color: TONES.green, values: stats.daily.map((slot) => slot.names), fillOpacity: 0.22 },
    ]);
    const people = stats.daily.reduce((total, slot) => total + slot.people, 0);
    const names = stats.daily.reduce((total, slot) => total + slot.names, 0);
    chartTotal.textContent = `${number(people)} profils · ${number(names)} noms`;
    const sources = Object.entries(stats.totals?.bySource ?? {}).sort((left, right) => right[1] - left[1]).slice(0, 4);
    fill(sourcesLine, sources.map(([key, total], index) => [index ? " · " : "", `${SOURCE_LABELS[key] ?? key} ${number(total)}`]));
  }

  let accountsSignature = "";
  function renderAccounts() {
    const collect = ctx.store.snapshot?.collect;
    if (!collect) return;
    const list = collect.accounts ?? [];
    const coverage = collect.coverage;
    const next = signature([list, coverage, Math.floor(ctx.now() / 10_000)]);
    if (next === accountsSignature) return;
    accountsSignature = next;
    fill(coverageLine, coverage ? [
      chip(`${number(coverage.servers)} serveurs couverts`, "gold"),
      list.length > 1 ? chip(`${number(coverage.shared)} communs`, "") : null,
      list.length > 1 ? chip(`${number(coverage.single)} propres à un compte`, "") : null,
    ] : null);
    if (!list.length) return fill(accountList, emptyState("users", "Aucun compte branché."));
    const written = list.reduce((total, account) => total + account.written, 0);
    fill(accountList, list.map((account) => {
      const share = written ? Math.round((account.written / written) * 100) : 0;
      return h("div", { class: "row" },
        h("span", { class: "stat-icon" }, icon("user", 17)),
        h("div", { class: "row-main" },
          h("div", { class: "row-title", text: account.label }),
          h("div", { class: "row-sub", text: `${number(account.servers)} serveurs · ${number(account.received)} vus · ${number(account.written)} apportés${written ? ` (${share} %)` : ""}` })),
        h("div", { class: "row-end" }, account.lastEventAt ? h("span", { dataset: { ago: String(account.lastEventAt) }, text: ago(account.lastEventAt, ctx.now()) }) : h("span", { text: "rien reçu" })));
    }));
  }

  let healthSignature = "";
  function renderHealth() {
    const report = collectReport(ctx.store.snapshot?.collect, ctx.now());
    const next = signature(report);
    if (next === healthSignature) return;
    healthSignature = next;
    fill(statusHolder, h("div", { class: "toolbar", style: { marginBottom: "12px" } }, chip(report.label, report.tone)),
      h("dl", { class: "kv" }, report.rows.filter(([label]) => label !== "Par source" && label !== "Relevés aujourd'hui").flatMap(([label, value]) => [h("dt", { text: label }), h("dd", { title: String(value), text: String(value) })])));
  }

  function renderRecent() {
    if (!recent.length) return fill(recentList, emptyState("database", "Aucun nom relevé pour l'instant."));
    fill(recentList, recent.map((row) => h("div", { class: "row", style: { cursor: "pointer" }, onclick: () => open(row.person.id) },
      avatar(row.person, 32),
      h("div", { class: "row-main" },
        h("div", { class: "row-title", text: row.label }),
        h("div", { class: "row-sub", text: [kindLabel(row), [row.person.name, row.person.handle ? `@${row.person.handle}` : null].find((value) => value && value !== row.label && value !== `@${row.label}`)].filter(Boolean).join(" · ") })),
      h("div", { class: "row-end" }, sourceChip(row.source), h("span", { dataset: { ago: String(row.firstSeen) }, text: ago(row.firstSeen, ctx.now()) })))));
  }

  function renderResults(result) {
    if (!result) return;
    searchInfo.textContent = result.total ? `${number(result.total)} personne${result.total > 1 ? "s" : ""}${result.capped ? " (et sans doute plus)" : ""} · ${result.people.length} affichée${result.people.length > 1 ? "s" : ""}` : `Aucun nom relevé ne correspond à « ${result.query} ».`;
    fill(searchList, result.people.map((person) => h("div", { class: "row", style: { cursor: "pointer" }, onclick: () => open(person.id) },
      personLine(person, `vu ${ago(person.lastSeen, ctx.now())}`),
      h("div", { class: "row-end" }, person.matches.slice(0, 2).map((match) => chip(match.label, match.kind === "nickname" ? "" : "gold"))))));
  }

  async function runSearch() {
    const query = searchInput.value.trim();
    const token = ++searchToken;
    if (query.length < 2) {
      searchInfo.textContent = "";
      fill(searchList);
      return;
    }
    const result = await read(`/api/collect/search?q=${encodeURIComponent(query)}`);
    if (token === searchToken) renderResults(result);
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, SEARCH_DELAY_MS);
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      clearTimeout(searchTimer);
      runSearch();
    }
  });

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast("ID copié.");
    } catch {
      ctx.toast("Copie impossible dans ce navigateur.", "error");
    }
  }

  async function open(id) {
    openedId = id;
    const person = await read(`/api/collect/person?id=${encodeURIComponent(id)}`);
    if (!person || openedId !== id) return;
    const rows = person.history.map((entry) => h("tr", {},
      h("td", {}, h("div", { class: "person-name", text: entry.label }), h("div", { class: "row-sub", text: kindLabel(entry) })),
      h("td", {}, sourceChip(entry.source)),
      h("td", { class: "muted", text: stamp(entry.firstSeen) }),
      h("td", { class: "muted", text: stamp(entry.lastSeen) })));
    const forget = actionButton({ label: "Oublier ces noms", iconName: "trash", className: "small danger", confirm: "Effacer pour de bon ?", run: async () => {
      if ((await ctx.act("collect.forget", { id })).ok) {
        openedId = null;
        fill(detailHolder);
        statsAt = 0;
        recentAt = 0;
        refresh();
      }
    } });
    const tools = h("div", { class: "toolbar" },
      h("button", { type: "button", class: "button small mono", title: "Copier l'ID", onclick: () => copy(person.id) }, person.id),
      forget,
      h("button", { type: "button", class: "icon-button", title: "Fermer", "aria-label": "Fermer", onclick: () => {
        openedId = null;
        fill(detailHolder);
      } }, icon("close", 16)));
    const facts = h("dl", { class: "kv", style: { margin: "6px 0 14px" } },
      h("dt", { text: "Compte créé" }), h("dd", { text: person.createdAt ? date(person.createdAt) : "—" }),
      h("dt", { text: "Suivi depuis" }), h("dd", { text: person.firstSeen ? stamp(person.firstSeen) : "—" }),
      h("dt", { text: "Vu pour la dernière fois" }), h("dd", { text: person.lastSeen ? ago(person.lastSeen, ctx.now()) : "—" }),
      h("dt", { text: "Noms relevés" }), h("dd", { text: number(person.history.length) }));
    const { element: box } = card({ title: person.name ?? person.handle ?? person.id, sub: person.handle ? `@${person.handle}` : "Historique des noms", tools },
      h("div", { style: { display: "flex", gap: "18px", alignItems: "center" } }, avatar(person, 56), h("div", { style: { flex: "1", minWidth: "0" } }, facts)),
      rows.length ? h("table", { class: "table" },
        h("thead", {}, h("tr", {}, ["Nom", "Source", "Première fois", "Dernière fois"].map((label) => h("th", { text: label })))),
        h("tbody", {}, rows)) : emptyState("database", "Aucun nom gardé."));
    fill(detailHolder, box);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function refresh() {
    const now = Date.now();
    const tasks = [];
    if (now - statsAt > STATS_EVERY_MS) {
      statsAt = now;
      tasks.push(read("/api/collect/stats").then((result) => {
        if (!result) return;
        stats = result;
        renderTiles();
        renderChart();
      }));
    }
    if (now - recentAt > RECENT_EVERY_MS) {
      recentAt = now;
      tasks.push(read(`/api/collect/recent?limit=${RECENT_SHOWN}`).then((result) => {
        if (!result) return;
        recent = result.rows;
        renderRecent();
      }));
    }
    await Promise.all(tasks);
  }

  return {
    element,
    subtitle: () => {
      const collect = ctx.store.snapshot?.collect;
      return collect ? `${number(collect.written)} relevés aujourd'hui · ${(collect.accounts ?? []).length} compte${(collect.accounts ?? []).length > 1 ? "s" : ""} en commun` : "Pseudos relevés par tous les comptes";
    },
    badge: () => {
      const pending = ctx.store.snapshot?.collect?.pending ?? 0;
      return pending ? h("span", { class: "badge alert", text: `${number(pending)} en attente` }) : null;
    },
    update(reason) {
      if (reason === "show") {
        refresh();
        renderTiles();
        renderAccounts();
        renderHealth();
      }
      if (reason === "snapshot") {
        renderTiles();
        renderAccounts();
        renderHealth();
      }
      if (reason === "tick" && !element.hidden) refresh();
    },
  };
}
