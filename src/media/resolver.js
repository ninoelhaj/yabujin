import { execFile } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolvesToPrivate } from "../security/network.js";
import { downloadVideo, Extractor, pythonCandidates } from "./extractor.js";
import { bridge, isBridged, pageTitle } from "./platforms.js";
import { tiktokLink } from "./tiktok.js";

const AUDIO_FORMAT = "ba/b[height<=?480]/b";
const CACHE_TTL_MS = 20 * 60_000;
const CACHE_MAX = 300;
const SOUNDCLOUD_SEARCH = /^sc[:\s]\s*/i;
const UNSUPPORTED = /unsupported url|no video formats|is not a valid url/i;
const PLAYLIST_PROTOCOL = /^m3u8/i;
const PLAYLIST_PATH = /\.m3u8$/i;
const LOCAL_REFUSED = "Adresse réseau locale refusée.";
const FRIENDLY_ERRORS = [
  [/Adresse réseau locale refusée/i, LOCAL_REFUSED],
  [/not currently live|is offline|user is offline|channel is offline/i, "Ce live est hors ligne pour le moment."],
  [/subscriber-only|sub-only|subscribers only|only available to subscribers/i, "Vidéo réservée aux abonnés de la chaîne."],
  [/impersonat/i, "Kick refuse la connexion : mets yt-dlp à jour (voir README)."],
  [/does not exist|channel not found|video not found|clip not found|HTTP Error 404/i, "Chaîne ou vidéo introuvable."],
  [/geo.?restrict|not available in your country/i, "Vidéo bloquée dans ce pays."],
  [/unable to extract secondary user id/i, "Profil TikTok privé ou inaccessible. Essaie une collection publique ou des liens vers les vidéos."],
];

function friendly(message) {
  const known = FRIENDLY_ERRORS.find(([pattern]) => pattern.test(message));
  return known ? known[1] : message;
}

function videoFormat(maxHeight, preferPortrait) {
  const fit = `[height<=${maxHeight}]`;
  const narrow = `[width<=${maxHeight}]`;
  return [
    ...(preferPortrait ? [`b${narrow}[vcodec^=h264]`, `b${narrow}[vcodec^=avc1]`, `b${narrow}`] : []),
    `bv*${fit}[vcodec^=avc1]+ba`,
    `bv*${fit}[vcodec^=vp09]+ba`,
    `bv*${fit}+ba`,
    `b${fit}`,
    "bv*+ba",
    "b",
  ].join("/");
}

function runYtDlp(binary, args) {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { maxBuffer: 64 * 1024 * 1024, timeout: 45_000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve(stdout);
    });
  });
}

function explain(error) {
  if (error.code === "ENOENT") {
    return "yt-dlp introuvable. Installe-le (voir README).";
  }
  if (error.killed) {
    return "yt-dlp a mis trop de temps à répondre.";
  }
  const line = String(error.stderr ?? "")
    .split(/\r?\n/)
    .find((entry) => entry.startsWith("ERROR"));
  return line ? line.replace(/^ERROR:\s*/, "").slice(0, 200) : "Impossible de lire ce lien.";
}

async function assertPublicInputs(track) {
  const hosts = new Set();
  for (const input of track.inputs ?? []) {
    if (!input.local) hosts.add(new URL(input.url).hostname);
  }
  for (const host of hosts) {
    if (await resolvesToPrivate(host)) throw new Error(LOCAL_REFUSED);
  }
  return track;
}

const DURATION_LINE = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;

