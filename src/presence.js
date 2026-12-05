import { CustomStatus, RichPresence } from "@lng2004/discord.js-selfbot-v13";
import { tiktokLink } from "./media/tiktok.js";

const ROTATE_MS = 30_000;
const NAME = "Yabujin";
const MAX_TEXT = 120;
const IMAGE_CACHE = 200;
const STEP_DELAY_MS = 3_000;
const CUSTOM_TYPE = 4;
const FALLBACK_EMOJI = "🩸";
const DEFAULT_EMOJI = ":emojiyabujin:";
const CUSTOM_EMOJI = /^<(a?):(\w{2,32}):(\d{17,20})>$/;
const NAMED_EMOJI = /^:(\w{2,32}):$/;
const MAX_UNICODE_EMOJI = 16;

export function statusEmoji(value) {
  const text = String(value ?? "").trim();
  const custom = CUSTOM_EMOJI.exec(text);
  if (custom) {
    return { id: custom[3], name: custom[2], animated: custom[1] === "a" };
  }
  const named = NAMED_EMOJI.exec(text);
  if (named) {
    return { id: null, name: named[1], animated: false };
  }
  if (text && text.length <= MAX_UNICODE_EMOJI && /\p{Extended_Pictographic}/u.test(text) && !/[\p{L}\p{N}<>:]/u.test(text)) {
    return text;
  }
  return statusEmoji(DEFAULT_EMOJI);
}

const LEVELS = Object.freeze([
  { label: "complète" },
  { label: "sans logo", noAvatar: true },
  { label: "sans boutons", noAvatar: true, noButtons: true },
  { label: "type « Joue »", noAvatar: true, noButtons: true, playingType: true },
  { label: "sans pochette", noAvatar: true, noButtons: true, playingType: true, noCover: true },
  { label: "sans appli", noAvatar: true, noButtons: true, playingType: true, noCover: true, noApp: true },
]);

