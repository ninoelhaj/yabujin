import { execFile } from "node:child_process";
import { fetchJson, guardedFetch } from "./http.js";
import { normalizeName } from "./lyrics.js";

const SEARCH = "https://api.deezer.com/search";
const REQUEST_TIMEOUT_MS = 1_800;
const MAX_BODY_BYTES = 512 * 1024;
const EMBEDDED_TIMEOUT_MS = 4_000;
const EMBEDDED_MAX_BYTES = 12 * 1024 * 1024;
const CACHE_SIZE = 300;
const COVER_HOST = /^https:\/\/(?:cdn-images\.dzcdn\.net|e-cdns-images\.dzcdn\.net|cdns-images\.dzcdn\.net)\//i;

const cache = new Map();
const pending = new Map();

function remember(key, value) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return value;
}

function shared(key, task) {
  if (!pending.has(key)) pending.set(key, task().finally(() => pending.delete(key)));
  return pending.get(key);
}

export function clearCoverCache() {
  cache.clear();
}

function artistsOf(artist) {
  return String(artist ?? "")
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bet\b)\s*/i)
    .map(normalizeName)
    .filter(Boolean);
}

function tidy(title) {
  const cleaned = String(title)
    .replace(/\s*[([](?:official|officiel|lyrics?|paroles|audio|video|vidéo|clip|visuali[sz]er|hd|hq|4k|explicit)[^)\]]*[)\]]/gi, "")
    .replace(/\s*[([](?:feat|ft|with|avec)\.?\s[^)\]]*[)\]]/gi, "")
    .replace(/\s+(?:feat|ft)\.?\s.*$/i, "")
    .trim();
  return cleaned || String(title);
}

export function trackLabels(track) {
  if (track.song && track.artist) {
    return { title: tidy(track.song), artist: track.artist };
  }
  const split = /^(.+?)\s+[-–—]\s+(.+)$/.exec(track.title ?? "");
  if (split) {
    return { title: tidy(split[2]), artist: split[1] };
  }
  return { title: tidy(track.title ?? "Sans titre"), artist: track.artist ?? "" };
}

export function pickCover(results, { artist, title, duration }) {
  const wantedTitle = normalizeName(title);
  const wantedArtists = artistsOf(artist);
  if (!wantedTitle || wantedArtists.length === 0) return null;
  let best = null;
  for (const entry of Array.isArray(results) ? results : []) {
    const cover = entry?.album?.cover_xl ?? entry?.album?.cover_big;
    if (typeof cover !== "string" || !COVER_HOST.test(cover)) continue;
    const names = [entry.title_short, entry.title].map(normalizeName);
    if (!names.includes(wantedTitle)) continue;
    const artistName = normalizeName(entry.artist?.name);
    if (!wantedArtists.some((name) => name === artistName)) continue;
    const gap = duration > 0 && Number(entry.duration) > 0 ? Math.abs(Number(entry.duration) - duration) : 0;
    if (!best || gap < best.gap) best = { cover, gap };
  }
  return best?.cover ?? null;
}

export async function findAlbumCover({ artist, title, duration }, { fetcher = guardedFetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const key = `${normalizeName(artist)}|${normalizeName(title)}`;
  if (!normalizeName(artist) || !normalizeName(title)) return null;
  if (cache.has(key)) return remember(key, cache.get(key));
  return shared(key, async () => {
    try {
      const query = new URLSearchParams({ q: `${artist} ${title}`.slice(0, 200), limit: "15" });
      const found = await fetchJson(`${SEARCH}?${query}`, { maxBytes: MAX_BODY_BYTES, signal: AbortSignal.timeout(timeoutMs), fetcher });
      if (!found) return null;
      return remember(key, pickCover(found.data, { artist, title, duration: Number(duration) || 0 }));
    } catch {
      return null;
    }
  });
}

export function embeddedCover(file, ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg") {
  return new Promise((resolve) => {
    execFile(
      ffmpegPath,
      ["-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file", "-i", file, "-map", "0:v:0", "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "pipe:1"],
      { encoding: "buffer", timeout: EMBEDDED_TIMEOUT_MS, maxBuffer: EMBEDDED_MAX_BYTES, windowsHide: true },
      (error, stdout) => resolve(!error && stdout?.length > 0 ? stdout : null),
    );
  });
}
