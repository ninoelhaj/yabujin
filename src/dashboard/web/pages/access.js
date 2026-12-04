import { avatar, fill, h, matches } from "../lib/dom.js";
import { date, number, until } from "../lib/format.js";
import { actionButton, card, chip, emptyState, signature, tabs } from "../lib/ui.js";

const SNOWFLAKE = /^\d{15,21}$/;
const DURATIONS = [["1", "1 heure"], ["24", "24 heures"], ["168", "7 jours"], ["0", "Définitif"]];

function person(entry) {
  return h("div", { class: "person" }, avatar(entry, 34), h("div", { class: "row-main" },
    h("div", { class: "person-name", text: entry.name ?? "Inconnu" }),
    entry.handle && entry.handle !== entry.name ? h("div", { class: "row-sub", text: `@${entry.handle}` }) : null));
}

function idCell(ctx, id) {
  return h("button", { type: "button", class: "button small mono", title: "Copier l'ID", onclick: async () => {
    try {
      await navigator.clipboard.writeText(id);
      ctx.toast("ID copié.");
    } catch {
      ctx.toast("Copie impossible dans ce navigateur.", "error");
    }
  } }, id);
}

function table(headers, body) {
  return h("table", { class: "table" },
    h("thead", {}, h("tr", {}, headers.map(([label, className]) => h("th", { class: className ?? "", text: label })))),
    h("tbody", {}, body));
}

function idField(placeholder) {
  return h("input", { class: "field grow", inputmode: "numeric", autocomplete: "off", spellcheck: "false", maxlength: 21, placeholder });
}

