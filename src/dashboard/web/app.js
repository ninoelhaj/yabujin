import { gauge } from "./lib/charts.js";
import { fill, h } from "./lib/dom.js";
import { ago, number, span } from "./lib/format.js";
import { icon } from "./lib/icons.js";
import { TONES } from "./lib/ui.js";
import { createAccess } from "./pages/access.js";
import { createAccounts } from "./pages/accounts.js";
import { createCollect } from "./pages/collect.js";
import { createImages } from "./pages/images.js";
import { createJournal } from "./pages/journal.js";
import { createOverview } from "./pages/overview.js";
import { createPlayers } from "./pages/players.js";
import { createSettings } from "./pages/settings.js";
import { createSystem } from "./pages/system.js";
import { createVault } from "./pages/vault.js";

const PAGES = [
  { id: "overview", label: "Vue d'ensemble", icon: "home", group: "Général", create: createOverview },
  { id: "players", label: "Lecture", icon: "music", group: "Général", create: createPlayers },
  { id: "journal", label: "Journal", icon: "journal", group: "Général", create: createJournal },
  { id: "access", label: "Accès", icon: "shield", group: "Gestion", create: createAccess },
  { id: "collect", label: "Collecte", icon: "database", group: "Gestion", create: createCollect },
  { id: "accounts", label: "Comptes", icon: "users", group: "Gestion", create: createAccounts },
  { id: "vault", label: "Coffre", icon: "lock", group: "Gestion", create: createVault },
  { id: "images", label: "Images", icon: "folder", group: "Gestion", create: createImages },
  { id: "system", label: "Système", icon: "cpu", group: "Machine", create: createSystem },
  { id: "settings", label: "Réglages", icon: "sliders", group: "Machine", create: createSettings },
];
const MAX_ENTRIES = 600;
const HISTORY_POINTS = 90;
const RETRY_MS = 3_000;
const COLLAPSED_KEY = "yabujin.sidebar.collapsed";

const store = {
  snapshot: null,
  activity: null,
  entries: [],
  history: { cpu: [], lag: [], memory: [] },
  query: "",
  connected: false,
  offset: 0,
  receivedAt: 0,
  unseenErrors: 0,
};

const root = document.getElementById("app");
const toasts = document.getElementById("toasts");
const overlay = document.getElementById("overlay");
const instances = new Map();
let current = null;
let source = null;

function now() {
  return Date.now() + store.offset;
}

function toast(message, tone = "ok") {
  if (!message) return;
  const color = tone === "ok" ? TONES.green : tone === "warn" ? TONES.orange : TONES.rose;
  const element = h("div", { class: "toast", vars: { "--tone": color }, role: "status" },
    icon(tone === "ok" ? "check" : "alert", 18), h("span", { text: message }));
  toasts.append(element);
  while (toasts.children.length > 4) toasts.firstElementChild.remove();
  setTimeout(() => {
    element.classList.add("leaving");
    setTimeout(() => element.remove(), 260);
  }, tone === "ok" ? 3_200 : 5_200);
}

async function act(name, payload = {}) {
  try {
    const response = await fetch("/api/action", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-yabujin": "1" },
      body: JSON.stringify({ name, payload }),
    });
    if (response.status === 401) {
      overlay.hidden = false;
      return { ok: false };
    }
    const result = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
    toast(result.ok ? result.message : result.error, result.ok ? "ok" : "error");
    return result;
  } catch {
    toast("Bot injoignable : il redémarre peut-être.", "error");
    return { ok: false };
  }
}

const context = { store, act, toast, now, navigate: (id) => { location.hash = `#/${id}`; }, clearQuery: () => setQuery("") };

const navLinks = new Map();
const badges = new Map();
const searchInput = h("input", { type: "search", placeholder: "Rechercher…", autocomplete: "off", spellcheck: "false", "aria-label": "Rechercher" });
const footHolder = h("div");
const footValue = h("div", { class: "foot-value" });
const footLabel = h("div", { class: "foot-label" });

