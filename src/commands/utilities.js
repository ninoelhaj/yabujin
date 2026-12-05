import sharp from "sharp";
import { downloadImage } from "../media/http.js";
import { createdAt } from "../person.js";
import { view } from "../ui/views.js";
import { targetOf } from "./target.js";

const INFO_SECONDS = 60;
const PICTURE_BYTES = 8 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const EMOJIS_MAX = 5;
const CUSTOM_EMOJI = /<(a?):(\w{2,32}):(\d{17,20})>/g;
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const SWATCH_SIZE = 256;
const COLOR_NAMES = [
  ["noir", 0, 0, 0], ["blanc", 255, 255, 255], ["gris", 128, 128, 128], ["gris clair", 200, 200, 200], ["gris foncé", 64, 64, 64],
  ["rouge", 220, 20, 30], ["rouge sang", 138, 7, 7], ["bordeaux", 109, 7, 26], ["rose", 255, 105, 180], ["rose pâle", 255, 200, 215],
  ["orange", 255, 140, 0], ["corail", 255, 127, 80], ["jaune", 255, 215, 0], ["or", 212, 175, 55], ["beige", 230, 210, 180],
  ["marron", 120, 70, 30], ["chocolat", 75, 40, 20], ["vert", 30, 160, 60], ["vert clair", 144, 238, 144], ["vert foncé", 0, 80, 30],
  ["kaki", 120, 120, 60], ["turquoise", 64, 224, 208], ["cyan", 0, 200, 230], ["bleu ciel", 135, 206, 235], ["bleu", 30, 90, 220],
  ["bleu marine", 0, 0, 100], ["indigo", 75, 0, 130], ["violet", 140, 60, 200], ["lavande", 190, 170, 240], ["magenta", 230, 0, 160],
];

async function memberOf(guild, id) {
  if (!guild) return null;
  return guild.members?.cache?.get?.(id) ?? Promise.resolve().then(() => guild.members.fetch(id)).catch(() => null);
}

async function userOf(ctx, id) {
  const { client } = ctx.app;
  return client.users.cache.get(id) ?? Promise.resolve().then(() => client.users.fetch(id)).catch(() => null);
}

function displayOf(user, member, id) {
  return member?.displayName ?? user?.globalName ?? user?.username ?? id;
}

function sendFiles(ctx, text, files) {
  return ctx.app.messenger.sendWithFiles(ctx.message.channel, text, files, INFO_SECONDS, ctx.message.author.id);
}

export function nearestColorName(red, green, blue) {
  let best = COLOR_NAMES[0];
  let distance = Infinity;
  for (const entry of COLOR_NAMES) {
    const [, r, g, b] = entry;
    const meanRed = (red + r) / 2;
    const gap = (2 + meanRed / 256) * (red - r) ** 2 + 4 * (green - g) ** 2 + (2 + (255 - meanRed) / 256) * (blue - b) ** 2;
    if (gap < distance) {
      distance = gap;
      best = entry;
    }
  }
  return best[0];
}

export function parseHexColor(text) {
  const match = HEX.exec(String(text ?? "").trim());
  if (!match) return null;
  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];
  const value = Number.parseInt(digits, 16);
  return { hex: `#${digits.toUpperCase()}`, red: (value >> 16) & 255, green: (value >> 8) & 255, blue: value & 255 };
}

export function emojisIn(text) {
  const found = [];
  const seen = new Set();
  for (const match of String(text ?? "").matchAll(CUSTOM_EMOJI)) {
    if (seen.has(match[3])) continue;
    seen.add(match[3]);
    found.push({ animated: match[1] === "a", name: match[2], id: match[3] });
  }
  return found;
}

