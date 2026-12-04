import { fetchJson, guardedFetch } from "./http.js";

const API = "https://lrclib.net/api";
const USER_AGENT = "Yabujin (lecteur musique Discord)";
const REQUEST_TIMEOUT_MS = 2_500;
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_DURATION_GAP_SECONDS = 3;
const MAX_LINES = 160;
const MAX_LINE_LENGTH = 160;
const CACHE_SIZE = 200;
const TIMESTAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\s*\]/im;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const DIACRITICS = /[\u0300-\u036f]/g;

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

export function clearLyricsCache() {
  cache.clear();
}

function cleanLine(text) {
  return text.replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, MAX_LINE_LENGTH);
}

export function parseLrc(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const offset = Number(OFFSET_TAG.exec(text)?.[1] ?? 0) / 1000;
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TIMESTAMP)];
    if (stamps.length === 0) continue;
    const words = cleanLine(raw.slice(stamps.at(-1).index + stamps.at(-1)[0].length));
    for (const [, minutes, seconds, fraction] of stamps) {
      const time = Number(minutes) * 60 + Number(seconds) + (fraction ? Number(`0.${fraction}`) : 0) - offset;
      if (Number.isFinite(time)) lines.push({ time: Math.max(0, time), text: words });
    }
  }
  lines.sort((first, second) => first.time - second.time);
  const merged = [];
  for (const line of lines) {
    const previous = merged.at(-1);
    if (previous && !previous.text && !line.text) continue;
    if (previous && Math.abs(previous.time - line.time) < 0.01) {
      merged[merged.length - 1] = line.text ? line : previous;
      continue;
    }
    merged.push(line);
  }
  while (merged.length && !merged[0].text) merged.shift();
  while (merged.length && !merged.at(-1).text) merged.pop();
  return merged.length >= 2 ? merged.slice(0, MAX_LINES) : [];
}

export function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(DIACRITICS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function firstArtist(artist) {
  return String(artist ?? "").split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?)\s*/i)[0].trim();
}

export function pickSynced(candidates, { title, duration }) {
  const wanted = normalizeName(title);
  const scored = [];
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (!candidate || candidate.instrumental || typeof candidate.syncedLyrics !== "string") continue;
    const gap = duration > 0 && Number(candidate.duration) > 0 ? Math.abs(Number(candidate.duration) - duration) : null;
    if (duration > 0 && (gap === null || gap > MAX_DURATION_GAP_SECONDS)) continue;
    const name = normalizeName(candidate.trackName);
    const titleMatches = Boolean(wanted) && (name === wanted || name.includes(wanted) || wanted.includes(name));
    if (!(duration > 0) && !titleMatches) continue;
    scored.push({ candidate, rank: (titleMatches ? 0 : 10) + (gap ?? 0) });
  }
  scored.sort((first, second) => first.rank - second.rank);
  return scored[0]?.candidate ?? null;
}

async function lookup({ artist, title, duration }, signal, fetcher) {
  const mainArtist = firstArtist(artist);
  if (mainArtist && duration > 0) {
    const exact = new URLSearchParams({ artist_name: mainArtist, track_name: title, duration: String(Math.round(duration)) });
    const found = await fetchJson(`${API}/get?${exact}`, { maxBytes: MAX_BODY_BYTES, signal, fetcher, headers: { "user-agent": USER_AGENT } });
    const lines = parseLrc(found?.instrumental ? "" : found?.syncedLyrics);
    if (lines.length) return lines;
  }
  const query = new URLSearchParams({ q: [mainArtist, title].filter(Boolean).join(" ") });
  const results = await fetchJson(`${API}/search?${query}`, { maxBytes: MAX_BODY_BYTES, signal, fetcher, headers: { "user-agent": USER_AGENT } });
  return parseLrc(pickSynced(results, { title, duration })?.syncedLyrics);
}

export async function findLyrics({ artist, title, duration }, { fetcher = guardedFetch, timeoutMs = REQUEST_TIMEOUT_MS * 2 } = {}) {
  const cleanTitle = cleanLine(String(title ?? ""));
  if (!normalizeName(cleanTitle)) return null;
  const seconds = Number(duration) > 0 ? Number(duration) : 0;
  const key = `${normalizeName(artist)}|${normalizeName(cleanTitle)}|${Math.round(seconds)}`;
  if (cache.has(key)) return remember(key, cache.get(key));
  return shared(key, async () => {
    try {
      const lines = await lookup({ artist: cleanLine(String(artist ?? "")), title: cleanTitle, duration: seconds }, AbortSignal.timeout(timeoutMs), fetcher);
      return remember(key, lines.length ? lines : null);
    } catch {
      return null;
    }
  });
}
