import { fill, h } from "../lib/dom.js";
import { ago, bytes, number } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { actionButton, chip, emptyState } from "../lib/ui.js";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif";
const FORMATS = { png: "PNG", jpeg: "JPEG", webp: "WebP" };

function sizeLine(slot) {
  if (!slot.exists) return "absente : envoie une image pour la créer";
  return [`${number(slot.width)} × ${number(slot.height)}`, FORMATS[slot.format] ?? slot.format, bytes(slot.bytes)].join(" · ");
}

function rule(slot) {
  if (slot.square) return `Carré ${slot.square} × ${slot.square}, fond transparent conseillé`;
  if (slot.keepSize) return "Recadrée à la taille de l'actuelle";
  if (slot.alpha) return "PNG à fond transparent conseillé";
  return "Réduite si elle est très grande";
}

export function createImages(ctx) {
  let slots = [];
  let maxBytes = 15 * 1024 * 1024;
  let loadedAt = 0;
  const grid = h("div", { class: "image-grid" });
  const holder = h("div", {}, emptyState("folder", "Chargement des images…"));
  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Images" }), h("div", { class: "spacer" }),
      h("div", { class: "row-sub", text: "Glisse une image sur une carte, ou clique sur Remplacer. Elle est vérifiée, nettoyée (position GPS et données cachées retirées) puis appliquée tout de suite." })),
    holder);

  async function load() {
    try {
      const response = await fetch("/api/images", { credentials: "same-origin", headers: { "x-yabujin": "1" }, cache: "no-store" });
      const result = await response.json().catch(() => ({ ok: false }));
      if (response.status === 401) return ctx.toast("Session fermée : rouvre le lien de la console.", "error");
      if (!result.ok) return ctx.toast(result.error ?? "Images illisibles.", "error");
      slots = result.slots;
      maxBytes = result.maxBytes ?? maxBytes;
      loadedAt = Date.now();
      render();
    } catch {
      ctx.toast("Bot injoignable : il redémarre peut-être.", "error");
    }
  }

  async function send(slot, file, tile) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return ctx.toast("Il faut une image (PNG, JPEG, WebP, GIF ou AVIF).", "error");
    if (file.size > maxBytes) return ctx.toast(`Image trop lourde : ${bytes(maxBytes)} au plus.`, "error");
    tile.classList.add("busy");
    try {
      const response = await fetch(`/api/images/${slot.id}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/octet-stream", "x-yabujin": "1" },
        body: file,
      });
      const result = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
      ctx.toast(result.ok ? result.message : result.error, result.ok ? (result.saved?.warnings?.length ? "warn" : "ok") : "error");
      if (result.ok) await load();
    } catch {
      ctx.toast("Envoi interrompu.", "error");
    } finally {
      tile.classList.remove("busy");
    }
  }

  function tileOf(slot) {
    const picker = h("input", { type: "file", accept: ACCEPT, hidden: true });
    const frame = h("div", { class: "image-frame" },
      slot.exists
        ? h("img", { src: `/api/images/${slot.id}/apercu?v=${Math.round(slot.updatedAt ?? 0)}`, alt: slot.label, loading: "lazy", decoding: "async" })
        : h("div", { class: "image-missing" }, icon("upload", 26), h("span", { text: "Glisse une image ici" })));
    const tools = h("div", { class: "toolbar" },
      h("button", { type: "button", class: "button small primary", onclick: () => picker.click() }, icon("upload", 16), h("span", { text: slot.exists ? "Remplacer" : "Envoyer" })),
      slot.olds ? actionButton({ label: "Revenir à l'ancienne", iconName: "back", className: "small", confirm: "Confirmer ?", run: async () => {
        if ((await ctx.act("images.restore", { id: slot.id })).ok) await load();
      } }) : null);
    const tile = h("section", { class: "card image-tile" },
      frame,
      h("div", { class: "image-body" },
        h("div", { class: "image-title" }, h("span", { text: slot.label }), slot.alpha ? chip("transparent", "gold") : null),
        h("div", { class: "row-sub", text: slot.usage }),
        h("div", { class: "image-meta" },
          h("span", { text: sizeLine(slot) }),
          slot.updatedAt ? h("span", { dataset: { ago: String(slot.updatedAt) }, text: ago(slot.updatedAt, ctx.now()) }) : null),
        h("div", { class: "image-rule", text: `${rule(slot)}${slot.olds ? ` · ${slot.olds} ancienne${slot.olds > 1 ? "s" : ""} gardée${slot.olds > 1 ? "s" : ""}` : ""}` }),
        tools),
      picker);
    picker.addEventListener("change", () => {
      const [file] = picker.files ?? [];
      picker.value = "";
      void send(slot, file, tile);
    });
    let depth = 0;
    tile.addEventListener("dragenter", (event) => {
      event.preventDefault();
      depth += 1;
      tile.classList.add("dropping");
    });
    tile.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });
    tile.addEventListener("dragleave", () => {
      depth = Math.max(0, depth - 1);
      if (!depth) tile.classList.remove("dropping");
    });
    tile.addEventListener("drop", (event) => {
      event.preventDefault();
      depth = 0;
      tile.classList.remove("dropping");
      void send(slot, event.dataTransfer?.files?.[0], tile);
    });
    return tile;
  }

  function render() {
    if (!slots.length) return fill(holder, emptyState("folder", "Aucune image gérée."));
    fill(grid, slots.map(tileOf));
    if (holder.firstChild !== grid) fill(holder, grid);
  }

  return {
    element,
    subtitle: () => (slots.length ? `${slots.filter((slot) => slot.exists).length} images sur ${slots.length} · ${bytes(maxBytes)} max par envoi` : "Logo, emoji, décors et images de secours"),
    badge: () => null,
    update(reason) {
      if (reason === "show" && Date.now() - loadedAt > 5_000) void load();
    },
  };
}
