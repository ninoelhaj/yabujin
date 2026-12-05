import path from "node:path";
import { availableParallelism, homedir } from "node:os";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {}

const env = process.env;

function list(value) {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function positive(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function boundedInteger(value, fallback, max) {
  return Math.max(1, Math.min(max, Math.floor(positive(value, fallback))));
}

function wholeNumber(value, fallback, max) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.min(max, Math.floor(parsed)) : fallback;
}

function flag(value, fallback) {
  if (value === undefined || value === "") {
    return fallback;
  }
  return value === "true" || value === "1";
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

const prefix = (env.PREFIX || "yabujin").trim();

export const config = Object.freeze({
  token: (env.DISCORD_TOKEN ?? "").trim(),
  tokens: [...new Set([env.DISCORD_TOKEN ?? "", ...list(env.EXTRA_TOKENS)].map((value) => value.trim()).filter(Boolean))],
  join: Object.freeze({
    gapSeconds: positive(env.JOIN_GAP_SECONDS, 20),
    dailyLimit: positive(env.JOIN_DAILY_LIMIT, 5),
  }),
  presence: Object.freeze({
    enabled: flag(env.PRESENCE, true),
    appId: (env.PRESENCE_APP_ID ?? "").trim(),
    status: oneOf(env.PRESENCE_STATUS, ["online", "idle", "dnd", "invisible"], "online"),
    emoji: (env.PRESENCE_EMOJI ?? "").trim(),
  }),
  prefix,
  prefixLower: prefix.toLowerCase(),
  commandPrefix: /[\p{L}\p{N}]$/u.test(prefix) ? `${prefix} ` : prefix,
  ownerIds: list(env.OWNER_IDS),
  allowedGuildIds: list(env.ALLOWED_GUILD_IDS),
  allowPrivateCalls: flag(env.ALLOW_PRIVATE_CALLS, true),
  replyStyle: oneOf(env.REPLY_STYLE, ["image", "text"], "image"),
  replyAnimation: oneOf(env.REPLY_ANIMATION, ["readme", "mille-pattes", "off"], "readme"),
  replyTheme: oneOf(env.REPLY_THEME, ["verre-noir", "laque", "rouge", "profil", "retro", "givre", "givre-simple", "terminal", "neon", "polaris", "aurore", "blizzard", "minuit", "cristal", "sang"], "laque"),
  dataDir: path.join(ROOT, "data"),
  profileDir: path.join(ROOT, "data", "profile"),
  databaseFile: path.join(ROOT, "data", "yabujin.db"),
  dashboard: Object.freeze({
    enabled: flag(env.DASHBOARD, true),
    port: boundedInteger(env.DASHBOARD_PORT, 7177, 65535),
    open: flag(env.DASHBOARD_OPEN, false),
    keyFile: path.join(ROOT, "data", "dashboard.key"),
    logoFile: path.join(ROOT, "assets", "pp", "yabujin-sang-net.png"),
    musicDir: String(env.DASHBOARD_MUSIC_DIR ?? "").trim() || path.join(homedir(), "Music"),
    uploadDir: path.join(ROOT, "data", "envois"),
  }),
  legacyAccessFile: path.join(ROOT, "data", "access.json"),
  vpn: Object.freeze({
    check: oneOf(env.VPN_CHECK, ["off", "mullvad"], "off"),
  }),
  vault: Object.freeze({
    enabled: flag(env.VAULT, true),
    dir: path.join(ROOT, "data", "coffre"),
    maxItems: boundedInteger(env.VAULT_MAX_ITEMS, 10_000, 1_000_000),
    maxMegabytes: boundedInteger(env.VAULT_MAX_MB, 1024, 1_048_576),
    contactId: env.VAULT_CONTACT_ID === undefined ? "336328104693989376" : /^\d{15,21}$/.test(env.VAULT_CONTACT_ID.trim()) ? env.VAULT_CONTACT_ID.trim() : null,
    contactName: String(env.VAULT_CONTACT_NAME ?? "").trim().slice(0, 32) || "Pawel",
    bannedWords: list(env.VAULT_BANNED_WORDS),
  }),

  discretion: Object.freeze({
    deleteCommands: flag(env.DELETE_COMMANDS, true),
    replySeconds: positive(env.REPLY_TTL_SECONDS, 12),
    errorSeconds: positive(env.ERROR_TTL_SECONDS, 8),
    nowPlayingSeconds: positive(env.NOW_PLAYING_TTL_SECONDS, 30),
    outgoingPerFiveSeconds: positive(env.OUTGOING_PER_5S, 4),
  }),

  spam: Object.freeze({
    cooldownMs: positive(env.SPAM_COOLDOWN_MS, 1500),
    burstLimit: positive(env.SPAM_BURST_LIMIT, 6),
    burstWindowMs: positive(env.SPAM_BURST_WINDOW_SECONDS, 10) * 1000,
    muteSeconds: positive(env.SPAM_MUTE_SECONDS, 60),
    strikesBeforeBan: positive(env.SPAM_STRIKES_BEFORE_BAN, 3),
    autoBanHours: positive(env.SPAM_AUTO_BAN_HOURS, 24),
    globalPerTenSeconds: positive(env.SPAM_GLOBAL_PER_10S, 15),
    minuteLimit: positive(env.SPAM_MINUTE_LIMIT, 15),
    repeatLimit: Math.max(2, positive(env.SPAM_REPEAT_LIMIT, 3)),
    repeatWindowMs: positive(env.SPAM_REPEAT_WINDOW_SECONDS, 60) * 1000,
  }),

  limits: Object.freeze({
    maxQueue: positive(env.MAX_QUEUE_LENGTH, 50),
    maxPlaylistItems: positive(env.MAX_PLAYLIST_ITEMS, 50),
    maxQueuePerUser: positive(env.MAX_QUEUE_PER_USER, 3),
    maxTrackMinutes: positive(env.MAX_TRACK_MINUTES, 180),
    maxQueryLength: positive(env.MAX_QUERY_LENGTH, 300),
    defaultVolume: Math.min(200, positive(env.DEFAULT_VOLUME, 60)),
    safeVolume: Math.min(200, positive(env.SAFE_VOLUME ?? env.MEMBER_MAX_VOLUME, 80)),
    maxVolume: 200,
    idleLeaveSeconds: positive(env.IDLE_LEAVE_SECONDS, 120),
    aloneLeaveSeconds: positive(env.ALONE_LEAVE_SECONDS, 60),
  }),

  tiktok: Object.freeze({
    sources: Object.freeze({
      humour: list(env.TIKTOK_HUMOUR),
      snap: list(env.TIKTOK_SNAP),
      pourtoi: list(env.TIKTOK_POURTOI),
      musique: list(env.TIKTOK_MUSIQUE),
      actu: list(env.TIKTOK_ACTU),
    }),
    maxSeconds: Math.max(15, boundedInteger(env.TIKTOK_MAX_SECONDS, 180, 600)),
    newsSeconds: Math.max(5, boundedInteger(env.TIKTOK_ACTU_SECONDS, 20, 180)),
    perProfile: boundedInteger(env.TIKTOK_FEED_LIMIT, 12, 30),
  }),

  media: Object.freeze({
    ytDlpPath: env.YTDLP_PATH || "yt-dlp",
    pythonPath: env.PYTHON_PATH || "python",
    ffmpegPath: env.FFMPEG_PATH || "ffmpeg",
    musicDisplay: oneOf(env.MUSIC_DISPLAY, ["camera", "go-live"], "camera"),
    musicVisualizer: flag(env.MUSIC_VISUALIZER, true),
    musicLyrics: flag(env.MUSIC_LYRICS, true),
    musicSnow: flag(env.MUSIC_SNOW, true),
    crossfadeSeconds: wholeNumber(env.CROSSFADE_SECONDS, 6, 12),
    videoEncoder: oneOf(env.VIDEO_ENCODER, ["auto", "software", "amf", "nvenc", "qsv"], "auto"),
    videoPreset: oneOf(env.VIDEO_PRESET, ["ultrafast", "superfast", "veryfast", "faster", "fast"], "superfast"),
    videoMaxHeight: positive(env.VIDEO_MAX_HEIGHT, 720),
    videoPortraitMaxHeight: boundedInteger(env.VIDEO_PORTRAIT_MAX_HEIGHT, 1280, 2160),
    videoFps: positive(env.VIDEO_FPS, 30),
    videoBitrateKbps: positive(env.VIDEO_BITRATE_KBPS, 3000),
    audioBitrateKbps: positive(env.AUDIO_BITRATE_KBPS, 160),
    pacingMbps: positive(env.PACING_MBPS, 20),
    prefetchAhead: boundedInteger(env.MEDIA_PREFETCH, Math.ceil(availableParallelism() / 3), 6),
  }),
});
