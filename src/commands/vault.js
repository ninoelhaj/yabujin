import { readFile } from "node:fs/promises";
import { downloadImage } from "../media/http.js";
import { parseUserId } from "../security/access.js";
import { ICON } from "../ui/theme.js";
import { view } from "../ui/views.js";
import { VAULT_IMAGE_BYTES, Vault, VaultError } from "../vault.js";

const READ_SECONDS = 120;
const NOTICE_SECONDS = 10;
const PAGE_SIZE = 12;
const MINIS_SHOWN = 6;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const DISCORD_CDN = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const SUBCOMMANDS = {
  ajoute: "add", ajout: "add", range: "add", add: "add", "+": "add",
  liste: "list", list: "list", ls: "list",
  cherche: "search", recherche: "search", search: "search",
  voir: "show", ouvre: "show", show: "show",
  supprime: "remove", suppr: "remove", del: "remove", "-": "remove",
  categories: "categories", catégories: "categories", cats: "categories",
  verrou: "lock", lock: "lock",
  deverrou: "unlock", déverrou: "unlock", unlock: "unlock",
  aide: "help", help: "help",
};
const KINDS = { image: "image", images: "image", img: "image", photo: "image", photos: "image", texte: "text", textes: "text", text: "text", note: "text", notes: "text" };
const SPANS = new Set(["24h", "7j", "30j"]);

function takeCategory(words) {
  if (!words.length) return { category: null, rest: [] };
  const first = words[0];
  if (/^["«“]/.test(first)) {
    const closing = words.findIndex((word, index) => (index === 0 ? /.["»”]$/.test(word) && word.length > 1 : /["»”]$/.test(word)));
    if (closing >= 0) {
      const category = words.slice(0, closing + 1).join(" ").replace(/^["«“]\s*|\s*["»”]$/g, "");
      return { category, rest: words.slice(closing + 1) };
    }
  }
  return { category: first, rest: words.slice(1) };
}

function textAfter(args, words, consumed) {
  let rest = args;
  for (const word of words.slice(0, consumed)) {
    const at = rest.indexOf(word);
    rest = at >= 0 ? rest.slice(at + word.length) : rest;
  }
  return rest.trim();
}

async function privateChannel(ctx) {
  const channel = ctx.message.channel;
  if (channel?.type === "DM") return { channel, moved: false };
  if (ctx.message.author.id === ctx.app.client.user?.id) return { channel, moved: false };
  const direct = await Promise.resolve().then(() => ctx.message.author.createDM()).catch(() => null);
  return direct ? { channel: direct, moved: true } : { channel, moved: false };
}

async function answer(ctx, payload, files = [], seconds = READ_SECONDS) {
  const { messenger } = ctx.app;
  const { channel, moved } = await privateChannel(ctx);
  const sent = files.length
    ? await messenger.sendWithFiles(channel, payload, files, seconds, ctx.user.id)
    : await messenger.send(channel, payload, seconds, false, ctx.user.id);
  if (moved) {
    await ctx.reply(view.toast(ICON.shield, "Réponse du coffre envoyée en MP."), NOTICE_SECONDS);
  }
  return sent;
}

async function attachmentsOf(message) {
  const images = [];
  const skipped = [];
  for (const attachment of message.attachments?.values?.() ?? []) {
    const name = String(attachment.name ?? "image").slice(0, 60);
    let host = "";
    try {
      host = new URL(attachment.url).hostname;
    } catch {}
    if (!DISCORD_CDN.has(host)) {
      skipped.push({ name, reason: "lien refusé" });
      continue;
    }
    if (Number(attachment.size) > VAULT_IMAGE_BYTES) {
      skipped.push({ name, reason: "trop lourde (10 Mo au plus)" });
      continue;
    }
    if (attachment.contentType && !/^image\//i.test(attachment.contentType)) {
      skipped.push({ name, reason: "pas une image" });
      continue;
    }
    const data = await downloadImage(attachment.url, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: VAULT_IMAGE_BYTES }).catch(() => null);
    if (!data) {
      skipped.push({ name, reason: "téléchargement impossible" });
      continue;
    }
    images.push({ name, data });
  }
  return { images, skipped };
}

function listFilters(words) {
  const filters = { kind: null, span: null, page: 1, categoryWords: [] };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index].toLowerCase();
    if (KINDS[word]) filters.kind = KINDS[word];
    else if (SPANS.has(word)) filters.span = word;
    else if (word === "page" && /^\d+$/.test(words[index + 1] ?? "")) filters.page = Number(words[++index]);
    else if (/^p\d+$/.test(word)) filters.page = Number(word.slice(1));
    else filters.categoryWords.push(words[index]);
  }
  const joined = filters.categoryWords.join(" ").replace(/^["«“]\s*|\s*["»”]$/g, "");
  return { kind: filters.kind, span: filters.span, page: Math.max(1, filters.page), category: joined || null };
}

async function minis(vault, ownerId, items) {
  const files = [];
  for (const item of items.filter((entry) => entry.kind === "image").slice(0, MINIS_SHOWN)) {
    const file = vault.filePath(ownerId, item, true);
    const data = file ? await readFile(file).catch(() => null) : null;
    if (data) files.push({ attachment: data, name: `coffre-${item.number}.webp` });
  }
  return files;
}