function buildSidebar() {
  const groups = new Map();
  for (const page of PAGES) {
    if (!groups.has(page.group)) groups.set(page.group, []);
    const badge = h("span", { class: "badge", hidden: true });
    const link = h("a", { class: "nav-item", href: `#/${page.id}`, title: page.label },
      icon(page.icon, 22), h("span", { class: "nav-text", text: page.label }), badge);
    navLinks.set(page.id, link);
    badges.set(page.id, badge);
    groups.get(page.group).push(link);
  }
  const collapse = h("button", { type: "button", class: "icon-button", title: "Réduire le menu", "aria-label": "Réduire le menu", onclick: () => {
    const collapsed = root.classList.toggle("collapsed");
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {}
  } }, icon("panel", 18));
  return h("aside", { class: "sidebar glass" },
    h("div", { class: "brand" },
      h("div", { class: "brand-mark" }),
      h("div", { class: "brand-text" }, h("div", { class: "brand-name", text: "Yabujin" }), h("div", { class: "brand-sub", text: "Panneau owner" })),
      collapse),
    h("label", { class: "search" }, icon("search", 18), searchInput, h("span", { class: "kbd", text: "Ctrl K" })),
    h("nav", { class: "nav" }, [...groups].map(([label, links]) => h("div", { class: "nav-group" }, h("div", { class: "nav-label", text: label }), links))),
    h("div", { class: "sidebar-foot" }, footHolder, footValue, footLabel));
}

const topIcon = h("div", { class: "topbar-icon" });
const topTitle = h("div", { class: "topbar-title" });
const topSub = h("div", { class: "topbar-sub" });
const filterHolder = h("div");
const statusPill = h("div", { class: "status off" }, h("span", { class: "dot" }), h("span", { text: "Connexion…" }));
const content = h("div", { class: "content" });

function buildMain() {
  return h("main", { class: "main glass" },
    h("header", { class: "topbar" }, topIcon, h("div", { class: "topbar-text" }, topTitle, topSub), filterHolder, statusPill),
    content);
}

function renderTopbar() {
  if (!current) return;
  const page = PAGES.find((entry) => entry.id === current);
  const instance = instances.get(current);
  fill(topIcon, icon(page.icon, 24));
  fill(topTitle, page.label, instance.badge?.() ?? null);
  topSub.textContent = instance.subtitle?.() ?? "";
  fill(filterHolder, store.query ? h("span", { class: "filter-chip" }, icon("search", 15), h("span", { text: `« ${store.query} »` }),
    h("button", { type: "button", title: "Effacer le filtre", "aria-label": "Effacer le filtre", onclick: () => setQuery("") }, icon("close", 15))) : null);
}

function renderStatus() {
  statusPill.classList.toggle("off", !store.connected);
  fill(statusPill, h("span", { class: "dot" }), h("span", { text: store.connected ? "En direct" : "Reconnexion…" }));
}

function renderSidebarState() {
  const snapshot = store.snapshot;
  const accounts = snapshot?.accounts ?? [];
  const playing = accounts.filter((account) => account.player.current).length;
  setBadge("players", playing ? [h("span", { class: "dot" }), String(playing)] : null, "live");
  setBadge("journal", store.unseenErrors ? String(Math.min(99, store.unseenErrors)) : null, "alert");
  const online = accounts.filter((account) => account.online).length;
  fill(footHolder, gauge(accounts.length ? online / accounts.length : 0, online ? TONES.accent : "#ffffff", { size: 150 }));
  fill(footValue, number(online), h("small", { text: ` / ${number(accounts.length)}` }));
  footLabel.textContent = snapshot ? `comptes en ligne · depuis ${span(now() - snapshot.startedAt)}` : "en attente du bot";
}

function setBadge(id, value, tone) {
  const badge = badges.get(id);
  if (!value) {
    badge.hidden = true;
    return;
  }
  badge.hidden = false;
  badge.className = `badge ${tone}`;
  fill(badge, value);
}