export function createAccess(ctx) {
  let section = "whitelist";
  const panels = {};
  const allowInput = idField("ID Discord à whitelister");
  const banInput = idField("ID Discord à blacklister");
  const banHours = h("select", { class: "field", "aria-label": "Durée" }, DURATIONS.map(([value, label]) => h("option", { value, text: label })));
  banHours.value = "24";
  const banReason = h("input", { class: "field grow", maxlength: 120, placeholder: "Raison (facultatif)", autocomplete: "off" });

  function readId(input) {
    const id = input.value.replace(/\D/g, "");
    if (!SNOWFLAKE.test(id)) {
      ctx.toast("Colle un ID Discord : 15 à 21 chiffres.", "error");
      input.focus();
      return null;
    }
    return id;
  }

  const allowForm = h("div", { class: "form" }, allowInput, actionButton({
    label: "Ajouter", iconName: "plus", className: "primary",
    run: async () => {
      const id = readId(allowInput);
      if (id && (await ctx.act("access.allow", { id })).ok) allowInput.value = "";
    },
  }));
  const banForm = h("div", { class: "form" }, banInput, banHours, banReason, actionButton({
    label: "Blacklister", iconName: "ban", className: "danger",
    run: async () => {
      const id = readId(banInput);
      if (!id) return;
      const result = await ctx.act("access.ban", { id, hours: Number(banHours.value), reason: banReason.value });
      if (result.ok) {
        banInput.value = "";
        banReason.value = "";
      }
    },
  }));
  for (const [input, form] of [[allowInput, allowForm], [banInput, banForm]]) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") form.querySelector(".button")?.click();
    });
  }

  panels.whitelist = { body: h("div"), form: allowForm, title: "Whitelist", sub: "Membres qui peuvent utiliser les commandes du bot" };
  panels.blacklist = { body: h("div"), form: banForm, title: "Blacklist", sub: "Comptes ignorés par le bot, à durée ou définitivement" };
  panels.muted = { body: h("div"), form: null, title: "Silences anti-spam", sub: "Membres réduits au silence pour quelques minutes par l'anti-spam" };
  const holder = h("div");
  const switcher = tabs([
    { id: "whitelist", label: "Whitelist" },
    { id: "blacklist", label: "Blacklist" },
    { id: "muted", label: "Silences" },
  ], (id) => {
    section = id;
    showSection();
  });
  const element = h("div", {}, h("div", { class: "page-head" }, h("h1", { text: "Membres" }), h("div", { class: "spacer" })), switcher.element, holder);
  const signatures = {};

  function showSection() {
    const panel = panels[section];
    const { element: box } = card({ title: panel.title, sub: panel.sub }, panel.form ? h("div", {}, panel.form) : null, panel.body);
    if (panel.form) panel.form.parentElement.style.marginBottom = "8px";
    fill(holder, box);
    render(true);
  }

  function whitelistRows(list) {
    return list.map((entry) => h("tr", {},
      h("td", {}, person(entry)),
      h("td", {}, idCell(ctx, entry.id)),
      h("td", { class: "muted" }, h("div", { text: date(entry.at) }), entry.by ? h("div", { class: "row-sub", text: entry.by === "dashboard" ? "via dashboard" : `par ${entry.byName ?? entry.by}` }) : null),
      h("td", { class: "right" }, actionButton({ label: "Retirer", iconName: "trash", className: "small danger", confirm: "Confirmer ?", run: () => ctx.act("access.disallow", { id: entry.id }) }))));
  }

  function blacklistRows(list) {
    return list.map((entry) => h("tr", {},
      h("td", {}, person(entry)),
      h("td", {}, idCell(ctx, entry.id)),
      h("td", { class: "muted", text: entry.reason ?? "—" }),
      h("td", {}, entry.until ? chip(until(entry.until, ctx.now()), "orange") : chip("Définitif", "rose")),
      h("td", { class: "muted", text: entry.byName ?? entry.by ?? "—" }),
      h("td", { class: "right" }, actionButton({ label: "Débannir", iconName: "check", className: "small", confirm: "Confirmer ?", run: () => ctx.act("access.unban", { id: entry.id }) }))));
  }

  function mutedRows(list) {
    return list.map((entry) => h("tr", {},
      h("td", {}, person(entry)),
      h("td", {}, idCell(ctx, entry.id)),
      h("td", {}, chip(until(entry.until, ctx.now()), "orange")),
      h("td", { class: "right" }, actionButton({ label: "Lever", iconName: "check", className: "small", run: () => ctx.act("access.unmute", { id: entry.id }) }))));
  }

  function render(force = false) {
    const data = ctx.store.snapshot?.access;
    if (!data) {
      fill(panels[section].body, emptyState("shield", "En attente du bot."));
      return;
    }
    switcher.counts({ whitelist: data.whitelist.length, blacklist: data.blacklist.length, muted: data.muted.length });
    const query = ctx.store.query;
    const list = data[section].filter((entry) => matches(query, entry.id, entry.name, entry.handle, entry.reason));
    const minute = Math.floor(ctx.now() / 60_000);
    const next = signature([list, query, section === "whitelist" ? 0 : minute]);
    if (!force && signatures[section] === next) return;
    signatures[section] = next;
    const body = panels[section].body;
    if (!list.length) {
      const empty = query && data[section].length ? "Personne ne correspond à la recherche." : {
        whitelist: "Whitelist vide : ajoute un ID au-dessus.",
        blacklist: "Personne n'est blacklisté.",
        muted: "Aucun silence en cours.",
      }[section];
      fill(body, emptyState("users", empty));
      return;
    }
    if (section === "whitelist") fill(body, table([["Membre"], ["ID"], ["Ajouté"], ["", "right"]], whitelistRows(list)));
    if (section === "blacklist") fill(body, table([["Compte"], ["ID"], ["Raison"], ["Fin"], ["Par"], ["", "right"]], blacklistRows(list)));
    if (section === "muted") fill(body, table([["Membre"], ["ID"], ["Fin"], ["", "right"]], mutedRows(list)));
  }

  switcher.select("whitelist");

  return {
    element,
    subtitle: () => {
      const data = ctx.store.snapshot?.access;
      return data ? `${number(data.owners)} owner${data.owners > 1 ? "s" : ""} · ${number(data.whitelist.length)} whitelistés · ${number(data.blacklist.length)} blacklistés` : "Whitelist, blacklist et silences";
    },
    badge: () => null,
    update(reason) {
      if (reason === "show" || reason === "snapshot" || reason === "query") render(reason !== "snapshot");
    },
  };
}