async function showList(ctx, vault, ownerId, self, filters, query = "") {
  const offset = (filters.page - 1) * PAGE_SIZE;
  const { total, items } = vault.list(ownerId, { category: filters.category, kind: filters.kind, query, since: Vault.since(filters.span), limit: PAGE_SIZE, offset });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const payload = view.vaultList({ ownerId, self, items, total, filters: { ...filters, query }, page: filters.page, pages });
  return answer(ctx, payload, await minis(vault, ownerId, items));
}

export const vaultCommands = [
  {
    names: ["coffre", "cf", "vault"],
    async run(ctx) {
      const { vault, config } = ctx.app;
      if (!vault) return ctx.fail("Le coffre est coupé (VAULT=false).");
      let words = [...ctx.argv];
      let ownerId = ctx.user.id;
      const asked = words.length ? parseUserId(words[0]) : null;
      if (asked && asked !== ctx.user.id) {
        if (!ctx.isOwner) return ctx.fail("Chacun son coffre : seuls les owners peuvent ouvrir celui d'un autre.");
        ownerId = asked;
        words = words.slice(1);
      } else if (asked) {
        words = words.slice(1);
      }
      const self = ownerId === ctx.user.id;
      const actor = { isOwner: ctx.isOwner, asOwner: !self };
      const action = SUBCOMMANDS[(words[0] ?? "").toLowerCase()] ?? (words.length ? null : "overview");
      const rest = words.slice(1);
      const refuse = (text) => answer(ctx, view.error(text), [], 20);
      try {
        switch (action) {
          case "overview":
          case "categories":
          case "help":
            return answer(ctx, view.vaultOverview({ ownerId, self, categories: vault.categories(ownerId), usage: vault.usage(ownerId), prefix: config.commandPrefix }));
          case "add": {
            if (!self) return refuse("On ne range que dans son propre coffre.");
            const { category, rest: textWords } = takeCategory(rest);
            if (!category) return refuse("Usage : coffre ajoute <catégorie> <texte> (et/ou des images jointes)");
            const text = textAfter(ctx.args, words, 1 + (rest.length - textWords.length));
            const { images, skipped } = await attachmentsOf(ctx.message);
            if (!images.length && skipped.length && !text) {
              return refuse(`Rien rangé : ${skipped.map((entry) => `${entry.name} (${entry.reason})`).join(", ")}.`);
            }
            const result = await vault.add(ownerId, { category, text, images }, actor);
            return answer(ctx, view.vaultAdded({ ...result, skipped: [...skipped, ...result.skipped] }), [], 30);
          }
          case "list":
            return showList(ctx, vault, ownerId, self, listFilters(rest));
          case "search": {
            const query = rest.join(" ").trim();
            if (query.length < 2) return refuse("Usage : coffre cherche <mots> (2 lettres au moins)");
            return showList(ctx, vault, ownerId, self, { kind: null, span: null, page: 1, category: null }, query);
          }
          case "show": {
            const number = Number(String(rest[0] ?? "").replace(/^n°?/i, ""));
            if (!Number.isInteger(number) || number < 1) return refuse("Usage : coffre voir <n°>");
            const item = vault.get(ownerId, number);
            if (!item) return refuse(`Rien au n°${number}.`);
            const file = item.kind === "image" ? vault.filePath(ownerId, item) : null;
            const data = file ? await readFile(file).catch(() => null) : null;
            if (item.kind === "image" && !data) return refuse(`Le fichier du n°${number} a disparu du disque.`);
            return answer(ctx, view.vaultItem({ ownerId, self, item }), data ? [{ attachment: data, name: `coffre-${item.number}.webp` }] : []);
          }
          case "remove": {
            const target = String(rest[0] ?? "").replace(/^n°?/i, "");
            if (/^\d+$/.test(target)) {
              const removed = await vault.remove(ownerId, Number(target), actor);
              return answer(ctx, view.toast(ICON.broom, `n°${removed.number} supprimé de « ${removed.category} ».`), [], 30);
            }
            const { category } = takeCategory(rest);
            if (!category) return refuse("Usage : coffre supprime <n°> · ou une catégorie vide : coffre supprime <catégorie>");
            const label = vault.dropEmptyCategory(ownerId, category);
            return answer(ctx, view.toast(ICON.broom, `Catégorie « ${label} » retirée.`), [], 30);
          }
          case "lock": {
            const { category } = takeCategory(rest);
            if (!category) return refuse("Usage : coffre verrou <catégorie>");
            const done = vault.lock(ownerId, category, actor);
            return answer(ctx, view.toast(ICON.lock, `« ${done.label} » verrouillée${done.locked === 2 ? " par un owner" : ""} : lecture seule.`), [], 30);
          }
          case "unlock": {
            const { category } = takeCategory(rest);
            if (!category) return refuse("Usage : coffre deverrou <catégorie>");
            const done = vault.unlock(ownerId, category, actor);
            return answer(ctx, view.toast(ICON.shield, `« ${done.label} » déverrouillée.`), [], 30);
          }
          default:
            return refuse("Coffre : ajoute, liste, cherche, voir, supprime, categories, verrou, deverrou.");
        }
      } catch (error) {
        if (error instanceof VaultError) return refuse(error.message);
        throw error;
      }
    },
  },
];
