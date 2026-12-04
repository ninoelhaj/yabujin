import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BlockedAddressError, guardedFetch, release } from "./http.js";
import { snapHandle, snapchatProfile } from "./snapchat.js";
import { BROWSER_AGENT, profileHandle, tiktokProfile } from "./tiktok.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const TIKTOK_TOPICS = Object.freeze([
  Object.freeze({ id: "humour", label: "Humour", platform: "tiktok", color: [255, 204, 77], maxAgeDays: 2000, minViews: 20_000 }),
  Object.freeze({ id: "pourtoi", label: "Pour toi", platform: "tiktok", color: [92, 208, 255], maxAgeDays: 1000, minViews: 50_000 }),
  Object.freeze({ id: "musique", label: "Rap", platform: "tiktok", color: [176, 124, 255], maxAgeDays: 1000, minViews: 1_000 }),
  Object.freeze({ id: "snap", label: "Spotlight", platform: "snapchat", color: [255, 240, 46], maxAgeDays: 1500, minViews: 5_000 }),
  Object.freeze({ id: "actu", label: "Actu", platform: "tiktok", color: [255, 86, 102], maxAgeDays: 3, minViews: 10_000 }),
]);

export const DEFAULT_TIKTOK_SOURCES = Object.freeze({
  humour: Object.freeze(["best.of.snap1", "topvid_fr", "antwaz", "fainetour", "hmi_dehka", "louppocrit", "100.french", "1jour1snapfrr", "micro2rouen", "charly.bse"]),
  pourtoi: Object.freeze(["inoxtag", "squeezie", "kevadams", "tiboinshape", "maghla", "gotaga", "mcflyetcarlito", "rmcsport", "psg", "om"]),
  snap: Object.freeze(["nkofficiel9", "ludonovytch", "spaggiari33", "lecomic_devarez", "sketchfrancais"]),
  musique: Object.freeze(["8ruki33", "jolagreen23", "ptitesoeur", "yvnnis", "la.feve", "raplume", "keryjamesofficial", "mryouofficiel", "lafouine", "soprano", "midiminuit.officiel"]),
  actu: Object.freeze(["hugodecrypte", "brutofficiel", "konbini", "loopsider", "franceinfo", "tf1info", "bfmtv", "leparisien", "lemondefr", "lefigaro", "afpfr"]),
});

const REFRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const SEEN_KEEP_MS = 14 * DAY_MS;
const MAX_CLIP_BYTES = 80 * 1024 * 1024;
const PROFILE_BATCH = 6;
const CHOICES = 4;
const ATTEMPTS = 12;
const MIN_SECONDS = 3;
const VIDEO_CDN = /(?:^|\.)(?:tiktokcdn(?:-[a-z]+)?\.com|tiktokv\.(?:com|eu|us)|ibytedtos\.com|byteoversea\.com|muscdn\.com|sc-cdn\.net)$/i;
const HANDLES = Object.freeze({ tiktok: profileHandle, snapchat: snapHandle });
const FETCHERS = Object.freeze({ tiktok: tiktokProfile, snapchat: snapchatProfile });
const REFERERS = Object.freeze({ tiktok: "https://www.tiktok.com/", snapchat: "https://www.snapchat.com/" });
const PROMO = /(?:code promo|lien en bio|link in bio|partenariat|collaboration commerciale|collab remuneree|#ad\b|#pub\b|#sponsori|#partenariat|concours|giveaway|a gagner|jeu concours|billetterie|precommande|pre-commande|places disponibles|places dispo|seance unique|au cinema le|en salle le|rdv le \d|rendez-vous le \d|en tournee|dates de concert)/;
const LOW_QUALITY = /\b(?:attends? la fin|attendez la fin|regarde(?:z)? jusqu'?(?:a|au) (?:la fin|bout)|jusqu'a la fin|wait for (?:it|the end)|watch (?:till|until) the end|partie \d|part \d|suite en commentaire|like si|abonne(?:-| )toi pour (?:la )?(?:suite|partie)|follow for part)\b|#(?:fake|scripted|fiction|misenscene|cringe|storytime)\b|\b(?:mise en scene|video scriptee|scripted)\b/;
const ARTIFICIAL = /#(?:ia|ai|aiart|aivideo|aivideos|aigenerated|aigc|aicontent|iageneree|videoia|creationia|faitparia|intelligenceartificielle|artificialintelligence|sora|sora2|veo|veo3|kling|klingai|midjourney|runway|hailuo|pika|deepfake)\b|\b(?:genere|generee|generes|generees|cree|creee|realise|realisee|fait)e?s? (?:par|avec) (?:l'|une |l )?(?:ia|ai)\b|\b(?:en|via|grace a) (?:l'|l |une )?ia\b|\bclips? ia\b|\bai[ -]generated\b|\bmade (?:with|by) ai\b|\bintelligence artificielle\b|\b(?:midjourney|chatgpt|sora 2|veo 3|kling ai|runway ml)\b/;

export function isArtificial(title) {
  return ARTIFICIAL.test(fold(title));
}

export function isPromotion(title) {
  return PROMO.test(fold(title));
}

export function isLowQuality(title) {
  return LOW_QUALITY.test(fold(title));
}

export function popularEnough(clip, topic) {
  if (!topic.minViews) return true;
  if (clip.platform === "snapchat" && !(clip.views > 0)) return true;
  return clip.views >= topic.minViews;
}

function fold(text) {
  return String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function boxes(buffer, type) {
  const found = [];
  const marker = Buffer.from(type, "ascii");
  for (let index = buffer.indexOf(marker); index !== -1; index = buffer.indexOf(marker, index + 4)) {
    found.push(index + 4);
  }
  return found;
}

function readUint64(buffer, offset) {
  return buffer.readUInt32BE(offset) * 2 ** 32 + buffer.readUInt32BE(offset + 4);
}

export function mp4Info(buffer) {
  let duration = null;
  for (const base of boxes(buffer, "mvhd")) {
    if (base + 32 > buffer.length) continue;
    const version = buffer[base];
    const timescale = buffer.readUInt32BE(base + (version === 1 ? 20 : 12));
    const units = version === 1 ? readUint64(buffer, base + 24) : buffer.readUInt32BE(base + 16);
    if (timescale > 0 && units > 0) {
      duration = units / timescale;
      break;
    }
  }
  let width = null;
  let height = null;
  for (const base of boxes(buffer, "tkhd")) {
    const offset = base + (buffer[base] === 1 ? 88 : 76);
    if (offset + 8 > buffer.length) continue;
    const w = buffer.readUInt32BE(offset) >>> 16;
    const h = buffer.readUInt32BE(offset + 4) >>> 16;
    if (w > 0 && h > 0) {
      width = w;
      height = h;
      break;
    }
  }
  return { duration, width, height };
}

export function scoreClip(clip, topic, now = Date.now()) {
  const ageHours = Math.max(1, (now - clip.createdAt) / HOUR_MS);
  const popularity = Math.log10(1 + clip.views);
  const momentum = Math.log10(1 + clip.views / ageHours);
  if (topic === "actu") return momentum * 2 - ageHours / 12;
  if (topic === "musique") return momentum + popularity * 0.5 + (ageHours <= 72 ? 1.5 : 0);
  if (topic === "pourtoi") return popularity * 1.2 + momentum * 0.8;
  return popularity + momentum * 0.5;
}

export function topicSources(settings = {}) {
  return Object.fromEntries(TIKTOK_TOPICS.map((topic) => {
    const chosen = (settings[topic.id] ?? []).map(HANDLES[topic.platform]).filter(Boolean);
    return [topic.id, [...new Set(chosen.length ? chosen : DEFAULT_TIKTOK_SOURCES[topic.id])]];
  }));
}

async function inBatches(items, size, task) {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map(task));
  }
}

