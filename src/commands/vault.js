import { readFile } from "node:fs/promises";
import { downloadImage } from "../media/http.js";
import { parseUserId } from "../security/access.js";
import { ICON } from "../ui/theme.js";
import { view } from "../ui/views.js";
import { TRASH_DAYS, VAULT_IMAGE_BYTES, Vault, VaultError, VaultFullError, parseLifetime, parseSize, sizeLabel } from "../vault.js";
import { END_COST, entryCost, memoryZip } from "../zip.js";

const READ_SECONDS = 120;
const NOTICE_SECONDS = 10;
const PAGE_SIZE = 12;
const MINIS_SHOWN = 6;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const HOUR_MS = 3_600_000;
const AUTO_CATEGORIES = Object.freeze({ text: "Textes", image: "Images" });
const SHARE_PER_HOUR = 10;
const SHARE_RECIPIENTS = 3;
const EXPORT_EVERY_MS = 10 * 60_000;
const PART_LIMIT = Math.floor(9.5 * 1024 * 1024);
const MAX_PARTS = 25;
const PART_GAP_MS = 1_500;
const DISCORD_HOSTS = /^(?:cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d+\.discordapp\.net)$/;
const SUBCOMMANDS = {
  ajoute: "add", ajout: "add", range: "add", add: "add", "+": "add",
  liste: "list", list: "list", ls: "list",
  cherche: "search", recherche: "search", search: "search",
  voir: "show", ouvre: "show", show: "show",
  supprime: "remove", suppr: "remove", del: "remove", "-": "remove",
  categories: "categories", catégories: "categories", cats: "categories",
  verrou: "lock", lock: "lock",
  deverrou: "unlock", déverrou: "unlock", unlock: "unlock",
  place: "space", quota: "space", stockage: "space", espace: "space",
  corbeille: "trash", poubelle: "trash",
  restaure: "restore", restaurer: "restore", recupere: "restore", récupère: "restore",
  partage: "share", partager: "share", envoie: "share",
  export: "export", exporte: "export", exporter: "export",
  aide: "help", help: "help", "?": "help",
};
const SUGGESTIONS = ["ajoute", "liste", "cherche", "voir", "supprime", "categories", "verrou", "deverrou", "place", "aide", "corbeille", "restaure", "partage", "export"];
const shareLog = new Map();
const exportLog = new Map();
const KINDS = { image: "image", images: "image", img: "image", photo: "image", photos: "image", texte: "text", textes: "text", text: "text", note: "text", notes: "text" };
const SPANS = new Set(["24h", "7j", "30j"]);
const ITEM_NUMBER = /^(?:n°?)?(\d{1,7})$/i;

function distance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= right.length; column += 1) {
      const above = previous[column];
      previous[column] = Math.min(above + 1, previous[column - 1] + 1, diagonal + (left[row - 1] === right[column - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[right.length];
}

function lookalike(word) {
  const lowered = String(word ?? "").toLowerCase();
  if (lowered.length < 4) return null;
  return SUGGESTIONS.find((candidate) => distance(lowered, candidate) <= (candidate.length >= 7 ? 2 : 1)) ?? null;
}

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
    const notice = sent ? "Réponse du coffre envoyée en MP." : "Impossible de t'écrire en MP : ouvre tes messages privés à ce compte, puis recommence.";
    await ctx.reply(view.toast(sent ? ICON.shield : ICON.warn, notice), sent ? NOTICE_SECONDS : NOTICE_SECONDS * 2);
  }
  return sent;
}

function imageSources(message) {
  const sources = [];
  for (const attachment of message?.attachments?.values?.() ?? []) {
    sources.push({ name: String(attachment.name ?? "image").slice(0, 60), url: attachment.url, size: Number(attachment.size) || 0, contentType: attachment.contentType ?? null });
  }
  for (const embed of message?.embeds ?? []) {
    const picture = embed?.image ?? (embed?.type === "image" ? embed?.thumbnail : null);
    const url = picture?.proxyURL ?? picture?.url;
    if (url) sources.push({ name: "image du message", url, size: 0, contentType: null });
  }
  return sources;
}

async function download(sources) {
  const images = [];
  const skipped = [];
  for (const source of sources) {
    let host = "";
    try {
      host = new URL(source.url).hostname;
    } catch {}
    if (!DISCORD_HOSTS.test(host)) {
      skipped.push({ name: source.name, reason: "lien refusé" });
      continue;
    }
    if (source.size > VAULT_IMAGE_BYTES) {
      skipped.push({ name: source.name, reason: "trop lourde (10 Mo au plus)" });
      continue;
    }
    if (source.contentType && !/^image\//i.test(source.contentType)) {
      skipped.push({ name: source.name, reason: "pas une image" });
      continue;
    }
    const data = await downloadImage(source.url, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: VAULT_IMAGE_BYTES }).catch(() => null);
    if (!data) {
      skipped.push({ name: source.name, reason: "téléchargement impossible" });
      continue;
    }
    images.push({ name: source.name, data });
  }
  return { images, skipped };
}