const YOUTUBE_THUMB = /^https?:\/\/i\d?\.ytimg\.com\/(?:vi|vi_webp)\/([\w-]{11})\//i;
const IMAGE_KINDS = [
  [/^mp:external\//, "pochette"],
  [/^mp:avatars\/|^mp:embed\/avatars\//, "avatar"],
];

function short(text, length = MAX_TEXT) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function validUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function coverUrl(url) {
  const youtube = YOUTUBE_THUMB.exec(url ?? "");
  return youtube ? `https://i.ytimg.com/vi/${youtube[1]}/hqdefault.jpg` : url;
}

function imageKind(image) {
  if (!image) {
    return "aucune";
  }
  return IMAGE_KINDS.find(([pattern]) => pattern.test(image))?.[1] ?? "autre";
}

function richOf(session) {
  return session?.activities?.find((activity) => activity?.type !== CUSTOM_TYPE && activity?.name === NAME) ?? null;
}

export class Presence {
  #client;
  #appId;
  #emoji;
  #status;
  #prefix;
  #stats;
  #images = new Map();
  #timer = null;
  #turn = 0;
  #playing = null;
  #level = 0;
  #pending = null;
  #echo = null;
  #sharing = null;
  #stepTimer = null;
  #refreshId = 0;

  #onError;
  #onNotice;
  #lastError = "";
  #coverError = "";
  #notices = new Set();
  #sent = null;

  constructor({ client, appId, status, prefix, stats, emoji = DEFAULT_EMOJI, onError = null, onNotice = null }) {
    this.#client = client;
    this.#emoji = statusEmoji(emoji);
    this.#appId = /^\d{17,20}$/.test(appId ?? "") ? appId : null;
    this.#status = status;
    this.#prefix = prefix.trim();
    this.#stats = stats;
    this.#onError = onError;
    this.#onNotice = onNotice;
    this.#client.on?.("raw", (packet) => {
      if (packet?.t === "SESSIONS_REPLACE") {
        this.#onSessions(packet.d);
      }
    });
  }

  get level() {
    return LEVELS[this.#level].label;
  }

  #report(error) {
    const text = String(error?.message ?? error);
    if (text !== this.#lastError) {
      this.#lastError = text;
      this.#onError?.(error);
    }
  }

  #notice(text) {
    if (!this.#notices.has(text)) {
      this.#notices.add(text);
      this.#onNotice?.(text);
    }
  }

  async ensureStatus() {
    const settings = this.#client.settings;
    if (!settings?.edit) {
      return { changed: false, saved: null };
    }
    let raw = settings.raw ?? {};
    if (!("status" in raw) && !("show_current_game" in raw) && settings.fetch) {
      try {
        await settings.fetch();
        raw = settings.raw ?? {};
      } catch {}
    }
    const saved = raw.status ?? null;
    const shared = raw.show_current_game ?? settings.activityDisplay ?? null;
    this.#sharing = shared;
    const patch = {};
    if (saved !== this.#status) {
      patch.status = this.#status;
    }
    if (shared === false) {
      patch.show_current_game = true;
    }
    if (Object.keys(patch).length === 0) {
      return { changed: false, saved, sharingEnabled: false };
    }
    try {
      await settings.edit(patch);
      if ("show_current_game" in patch) {
        this.#sharing = true;
      }
      return { changed: "status" in patch, saved, sharingEnabled: "show_current_game" in patch };
    } catch (error) {
      this.#report(error);
      return { changed: false, saved, failed: true };
    }
  }

  start() {
    this.#timer ??= setInterval(() => {
      this.#turn += 1;
      void this.#refresh();
    }, ROTATE_MS);
    this.#timer.unref?.();
    return this.#refresh();
  }

  stop() {
    clearInterval(this.#timer);
    clearTimeout(this.#stepTimer);
    this.#timer = null;
    this.#refreshId += 1;
  }

  playing(item, { position = 0, paused = false } = {}) {
    const offset = Number.isFinite(position) && position > 0 ? position * 1000 : 0;
    this.#playing = { item, since: Date.now() - offset, paused: Boolean(paused) };
    return this.#refresh();
  }

  idle() {
    this.#playing = null;
    return this.#refresh();
  }

  #avatar() {
    return this.#client.user?.displayAvatarURL({ format: "png", size: 256, dynamic: false }) ?? null;
  }

  async #external(source) {
    const url = coverUrl(source);
    if (!this.#appId || !validUrl(url) || /discordapp\.(com|net)/.test(new URL(url).hostname)) {
      return null;
    }
    if (!this.#images.has(url)) {
      if (this.#images.size >= IMAGE_CACHE) {
        this.#images.delete(this.#images.keys().next().value);
      }
      this.#images.set(url, RichPresence.getExternal(this.#client, this.#appId, url)
        .then((assets) => {
          const path = assets?.[0]?.external_asset_path;
          if (!path) {
            throw new Error("réponse vide de Discord");
          }
          this.#coverError = "";
          return path.startsWith("mp:") ? path : `mp:${path}`;
        })
        .catch((error) => {
          this.#images.delete(url);
          const text = String(error?.message ?? error).slice(0, 120);
          if (text !== this.#coverError) {
            this.#onError?.(new Error(`pochette refusée par Discord : ${text}`));
          }
          this.#coverError = text;
          return null;
        }));
    }
    return this.#images.get(url);
  }

  describe() {
    if (!this.#sent) {
      return "rien envoyé pour l'instant";
    }
    const activity = this.#sent.activities.find((entry) => entry instanceof RichPresence);
    const parts = [
      this.#appId ? "appli ok" : "PRESENCE_APP_ID manquant : ni pochette ni bouton",
      `partage d'activité ${this.#sharing === false ? "COUPÉ" : this.#sharing === true ? "activé" : "inconnu"}`,
      activity ? `${activity.details ?? activity.name}` : "aucune activité",
      `image ${imageKind(activity?.assets?.largeImage)}`,
      `boutons ${activity?.buttons?.length ? activity.buttons.join(" + ") : "aucun"}`,
      `emoji ${typeof this.#emoji === "string" ? this.#emoji : `:${this.#emoji.name}:`}`,
      `version ${this.level}`,
      `écho Discord : ${this.#echoText()}`,
    ];
    if (this.#coverError) {
      parts.push(`dernière erreur pochette : ${this.#coverError}`);
    }
    if (this.#lastError) {
      parts.push(`erreur : ${this.#lastError}`);
    }
    return parts.join(" · ");
  }

  #echoText() {
    if (!this.#echo) {
      return "pas encore reçu";
    }
    const { kept, shown, others, removed } = this.#echo;
    const pieces = [kept ? "activité gardée" : "activité JETÉE"];
    if (kept && shown === false) {
      pieces.push("cachée par une autre session");
    }
    if (removed.length) {
      pieces.push(`${removed.join(", ")} retiré${removed.length > 1 ? "s" : ""}`);
    }
    if (others.length) {
      pieces.push(`autres sessions du compte : ${others.join(", ")}`);
    }
    return pieces.join(", ");
  }

  #ownSessionId() {
    const shards = this.#client.ws?.shards;
    return shards?.first?.()?.sessionId ?? null;
  }

  #onSessions(sessions) {
    if (!Array.isArray(sessions)) {
      return;
    }
    const ownId = this.#ownSessionId();
    const mine = sessions.find((session) => session?.session_id === ownId) ?? null;
    const all = sessions.find((session) => session?.session_id === "all") ?? null;
    const pending = this.#pending;
    if (!mine || !pending) {
      return;
    }
    const echoed = mine.activities?.some((activity) => activity?.type === CUSTOM_TYPE && activity?.state === pending.marker);
    if (!echoed) {
      return;
    }
    this.#pending = null;
    const others = sessions
      .filter((session) => session && session !== mine && session !== all)
      .map((session) => session.client_info?.client ?? "inconnue");
    const kept = richOf(mine);
    const shown = all ? Boolean(richOf(all)) : null;
    const removed = [];
    if (kept && pending.cover && !kept.assets?.large_image) {
      removed.push("pochette");
    }
    if (kept && pending.buttons && !kept.buttons?.length) {
      removed.push("boutons");
    }
    this.#echo = { at: Date.now(), kept: Boolean(kept), shown, others, removed };
    if (!kept) {
      this.#stepDown(pending.level);
      return;
    }
    if (shown === false && others.length) {
      this.#notice(`le compte est aussi ouvert ailleurs (${others.join(", ")}) : cette session cache la présence du bot, ferme-la`);
    }
    if (removed.length) {
      this.#notice(`Discord a retiré ${removed.join(" et ")} de l'activité`);
    }
  }

  #stepDown(failedLevel) {
    if (failedLevel !== this.#level) {
      return;
    }
    if (this.#level >= LEVELS.length - 1) {
      this.#notice("Discord refuse toute activité de ce compte : seul le statut perso s'affiche");
      return;
    }
    this.#level += 1;
    this.#notice(`Discord a jeté l'activité, nouvel essai en version ${this.level}`);
    clearTimeout(this.#stepTimer);
    this.#stepTimer = setTimeout(() => void this.#refresh(), STEP_DELAY_MS);
    this.#stepTimer.unref?.();
  }

  #mark() {
    if (typeof this.#emoji === "string") {
      return this.#emoji;
    }
    const premium = this.#client.user?.premiumType;
    if (premium === 0 || premium === null) {
      this.#notice(`emoji « ${this.#emoji.name} » ignoré : un emoji de serveur dans le statut demande Nitro sur ce compte, retour à ${FALLBACK_EMOJI}`);
      return FALLBACK_EMOJI;
    }
    if (this.#emoji.id) {
      return this.#emoji;
    }
    const found = this.#client.emojis?.cache?.find((emoji) => emoji.name === this.#emoji.name);
    if (!found) {
      this.#notice(`emoji « ${this.#emoji.name} » introuvable dans les serveurs du compte, retour à ${FALLBACK_EMOJI}`);
      return FALLBACK_EMOJI;
    }
    return { id: found.id, name: found.name, animated: Boolean(found.animated) };
  }

  #custom(emoji, text) {
    return new CustomStatus(this.#client).setEmoji(emoji).setState(short(text, 100));
  }

  async #listening({ item, since, paused = false }) {
    const level = LEVELS[this.#level];
    const useApp = Boolean(this.#appId) && !level.noApp;
    const { track } = item;
    const video = item.mode !== "music";
    const where = item.mode === "tiktok" ? "TikTok en caméra" : item.mode === "quran" ? "Coran en caméra" : video ? "Go Live" : "en vocal";
    const avatar = level.noAvatar ? null : this.#avatar();
    const tiktok = item.command === "tiktok" || item.command === "tiktoklive" || Boolean(tiktokLink(track.url));
    const cover = useApp && !level.noCover && !tiktok ? await this.#external(track.thumbnail) : null;
    const art = cover ?? avatar;
    const activity = new RichPresence(this.#client)
      .setType(level.playingType ? "PLAYING" : video ? "WATCHING" : "LISTENING")
      .setName(NAME)
      .setDetails(short(track.title))
      .setState(short(`${paused ? "En pause" : where} · demandé par ${item.requester.name}`))
      .setAssetsLargeText(short(track.title))
      .setAssetsSmallText(NAME);
    if (useApp) {
      activity.setApplicationId(this.#appId);
    }
    if (art) {
      activity.setAssetsLargeImage(art);
    }
    if (avatar && art !== avatar) {
      activity.setAssetsSmallImage(avatar);
    }
    if (paused) {
      activity.setStartTimestamp(Date.now());
    } else if (track.durationSeconds && !track.isLive) {
      activity.setStartTimestamp(since).setEndTimestamp(since + track.durationSeconds * 1000);
    } else {
      activity.setStartTimestamp(since);
    }
    if (useApp && !level.noButtons) {
      const buttons = [];
      if (validUrl(track.url)) {
        buttons.push({ name: video ? "Regarder la source" : "Écouter la source", url: track.url });
      }
      buttons.push({ name: "Ajouter Yabujin", url: `https://discord.com/users/${this.#client.user.id}` });
      activity.setButtons(...buttons);
    }
    if (paused) {
      return [this.#custom("⏸️", `En pause : ${track.title}`), activity];
    }
    if (item.mode === "quran") {
      return [this.#custom("📖", `Coran : ${track.title}${track.artist ? ` · ${track.artist}` : ""}`), activity];
    }
    return [this.#custom(this.#mark(), `${item.mode === "tiktok" ? "TikTok" : video ? "Go Live" : "En écoute"} : ${track.title}`), activity];
  }

  #idleLines() {
    const stats = this.#stats();
    return [
      `${this.#prefix} help · musique, vidéo, fiches info`,
      `${stats.guilds} serveurs · ${stats.groups} groupes`,
      `${stats.played} son${stats.played > 1 ? "s" : ""} lancé${stats.played > 1 ? "s" : ""} aujourd'hui`,
      `${this.#prefix} play <titre> pour lancer un son`,
    ];
  }

  #waiting() {
    const level = LEVELS[this.#level];
    const useApp = Boolean(this.#appId) && !level.noApp;
    const lines = this.#idleLines();
    const line = lines[this.#turn % lines.length];
    const avatar = level.noAvatar ? null : this.#avatar();
    const activity = new RichPresence(this.#client)
      .setType("PLAYING")
      .setName(NAME)
      .setDetails("En attente d'un son")
      .setState(short(line))
      .setAssetsLargeText(NAME)
      .setStartTimestamp(this.#stats().since);
    if (useApp) {
      activity.setApplicationId(this.#appId);
      if (!level.noButtons) {
        activity.setButtons({ name: "Ajouter Yabujin", url: `https://discord.com/users/${this.#client.user.id}` });
      }
    }
    if (avatar) {
      activity.setAssetsLargeImage(avatar);
    }
    return [this.#custom(this.#mark(), line), activity];
  }

  async #refresh() {
    if (!this.#client.user) {
      return;
    }
    const refreshId = ++this.#refreshId;
    try {
      const level = this.#level;
      const activities = this.#playing ? await this.#listening(this.#playing) : this.#waiting();
      if (refreshId !== this.#refreshId) return;
      const own = this.#client.presence;
      if (own && own.userId !== this.#client.user.id) {
        own.userId = this.#client.user.id;
      }
      const rich = activities.find((entry) => entry instanceof RichPresence);
      this.#pending = {
        level,
        marker: activities.find((entry) => entry instanceof CustomStatus)?.state ?? null,
        cover: Boolean(rich?.assets?.largeImage?.startsWith?.("mp:external/")),
        buttons: Boolean(rich?.buttons?.length),
      };
      this.#client.user.setPresence({ status: this.#status, activities });
      this.#sent = { at: Date.now(), activities };
      this.#lastError = "";
    } catch (error) {
      if (refreshId === this.#refreshId) this.#report(error);
    }
  }
}