function abortable(task, signal) {
  if (!signal) return task;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export async function downloadDirect(url, file, signal, platform = "tiktok") {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !VIDEO_CDN.test(parsed.hostname)) {
    throw new BlockedAddressError("Hôte vidéo inattendu.");
  }
  const timeout = AbortSignal.timeout(20_000);
  const response = await guardedFetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "user-agent": BROWSER_AGENT, referer: REFERERS[platform] ?? REFERERS.tiktok },
  });
  if (!response.ok || !/^video\//i.test(response.headers.get("content-type") ?? "video/") || Number(response.headers.get("content-length") ?? 0) > MAX_CLIP_BYTES) {
    release(response);
    throw new Error(`Vidéo indisponible (HTTP ${response.status}).`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_CLIP_BYTES) throw new Error("Vidéo trop lourde.");
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks, size);
  await writeFile(file, buffer);
  return buffer;
}

export class TikTokCatalog {
  #sources;
  #maxSeconds;
  #newsSeconds;
  #perProfile;
  #fetchProfile;
  #now;
  #queries;
  #pools = new Map();
  #refreshedAt = 0;
  #nextRefresh = 0;
  #refreshing = null;

  constructor({ db, sources = {}, maxSeconds = 180, newsSeconds = 20, perProfile = 12, fetchProfile = null, now = Date.now }) {
    this.#sources = topicSources(sources);
    this.#maxSeconds = maxSeconds;
    this.#newsSeconds = newsSeconds;
    this.#perProfile = perProfile;
    this.#fetchProfile = fetchProfile;
    this.#now = now;
    db.exec("CREATE TABLE IF NOT EXISTS tiktok_seen (id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL)");
    this.#queries = {
      seen: db.prepare("SELECT seen_at FROM tiktok_seen WHERE id = ?"),
      mark: db.prepare("INSERT INTO tiktok_seen (id, seen_at) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET seen_at = excluded.seen_at"),
      prune: db.prepare("DELETE FROM tiktok_seen WHERE seen_at < ?"),
    };
    this.#queries.prune.run(this.#now() - SEEN_KEEP_MS);
  }

  get maxSeconds() {
    return this.#maxSeconds;
  }

  cutFor(topic) {
    return topic === "actu" && this.#newsSeconds > 0 ? this.#newsSeconds : null;
  }

  get sources() {
    return this.#sources;
  }

  get topics() {
    return TIKTOK_TOPICS.filter((topic) => this.#sources[topic.id].length > 0);
  }

  poolSize(topic) {
    return this.#pools.get(topic)?.length ?? 0;
  }

  ready(signal) {
    if (this.#now() < this.#nextRefresh && this.#refreshedAt) return Promise.resolve();
    this.#refreshing ??= this.#refresh().finally(() => {
      this.#refreshing = null;
    });
    return abortable(this.#refreshing, signal);
  }

  async #refresh() {
    const now = this.#now();
    const pools = new Map(this.topics.map((topic) => [topic.id, []]));
    const jobs = this.topics.flatMap((topic) => this.#sources[topic.id].map((handle) => ({ topic, handle })));
    await inBatches(jobs, PROFILE_BATCH, async ({ topic, handle }) => {
      const fetcher = this.#fetchProfile ?? FETCHERS[topic.platform];
      const clips = await Promise.resolve().then(() => fetcher(handle, undefined, topic.platform)).catch(() => []);
      for (const clip of clips.slice(0, this.#perProfile)) {
        const tooOld = !clip.createdAt || now - clip.createdAt > topic.maxAgeDays * DAY_MS;
        const rejected = isPromotion(clip.title) || isArtificial(clip.title) || isLowQuality(clip.title);
        if (tooOld || rejected || !popularEnough({ platform: topic.platform, ...clip }, topic)) continue;
        pools.get(topic.id).push({ platform: topic.platform, ...clip, topic: topic.id, score: scoreClip(clip, topic.id, now) });
      }
    });
    const found = [...pools.values()].some((pool) => pool.length > 0);
    if (found) {
      this.#pools = pools;
      this.#refreshedAt = now;
      this.#nextRefresh = now + REFRESH_MS;
      return;
    }
    this.#nextRefresh = now + RETRY_MS;
    if (!this.#refreshedAt) throw new Error("TikTok ne répond pas pour le moment, réessaie dans une minute.");
  }

  #seenRecently(id, now) {
    const row = this.#queries.seen.get(id);
    return Boolean(row) && now - Number(row.seen_at) < SEEN_KEEP_MS;
  }

  pick(topic, taken = new Set(), random = Math.random) {
    const now = this.#now();
    const pool = (this.#pools.get(topic) ?? []).filter((clip) => !taken.has(clip.id));
    const fresh = pool.filter((clip) => !this.#seenRecently(clip.id, now));
    const choices = (fresh.length ? fresh : pool).sort((a, b) => b.score - a.score).slice(0, CHOICES);
    return choices.length ? choices[Math.floor(random() * choices.length)] : null;
  }

  markSeen(id) {
    this.#queries.mark.run(id, this.#now());
  }

  session({ prepareScene, fallbackDownload = null, download = downloadDirect, random = Math.random }) {
    const taken = new Set();
    let root = null;
    let turn = Math.floor(random() * TIKTOK_TOPICS.length);
    const catalog = this;

    async function fetchClip(clip, file, signal) {
      if (clip.playAddr) {
        try {
          return await download(clip.playAddr, file, signal, clip.platform);
        } catch (error) {
          if (signal?.aborted) throw error;
        }
      }
      if (!fallbackDownload) throw new Error("Vidéo TikTok indisponible.");
      await fallbackDownload(clip, file, signal);
      return readFile(file);
    }

    function pickFrom(offset) {
      const topics = catalog.topics;
      for (let step = offset; step < offset + topics.length; step += 1) {
        const topic = topics[(turn + step) % topics.length];
        const clip = catalog.pick(topic.id, taken, random);
        if (clip) return { clip, topic, offset: step };
      }
      return null;
    }

    return {
      async next(signal) {
        root ??= await mkdtemp(path.join(tmpdir(), "yabujin-tiktok-"));
        await catalog.ready(signal);
        let offset = 0;
        for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
          signal?.throwIfAborted();
          let picked = pickFrom(offset);
          if (!picked && taken.size > 0) {
            taken.clear();
            picked = pickFrom(offset);
          }
          if (!picked) break;
          const { clip, topic } = picked;
          offset = picked.offset;
          taken.add(clip.id);
          catalog.markSeen(clip.id);
          const folder = await mkdtemp(path.join(root, "clip-"));
          const dispose = () => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
          try {
            const file = path.join(folder, "clip.mp4");
            const info = mp4Info(await fetchClip(clip, file, signal));
            const cut = catalog.cutFor(topic.id);
            const tooShort = info.duration !== null && info.duration < MIN_SECONDS;
            const tooLong = !cut && info.duration !== null && info.duration > catalog.maxSeconds;
            if (tooShort || tooLong) {
              await dispose();
              continue;
            }
            const playSeconds = cut && (info.duration === null || info.duration > cut) ? cut : null;
            const clipInfo = {
              ...clip,
              duration: playSeconds ?? info.duration,
              cut: playSeconds !== null,
              width: info.width ?? clip.width,
              height: info.height ?? clip.height,
            };
            const scene = await prepareScene(clipInfo, topic, folder);
            turn += offset + 1;
            return { clip: clipInfo, topic, file, scene, dispose, playSeconds };
          } catch (error) {
            await dispose();
            if (signal?.aborted) throw signal.reason ?? error;
          }
        }
        throw new Error("Aucune vidéo TikTok n'a pu être préparée, réessaie dans un instant.");
      },
      close() {
        const folder = root;
        root = null;
        return folder ? rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}) : Promise.resolve();
      },
    };
  }
}
