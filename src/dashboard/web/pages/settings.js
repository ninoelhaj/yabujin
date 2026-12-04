import { createControl } from "../lib/controls.js";
import { fill, h, matches } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { actionButton, card, chip, emptyState } from "../lib/ui.js";

const RESTART_TIMEOUT_MS = 60_000;
const SECRET_TYPES = new Set(["secret", "secret-list"]);

function same(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) return JSON.stringify(left ?? []) === JSON.stringify(right ?? []);
  return left === right;
}

function defaultText(field) {
  if (SECRET_TYPES.has(field.type)) return field.required ? "obligatoire" : "facultatif";
  if (field.type === "boolean") return `défaut : ${field.default ? "oui" : "non"}`;
  if (field.type === "integer") return field.default === null ? `défaut : ${field.defaultLabel ?? "auto"}` : `défaut : ${field.default}${field.unit ? ` ${field.unit}` : ""}`;
  if (field.type === "enum") return `défaut : ${field.options.find((option) => option.value === field.default)?.label ?? field.default}`;
  if (["ids", "list", "multi"].includes(field.type)) return field.emptyLabel ? `vide = ${field.emptyLabel}` : "facultatif";
  return field.default ? `défaut : ${field.default}` : "facultatif";
}

export function createSettings(ctx) {
  let data = null;
  let loading = null;
  let category = "discord";
  let restarting = null;
  let lastStart = null;
  const draft = new Map();
  const rows = new Map();
  const tiles = new Map();

  const categoryList = h("div", { class: "category-list" });
  const panel = h("div");
  const holder = h("div");
  const bannerText = h("div", { class: "grow" });
  const bannerAction = h("div");
  const banner = h("div", { class: "banner", hidden: true }, icon("refresh", 20), bannerText, bannerAction);
  const saveInfo = h("div", { class: "grow" });
  const saveButton = actionButton({ label: "Enregistrer", iconName: "check", className: "primary", run: () => save() });
  const saveBar = h("div", { class: "save-bar", hidden: true }, icon("sliders", 19), saveInfo,
    h("button", { type: "button", class: "button", onclick: () => discard() }, "Annuler"), saveButton);
  const restartScreen = h("div", { class: "overlay", hidden: true }, h("div", { class: "locked-card glass restart-screen" },
    h("div", { class: "spinner" }), h("h1", { text: "Redémarrage du bot" }), h("p", { text: "La page se reconnecte toute seule dès que Yabujin est relancé." })));
  document.body.append(restartScreen);

  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Réglages" }), chip(".env"), h("div", { class: "spacer" }),
      h("button", { type: "button", class: "button", onclick: () => load(true) }, icon("refresh", 16), "Relire le .env")),
    banner, holder, saveBar);

  window.addEventListener("beforeunload", (event) => {
    if (draft.size) event.preventDefault();
  });

  function field(key) {
    return data?.schema.fields.find((entry) => entry.key === key);
  }

  function current(entry) {
    const reading = data.values[entry.key];
    if (draft.has(entry.key)) {
      const value = draft.get(entry.key);
      return { value: value === null ? entry.default ?? (["ids", "list", "multi"].includes(entry.type) ? [] : null) : value, defined: value !== null };
    }
    return { value: reading.value, defined: reading.defined };
  }

  function currentTheme() {
    return current(field("REPLY_THEME")).value ?? "rouge";
  }

  function change(entry, value) {
    const reading = data.values[entry.key];
    if (SECRET_TYPES.has(entry.type)) {
      if (value === null && !reading.set) draft.delete(entry.key);
      else draft.set(entry.key, value);
    } else if (value === null ? !reading.defined : reading.defined && same(value, reading.value)) {
      draft.delete(entry.key);
    } else {
      draft.set(entry.key, value);
    }
    rows.get(entry.key)?.update();
    if (entry.key === "REPLY_THEME") {
      rows.get("REPLY_STYLE")?.control.refresh?.();
      rows.get("REPLY_ANIMATION")?.control.refresh?.();
      rows.get("REPLY_STYLE")?.update();
      rows.get("REPLY_ANIMATION")?.update();
    }
    renderTiles();
    renderSaveBar();
  }

  function buildRow(entry) {
    const badges = h("span", { class: "setting-head" });
    const reset = h("button", { type: "button", class: "link-button", onclick: () => change(entry, null) }, icon("refresh", 13), "Par défaut");
    const control = createControl(entry, (value) => change(entry, value), {
      currentTheme,
      running: () => data?.values[entry.key]?.running,
    });
    const element = h("div", { class: `setting${control.wide ? " wide" : ""}` },
      h("div", {},
        h("div", { class: "setting-head" }, h("span", { class: "setting-label", text: entry.label }), badges),
        entry.help ? h("div", { class: "setting-help", text: entry.help }) : null,
        h("div", { class: "setting-default" }, h("span", { class: "setting-key", text: entry.key }), ` · ${defaultText(entry)} `, reset),
        entry.image ? h("img", { class: "setting-thumb", src: `/api/media/${entry.image}`, alt: "" }) : null),
      control.element);
    return {
      element,
      control,
      update() {
        const reading = data.values[entry.key];
        const dirty = draft.has(entry.key);
        element.classList.toggle("dirty", dirty);
        fill(badges,
          dirty ? chip("modifié", "accent") : reading.pending ? chip("au prochain démarrage", "orange") : null,
          reading.invalid && !dirty ? chip("valeur invalide dans .env", "rose") : null,
          entry.key === "DASHBOARD" && dirty && draft.get("DASHBOARD") === false ? chip("le panneau disparaîtra", "rose") : null);
        const now = current(entry);
        reset.hidden = SECRET_TYPES.has(entry.type) || entry.required || !now.defined;
        control.set(now.value, now.defined, reading, dirty ? draft.get(entry.key) : undefined);
      },
    };
  }

  function counts(categoryId) {
    const fields = data.schema.fields.filter((entry) => entry.category === categoryId);
    return {
      total: fields.length,
      dirty: fields.filter((entry) => draft.has(entry.key)).length,
      pending: fields.filter((entry) => data.values[entry.key]?.pending).length,
    };
  }

  function renderTiles() {
    if (!data) return;
    for (const entry of data.schema.categories) {
      let tile = tiles.get(entry.id);
      if (!tile) {
        const mark = h("span");
        const button = h("button", { type: "button", class: "category-tile", vars: { "--tone": entry.tone }, onclick: () => {
          category = entry.id;
          if (ctx.store.query) ctx.clearQuery?.();
          renderPanel();
          renderTiles();
          element.closest(".content")?.scrollTo({ top: 0, behavior: "smooth" });
        } },
          h("span", { class: "category-icon" }, icon(entry.icon, 18)),
          h("span", { class: "category-text" }, h("div", { class: "category-name", text: entry.label }), h("div", { class: "category-summary", text: entry.summary })),
          mark);
        tile = { button, mark };
        tiles.set(entry.id, tile);
        categoryList.append(button);
      }
      const { dirty, pending } = counts(entry.id);
      tile.button.classList.toggle("on", entry.id === category && !ctx.store.query);
      fill(tile.mark, dirty ? h("span", { class: "badge", text: String(dirty) }) : pending ? h("span", { class: "mini-dot", title: "en attente de redémarrage" }) : null);
    }
  }

  function hero(entry) {
    const { total, dirty, pending } = counts(entry.id);
    return h("div", { class: "hero", vars: { "--tone": entry.tone } },
      h("img", { class: "hero-image", src: `/api/media/${entry.hero}`, alt: "" }),
      h("div", { class: "hero-body" },
        entry.title ? h("img", { class: "hero-title-image", src: `/api/media/title-${entry.title}`, alt: "" }) : null,
        h("h2", { class: "hero-title", text: entry.label }),
        h("div", { class: "hero-summary", text: entry.summary }),
        h("div", { class: "hero-chips" },
          chip(`${total} réglage${total > 1 ? "s" : ""}`),
          dirty ? chip(`${dirty} modifié${dirty > 1 ? "s" : ""}`, "accent") : null,
          pending ? chip(`${pending} au prochain démarrage`, "orange") : null)));
  }

  function renderPanel() {
    if (!data) return;
    const query = ctx.store.query;
    if (query) {
      const found = data.schema.fields.filter((entry) => matches(query, entry.label, entry.key, entry.help));
      const list = h("div", { class: "setting-list" }, found.map((entry) => rows.get(entry.key).element));
      fill(panel, card({ title: `Réglages pour « ${query} »`, sub: `${found.length} trouvé${found.length > 1 ? "s" : ""}` },
        found.length ? list : emptyState("search", "Aucun réglage ne correspond.")).element);
      return;
    }
    const entry = data.schema.categories.find((item) => item.id === category) ?? data.schema.categories[0];
    const fields = data.schema.fields.filter((item) => item.category === entry.id);
    const extra = entry.id === "tools" && data.others.length
      ? h("div", { class: "others" }, `Autres lignes du .env, gardées telles quelles : ${data.others.join(", ")}.`)
      : null;
    fill(panel, hero(entry), card({}, h("div", { class: "setting-list" }, fields.map((item) => rows.get(item.key).element)), extra).element);
  }

  function renderBanner() {
    const pending = data ? data.schema.fields.filter((entry) => data.values[entry.key].pending).length : 0;
    banner.hidden = !pending;
    if (!pending) return;
    bannerText.textContent = `${pending} réglage${pending > 1 ? "s" : ""} enregistré${pending > 1 ? "s" : ""} dans .env attend${pending > 1 ? "ent" : ""} un redémarrage du bot.`;
    fill(bannerAction, data.canRestart
      ? actionButton({ label: "Redémarrer maintenant", iconName: "refresh", className: "primary", confirm: "Confirmer ?", run: () => restart() })
      : h("span", { class: "muted", text: "Ferme et relance Yabujin.bat pour les appliquer." }));
  }

  function renderSaveBar() {
    saveBar.hidden = !draft.size;
    const off = draft.get("DASHBOARD") === false ? " Le dashboard sera coupé au prochain démarrage." : "";
    saveInfo.textContent = `${draft.size} modification${draft.size > 1 ? "s" : ""} pas encore enregistrée${draft.size > 1 ? "s" : ""}.${off}`;
  }

  function renderAll() {
    if (!data) {
      fill(holder, emptyState("sliders", "Lecture du .env…"));
      return;
    }
    if (holder.firstChild?.classList?.contains("settings-layout") !== true) {
      fill(holder, h("div", { class: "settings-layout" }, categoryList, panel));
    }
    for (const row of rows.values()) row.update();
    renderTiles();
    renderPanel();
    renderBanner();
    renderSaveBar();
  }

  function accept(body) {
    data = body;
    if (!rows.size) for (const entry of data.schema.fields) rows.set(entry.key, buildRow(entry));
    for (const key of [...draft.keys()]) if (!data.values[key]) draft.delete(key);
    renderAll();
  }

  function load(manual = false) {
    loading ??= fetch("/api/settings", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({ ok: false, error: "réponse illisible" }));
        if (!response.ok || !body.ok) throw new Error(body.error ?? `erreur ${response.status}`);
        accept(body);
        if (manual) ctx.toast(draft.size ? "Réglages relus, tes modifications en cours sont gardées." : "Réglages relus.");
      })
      .catch((error) => ctx.toast(`Réglages illisibles : ${error.message}`, "error"))
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  async function save() {
    if (!data || !draft.size) return;
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-yabujin": "1" },
        body: JSON.stringify({ version: data.version, changes: Object.fromEntries(draft) }),
      });
      const body = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
      if (!body.ok) {
        ctx.toast(body.error, "error");
        if (response.status === 409) await load();
        return;
      }
      draft.clear();
      accept(body);
      ctx.toast(body.message);
    } catch {
      ctx.toast("Bot injoignable : rien n'a été enregistré.", "error");
    }
  }

  function discard() {
    draft.clear();
    for (const row of rows.values()) row.control.refresh?.();
    renderAll();
  }

  async function restart() {
    const portReading = data.values.DASHBOARD_PORT;
    const port = Number(portReading.raw) || 7177;
    const result = await ctx.act("system.restart");
    if (!result.ok) return;
    restarting = { since: ctx.store.snapshot?.startedAt ?? null, at: Date.now() };
    restartScreen.hidden = false;
    if (portReading.pending && location.port && String(port) !== location.port) {
      setTimeout(() => location.assign(`http://127.0.0.1:${port}/#/settings`), 7_000);
    }
  }

  function watchRestart() {
    const started = ctx.store.snapshot?.startedAt ?? null;
    if (restarting && started && started !== restarting.since) {
      restarting = null;
      restartScreen.hidden = true;
      ctx.toast("Bot relancé avec les nouveaux réglages.");
      load();
    } else if (restarting && Date.now() - restarting.at > RESTART_TIMEOUT_MS) {
      restarting = null;
      restartScreen.hidden = true;
      ctx.toast("Le bot ne revient pas : regarde la fenêtre Yabujin.bat.", "error");
    }
    if (started && lastStart && started !== lastStart && !draft.size && !restarting) load();
    if (started) lastStart = started;
  }

  return {
    element,
    subtitle: () => (data ? `${data.schema.fields.length} réglages en ${data.schema.categories.length} catégories · sauvegarde auto dans data/env-backups` : "Tout le .env, rangé par catégorie"),
    badge: () => (draft.size ? h("span", { class: "badge", text: `${draft.size} en cours` }) : null),
    update(reason) {
      if (reason === "show") {
        if (!data) {
          renderAll();
          load();
        } else {
          renderAll();
          if (!draft.size) load();
        }
      } else if (reason === "query") {
        renderTiles();
        renderPanel();
      } else if (reason === "snapshot" || reason === "tick") {
        watchRestart();
      }
    },
  };
}
