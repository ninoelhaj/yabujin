import { fill, h } from "../lib/dom.js";
import { ago, bytes, decimal, number, span } from "../lib/format.js";
import { TONES, card, chip, emptyState, signature, statCard } from "../lib/ui.js";

function pairs(list) {
  return h("dl", { class: "kv" }, list.flatMap(([label, value]) => [h("dt", { text: label }), h("dd", { title: String(value), text: String(value) })]));
}

const SOURCE_LABELS = { message: "messages", user: "profils", member: "membres", join: "arrivées", voice: "vocal", reaction: "réactions", typing: "frappe", lookup: "fiches", scan: "scans" };
const QUIET_MS = 15 * 60_000;

export function collectReport(collect, now = Date.now()) {
  if (!collect) return { tone: "orange", label: "Collecte inconnue", rows: [] };
  const backup = collect.backup;
  const quiet = !collect.lastEventAt || now - collect.lastEventAt > QUIET_MS;
  const status = collect.pending > 0
    ? { tone: "rose", label: `${number(collect.pending)} relevés en attente d'écriture` }
    : backup?.error
      ? { tone: "orange", label: "Sauvegarde ratée" }
      : quiet
        ? { tone: "orange", label: collect.lastEventAt ? `Calme depuis ${span(now - collect.lastEventAt)}` : "Aucun événement reçu" }
        : { tone: "green", label: "Collecte active" };
  const sources = Object.entries(collect.bySource ?? {}).sort((left, right) => right[1] - left[1]).map(([key, total]) => `${SOURCE_LABELS[key] ?? key} ${number(total)}`).join(" · ");
  const scan = collect.lastScan;
  const rows = [
    ["Relevés aujourd'hui", number(collect.written)],
    ["Par source", sources || "—"],
    ["Dernier événement", collect.lastEventAt ? ago(collect.lastEventAt, now) : "aucun"],
    ["Dernier scan", scan ? `${scan.reason} · ${ago(scan.at, now)} · ${number(scan.seen)} vus, ${number(scan.written)} écrits` : "pas encore"],
    ["En attente d'écriture", collect.dropped ? `${number(collect.pending)} · ${number(collect.dropped)} perdus` : number(collect.pending)],
    ["Sauvegarde du jour", backup?.last ? `${ago(backup.last.at, now)} · ${bytes(backup.last.size)} · ${backup.kept}/${backup.keep} gardées` : "aucune pour l'instant"],
  ];
  if (collect.restored) rows.push(["Repris au démarrage", number(collect.restored)]);
  if (collect.lastError) rows.push(["Dernière erreur d'écriture", `${collect.lastError} (${ago(collect.lastErrorAt, now)})`]);
  if (backup?.error) rows.push(["Erreur de sauvegarde", `${backup.error.message} (${ago(backup.error.at, now)})`]);
  return { ...status, rows };
}

export function createSystem(ctx) {
  const stats = {
    memory: statCard({ title: "Mémoire", sub: "Utilisée par le bot", tone: TONES.accent, iconName: "memory" }),
    cpu: statCard({ title: "Processeur", sub: "Part de la machine", tone: TONES.orange, iconName: "gauge" }),
    lag: statCard({ title: "Réactivité", sub: "Retard de la boucle Node", tone: TONES.sky, iconName: "wave" }),
    database: statCard({ title: "Base de données", sub: "SQLite + journal WAL", tone: TONES.green, iconName: "database" }),
  };
  const tools = h("div");
  const settings = h("div");
  const data = h("div");
  const collecting = h("div");
  let collectSignature = "";
  const body = h("div", { class: "grid", style: { gap: "22px" } },
    h("div", { class: "grid stats" }, Object.values(stats).map((stat) => stat.element)),
    h("div", { class: "grid halves" },
      card({ title: "Outils", sub: "Ce que le bot utilise sur ce PC" }, tools).element,
      card({ title: "Réglages actifs", sub: "Lus depuis .env au démarrage, sans les secrets" }, settings).element),
    card({ title: "Collecte", sub: "Relevés des pseudos, scans et sauvegarde quotidienne" }, collecting).element,
    card({ title: "Données", sub: "Contenu de la base" }, data).element);
  const holder = h("div");
  const element = h("div", {}, h("div", { class: "page-head" }, h("h1", { text: "Santé" }), h("div", { class: "spacer" })), holder);
  let slowSignature = "";

  function render() {
    const snapshot = ctx.store.snapshot;
    if (!snapshot) return fill(holder, emptyState("cpu", "En attente du bot."));
    if (holder.firstChild !== body) fill(holder, body);
    const { system, totals, access } = snapshot;
    const history = ctx.store.history;
    stats.memory.set({ text: bytes(system.memory.rss), note: `tas ${bytes(system.memory.heapUsed)} / ${bytes(system.memory.heapTotal)}`, ratio: system.memory.heapUsed / Math.max(1, system.memory.heapTotal) });
    stats.cpu.set({ text: decimal(system.cpu), suffix: " %", note: "moyenne sur 2 s", spark: history.cpu.length > 2 ? history.cpu.slice(-40) : null, sparkFloor: 25 });
    stats.lag.set({ text: number(Math.round(system.lag)), suffix: " ms", note: system.lag < 50 ? "fluide" : system.lag < 200 ? "léger ralenti" : "bot ralenti", spark: history.lag.length > 2 ? history.lag.slice(-40) : null, sparkFloor: 60 });
    stats.database.set({ text: bytes(system.database), note: "base + journal" });
    const report = collectReport(snapshot.collect, ctx.now());
    const collectNext = signature(report);
    if (collectNext !== collectSignature) {
      collectSignature = collectNext;
      fill(collecting, h("div", { class: "toolbar", style: { marginBottom: "12px" } }, chip(report.label, report.tone)), pairs(report.rows));
    }
    const next = signature([system.node, system.ffmpeg, system.extractor, system.encoder, system.hardware, system.settings, totals, access.whitelist.length, access.blacklist.length, Math.floor((ctx.now() - snapshot.startedAt) / 60_000)]);
    if (next === slowSignature) return;
    slowSignature = next;
    fill(tools,
      pairs([
        ["Node.js", system.node],
        ["ffmpeg", system.ffmpeg ?? "introuvable"],
        ["Extraction", system.extractor ?? "aucune"],
        ["Encodeur vidéo", system.encoder ?? "—"],
        ["Système", system.platform],
        ["Processus", `PID ${system.pid}`],
        ["En ligne depuis", span(ctx.now() - snapshot.startedAt)],
      ]),
      h("div", { class: "toolbar", style: { marginTop: "12px" } }, system.hardware ? chip("Encodage matériel", "green") : chip("Encodage logiciel", "orange")));
    fill(settings, pairs(system.settings));
    fill(data, pairs([
      ["Profils suivis (prevnames)", number(totals?.people ?? 0)],
      ["Owners", number(access.owners)],
      ["Whitelist", number(access.whitelist.length)],
      ["Blacklist", number(access.blacklist.length)],
    ]));
  }

  return {
    element,
    subtitle: () => {
      const system = ctx.store.snapshot?.system;
      return system ? `${system.platform} · Node ${system.node}` : "Santé du bot et de la machine";
    },
    badge: () => null,
    update(reason) {
      if (reason === "show" || reason === "snapshot") render();
    },
  };
}
