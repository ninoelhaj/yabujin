import { fill, h, matches } from "../lib/dom.js";
import { clock, number } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { KINDS, card, emptyState, tabs } from "../lib/ui.js";

const FILTERS = [
  { id: "all", label: "Tout" },
  { id: "command", label: "Commandes" },
  { id: "play", label: "Lecture" },
  { id: "voice", label: "Vocal" },
  { id: "warn", label: "Avertissements" },
  { id: "error", label: "Erreurs" },
  { id: "info", label: "Infos" },
];
const MAX_ROWS = 600;

function row(entry, fresh = false) {
  const kind = KINDS[entry.kind] ?? KINDS.info;
  return h("div", { class: `log-row${fresh ? " fresh" : ""}`, title: new Date(entry.at).toLocaleString("fr-FR") },
    h("span", { class: "log-time", text: clock(entry.at) }),
    h("span", { class: "log-kind", vars: { "--tone": kind.tone }, title: kind.label }, icon(kind.icon, 16)),
    h("span", { class: "log-who", text: entry.who || "—" }),
    h("span", { class: "log-text" }, entry.action, entry.detail ? h("span", { class: "log-detail", text: ` · ${entry.detail}` }) : null));
}

export function createJournal(ctx) {
  let filter = "all";
  let paused = false;
  let missed = 0;
  const list = h("div", { class: "list log" });
  const pauseLabel = h("span", { text: "Pause" });
  const pauseIcon = h("span");
  const pause = h("button", { type: "button", class: "button", onclick: () => {
    paused = !paused;
    missed = 0;
    renderPause();
    if (!paused) render();
  } }, pauseIcon, pauseLabel);
  const filterTabs = tabs(FILTERS, (id) => {
    filter = id;
    render();
  });
  filterTabs.select("all");
  const panel = card({}, list);
  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Événements" }), h("div", { class: "spacer" }), pause),
    h("div", { class: "toolbar" }, filterTabs.element),
    panel.element);

  function renderPause() {
    fill(pauseIcon, icon(paused ? "resume" : "pause", 17));
    pauseLabel.textContent = paused ? (missed ? `Reprendre · ${number(missed)} nouveaux` : "Reprendre") : "Pause";
    pause.classList.toggle("primary", paused);
  }
  renderPause();

  function visible(entry) {
    return (filter === "all" || entry.kind === filter)
      && matches(ctx.store.query, entry.who, entry.action, entry.detail);
  }

  function counts() {
    const values = { all: ctx.store.entries.length };
    for (const entry of ctx.store.entries) values[entry.kind] = (values[entry.kind] ?? 0) + 1;
    filterTabs.counts(values);
  }

  function render() {
    counts();
    const entries = ctx.store.entries.filter(visible).reverse().slice(0, MAX_ROWS);
    if (!entries.length) {
      fill(list, emptyState("journal", ctx.store.query || filter !== "all" ? "Aucun événement ne correspond." : "Le journal est vide pour l'instant."));
      return;
    }
    fill(list, entries.map((entry) => row(entry)));
  }

  function add(entry) {
    counts();
    if (!visible(entry)) return;
    if (paused) {
      missed += 1;
      renderPause();
      return;
    }
    if (list.firstElementChild?.classList.contains("empty")) list.replaceChildren();
    list.prepend(row(entry, true));
    while (list.children.length > MAX_ROWS) list.lastElementChild.remove();
  }

  return {
    element,
    subtitle: () => `${number(ctx.store.entries.length)} événements gardés en mémoire · les plus récents en haut`,
    badge: () => null,
    update(reason, payload) {
      if (reason === "entry") add(payload);
      else if (reason === "show" || reason === "entries" || reason === "query") {
        if (!paused || reason !== "entries") render();
      }
    },
  };
}