export function parseDuration(text) {
  const match = DURATION_LINE.exec(String(text ?? ""));
  if (!match) return null;
  const seconds = Number(match[1]) * 3_600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function probeFile(ffmpegPath, file) {
  return new Promise((resolve) => {
    execFile(ffmpegPath, ["-hide_banner", "-nostdin", "-protocol_whitelist", "file", "-i", file], { windowsHide: true, timeout: 8_000, maxBuffer: 1 << 20 }, (_error, _stdout, stderr) => {
      resolve(parseDuration(stderr));
    });
  });
}

const REMOTE_PROTOCOLS = "https,tls,tcp,crypto";

export function probeRemote(ffmpegPath, url) {
  if (!/^https:\/\//i.test(String(url))) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(ffmpegPath, ["-hide_banner", "-nostdin", "-protocol_whitelist", REMOTE_PROTOCOLS, "-rw_timeout", "12000000", "-i", url], { windowsHide: true, timeout: 15_000, maxBuffer: 1 << 20 }, (_error, _stdout, stderr) => {
      resolve(parseDuration(stderr));
    });
  });
}

function fileTrack(filePath, durationSeconds = null) {
  return {
    title: path.basename(filePath, path.extname(filePath)) || path.basename(filePath),
    url: null,
    durationSeconds,
    isLive: false,
    inputs: [{ url: filePath, headers: {}, local: true }],
    resolvedAt: Date.now(),
  };
}

function pending(title, url, durationSeconds) {
  return { title, url, durationSeconds: durationSeconds ?? null, isLive: false, inputs: null, resolvedAt: 0 };
}

function isPlaylist(format) {
  if (PLAYLIST_PROTOCOL.test(String(format.protocol ?? ""))) return true;
  try {
    return PLAYLIST_PATH.test(new URL(format.url).pathname);
  } catch {
    return false;
  }
}