function show(id) {
  const page = PAGES.find((entry) => entry.id === id) ?? PAGES[0];
  if (!instances.has(page.id)) {
    const instance = page.create(context);
    instance.element.classList.add("page");
    instances.set(page.id, instance);
    content.append(instance.element);
  }
  for (const [key, instance] of instances) instance.element.hidden = key !== page.id;
  for (const [key, link] of navLinks) {
    link.classList.toggle("active", key === page.id);
    if (key === page.id) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  current = page.id;
  if (current === "journal") store.unseenErrors = 0;
  content.scrollTop = 0;
  instances.get(current).update("show");
  renderTopbar();
  renderSidebarState();
  document.title = `${page.label} · Yabujin`;
}

function dispatch(reason, payload) {
  if (current) {
    try {
      instances.get(current).update(reason, payload);
    } catch (error) {
      console.error(error);
    }
    renderTopbar();
  }
}

function setQuery(value) {
  const query = value.replace(/\s+/g, " ").trim().slice(0, 80);
  if (searchInput.value.trim() !== query) searchInput.value = query;
  if (query === store.query) return;
  store.query = query;
  dispatch("query");
}

function remember(snapshot) {
  const history = store.history;
  history.cpu.push(snapshot.system.cpu);
  history.lag.push(snapshot.system.lag);
  history.memory.push(snapshot.system.memory.rss);
  for (const list of Object.values(history)) {
    if (list.length > HISTORY_POINTS) list.splice(0, list.length - HISTORY_POINTS);
  }
}

function parse(event) {
  try {
    return JSON.parse(event.data);
  } catch {
    return null;
  }
}

function setConnected(value) {
  if (store.connected === value) return;
  store.connected = value;
  renderStatus();
}

async function checkSession() {
  try {
    const response = await fetch("/api/stream", { method: "HEAD", credentials: "same-origin", cache: "no-store" });
    if (response.status === 401) {
      overlay.hidden = false;
      return;
    }
  } catch {}
  setTimeout(connect, RETRY_MS);
}

function connect() {
  source?.close();
  source = new EventSource("/api/stream");
  source.addEventListener("open", () => {
    overlay.hidden = true;
    setConnected(true);
  });
  source.addEventListener("error", () => {
    setConnected(false);
    if (source.readyState === EventSource.CLOSED) checkSession();
  });
  source.addEventListener("snapshot", (event) => {
    const snapshot = parse(event);
    if (!snapshot) return;
    store.snapshot = snapshot;
    store.offset = snapshot.now - Date.now();
    store.receivedAt = Date.now();
    remember(snapshot);
    renderSidebarState();
    dispatch("snapshot");
  });
  source.addEventListener("history", (event) => {
    const list = parse(event);
    if (!Array.isArray(list)) return;
    store.entries = list.slice(-MAX_ENTRIES);
    dispatch("entries");
  });
  source.addEventListener("entry", (event) => {
    const entry = parse(event);
    if (!entry) return;
    store.entries.push(entry);
    if (store.entries.length > MAX_ENTRIES) store.entries.splice(0, store.entries.length - MAX_ENTRIES);
    if (entry.kind === "error" && current !== "journal") {
      store.unseenErrors += 1;
      renderSidebarState();
    }
    dispatch("entry", entry);
  });
  source.addEventListener("activity", (event) => {
    const activity = parse(event);
    if (!activity) return;
    store.activity = activity;
    dispatch("activity");
  });
}

function tick() {
  const at = now();
  for (const element of document.querySelectorAll("[data-ago]")) {
    element.textContent = ago(Number(element.dataset.ago), at);
  }
  dispatch("tick");
}

function start() {
  try {
    if (localStorage.getItem(COLLAPSED_KEY) === "1") root.classList.add("collapsed");
  } catch {}
  root.append(buildSidebar(), buildMain());
  renderStatus();
  searchInput.addEventListener("input", () => setQuery(searchInput.value));
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setQuery("");
      searchInput.blur();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (root.classList.contains("collapsed")) root.classList.remove("collapsed");
      searchInput.focus();
      searchInput.select();
    }
  });
  window.addEventListener("hashchange", () => show(location.hash.replace(/^#\//, "")));
  show(location.hash.replace(/^#\//, "") || "overview");
  connect();
  setInterval(tick, 1_000);
}

start();
