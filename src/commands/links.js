import { isIP } from "node:net";
import { domainToUnicode } from "node:url";
import QRCode from "qrcode";
import { createdAt } from "../person.js";
import { sendTool, toolReply } from "./encoding.js";
import { registeredAt } from "./network.js";

const INFO_SECONDS = 90;
const DAY_MS = 86_400_000;
const QR_MAX = 900;
const DATE_FORMAT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const STAMP_FORMAT = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "medium", timeZone: "Europe/Paris" });
const DISCORD_EPOCH = 1_420_070_400_000n;

const IP_LOGGERS = new Set(["grabify.link", "grabify.org", "iplogger.org", "iplogger.com", "iplogger.ru", "iplogger.co", "iplogger.info", "2no.co", "yip.su", "iplis.ru", "ezstat.ru", "blasze.com", "blasze.tk", "ps3cfw.com", "bmwforum.co", "leancoding.co", "spottyfly.com", "stopify.co", "yoütu.be", "xn--yotu-1ra.be", "lovebird.guru", "trulove.guru", "dateing.club", "otherhalf.life", "shrekis.life", "datasig.io", "datauth.io", "headshot.monster", "gaming-at-my.best", "progaming.monster", "yourmy.monster", "screenshare.host", "imageshare.best", "screenshot.best", "gamingfun.me", "catsnthing.com", "catsnthings.fun", "joinmy.site", "fortnitechat.site", "fortnight.space", "freegiftcards.co", "stopify.co", "quickmessage.us", "canadianlumberjacks.online", "iplogger.cn", "wl.gl", "ed.tc", "bc.ax", "maper.info"]);
const SHORTENERS = new Set(["bit.ly", "bitly.com", "tinyurl.com", "t.co", "goo.gl", "is.gd", "v.gd", "ow.ly", "buff.ly", "cutt.ly", "rb.gy", "shorturl.at", "tiny.cc", "t.ly", "s.id", "rebrand.ly", "bl.ink", "lnkd.in", "shorte.st", "adf.ly", "linktr.ee", "u.to", "clck.ru", "qr.ae", "soo.gd", "short.io", "tr.ee", "x.gd", "urlz.fr", "lc.cx"]);
const OFFICIAL = new Set(["discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media", "discord.new", "discord.gift", "discordstatus.com", "steamcommunity.com", "steampowered.com", "steamstatic.com", "youtube.com", "youtu.be", "google.com", "paypal.com", "twitch.tv", "kick.com", "tiktok.com", "instagram.com", "twitter.com", "x.com", "spotify.com", "epicgames.com", "roblox.com", "github.com", "microsoft.com", "apple.com", "amazon.fr", "amazon.com", "netflix.com", "riotgames.com", "leagueoflegends.com", "valorant.com"]);
const BRANDS = ["discord", "steam", "steamcommunity", "steampowered", "nitro", "paypal", "youtube", "twitch", "roblox", "epicgames", "spotify", "instagram", "tiktok", "netflix", "microsoft", "google", "apple", "riotgames", "valorant", "github", "binance", "coinbase", "metamask"];
const RISKY_ENDINGS = new Set(["tk", "ml", "ga", "cf", "gq", "xyz", "top", "click", "link", "work", "rest", "fit", "monster", "buzz", "cyou", "icu", "gift", "su", "zip", "mov"]);
const BAIT_WORDS = ["nitro", "gift", "free", "gratuit", "airdrop", "giveaway", "verify", "verification", "login", "connexion", "claim", "promo", "skins", "robux", "vbucks", "crypto", "wallet"];
const TWO_LEVEL = new Set(["co", "com", "org", "net", "gouv", "ac", "gov", "edu"]);
const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.com\/invite)\/([\w-]{2,32})/i;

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

function fold(text) {
  return text.replace(/0/g, "o").replace(/1/g, "l").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/rn/g, "m").replace(/vv/g, "w");
}

export function imitationOf(name) {
  const tokens = [...new Set([name, ...name.split(/[-_.]/)])].filter((token) => token.length >= 3);
  let best = null;
  for (const brand of BRANDS) {
    for (const token of tokens) {
      const variants = new Set([token, fold(token), fold(token).replace(/l/g, "i"), token.replace(/1/g, "i")]);
      for (const variant of variants) {
        let gap = null;
        if (variant === brand) gap = token === name && variant === token ? null : 0;
        else if (brand.length >= 5 && variant.includes(brand)) gap = 1;
        else if (brand.length >= 5) gap = distance(variant, brand);
        const limit = brand.length >= 9 ? 2 : 1;
        if (gap === null || gap > limit) continue;
        if (!best || gap < best.gap || (gap === best.gap && brand.length > best.brand.length)) best = { brand, gap };
      }
    }
  }
  return best?.brand ?? null;
}

