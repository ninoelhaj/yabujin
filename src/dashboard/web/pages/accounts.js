import { avatar, fill, h } from "../lib/dom.js";
import { number } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { actionButton, card, chip, emptyState, signature } from "../lib/ui.js";

const REFRESH_MS = 3_000;
const STATE_TONES = { attente: "", "en cours": "gold", fait: "green", "en partie": "orange", raté: "rose", annulé: "", absent: "" };

export function createAccounts(ctx) {
  let data = null;
  let loadedAt = 0;
  let loading = false;

  async function load() {
    if (loading) return;
    loading = true;
    try {
      const response = await fetch("/api/accounts", { credentials: "same-origin", headers: { "x-yabujin": "1" }, cache: "no-store" });
      const result = await response.json().catch(() => ({ ok: false }));
      if (response.status === 401) return ctx.toast("Session fermée : rouvre le lien de la console.", "error");
      if (!result.ok) return ctx.toast(result.error ?? "Comptes illisibles.", "error");
      data = result;
      loadedAt = Date.now();
      render();
    } catch {
      ctx.toast("Bot injoignable : il redémarre peut-être.", "error");
    } finally {
      loading = false;
    }
  }

  const tokenInput = h("input", { class: "field grow", type: "password", autocomplete: "off", spellcheck: "false", placeholder: "Token du compte à ajouter", "aria-label": "Token" });
  const readToken = () => {
    const value = tokenInput.value.trim();
    if (!value) {
      ctx.toast("Colle d'abord un token.", "error");
      tokenInput.focus();
    }
    return value;
  };
  const addCard = card({ title: "Ajouter un compte", sub: "Testé auprès de Discord, ajouté au .env puis connecté tout de suite, sans redémarrer" },
    h("div", { class: "form" }, tokenInput,
      actionButton({ label: "Tester", iconName: "check", run: async () => {
        const token = readToken();
        if (token) await ctx.act("accounts.check", { token });
      } }),
      actionButton({ label: "Brancher", iconName: "plus", className: "primary", run: async () => {
        const token = readToken();
        if (!token) return;
        const result = await ctx.act("accounts.add", { token });
        if (result.ok) {
          tokenInput.value = "";
          await load();
        }
      } })),
    h("div", { class: "row-sub", style: { marginTop: "10px", whiteSpace: "normal" }, text: "Le token n'est jamais réaffiché : la page ne montre que ses 4 derniers caractères. Une copie de l'ancien .env est gardée dans data/env-backups. 8 comptes en plus au maximum." }));

  const grid = h("div", { class: "account-grid" });

  const modelSelect = h("select", { class: "field", "aria-label": "Compte modèle" });
  const fieldBoxes = new Map();
  const fieldHolder = h("div", { class: "sync-fields" });
  const progress = h("div");
  const syncButton = actionButton({ label: "Lancer la synchro", iconName: "refresh", className: "primary", confirm: "Confirmer ?", run: async () => {
    const fields = [...fieldBoxes].filter(([, box]) => box.checked).map(([field]) => field);
    const result = await ctx.act("accounts.sync", { from: Number(modelSelect.value), to: "all", fields });
    if (result.ok) await load();
  } });
  const stopButton = actionButton({ label: "Arrêter", iconName: "stop", className: "danger", run: async () => {
    if ((await ctx.act("accounts.syncStop")).ok) await load();
  } });
  const syncCard = card({ title: "Synchroniser le profil", sub: "Copie le profil d'un compte modèle sur tous les autres" },
    h("div", { class: "form", style: { marginBottom: "14px" } }, h("span", { class: "muted", text: "Modèle" }), modelSelect),
    fieldHolder,
    h("div", { class: "row-sub", style: { margin: "14px 0", whiteSpace: "normal" }, text: "Un compte à la fois, espacés de 45 s à 1 min, et quelques secondes entre chaque changement. La bannière et une photo animée demandent Nitro sur le compte qui les reçoit. Si Discord demande un captcha, la synchro s'arrête : connecte-toi une fois avec ce compte dans l'appli, puis relance. Le pseudo (@) ne se copie pas : Discord demande le mot de passe." }),
    h("div", { class: "toolbar" }, syncButton, stopButton),
    progress);

  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Comptes" }), h("div", { class: "spacer" })),
    h("div", { class: "grid" }, addCard.element, grid, syncCard.element));

  function accountCard(account) {
    const remove = account.main ? null : actionButton({ label: "Retirer", iconName: "trash", className: "small danger", confirm: "Déconnecter ?", run: async () => {
      if ((await ctx.act("accounts.remove", { account: account.index })).ok) await load();
    } });
    return h("section", { class: "card" },
      h("div", { class: "account-head" }, avatar(account, 52), h("div", { class: "row-main" },
        h("div", { class: "account-name", text: account.name }),
        h("div", { class: "row-sub", text: [account.handle ? `@${account.handle}` : null, account.label].filter(Boolean).join(" · ") }))),
      h("div", { class: "toolbar", style: { margin: "14px 0" } },
        account.main ? chip("principal", "gold") : null,
        chip(account.online ? "en ligne" : "hors ligne", account.online ? "green" : "rose"),
        account.nitro ? chip("Nitro", "gold") : null),
      h("dl", { class: "kv" },
        h("dt", { text: "Serveurs" }), h("dd", { text: number(account.guilds) }),
        h("dt", { text: "Token" }), h("dd", { class: "mono", text: account.tail ?? "—" })),
      remove ? h("div", { class: "toolbar", style: { marginTop: "12px" } }, remove) : null);
  }

  let modelSignature = "";
  function renderSyncForm() {
    const accounts = data?.accounts ?? [];
    const next = signature(accounts.map((account) => [account.index, account.name]));
    if (next !== modelSignature) {
      modelSignature = next;
      const previous = modelSelect.value;
      fill(modelSelect, accounts.map((account) => h("option", { value: String(account.index), text: `${account.label} · ${account.name}` })));
      if (accounts.some((account) => String(account.index) === previous)) modelSelect.value = previous;
    }
    if (!fieldBoxes.size && data?.fields) {
      for (const [field, label] of Object.entries(data.fields)) {
        const box = h("input", { type: "checkbox" });
        box.checked = field !== "banner";
        fieldBoxes.set(field, box);
        fieldHolder.append(h("label", {}, box, h("span", { text: label })));
      }
    }
  }

  function renderProgress() {
    const sync = data?.sync;
    const running = Boolean(sync?.running);
    syncButton.hidden = running;
    stopButton.hidden = !running;
    if (!sync) return fill(progress);
    const wait = sync.nextAt ? Math.max(0, Math.round((sync.nextAt - ctx.now()) / 1000)) : null;
    const head = running
      ? `Synchro depuis ${sync.from}${wait !== null ? ` · compte suivant dans ${wait} s` : ""}`
      : `Dernière synchro depuis ${sync.from}${sync.stopReason ? ` · ${sync.stopReason}` : ""}`;
    fill(progress, h("div", { class: "sync-steps" },
      h("div", { class: "row-sub", style: { whiteSpace: "normal" }, text: head }),
      sync.steps.map((step) => h("div", { class: "row" },
        h("span", { class: "stat-icon" }, icon("user", 16)),
        h("div", { class: "row-main" },
          h("div", { class: "row-title", text: step.label }),
          h("div", { class: "row-sub", text: [step.done.length ? `fait : ${step.done.map((field) => data.fields[field]).join(", ")}` : null, ...step.failed.map((entry) => `${data.fields[entry.field]} : ${entry.error}`)].filter(Boolean).join(" · ") || "—" })),
        h("div", { class: "row-end" }, chip(step.state, STATE_TONES[step.state] ?? ""))))));
  }

  let gridSignature = "";
  function render() {
    const accounts = data?.accounts ?? [];
    const next = signature(accounts);
    if (next !== gridSignature) {
      gridSignature = next;
      if (!accounts.length) fill(grid, emptyState("users", "Aucun compte connecté."));
      else fill(grid, accounts.map(accountCard));
    }
    renderSyncForm();
    renderProgress();
  }

  return {
    element,
    subtitle: () => {
      const accounts = data?.accounts ?? ctx.store.snapshot?.accounts ?? [];
      const online = accounts.filter((account) => account.online).length;
      return accounts.length ? `${online} / ${accounts.length} en ligne` : "Comptes Discord du bot";
    },
    badge: () => (data?.sync?.running ? h("span", { class: "badge live" }, h("span", { class: "dot" }), "synchro") : null),
    update(reason) {
      if (reason === "show") void load();
      if (reason === "tick" && !element.hidden) {
        if (Date.now() - loadedAt > REFRESH_MS) void load();
        else if (data?.sync?.running) renderProgress();
      }
    },
  };
}
