import { areaChart } from "../lib/charts.js";
import { avatar, fill, h } from "../lib/dom.js";
import { ago, date, day, number, stamp } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { TONES, actionButton, card, chip, emptyState, segmented, signature, statCard } from "../lib/ui.js";
import { collectReport } from "./system.js";

const KIND_LABELS = { username: "pseudo", display: "nom affiché", nickname: "surnom" };
const KIND_PLURALS = { username: "pseudos", display: "noms affichés", nickname: "surnoms" };
const SOURCE_LABELS = { message: "message", user: "profil", member: "membre", join: "arrivée", voice: "vocal", reaction: "réaction", typing: "frappe", lookup: "fiche", scan: "scan", avant: "avant" };
const KIND_FILTERS = [["", "Tout"], ["username", "Pseudos"], ["display", "Noms affichés"], ["nickname", "Surnoms"]];
const PERIOD_OPTIONS = [["", "Toutes les dates"], ["24h", "Vus dans les 24 h"], ["7j", "Vus cette semaine"], ["30j", "Vus ce mois-ci"], ["90j+", "Pas vus depuis 90 jours"]];
const SORT_OPTIONS = [["recent", "Vus récemment"], ["nouveau", "Relevés récemment"], ["ancien", "Pas vus depuis longtemps"], ["nom", "Ordre alphabétique"]];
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

function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function options(select, list, current) {
  fill(select, list.map(([value, label]) => h("option", { value, text: label })));
  select.value = list.some(([value]) => value === current) ? current : list[0]?.[0] ?? "";
}

