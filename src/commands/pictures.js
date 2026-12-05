import { downloadImage } from "../media/http.js";
import { clean } from "../ui/theme.js";
import { targetOf } from "./target.js";

const PICTURE_SECONDS = 60;
const PICTURE_BYTES = 8 * 1024 * 1024;
const PICTURE_SIZE = 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const DISCORD_CDN = /^(?:cdn\.discordapp\.com|media\.discordapp\.net)$/;
const SERVER_WORDS = new Set(["serveur", "server", "srv", "ici"]);

function extensionOf(buffer) {
  if (buffer.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (buffer.subarray(1, 4).toString("latin1") === "PNG") return "png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF") return "webp";
  return "jpg";
}

function safeUrl(url) {
  try {
    return DISCORD_CDN.test(new URL(url).hostname) ? url : null;
  } catch {
    return null;
  }
}

async function fetchPicture(url) {
  const target = safeUrl(url);
  if (!target) return null;
  return downloadImage(target, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: PICTURE_BYTES }).catch(() => null);
}

function nameOf(user, member) {
  return clean(member?.displayName ?? user?.globalName ?? user?.username ?? "cette personne", 40);
}

async function userOf(ctx, id, force = false) {
  const { client } = ctx.app;
  return Promise.resolve()
    .then(() => client.users.fetch(id, { force }))
    .catch(() => client.users.cache.get(id) ?? null);
}

async function memberOf(ctx, id) {
  const guild = ctx.message.guild;
  if (!guild) return null;
  return guild.members?.cache?.get?.(id) ?? Promise.resolve().then(() => guild.members.fetch(id)).catch(() => null);
}

async function resolveTarget(ctx) {
  const words = [...ctx.argv];
  const server = words.length > 0 && SERVER_WORDS.has(words.at(-1).toLowerCase());
  if (server) words.pop();
  const target = await targetOf({ ...ctx, argv: words });
  if (!target.id) {
    await ctx.fail("Mentionne quelqu'un, colle son ID, ou réponds à un de ses messages.");
    return null;
  }
  return { ...target, server };
}

async function send(ctx, text, picture) {
  const { messenger } = ctx.app;
  return messenger.sendWithFiles(ctx.message.channel, text, [{ attachment: picture, name: `image.${extensionOf(picture)}` }], PICTURE_SECONDS, ctx.message.author.id);
}

function bannerHash(user, profile) {
  return profile?.user_profile?.banner ?? profile?.user?.banner ?? user?.banner ?? null;
}

export const pictureCommands = [
  {
    names: ["pp", "avatar", "av", "pfp"],
    async run(ctx) {
      const target = await resolveTarget(ctx);
      if (!target) return null;
      const user = await userOf(ctx, target.id);
      if (!user) return ctx.fail("Compte introuvable sur Discord.");
      const member = await memberOf(ctx, target.id);
      const guildAvatar = target.server ? member?.avatarURL?.({ dynamic: true, size: PICTURE_SIZE }) ?? null : null;
      if (target.server && !guildAvatar) {
        return ctx.fail(`${nameOf(user, member)} n'a pas de photo propre à ce serveur.`);
      }
      const url = guildAvatar ?? user.displayAvatarURL({ dynamic: true, size: PICTURE_SIZE });
      const picture = await fetchPicture(url);
      if (!picture) return ctx.fail("Photo de profil impossible à récupérer pour l'instant, réessaie.");
      return send(ctx, `Photo de profil${guildAvatar ? " sur ce serveur" : ""} de **${nameOf(user, member)}**`, picture);
    },
  },
  {
    names: ["banniere", "bannière", "banner", "bn"],
    async run(ctx) {
      const target = await resolveTarget(ctx);
      if (!target) return null;
      const user = await userOf(ctx, target.id, true);
      if (!user) return ctx.fail("Compte introuvable sur Discord.");
      const member = await memberOf(ctx, target.id);
      let url = typeof user.bannerURL === "function" ? user.bannerURL({ dynamic: true, size: PICTURE_SIZE }) : null;
      if (!url && typeof user.getProfile === "function") {
        const profile = await Promise.resolve().then(() => user.getProfile(ctx.message.guild?.id)).catch(() => null);
        const hash = bannerHash(user, profile);
        url = hash ? `https://cdn.discordapp.com/banners/${user.id}/${hash}.${String(hash).startsWith("a_") ? "gif" : "png"}?size=${PICTURE_SIZE}` : null;
      }
      if (!url) return ctx.fail(`${nameOf(user, member)} n'a pas de bannière.`);
      const picture = await fetchPicture(url);
      if (!picture) return ctx.fail("Bannière impossible à récupérer pour l'instant, réessaie.");
      return send(ctx, `Bannière de **${nameOf(user, member)}**`, picture);
    },
  },
];