export function parseLink(text) {
  const raw = String(text ?? "").trim().replace(/^<|>$/g, "").split(/\s+/)[0] ?? "";
  if (!raw || /^\d+$/.test(raw)) return null;
  try {
    const typedScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
    const url = new URL(typedScheme ? raw : `https://${raw}`);
    if (!url.hostname.includes(".") && !isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
    return Object.assign(url, { typedScheme });
  } catch {
    return null;
  }
}

export function registrable(hostname) {
  const labels = hostname.toLowerCase().replace(/\.$/, "").split(".");
  if (labels.length >= 3 && TWO_LEVEL.has(labels.at(-2)) && labels.at(-1).length === 2) return labels.slice(-3).join(".");
  return labels.slice(-2).join(".");
}

function mixedScripts(text) {
  const scripts = new Set();
  for (const character of text) {
    if (/\p{Script=Latin}/u.test(character)) scripts.add("latin");
    else if (/\p{Script=Cyrillic}/u.test(character)) scripts.add("cyrillique");
    else if (/\p{Script=Greek}/u.test(character)) scripts.add("grec");
    else if (/\p{L}/u.test(character)) scripts.add("autre");
  }
  return scripts;
}

export function inspectLink(url, { registered = null, now = Date.now() } = {}) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  const site = isIP(host) ? host : registrable(host);
  const danger = [];
  const doubt = [];
  const good = [];
  if (IP_LOGGERS.has(site) || IP_LOGGERS.has(host)) danger.push("lien de traçage d'IP connu : l'ouvrir donne ton adresse IP à celui qui l'a créé");
  if (SHORTENERS.has(site) || SHORTENERS.has(host)) doubt.push("raccourcisseur : la vraie destination est cachée, ne l'ouvre pas sans savoir d'où il vient");
  if (url.username || url.password || /@/.test(url.href.split("?")[0].replace(/^[a-z]+:\/\//i, "").split("/")[0])) danger.push("un @ dans l'adresse : tout ce qui est avant est un leurre, la vraie destination est après");
  if (isIP(host)) doubt.push("adresse IP à la place d'un nom de site : les sites honnêtes n'en ont presque jamais besoin");
  const unicodeHost = isIP(host) ? host : domainToUnicode(host) || host;
  if (host.split(".").some((label) => label.startsWith("xn--"))) danger.push("nom écrit avec des lettres d'autres alphabets (punycode) : souvent une copie d'un vrai site");
  if (mixedScripts(url.hostname).size > 1) danger.push("lettres de plusieurs alphabets mélangées dans le nom du site");
  const official = OFFICIAL.has(site);
  if (official) good.push("domaine officiel connu");
  if (!official && !isIP(host)) {
    const name = site.split(".")[0];
    const imitated = imitationOf(name);
    if (imitated) danger.push(`imite « ${imitated} » sans être son site officiel`);
    const bait = BAIT_WORDS.filter((word) => url.href.toLowerCase().includes(word));
    if (bait.length && (imitated || doubt.length || danger.length)) danger.push(`mots d'appât : ${bait.slice(0, 4).join(", ")}`);
    else if (bait.length) doubt.push(`mots souvent utilisés dans les arnaques : ${bait.slice(0, 4).join(", ")}`);
    if (RISKY_ENDINGS.has(site.split(".").at(-1))) doubt.push(`extension .${site.split(".").at(-1)} très utilisée par les arnaques`);
  }
  if (registered) {
    const days = Math.floor((now - registered) / DAY_MS);
    if (days < 30) danger.push(`site créé il y a ${days} jour${days > 1 ? "s" : ""} seulement`);
    else if (days < 365) doubt.push(`site récent : créé le ${DATE_FORMAT.format(new Date(registered))}`);
    else good.push(`site créé le ${DATE_FORMAT.format(new Date(registered))}`);
  }
  if (url.protocol === "http:" && url.typedScheme !== false) doubt.push("pas de connexion chiffrée (http sans s)");
  const verdict = danger.length ? "dangereux" : doubt.length ? "suspect" : "rien de louche vu";
  return { host: unicodeHost !== host ? `${unicodeHost} (écrit ${host})` : host, site, verdict, danger, doubt, good };
}

export function snowflakeInfo(id) {
  if (!/^\d{15,21}$/.test(String(id ?? ""))) return null;
  const value = BigInt(id);
  const time = Number((value >> 22n) + DISCORD_EPOCH);
  if (time > Date.now() + DAY_MS) return null;
  return { time, worker: Number((value >> 17n) & 0x1fn), process: Number((value >> 12n) & 0x1fn), increment: Number(value & 0xfffn) };
}

function kindOf(client, id) {
  if (client?.users?.cache?.has?.(id)) return "un compte";
  if (client?.guilds?.cache?.has?.(id)) return "un serveur";
  if (client?.channels?.cache?.has?.(id)) return "un salon";
  for (const guild of client?.guilds?.cache?.values?.() ?? []) {
    if (guild.roles?.cache?.has?.(id)) return "un rôle";
    if (guild.emojis?.cache?.has?.(id)) return "un emoji";
  }
  return null;
}

export const linkCommands = [
  {
    names: ["url", "lien", "scan"],
    async run(ctx) {
      const url = parseLink(ctx.args);
      if (!url) return ctx.fail("Usage : url <lien à vérifier>. Le bot ne l'ouvre jamais.");
      const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      const registered = isIP(host) ? null : await registeredAt(registrable(host)).catch(() => null);
      const result = inspectLink(url, { registered });
      const title = result.verdict === "dangereux" ? "Lien dangereux" : result.verdict === "suspect" ? "Lien suspect" : "Rien de louche vu";
      const rows = [{ label: "Site", value: result.host }, { label: "Verdict", value: result.verdict }, ...result.danger.map((line) => ({ label: "✖", value: line })), ...result.doubt.map((line) => ({ label: "⚠", value: line })), ...result.good.map((line) => ({ label: "✓", value: line }))];
      return sendTool(ctx, toolReply("Lien", title, rows, { subtitle: "le bot n'a pas ouvert le lien", tone: result.verdict === "dangereux" ? "error" : result.verdict === "suspect" ? "warn" : null }), INFO_SECONDS);
    },
  },
  {
    names: ["invite", "inv"],
    async run(ctx) {
      const code = INVITE.exec(ctx.args)?.[1] ?? (/^[\w-]{2,32}$/.test(ctx.argv[0] ?? "") ? ctx.argv[0] : null);
      if (!code) return ctx.fail("Usage : invite discord.gg/xxxx. Le bot ne rejoint pas le serveur.");
      const invite = await Promise.resolve().then(() => ctx.app.client.fetchInvite(code)).catch(() => null);
      if (!invite?.guild) return ctx.fail("Invitation invalide ou expirée.");
      const guildId = invite.guild.id;
      const rows = [
        { label: "Serveur", value: invite.guild.name },
        { label: "ID", value: guildId, mono: true },
        { label: "Créé le", value: DATE_FORMAT.format(new Date(Number((BigInt(guildId) >> 22n) + DISCORD_EPOCH))) },
        invite.memberCount ? { label: "Membres", value: `${invite.memberCount}${invite.presenceCount ? ` (${invite.presenceCount} en ligne)` : ""}` } : null,
        invite.channel?.name ? { label: "Salon", value: `#${invite.channel.name}` } : null,
        { label: "Expire", value: invite.expiresTimestamp ? DATE_FORMAT.format(new Date(invite.expiresTimestamp)) : "jamais" },
        ctx.app.client.guilds?.cache?.has?.(guildId) ? { label: "Compte", value: "déjà dans ce serveur" } : null,
      ].filter(Boolean);
      return sendTool(ctx, toolReply("Invitation", invite.guild.name, rows, { subtitle: "le bot n'a pas rejoint le serveur" }), INFO_SECONDS);
    },
  },
  {
    names: ["snowflake", "sf"],
    async run(ctx) {
      const id = (ctx.argv[0] ?? "").replace(/\D/g, "");
      const info = snowflakeInfo(id);
      if (!info) return ctx.fail("Usage : snowflake <ID Discord> (15 à 21 chiffres)");
      const kind = kindOf(ctx.app.client, id);
      const rows = [
        { label: "ID", value: id, mono: true },
        { label: "Créé le", value: STAMP_FORMAT.format(new Date(info.time)) },
        { label: "Il y a", value: `<t:${Math.floor(info.time / 1000)}:R>`, raw: true },
        { label: "Horodatage", value: String(info.time), mono: true },
        { label: "Type", value: kind ?? "inconnu du compte" },
        { label: "Détail", value: `machine ${info.worker} · processus ${info.process} · numéro ${info.increment}` },
      ];
      return sendTool(ctx, toolReply("Snowflake", "Snowflake", rows), INFO_SECONDS);
    },
  },
  {
    names: ["qr", "qrcode"],
    async run(ctx) {
      const text = ctx.args.trim();
      if (!text) return ctx.fail("Usage : qr <texte ou lien>");
      if (text.length > QR_MAX) return ctx.fail(`Texte trop long pour un QR code lisible : ${QR_MAX} caractères au plus.`);
      const image = await QRCode.toBuffer(text, { type: "png", width: 512, margin: 2, errorCorrectionLevel: "M" });
      return ctx.app.messenger.sendWithFiles(ctx.message.channel, "QR code prêt", [{ attachment: image, name: "qr.png" }], INFO_SECONDS, ctx.message.author.id);
    },
  },
];