export function createCollect(ctx) {
  let stats = null;
  let recent = [];
  let statsAt = 0;
  let recentAt = 0;
  let searchTimer = null;
  let exploreToken = 0;
  let openedId = null;
  let explored = null;
  let managed = null;
  const filters = { q: "", kind: "", source: "", server: "", period: "" };
  let sort = "recent";
  let page = 1;
  const selected = new Map();

  async function read(path, { quiet = false } = {}) {
    try {
      const response = await fetch(path, { credentials: "same-origin", headers: { "x-yabujin": "1" }, cache: "no-store" });
      const result = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
      if (response.status === 401) {
        ctx.toast("Session fermée : rouvre le lien de la console.", "error");
        return null;
      }
      if (!result.ok) {
        if (!quiet) ctx.toast(result.error ?? "Lecture impossible.", "error");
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

  const searchInput = h("input", { class: "explore-input", type: "search", maxlength: 80, autocomplete: "off", spellcheck: "false", placeholder: "Fouille tout : pseudo, nom affiché, surnom, serveur ou ID Discord", "aria-label": "Fouiller la collecte" });
  const clearSearch = h("button", { type: "button", class: "explore-clear", title: "Effacer la recherche", "aria-label": "Effacer la recherche", hidden: true, onclick: () => {
    searchInput.value = "";
    changed("q", "");
    searchInput.focus();
  } }, icon("close", 16));
  const searchBar = h("label", { class: "explore-bar" }, icon("search", 22), searchInput, clearSearch, h("kbd", { text: "/" }));

  const kindPicker = segmented(KIND_FILTERS, "", (value) => changed("kind", value));
  const sourceSelect = h("select", { class: "field", "aria-label": "Source" });
  options(sourceSelect, [["", "Toutes les sources"], ...Object.entries(SOURCE_LABELS).map(([value, label]) => [value, capitalized(label)])], "");
  sourceSelect.addEventListener("change", () => changed("source", sourceSelect.value));
  const serverSelect = h("select", { class: "field", "aria-label": "Serveur" });
  options(serverSelect, [["", "Tous les serveurs"]], "");
  serverSelect.addEventListener("change", () => changed("server", serverSelect.value));
  const periodSelect = h("select", { class: "field", "aria-label": "Période" });
  options(periodSelect, PERIOD_OPTIONS, "");
  periodSelect.addEventListener("change", () => changed("period", periodSelect.value));
  const sortSelect = h("select", { class: "field", "aria-label": "Tri" });
  options(sortSelect, SORT_OPTIONS, sort);
  sortSelect.addEventListener("change", () => {
    sort = sortSelect.value;
    page = 1;
    void explore();
  });
  const resetButton = h("button", { type: "button", class: "button small", hidden: true, onclick: () => resetFilters() }, icon("refresh", 15), h("span", { text: "Réinitialiser" }));
  const filterRow = h("div", { class: "explore-filters" }, kindPicker, sourceSelect, serverSelect, periodSelect, resetButton);

  const summary = h("div", { class: "explore-summary" });
  const actionsHolder = h("div", { class: "toolbar" });
  const tableHolder = h("div", { class: "explore-table" });
  const pager = h("div", { class: "explore-pager" });
  const explorer = card({ title: "Explorer la collecte", sub: "Chercher, filtrer, trier et supprimer n'importe quel nom relevé", className: "explorer" },
    searchBar, filterRow, h("div", { class: "explore-head" }, summary, sortSelect, h("div", { class: "spacer" }), actionsHolder), tableHolder, pager);

  const detailHolder = h("div");
  const ignoredList = h("div", { class: "list" });
  const ignoredCard = card({ title: "Ne plus relever", sub: "Personnes que le bot ignore : aucun nom n'est plus jamais gardé pour elles" }, ignoredList);
  ignoredCard.element.hidden = true;

  const recentList = h("div", { class: "list", style: { maxHeight: "760px", overflowY: "auto", paddingRight: "4px" } });
  const latest = card({ title: "Derniers relevés", sub: "Noms vus pour la première fois, du plus récent au plus ancien" }, recentList);

  const scanButton = actionButton({ label: "Scanner maintenant", iconName: "refresh", className: "primary", run: async () => {
    if ((await ctx.act("collect.scan")).ok) reload();
  } });
  const backupButton = actionButton({ label: "Sauvegarder la base", iconName: "database", run: () => ctx.act("collect.backup") });

  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Collecte" }), h("div", { class: "spacer" }), h("div", { class: "toolbar" }, backupButton, scanButton)),
    h("div", { class: "grid stats" }, Object.values(tiles).map((tile) => tile.element)),
    explorer.element,
    h("div", { class: "grid split", style: { alignItems: "start" } }, h("div", { class: "grid", style: { alignContent: "start" } }, detailHolder, ignoredCard.element, accounts.element, health.element), latest.element),
    growth.element);

  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || element.closest("[hidden]") || element.hidden) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  });
  searchInput.addEventListener("input", () => {
    clearSearch.hidden = !searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => changed("q", searchInput.value.trim()), SEARCH_DELAY_MS);
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      clearTimeout(searchTimer);
      changed("q", searchInput.value.trim());
    }
    if (event.key === "Escape" && searchInput.value) {
      event.preventDefault();
      searchInput.value = "";
      clearSearch.hidden = true;
      changed("q", "");
    }
  });

  function filtering() {
    return Object.values(filters).some(Boolean);
  }

  function changed(key, value) {
    if (filters[key] === value) return;
    filters[key] = value;
    page = 1;
    void explore();
  }

  function resetFilters() {
    Object.assign(filters, { q: "", kind: "", source: "", server: "", period: "" });
    searchInput.value = "";
    clearSearch.hidden = true;
    for (const button of kindPicker.querySelectorAll("button")) button.classList.toggle("on", button.textContent === "Tout");
    sourceSelect.value = "";
    serverSelect.value = "";
    periodSelect.value = "";
    page = 1;
    void explore();
  }

  function query() {
    const params = new URLSearchParams({ page: String(page), sort });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    return params;
  }

  async function explore() {
    const ticket = ++exploreToken;
    if (filters.q && !/^\d{15,21}$/.test(filters.q) && filters.q.replace(/\s/g, "").length < 2) return;
    tableHolder.classList.add("loading");
    const result = await read(`/api/collect/explore?${query()}`);
    if (ticket !== exploreToken) return;
    tableHolder.classList.remove("loading");
    if (!result) return;
    explored = result;
    page = result.page;
    selected.clear();
    renderExplorer();
  }

  function personName(person) {
    return person.name ?? (person.handle ? `@${person.handle}` : person.id);
  }

  function rowOf(row) {
    const box = h("input", { type: "checkbox", class: "check", "aria-label": `Sélectionner ${row.label}` });
    box.checked = selected.has(row.id);
    const line = h("tr", { class: box.checked ? "picked" : "" });
    box.addEventListener("change", () => {
      if (box.checked) selected.set(row.id, { id: row.id, userId: row.userId });
      else selected.delete(row.id);
      line.classList.toggle("picked", box.checked);
      renderActions();
    });
    const remove = actionButton({ label: "", iconName: "trash", className: "small ghost danger icon-only", confirm: "Sûr ?", run: () => removeEntries([{ id: row.id, userId: row.userId }]) });
    remove.title = "Supprimer ce nom";
    return fill(line,
      h("td", { class: "check-cell" }, box),
      h("td", {}, h("div", { class: "person-name", text: row.label }), h("div", { class: "row-sub", text: kindLabel(row) })),
      h("td", {}, h("button", { type: "button", class: "explore-person", title: "Ouvrir sa fiche de collecte", onclick: () => open(row.userId) },
        avatar(row.person, 28),
        h("span", { class: "explore-person-name", text: personName(row.person) }),
        row.person.ignored ? chip("ignoré", "") : null)),
      h("td", {}, sourceChip(row.source)),
      h("td", { class: "muted nowrap", text: stamp(row.firstSeen) }),
      h("td", { class: "muted nowrap", text: stamp(row.lastSeen) }),
      h("td", { class: "row-tools" }, remove));
  }

  function renderExplorer() {
    if (!explored) return;
    resetButton.hidden = !filtering() && sort === "recent";
    const { total, people, pages } = explored;
    fill(summary,
      h("strong", { text: number(total) }), ` nom${total > 1 ? "s" : ""}`,
      total ? [" · ", h("strong", { text: number(people) }), ` personne${people > 1 ? "s" : ""}`] : null,
      pages > 1 ? ` · page ${number(explored.page)} sur ${number(pages)}` : null);
    if (!explored.rows.length) {
      fill(tableHolder, emptyState("search", filtering() ? "Aucun nom ne correspond à cette recherche." : "Aucun nom relevé pour l'instant."));
    } else {
      const all = h("input", { type: "checkbox", class: "check", "aria-label": "Tout sélectionner sur cette page" });
      all.checked = explored.rows.every((row) => selected.has(row.id));
      all.addEventListener("change", () => {
        for (const row of explored.rows) {
          if (all.checked) selected.set(row.id, { id: row.id, userId: row.userId });
          else selected.delete(row.id);
        }
        renderExplorer();
      });
      fill(tableHolder, h("table", { class: "table" },
        h("thead", {}, h("tr", {}, h("th", { class: "check-cell" }, all), ["Nom", "Personne", "Source", "Première fois", "Dernière fois"].map((label) => h("th", { text: label })), h("th", { class: "row-tools" }))),
        h("tbody", {}, explored.rows.map(rowOf))));
    }
    fill(pager, pages > 1 ? [
      h("button", { type: "button", class: "button small", disabled: explored.page <= 1, onclick: () => turn(-1) }, icon("back", 15), h("span", { text: "Précédente" })),
      h("span", { class: "row-sub", text: `${number(explored.page)} / ${number(pages)}` }),
      h("button", { type: "button", class: "button small", disabled: explored.page >= pages, onclick: () => turn(1) }, h("span", { text: "Suivante" }), icon("forward", 15)),
    ] : null);
    renderActions();
  }

  function turn(step) {
    page = Math.max(1, Math.min(explored.pages, explored.page + step));
    void explore();
    explorer.element.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderActions() {
    if (!explored) return;
    const parts = [];
    const trash = explored.trash;
    if (trash) {
      parts.push(actionButton({ label: `Annuler la suppression (${number(trash.count)})`, iconName: "back", className: "small", run: async () => {
        if ((await ctx.act("collect.undo")).ok) reload();
      } }));
    }
    if (selected.size) {
      parts.push(actionButton({ label: `Supprimer la sélection (${number(selected.size)})`, iconName: "trash", className: "small danger", confirm: `Supprimer ${number(selected.size)} nom${selected.size > 1 ? "s" : ""} ?`, run: () => removeEntries([...selected.values()]) }));
    }
    if (explored.total) {
      const everything = !filtering();
      parts.push(actionButton({
        label: everything ? "Tout effacer" : `Supprimer les ${number(explored.total)} résultats`,
        iconName: "trash",
        className: "small danger",
        confirm: everything ? `Effacer les ${number(explored.total)} noms de la collecte ?` : `Effacer ces ${number(explored.total)} noms ?`,
        run: async () => {
          const result = await ctx.act("collect.removeMatching", { filters: { ...filters }, expected: explored.total, all: everything });
          if (result.ok) reload();
        },
      }));
    }
    fill(actionsHolder, parts);
  }

  async function removeEntries(entries) {
    if ((await ctx.act("collect.removeEntries", { entries })).ok) reload();
  }

  function reload() {
    statsAt = 0;
    recentAt = 0;
    void refresh();
    void explore();
    void manage();
    if (openedId) void open(openedId, false);
  }

  async function manage() {
    const result = await read("/api/collect/manage");
    if (!result) return;
    managed = result;
    options(serverSelect, [["", "Tous les serveurs"], ...result.servers.map((server) => [server.id, `${server.name} (${number(server.total)})`])], filters.server);
    if (filters.server && serverSelect.value !== filters.server) changed("server", "");
    renderIgnored();
  }

  function renderIgnored() {
    const list = managed?.ignored ?? [];
    ignoredCard.element.hidden = list.length === 0;
    fill(ignoredList, list.map((person) => h("div", { class: "row" },
      avatar(person, 32),
      h("div", { class: "row-main" },
        h("div", { class: "row-title", text: personName(person) }),
        h("div", { class: "row-sub", text: `${person.id} · ignoré ${ago(person.addedAt, ctx.now())}` })),
      h("div", { class: "row-end" }, actionButton({ label: "Relever de nouveau", iconName: "refresh", className: "small", run: async () => {
        if ((await ctx.act("collect.unignore", { id: person.id })).ok) reload();
      } })))));
  }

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

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast("ID copié.");
    } catch {
      ctx.toast("Copie impossible dans ce navigateur.", "error");
    }
  }

  function closeDetail() {
    openedId = null;
    fill(detailHolder);
  }

  async function open(id, scroll = true) {
    openedId = id;
    const person = await read(`/api/collect/person?id=${encodeURIComponent(id)}`, { quiet: !scroll });
    if (!person) {
      if (openedId === id) closeDetail();
      return;
    }
    if (openedId !== id) return;
    const rows = person.history.map((entry) => h("tr", {},
      h("td", {}, h("div", { class: "person-name", text: entry.label }), h("div", { class: "row-sub", text: kindLabel(entry) })),
      h("td", {}, sourceChip(entry.source)),
      h("td", { class: "muted", text: stamp(entry.firstSeen) }),
      h("td", { class: "muted", text: stamp(entry.lastSeen) })));
    const showAll = h("button", { type: "button", class: "button small", onclick: () => {
      searchInput.value = id;
      clearSearch.hidden = false;
      changed("q", id);
      explorer.element.scrollIntoView({ behavior: "smooth", block: "start" });
    } }, icon("search", 15), h("span", { text: "Dans l'explorateur" }));
    const forget = person.history.length ? actionButton({ label: "Oublier ces noms", iconName: "trash", className: "small danger", confirm: "Effacer ses noms ?", run: async () => {
      if ((await ctx.act("collect.forget", { id })).ok) reload();
    } }) : null;
    const ignore = person.ignored
      ? actionButton({ label: "Relever de nouveau", iconName: "refresh", className: "small", run: async () => {
        if ((await ctx.act("collect.unignore", { id })).ok) reload();
      } })
      : actionButton({ label: "Ne plus relever", iconName: "ban", className: "small danger", confirm: "Oublier et ignorer ?", run: async () => {
        if ((await ctx.act("collect.ignore", { id })).ok) reload();
      } });
    const tools = h("div", { class: "toolbar" },
      h("button", { type: "button", class: "button small mono", title: "Copier l'ID", onclick: () => copy(person.id) }, person.id),
      h("button", { type: "button", class: "icon-button", title: "Fermer", "aria-label": "Fermer", onclick: closeDetail }, icon("close", 16)));
    const facts = h("dl", { class: "kv", style: { margin: "6px 0 14px" } },
      h("dt", { text: "Compte créé" }), h("dd", { text: person.createdAt ? date(person.createdAt) : "—" }),
      h("dt", { text: "Suivi depuis" }), h("dd", { text: person.firstSeen ? stamp(person.firstSeen) : "—" }),
      h("dt", { text: "Vu pour la dernière fois" }), h("dd", { text: person.lastSeen ? ago(person.lastSeen, ctx.now()) : "—" }),
      h("dt", { text: "Noms relevés" }), h("dd", { text: number(person.history.length) }));
    const { element: box } = card({ title: person.name ?? person.handle ?? person.id, sub: person.ignored ? "Ignoré : plus aucun nom n'est relevé" : person.handle ? `@${person.handle}` : "Historique des noms", tools },
      h("div", { style: { display: "flex", gap: "18px", alignItems: "center" } }, avatar(person, 56), h("div", { style: { flex: "1", minWidth: "0" } }, facts)),
      h("div", { class: "toolbar", style: { marginBottom: "14px" } }, showAll, forget, ignore),
      rows.length ? h("table", { class: "table" },
        h("thead", {}, h("tr", {}, ["Nom", "Source", "Première fois", "Dernière fois"].map((label) => h("th", { text: label })))),
        h("tbody", {}, rows)) : emptyState("database", "Aucun nom gardé."));
    fill(detailHolder, box);
    if (scroll) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
        void manage();
        void explore();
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