function playable(info, fallbackTitle, fallbackUrl) {
  const formats = info.requested_formats ?? [info];
  const video = formats.find((format) => format.vcodec && format.vcodec !== "none") ?? info;
  const inputs = formats
    .filter((format) => typeof format.url === "string" && /^https?:\/\//i.test(format.url))
    .map((format) => ({ url: format.url, headers: format.http_headers ?? info.http_headers ?? {}, local: false, playlist: isPlaylist(format) }));
  if (inputs.length === 0) {
    throw new Error("Aucun flux lisible pour ce média.");
  }
  const availableAt = Math.max(0, ...formats.map((format) => Number(format.available_at ?? info.available_at ?? 0)));
  const fps = Math.max(0, ...formats.map((format) => Number(format.fps ?? 0)), Number(info.fps ?? 0));
  const artist = info.artist || (Array.isArray(info.artists) ? info.artists.join(", ") : "") || info.uploader || info.channel || null;
  return {
    title: info.title || fallbackTitle,
    song: info.track || null,
    artist,
    thumbnail: typeof info.thumbnail === "string" && /^https?:\/\//i.test(info.thumbnail) ? info.thumbnail : null,
    url: info.webpage_url ?? fallbackUrl ?? null,
    channelId: typeof info.channel_id === "string" ? info.channel_id : null,
    channelVerified: info.channel_is_verified === true,
    description: typeof info.description === "string" ? info.description.slice(0, 4000) : "",
    tags: Array.isArray(info.tags) ? info.tags.filter((tag) => typeof tag === "string").slice(0, 40) : [],
    durationSeconds: typeof info.duration === "number" ? info.duration : null,
    isLive: Boolean(info.is_live),
    fps: fps > 0 ? fps : null,
    width: video.width ?? info.width ?? null,
    height: video.height ?? info.height ?? null,
    inputs,
    availableAt: availableAt > 0 ? availableAt * 1000 : 0,
    resolvedAt: Date.now(),
  };
}

export class Resolver {
  #settings;
  #cache = new Map();
  #inflight = new Map();
  #runtimeArgs = [];
  #extractor = null;
  #backend = "aucun";
  #attempts = [];

  constructor(settings) {
    this.#settings = settings;
  }

  async #fileTrack(file) {
    return fileTrack(file, await probeFile(this.#settings.ffmpegPath ?? "ffmpeg", file));
  }

  get backend() {
    return this.#backend;
  }

  get attempts() {
    return this.#attempts;
  }

  async init() {
    let failure = null;
    for (const python of await pythonCandidates(this.#settings.pythonPath)) {
      const extractor = new Extractor(python);
      if (await extractor.start()) {
        this.#extractor = extractor;
        const where = python === this.#settings.pythonPath ? "" : ` · ${path.basename(path.dirname(python))}`;
        this.#backend = `module Python yt-dlp ${extractor.version}${where}`;
        return true;
      }
      failure ??= extractor.failure;
      this.#attempts.push({ python, failure: extractor.fullFailure ?? extractor.failure });
    }
    try {
      const help = await runYtDlp(this.#settings.ytDlpPath, ["--help"]);
      if (help.includes("--js-runtimes")) {
        this.#runtimeArgs = ["--js-runtimes", "node"];
      }
      this.#backend = failure ? `yt-dlp.exe · module Python indisponible : ${failure}` : "yt-dlp.exe";
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    this.#extractor?.stop();
  }

  downloadClip(url, destination, signal) {
    return downloadVideo({
      python: this.#extractor?.python,
      binary: this.#settings.ytDlpPath,
      target: url,
      format: "b[vcodec^=h264]/b",
      destination,
      signal,
    });
  }

  async prepareVideo(track, signal) {
    const link = tiktokLink(track.url);
    if (track.isLive || link?.kind !== "video") return null;
    signal.throwIfAborted();
    const folder = await mkdtemp(path.join(tmpdir(), "yabujin-tiktok-"));
    const file = path.join(folder, "clip.mp4");
    const dispose = async () => {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    };
    try {
      await downloadVideo({
        python: this.#extractor?.python,
        binary: this.#settings.ytDlpPath,
        target: link.url,
        format: `b[width<=${this.#settings.videoMaxHeight}][vcodec^=h264]/b[height<=${this.#settings.videoMaxHeight}][vcodec^=h264]/b[vcodec^=h264]/b`,
        destination: file,
        signal,
      });
      if ((await stat(file)).size === 0) throw new Error("La vidéo TikTok reçue est vide.");
      return { track: { ...track, inputs: [{ url: file, headers: {}, local: true }] }, dispose };
    } catch (error) {
      await dispose();
      throw error;
    }
  }

  #args(extra, target) {
    return [
      "--ignore-config",
      "--no-warnings",
      "--no-progress",
      ...this.#runtimeArgs,
      ...extra,
      "-J",
      "--",
      target,
    ];
  }

  #format(mode, target) {
    return mode === "video" || mode === "quran" ? videoFormat(this.#settings.videoMaxHeight, Boolean(tiktokLink(target))) : AUDIO_FORMAT;
  }

  async #dump(target, mode, { flat = false, items = null, publicOnly = false } = {}) {
    const format = this.#format(mode, target);
    if (this.#extractor) {
      try {
        return await this.#extractor.extract({ url: target, format, flat, items, public: publicOnly });
      } catch (error) {
        const message = String(error.message).replace(/^ERROR:\s*/, "").slice(0, 200);
        throw Object.assign(new Error(friendly(message)), { unsupported: Boolean(error.unsupported) || UNSUPPORTED.test(message) });
      }
    }
    const extra = ["--no-playlist", ...(flat ? ["--flat-playlist"] : []), ...(items ? ["--playlist-items", items] : [])];
    try {
      return JSON.parse(await runYtDlp(this.#settings.ytDlpPath, this.#args(["-f", format, ...extra], target)));
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error("Réponse yt-dlp illisible.");
      }
      throw Object.assign(new Error(friendly(explain(error))), {
        unsupported: UNSUPPORTED.test(String(error.stderr ?? "")),
        fatal: error.code === "ENOENT",
      });
    }
  }

  async expand(request, mode, limit) {
    if (request.kind === "file") {
      return { title: null, items: [{ request, track: await this.#fileTrack(request.value) }] };
    }
    if (request.kind === "search") {
      return { title: null, items: [{ request, track: await this.resolve(request, mode) }] };
    }

    const trusted = Boolean(request.trusted);
    if (isBridged(request.value)) {
      return this.#fromMetadata(await bridge(request.value, limit), request.value, trusted);
    }

    let info;
    try {
      info = await this.#dump(request.value, mode, { flat: true, items: `1-${limit}`, publicOnly: !trusted });
    } catch (error) {
      if (!error.unsupported || tiktokLink(request.value)) {
        throw error;
      }
      return this.#fromMetadata(await pageTitle(request.value), request.value, trusted);
    }

    if (info._type === "playlist") {
      const entries = (info.entries ?? []).filter((item) => item?.url || item?.webpage_url).slice(0, limit);
      if (entries.length === 0) {
        throw new Error("Playlist vide ou privée.");
      }
      return {
        title: info.title ?? null,
        items: entries.map((item, index) => {
          const url = item.webpage_url ?? item.url;
          return {
            request: { kind: "url", value: url, trusted },
            track: pending(item.title || `Piste ${index + 1}`, url, item.duration),
          };
        }),
      };
    }

    const track = playable(info, request.value, request.value);
    if (!trusted) await assertPublicInputs(track);
    this.#remember(this.#key(request, mode), track);
    return { title: null, items: [{ request, track }] };
  }

  #fromMetadata(metadata, sourceUrl, trusted = false) {
    if (metadata.entries.length === 0) {
      throw new Error("Aucun titre trouvé dans ce lien.");
    }
    return {
      title: metadata.title,
      items: metadata.entries.map((item) => ({
        request: { kind: "match", value: item.query, trusted },
        track: { ...pending(item.title, metadata.entries.length === 1 ? sourceUrl : null, item.durationSeconds), matched: true },
      })),
    };
  }

  #key(request, mode) {
    return `${mode}|${request.kind}|${request.value}`;
  }

  #remember(key, track) {
    this.#cache.delete(key);
    this.#cache.set(key, track);
    if (this.#cache.size > CACHE_MAX) {
      this.#cache.delete(this.#cache.keys().next().value);
    }
  }

  async resolve(request, mode, fresh = false) {
    if (request.kind === "file") {
      return this.#fileTrack(request.value);
    }
    const track = await this.#resolveShared(request, mode, fresh);
    return request.trusted ? track : assertPublicInputs(track);
  }

  async #resolveShared(request, mode, fresh) {
    const key = this.#key(request, mode);
    if (!fresh) {
      const cached = this.#cache.get(key);
      if (cached && Date.now() - cached.resolvedAt < CACHE_TTL_MS) {
        this.#remember(key, cached);
        return cached;
      }
    }
    const running = this.#inflight.get(key);
    if (running) {
      return running;
    }
    const task = this.#fetch(request, mode)
      .then((track) => {
        this.#remember(key, track);
        return track;
      })
      .finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, task);
    return task;
  }

  async #fetch(request, mode) {
    const publicOnly = !request.trusted;
    if (request.kind === "url") {
      return this.#single(request.value, mode, request.value, publicOnly);
    }
    if (request.kind === "match" && mode !== "video") {
      const songs = `https://music.youtube.com/search?q=${encodeURIComponent(request.value)}#songs`;
      try {
        return await this.#single(songs, mode, request.value, publicOnly);
      } catch {}
    }
    const target = SOUNDCLOUD_SEARCH.test(request.value)
      ? `scsearch1:${request.value.replace(SOUNDCLOUD_SEARCH, "")}`
      : `ytsearch1:${request.value}`;
    return this.#single(target, mode, request.value, publicOnly);
  }

  async #single(target, mode, fallbackTitle, publicOnly = false) {
    const parsed = await this.#dump(target, mode, { items: "1", publicOnly });
    const info = parsed._type === "playlist" ? parsed.entries?.find(Boolean) : parsed;
    if (!info) {
      throw new Error("Aucun résultat.");
    }
    return playable(info, fallbackTitle, null);
  }
}