async function repliedTo(message) {
  if (!message?.reference?.messageId || typeof message.fetchReference !== "function") return null;
  return Promise.resolve().then(() => message.fetchReference()).catch(() => null);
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

async function showItem(ctx, vault, ownerId, self, number, refuse) {
  const item = vault.get(ownerId, number);
  if (!item) return refuse(`Rien au n°${number}. Tape coffre liste pour voir tes numéros.`);
  const file = item.kind === "image" ? vault.filePath(ownerId, item) : null;
  const data = file ? await readFile(file).catch(() => null) : null;
  if (item.kind === "image" && !data) return refuse(`Le fichier du n°${number} a disparu du disque.`);
  return answer(ctx, view.vaultItem({ ownerId, self, item }), data ? [{ attachment: data, name: `coffre-${item.number}.webp` }] : []);
}

async function shareTo(ctx, target, item, data, prefix) {
  const user = await Promise.resolve().then(() => ctx.app.client.users.fetch(target)).catch(() => null);
  const direct = user ? await Promise.resolve().then(() => user.createDM()).catch(() => null) : null;
  if (!direct?.send) return false;
  const intro = `**${ctx.user.name}** te partage le n°${item.number} de son coffre (« ${item.category} »). Pour le garder dans ton coffre : réponds au message ci-dessous avec ${prefix}coffre <catégorie>.`;
  if (!(await ctx.app.messenger.sendKept(direct, intro, [], target))) return false;
  const sent = item.kind === "image"
    ? await ctx.app.messenger.sendKept(direct, item.text || "", [{ attachment: data, name: `coffre-${item.number}.webp` }], target)
    : await ctx.app.messenger.sendKept(direct, item.text, [], target);
  return Boolean(sent);
}

async function exportTo(ctx, channel, vault, ownerId, items, { category, estimate, moved = false }) {
  const { messenger } = ctx.app;
  const title = category ? `« ${items[0].category} »` : "ton coffre";
  const started = await messenger.send(channel, view.toast(ICON.shield, `Export de ${title} en cours : ${items.length} objet${items.length > 1 ? "s" : ""}, environ ${estimate} fichier${estimate > 1 ? "s" : ""} .zip.`), 60, false, ctx.user.id);
  if (!started) {
    exportLog.delete(ctx.user.id);
    return ctx.reply(view.toast(ICON.warn, "Impossible de t'écrire en MP : ouvre tes messages privés à ce compte, puis relance l'export."), NOTICE_SECONDS * 2);
  }
  if (moved) {
    await ctx.reply(view.toast(ICON.shield, "Export du coffre envoyé dans tes MP."), NOTICE_SECONDS);
  }
  const stamp = new Date().toISOString().slice(0, 10);
  let part = 0;
  let zip = memoryZip();
  const skipped = [];
  const flush = async () => {
    if (!zip.writer.count) return true;
    await zip.writer.finish();
    part += 1;
    if (part > 1) await new Promise((resolve) => setTimeout(resolve, PART_GAP_MS));
    const sent = await messenger.sendKept(channel, `Export de ${title} · fichier ${part}`, [{ attachment: zip.buffer(), name: `coffre-${stamp}-${part}.zip` }], ctx.user.id);
    zip = memoryZip();
    return Boolean(sent);
  };
  for await (const entry of vault.exportEntries(ownerId, items)) {
    const cost = entryCost(entry.name, entry.data.length);
    if (cost + END_COST > PART_LIMIT) {
      skipped.push(entry.name);
      continue;
    }
    if (zip.writer.size + cost + END_COST > PART_LIMIT && !(await flush())) {
      return messenger.send(channel, view.error(`Export interrompu au fichier ${part} : Discord a refusé l'envoi. Réessaie dans quelques minutes.`), 60, false, ctx.user.id);
    }
    await zip.writer.add(entry.name, entry.data, entry);
  }
  if (!(await flush())) {
    return messenger.send(channel, view.error(`Export interrompu au fichier ${part} : Discord a refusé l'envoi. Réessaie dans quelques minutes.`), 60, false, ctx.user.id);
  }
  const note = skipped.length ? ` · ${skipped.length} image${skipped.length > 1 ? "s" : ""} trop lourde${skipped.length > 1 ? "s" : ""} pour Discord, à récupérer avec ${ctx.app.config.commandPrefix}coffre <n°>` : "";
  return messenger.sendKept(channel, view.toast(ICON.shield, `Export fini : ${part} fichier${part > 1 ? "s" : ""} .zip, ${items.length} objet${items.length > 1 ? "s" : ""}, avec un sommaire.txt${note}.`), [], ctx.user.id);
}

export const vaultCommands = [
  {
    names: ["coffre", "cf", "vault"],
    bare: {
      names: ["vault"],
      accepts(args) {
        const first = String(args ?? "").trim().split(/\s+/)[0].toLowerCase();
        return first === "" || Object.hasOwn(SUBCOMMANDS, first) || ITEM_NUMBER.test(first) || parseUserId(first) !== null;
      },
    },
    async run(ctx) {
      const { vault, config, access } = ctx.app;
      if (!vault) return ctx.fail("Le coffre est coupé (VAULT=false).");
      const prefix = config.commandPrefix;
      const contact = config.vault?.contactId ? { id: config.vault.contactId, name: config.vault.contactName ?? "le contact" } : null;
      const manager = ctx.isOwner || (contact !== null && ctx.user.id === contact.id);
      const unlimitedFor = (id) => access?.role?.(id) === "owner";
      let words = [...ctx.argv];
      let ownerId = ctx.user.id;
      const asked = words.length ? parseUserId(words[0]) : null;
      if (asked && asked !== ctx.user.id) {
        const spaceOnly = SUBCOMMANDS[(words[1] ?? "").toLowerCase()] === "space";
        if (!ctx.isOwner && !(manager && spaceOnly)) return ctx.fail("Chacun son coffre : seuls les owners peuvent ouvrir celui d'un autre.");
        ownerId = asked;
        words = words.slice(1);
      } else if (asked) {
        words = words.slice(1);
      }
      const self = ownerId === ctx.user.id;
      const actor = { isOwner: ctx.isOwner, asOwner: !self };
      const head = (words[0] ?? "").toLowerCase();
      let action = SUBCOMMANDS[head] ?? null;
      let rest = words.slice(1);
      let consumedBefore = 1;
      if (!words.length) {
        action = "overview";
      } else if (!action && ITEM_NUMBER.test(head)) {
        action = "show";
        rest = [head];
      } else if (!action) {
        action = "quick";
        rest = words;
        consumedBefore = 0;
      }
      const refuse = (text) => answer(ctx, view.error(text), [], 20);
      const fullMessage = (error) => `${error.message} ${contact ? `Pour plus de place, contacte ${contact.name} (<@${contact.id}>).` : "Supprime des objets pour faire de la place."}`;

      async function store(category, typedText, lifetime) {
        if (!self) return refuse("On ne range que dans son propre coffre.");
        const replied = await repliedTo(ctx.message);
        const sources = [...imageSources(ctx.message), ...imageSources(replied)];
        const quoted = !typedText && replied?.content ? String(replied.content) : "";
        const text = typedText || quoted;
        if (!text && !sources.length) return refuse(`Rien à ranger : écris un texte ou joins une image. Exemple : vault add mon texte`);
        const { images, skipped } = await download(sources);
        if (!images.length && skipped.length && !text) {
          return refuse(`Rien rangé : ${skipped.map((entry) => `${entry.name} (${entry.reason})`).join(", ")}.`);
        }
        const target = category ?? (images.length ? AUTO_CATEGORIES.image : AUTO_CATEGORIES.text);
        const result = await vault.add(ownerId, { category: target, text, images, lifetime }, actor);
        return answer(ctx, view.vaultAdded({ ...result, skipped: [...skipped, ...result.skipped], usage: vault.usage(ownerId), unlimited: unlimitedFor(ownerId), contact }), [], 30);
      }

      const handle = async () => {
        switch (action) {
          case "overview":
          case "categories":
            return answer(ctx, view.vaultOverview({ ownerId, self, categories: vault.categories(ownerId), usage: vault.usage(ownerId), prefix, unlimited: unlimitedFor(ownerId), contact }));
          case "help":
            return answer(ctx, view.vaultHelp({ prefix, self, usage: vault.usage(ownerId), unlimited: unlimitedFor(ownerId), contact }));
          case "add": {
            const tagged = /^#(.+)$/.exec(rest[0] ?? "");
            const quoted = !tagged && /^["«“]/.test(rest[0] ?? "") ? takeCategory(rest) : null;
            const category = tagged ? tagged[1] : quoted?.category ?? null;
            const used = tagged ? 1 : quoted ? rest.length - quoted.rest.length : 0;
            return store(category, textAfter(ctx.args, words, 1 + used), null);
          }
          case "quick": {
            const lifetime = parseLifetime(rest[0]);
            if (lifetime !== null) {
              rest = rest.slice(1);
              consumedBefore += 1;
            }
            const { category, rest: textWords } = takeCategory(rest);
            if (!category) return refuse(`Usage : ${prefix}coffre <catégorie> <texte> (et/ou des images jointes)`);
            const typedText = textAfter(ctx.args, words, consumedBefore + (rest.length - textWords.length));
            if (lifetime === null) {
              const known = vault.categories(ownerId).find((entry) => entry.label.toLowerCase() === category.toLowerCase() || entry.key === category.toLowerCase());
              const hasContent = typedText || imageSources(ctx.message).length || ctx.message?.reference?.messageId;
              if (!hasContent) {
                if (known) return showList(ctx, vault, ownerId, self, { kind: null, span: null, page: 1, category: known.label });
                const guess = lookalike(head);
                if (guess) return refuse(`Tu voulais dire ${prefix}coffre ${guess} ? Tape ${prefix}coffre aide pour tout voir.`);
                return refuse(`Rien dans « ${category} ». Pour y ranger quelque chose : ${prefix}coffre ${category} <texte>, ou joins une image.`);
              }
              if (!known) {
                const guess = lookalike(head);
                if (guess) return refuse(`Tu voulais dire ${prefix}coffre ${guess} ? Pour vraiment ranger dans « ${category} », écris ${prefix}coffre ajoute ${category} …`);
              }
            }
            return store(category, typedText, lifetime);
          }
          case "list":
            return showList(ctx, vault, ownerId, self, listFilters(rest));
          case "search": {
            const query = rest.join(" ").trim();
            if (query.length < 2) return refuse(`Usage : ${prefix}coffre cherche <mots> (2 lettres au moins)`);
            return showList(ctx, vault, ownerId, self, { kind: null, span: null, page: 1, category: null }, query);
          }
          case "show": {
            const match = ITEM_NUMBER.exec(String(rest[0] ?? ""));
            if (!match || Number(match[1]) < 1) return refuse(`Usage : ${prefix}coffre <n°>`);
            return showItem(ctx, vault, ownerId, self, Number(match[1]), refuse);
          }
          case "remove": {
            const match = ITEM_NUMBER.exec(String(rest[0] ?? ""));
            if (match) {
              const removed = await vault.remove(ownerId, Number(match[1]), actor);
              return answer(ctx, view.toast(ICON.broom, `n°${removed.number} mis à la corbeille pour ${TRASH_DAYS} jours · ${prefix}coffre restaure ${removed.number} pour le récupérer.`), [], 30);
            }
            const { category } = takeCategory(rest);
            if (!category) return refuse(`Usage : ${prefix}coffre supprime <n°> · ou une catégorie vide : ${prefix}coffre supprime <catégorie>`);
            const label = vault.dropEmptyCategory(ownerId, category);
            return answer(ctx, view.toast(ICON.broom, `Catégorie « ${label} » retirée.`), [], 30);
          }
          case "lock": {
            const { category } = takeCategory(rest);
            if (!category) return refuse(`Usage : ${prefix}coffre verrou <catégorie>`);
            const done = vault.lock(ownerId, category, actor);
            return answer(ctx, view.toast(ICON.lock, `« ${done.label} » verrouillée${done.locked === 2 ? " par un owner" : ""} : lecture seule.`), [], 30);
          }
          case "unlock": {
            const { category } = takeCategory(rest);
            if (!category) return refuse(`Usage : ${prefix}coffre deverrou <catégorie>`);
            const done = vault.unlock(ownerId, category, actor);
            return answer(ctx, view.toast(ICON.shield, `« ${done.label} » déverrouillée.`), [], 30);
          }
          case "trash": {
            const sub = (rest[0] ?? "").toLowerCase();
            if (sub === "vide" || sub === "vider") {
              if (!self && !ctx.isOwner) return refuse("Chacun son coffre.");
              const trashed = vault.trash(ownerId, { limit: 1 });
              if (!trashed.total) return refuse("La corbeille est déjà vide.");
              if (!["oui", "confirme"].includes((rest[1] ?? "").toLowerCase())) {
                return refuse(`Ça efface pour de bon ${trashed.total} objet${trashed.total > 1 ? "s" : ""} (${sizeLabel(trashed.bytes)}). Pour confirmer : ${prefix}coffre corbeille vide oui`);
              }
              const done = await vault.emptyTrash(ownerId);
              return answer(ctx, view.toast(ICON.broom, `Corbeille vidée : ${done.count} objet${done.count > 1 ? "s" : ""} effacé${done.count > 1 ? "s" : ""} pour de bon, ${sizeLabel(done.bytes)} libérés.`), [], 30);
            }
            const pageWord = rest.findIndex((word) => word.toLowerCase() === "page");
            const page = Math.max(1, Number(pageWord >= 0 ? rest[pageWord + 1] : /^p(\d+)$/i.exec(rest[0] ?? "")?.[1]) || 1);
            const found = vault.trash(ownerId, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
            const pages = Math.max(1, Math.ceil(found.total / PAGE_SIZE));
            return answer(ctx, view.vaultTrash({ ownerId, self, items: found.items, total: found.total, bytes: found.bytes, page, pages, prefix }), await minis(vault, ownerId, found.items));
          }
          case "restore": {
            const match = ITEM_NUMBER.exec(String(rest[0] ?? ""));
            if (!match) return refuse(`Usage : ${prefix}coffre restaure <n°> · ${prefix}coffre corbeille pour voir les numéros`);
            const item = await vault.restore(ownerId, Number(match[1]), actor);
            return answer(ctx, view.toast(ICON.shield, `n°${item.number} remis dans « ${item.category} ».`), [], 30);
          }
          case "share": {
            if (!self) return refuse("On ne partage que depuis son propre coffre.");
            const match = ITEM_NUMBER.exec(String(rest[0] ?? ""));
            const targets = [...new Set(rest.slice(1).map((word) => parseUserId(word)).filter(Boolean))];
            if (!match || !targets.length) return refuse(`Usage : ${prefix}coffre partage <n°> @ami (jusqu'à ${SHARE_RECIPIENTS} personnes)`);
            if (targets.length > SHARE_RECIPIENTS) return refuse(`${SHARE_RECIPIENTS} personnes au plus par partage.`);
            const item = vault.get(ownerId, Number(match[1]));
            if (!item) return refuse(`Rien au n°${match[1]}. Tape ${prefix}coffre liste pour voir tes numéros.`);
            const recent = (shareLog.get(ctx.user.id) ?? []).filter((at) => Date.now() - at < HOUR_MS);
            if (recent.length + targets.length > SHARE_PER_HOUR) return refuse(`${SHARE_PER_HOUR} partages par heure au plus : réessaie un peu plus tard.`);
            const file = item.kind === "image" ? vault.filePath(ownerId, item) : null;
            const data = file ? await readFile(file).catch(() => null) : null;
            if (item.kind === "image" && !data) return refuse(`Le fichier du n°${item.number} a disparu du disque.`);
            const done = [];
            const failed = [];
            for (const target of targets) {
              if (target === ctx.user.id) {
                failed.push(`<@${target}> (c'est toi)`);
                continue;
              }
              const role = access?.role?.(target);
              if (role !== "owner" && role !== "member") {
                failed.push(`<@${target}> (n'utilise pas le bot)`);
                continue;
              }
              const sent = await shareTo(ctx, target, item, data, prefix);
              if (sent) {
                done.push(`<@${target}>`);
                recent.push(Date.now());
              } else {
                failed.push(`<@${target}> (MP impossible)`);
              }
            }
            shareLog.set(ctx.user.id, recent);
            if (!done.length) return refuse(`n°${item.number} pas envoyé : ${failed.join(", ")}.`);
            return answer(ctx, view.toast(ICON.shield, `n°${item.number} envoyé en MP à ${done.join(", ")}${failed.length ? ` · pas envoyé à ${failed.join(", ")}` : ""}.`), [], 30);
          }
          case "export": {
            if (!self) return refuse("On n'exporte que son propre coffre.");
            if (ctx.message.author.id === ctx.app.client.user?.id) return refuse("Depuis le compte du bot, l'export resterait visible dans cette conversation : utilise le bouton « Tout télécharger » de la page Coffre du dashboard.");
            const last = exportLog.get(ctx.user.id) ?? 0;
            if (Date.now() - last < EXPORT_EVERY_MS) return refuse(`Un export toutes les ${Math.round(EXPORT_EVERY_MS / 60_000)} minutes au plus : réessaie un peu plus tard.`);
            const { category } = takeCategory(rest);
            const items = vault.exportItems(ownerId, { category });
            if (!items.length) return refuse(category ? `Rien à exporter dans « ${category} ».` : "Ton coffre est vide : rien à exporter.");
            const weight = items.reduce((total, item) => total + item.bytes, 0);
            const estimate = Math.max(1, Math.ceil(weight / PART_LIMIT));
            if (estimate > MAX_PARTS) {
              return refuse(`Ton coffre pèse ${sizeLabel(weight)} : trop pour l'envoyer sur Discord (${MAX_PARTS} fichiers de 10 Mo au plus). Exporte une catégorie à la fois : ${prefix}coffre export <catégorie>.`);
            }
            exportLog.set(ctx.user.id, Date.now());
            const { channel, moved } = await privateChannel(ctx);
            return exportTo(ctx, channel, vault, ownerId, items, { category, estimate, moved });
          }
          case "space": {
            const named = rest.length ? parseUserId(rest[0]) : null;
            const target = named ?? ownerId;
            const amount = named ? rest[1] : rest[0];
            if (target !== ctx.user.id && !manager) return refuse("Chacun son coffre : seuls les owners peuvent voir la place d'un autre.");
            if (amount === undefined) {
              return answer(ctx, view.vaultSpace({ ownerId: target, self: target === ctx.user.id, usage: vault.usage(target), unlimited: unlimitedFor(target), contact }));
            }
            if (!manager) {
              return refuse(`Seuls les owners${contact ? ` et ${contact.name}` : ""} peuvent changer la place d'un coffre.${contact ? ` Demande à ${contact.name} (<@${contact.id}>).` : ""}`);
            }
            const megabytes = parseSize(amount);
            const usage = vault.setQuota(target, megabytes, ctx.user.id);
            return answer(ctx, view.toast(ICON.shield, `Coffre de <@${target}> : ${sizeLabel(usage.maxBytes)}${megabytes === null ? " (place par défaut)" : ""} · ${sizeLabel(usage.bytes)} utilisés.`), [], 30);
          }
          default:
            return refuse(`Tape ${prefix}coffre aide pour voir comment ranger et retrouver.`);
        }
      };
      try {
        return await handle();
      } catch (error) {
        if (error instanceof VaultFullError) return refuse(fullMessage(error));
        if (error instanceof VaultError) return refuse(error.message);
        throw error;
      }
    },
  },
];