export const utilityCommands = [
  {
    names: ["serveur", "server", "si", "serverinfo"],
    async run(ctx) {
      const guild = ctx.message.guild;
      if (!guild) return ctx.fail("Cette commande marche seulement dans un serveur.");
      const owner = guild.ownerId ? await memberOf(guild, guild.ownerId) : null;
      const payload = view.serverInfo({
        id: guild.id,
        name: guild.name,
        description: guild.description ?? null,
        members: guild.memberCount ?? guild.members?.cache?.size ?? 0,
        channels: guild.channels?.cache?.size ?? 0,
        roles: Math.max(0, (guild.roles?.cache?.size ?? 1) - 1),
        emojis: guild.emojis?.cache?.size ?? 0,
        boosts: guild.premiumSubscriptionCount ?? 0,
        tier: String(guild.premiumTier ?? "0").replace(/\D/g, "") || "0",
        createdAt: guild.createdTimestamp ?? createdAt(guild.id),
        ownerName: owner ? displayOf(owner.user, owner, guild.ownerId) : null,
      });
      const iconUrl = typeof guild.iconURL === "function" ? guild.iconURL({ dynamic: true, size: 512 }) : null;
      const icon = iconUrl ? await downloadImage(iconUrl, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: PICTURE_BYTES }).catch(() => null) : null;
      if (!icon) return ctx.reply(payload, INFO_SECONDS);
      return sendFiles(ctx, payload, [{ attachment: icon, name: `icone.${iconUrl.includes(".gif") ? "gif" : "png"}` }]);
    },
  },
  {
    names: ["roles", "rôles"],
    async run(ctx) {
      const guild = ctx.message.guild;
      if (!guild) return ctx.fail("Cette commande marche seulement dans un serveur.");
      const target = await targetOf(ctx);
      if (!target.id) return ctx.fail("Mentionne quelqu'un, colle son ID, ou réponds à un de ses messages.");
      const member = await memberOf(guild, target.id);
      if (!member) return ctx.fail("Cette personne n'est pas sur ce serveur.");
      const roles = [...(member.roles?.cache?.values?.() ?? [])]
        .filter((role) => role.id !== guild.id)
        .sort((left, right) => (right.position ?? 0) - (left.position ?? 0))
        .map((role) => ({ name: role.name, color: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : null }));
      return ctx.reply(view.memberRoles({ name: displayOf(member.user, member, target.id), roles, joinedAt: member.joinedTimestamp ?? null }), INFO_SECONDS);
    },
  },
  {
    names: ["id", "age", "âge"],
    async run(ctx) {
      const target = await targetOf(ctx);
      if (!target.id) return ctx.fail("Mentionne quelqu'un, colle son ID, ou réponds à un de ses messages.");
      const born = createdAt(target.id);
      if (!born) return ctx.fail("ID Discord illisible.");
      const user = await userOf(ctx, target.id);
      const member = await memberOf(ctx.message.guild, target.id);
      return ctx.reply(view.accountId({ id: target.id, name: displayOf(user, member, target.id), createdAt: born }), INFO_SECONDS);
    },
  },
  {
    names: ["emoji", "emote", "jumbo"],
    async run(ctx) {
      let found = emojisIn(ctx.args);
      if (!found.length && ctx.message.reference?.messageId && typeof ctx.message.fetchReference === "function") {
        const replied = await Promise.resolve().then(() => ctx.message.fetchReference()).catch(() => null);
        found = emojisIn(replied?.content);
      }
      if (!found.length) return ctx.fail("Mets un emoji de serveur après la commande (ou réponds à un message qui en contient). Les emojis normaux sont déjà en grand dans Discord.");
      const files = [];
      for (const emoji of found.slice(0, EMOJIS_MAX)) {
        const url = `https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? "gif" : "png"}?size=512&quality=lossless`;
        const data = await downloadImage(url, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: PICTURE_BYTES }).catch(() => null);
        if (data) files.push({ attachment: data, name: `${emoji.name}.${emoji.animated ? "gif" : "png"}` });
      }
      if (!files.length) return ctx.fail("Emoji impossible à récupérer pour l'instant, réessaie.");
      const names = found.slice(0, files.length).map((emoji) => `:${emoji.name}:`).join(" ");
      const extra = found.length > EMOJIS_MAX ? ` (les ${EMOJIS_MAX} premiers)` : "";
      return sendFiles(ctx, `Emoji en grand : ${names}${extra}`, files);
    },
  },
  {
    names: ["couleur", "color", "colour", "col"],
    async run(ctx) {
      const color = parseHexColor(ctx.argv[0]);
      if (!color) return ctx.fail("Usage : couleur #e10613 (code hexadécimal à 3 ou 6 chiffres)");
      const swatch = await sharp({ create: { width: SWATCH_SIZE, height: SWATCH_SIZE, channels: 3, background: { r: color.red, g: color.green, b: color.blue } } }).png().toBuffer();
      const text = `**${color.hex}** · rgb(${color.red}, ${color.green}, ${color.blue}) · proche de « ${nearestColorName(color.red, color.green, color.blue)} »`;
      return sendFiles(ctx, text, [{ attachment: swatch, name: `${color.hex.slice(1)}.png` }]);
    },
  },
];

