import { areaChart } from "../lib/charts.js";
import { avatar, fill, h } from "../lib/dom.js";
import { ago, day, delta, hour, number, span, stamp } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { KINDS, TONES, card, emptyState, segmented, signature, statCard } from "../lib/ui.js";

const RANGES = {
  "24h": { label: "24 heures", buckets: 144, group: 3 },
  "7d": { label: "7 jours", buckets: 1008, group: 12 },
};
const DAY_BUCKETS = 144;
function sum(values, from, to) {
  let total = 0;
  for (let index = Math.max(0, from); index < Math.min(values.length, to); index += 1) total += values[index];
  return total;
}

function grouped(values, from, count, group) {
  const result = [];
  for (let index = from; index < from + count; index += group) result.push(sum(values, index, index + group));
  return result;
}

export function createOverview(ctx) {
  let range = "24h";
  const stats = {
    play: statCard({ title: "Titres joués", sub: "Musique et vidéos", tone: TONES.green, iconName: "music" }),
    command: statCard({ title: "Commandes", sub: "Owners et membres", tone: TONES.orange, iconName: "send" }),
    warn: statCard({ title: "Avertissements", sub: "Refus, spam, lenteurs", tone: TONES.accent, iconName: "alert" }),
    error: statCard({ title: "Erreurs", sub: "Lectures ratées, plantages", tone: TONES.rose, iconName: "ban" }),
  };

  const legend = h("div", { class: "legend" },
    h("span", {}, h("span", { class: "dot", vars: { "--tone": TONES.accent } }), "Commandes"),
    h("span", {}, h("span", { class: "dot", vars: { "--tone": TONES.rose } }), "Titres joués"));
  let labels = { start: 0, step: 0 };
  const chart = areaChart({
    height: 290,
    format: (value) => number(Math.round(value)),
    describe: (index) => {
      const from = labels.start + index * labels.step;
      return range === "24h" ? `${hour(from)} – ${hour(from + labels.step)}` : `${day(from)} · ${hour(from)} – ${hour(from + labels.step)}`;
    },
    axis: (index, full) => {
      const at = labels.start + index * labels.step;
      return range === "24h" ? hour(at) : full ? `${day(at)} ${hour(at)}` : day(at);
    },
  });
  const chartTotal = h("div", { class: "value", text: "—" });
  const chartRange = h("div", { class: "label" });
  const activity = card({
    title: "Activité",
    sub: "Commandes et titres joués",
    tools: segmented([["24h", "24 h"], ["7d", "7 j"]], range, (value) => {
      range = value;
      renderActivity();
    }),
  }, legend, chart.element, h("div", { class: "chart-foot" },
    h("div", {}, h("div", { class: "label", text: "Total sur la période" }), chartTotal),
    h("div", { class: "right" }, h("div", { class: "label", text: "Période" }), chartRange)));
  legend.style.marginBottom = "14px";

  const accountList = h("div", { class: "list" });
  const accounts = card({ title: "Comptes", sub: "État de chaque compte Discord" }, accountList);
  const eventList = h("div", { class: "list" });
  const events = card({ title: "Derniers événements", sub: "Ce qui vient de se passer", tools: h("a", { class: "button small", href: "#/journal" }, "Tout voir") }, eventList);

  const facts = {
    online: h("b", { text: "—" }),
    guilds: h("b", { text: "—" }),
    voice: h("b", { text: "—" }),
    uptime: h("b", { text: "—" }),
  };
  const fact = (value, label) => h("div", { class: "welcome-fact" }, value, h("span", { text: label }));
  const welcome = h("section", { class: "welcome" },
    h("div", { class: "welcome-art", "aria-hidden": "true" }),
    h("div", { class: "welcome-text" },
      h("div", { class: "welcome-kicker", text: "Panneau owner · 24 dernières heures" }),
      h("h1", { class: "welcome-title", text: "Yabujin" }),
      h("p", { class: "welcome-lead", text: "Musique, vidéo et Go Live en vocal, fiches info détaillées, prevnames et garde anti-spam. Tout ce que font tes comptes, en direct." }),
      h("div", { class: "welcome-facts" },
        fact(facts.online, "en ligne"),
        fact(facts.guilds, "serveurs"),
        fact(facts.voice, "en vocal"),
        fact(facts.uptime, "depuis"))),
    h("div", { class: "welcome-brush", "aria-hidden": "true", text: "YABUJIN" }));

  const element = h("div", {},
    welcome,
    h("div", { class: "grid stats" }, Object.values(stats).map((stat) => stat.element)),
    h("div", { class: "grid split" }, activity.element, accounts.element),
    h("div", { class: "grid" }, events.element));

  function renderStats() {
    const data = ctx.store.activity;
    if (!data) return;
    const size = data.series.command.length;
    for (const [kind, stat] of Object.entries(stats)) {
      const values = data.series[kind];
      const last = sum(values, size - DAY_BUCKETS, size);
      const before = sum(values, size - 2 * DAY_BUCKETS, size - DAY_BUCKETS);
      const change = delta(last, before);
      stat.set({
        text: number(last),
        delta: change,
        note: "vs veille",
        spark: grouped(values, size - DAY_BUCKETS, DAY_BUCKETS, 6),
      });
    }
  }

  function renderActivity() {
    const data = ctx.store.activity;
    if (!data) return;
    const { buckets, group } = RANGES[range];
    const size = data.series.command.length;
    const from = size - buckets;
    labels = { start: data.start + from * data.bucketMs, step: group * data.bucketMs };
    const commands = grouped(data.series.command, from, buckets, group);
    const plays = grouped(data.series.play, from, buckets, group);
    chart.update([
      { name: "Commandes", color: TONES.accent, values: commands, fillOpacity: 0.26 },
      { name: "Titres joués", color: TONES.rose, values: plays, fillOpacity: 0.3 },
    ]);
    const total = commands.reduce((a, b) => a + b, 0) + plays.reduce((a, b) => a + b, 0);
    chartTotal.textContent = `${number(total)} actions`;
    chartRange.textContent = `${stamp(labels.start)} → ${stamp(data.start + size * data.bucketMs)}`;
    fill(activity.subLine, "Commandes et titres joués · ", RANGES[range].label);
  }

  function renderWelcome() {
    const snapshot = ctx.store.snapshot;
    if (!snapshot) return;
    const list = snapshot.accounts ?? [];
    facts.online.textContent = `${number(list.filter((account) => account.online).length)}/${number(list.length)}`;
    facts.guilds.textContent = number(list.reduce((total, account) => total + (account.guilds ?? 0), 0));
    facts.voice.textContent = number(list.filter((account) => account.voice).length);
    facts.uptime.textContent = span(ctx.now() - snapshot.startedAt);
  }

  let accountsSignature = "";
  function renderAccounts() {
    const list = ctx.store.snapshot?.accounts ?? [];
    const next = signature(list.map((account) => [account.id, account.name, account.avatar, account.online, account.ping, account.voice, account.player.current?.title]));
    if (next === accountsSignature) return;
    accountsSignature = next;
    if (!list.length) return fill(accountList, emptyState("users", "Aucun compte connecté pour l'instant."));
    fill(accountList, list.map((account) => {
      const playing = account.player.current;
      const where = !account.online ? "hors ligne" : account.voice ? account.voice.place : "libre";
      const tone = !account.online ? TONES.rose : playing ? TONES.accent : account.voice ? TONES.sky : TONES.green;
      return h("div", { class: "row" },
        avatar(account, 36),
        h("div", { class: "row-main" },
          h("div", { class: "row-title", text: account.name }),
          h("div", { class: "row-sub", text: playing ? `♪ ${playing.title}` : where })),
        h("div", { class: "row-end" },
          account.ping !== null ? h("span", { class: "mono", text: `${account.ping} ms` }) : null,
          h("span", { class: "dot", vars: { "--tone": tone }, title: where })));
    }));
  }

  let eventsSignature = "";
  function renderEvents() {
    const list = ctx.store.entries.slice(-7).reverse();
    const next = signature(list.map((entry) => entry.id));
    if (next === eventsSignature) return;
    eventsSignature = next;
    if (!list.length) return fill(eventList, emptyState("journal", "Rien pour l'instant."));
    fill(eventList, list.map((entry) => {
      const kind = KINDS[entry.kind] ?? KINDS.info;
      return h("div", { class: "row" },
        h("span", { class: "log-kind", vars: { "--tone": kind.tone } }, icon(kind.icon, 16)),
        h("div", { class: "row-main" },
          h("div", { class: "row-title", text: [entry.who, entry.action].filter(Boolean).join(" · ") }),
          entry.detail ? h("div", { class: "row-sub", text: entry.detail }) : null),
        h("div", { class: "row-end" }, h("span", { dataset: { ago: String(entry.at) }, text: ago(entry.at, ctx.now()) })));
    }));
  }

  return {
    element,
    subtitle: () => "Tout Yabujin en direct : comptes, activité, vocal",
    badge: () => {
      const voice = (ctx.store.snapshot?.accounts ?? []).filter((account) => account.voice).length;
      return voice ? h("span", { class: "badge live" }, h("span", { class: "dot" }), `${voice} en vocal`) : null;
    },
    update(reason) {
      if (reason === "show" || reason === "activity") {
        renderStats();
        renderActivity();
      }
      if (reason === "show" || reason === "snapshot" || reason === "tick") {
        renderWelcome();
      }
      if (reason === "show" || reason === "snapshot") {
        renderAccounts();
      }
      if (reason === "show" || reason === "entries" || reason === "entry") renderEvents();
    },
  };
}
