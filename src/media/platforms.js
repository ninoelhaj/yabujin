import { guardedFetch, readLimited, release } from "./http.js";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.8",
};
const TIMEOUT_MS = 8_000;
const PAGE_MAX_BYTES = 4 * 1024 * 1024;
const TITLE_SCAN_BYTES = 512 * 1024;

const SPOTIFY = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|artist)\/([A-Za-z0-9]+)/i;
const DEEZER = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist)\/(\d+)/i;
const APPLE = /^https?:\/\/(?:music|itunes)\.apple\.com\/([a-z]{2})\/(album|song|playlist)\/(?:[^/?#]+\/)?([^/?#]+)/i;
const SHORT = /^https?:\/\/(?:spotify\.link|link\.deezer\.com|deezer\.page\.link)\//i;
const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/s;
const LD_JSON = /<script[^>]*type="application\/ld\+json"[^>]*>(.+?)<\/script>/s;
const OG_TITLE = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i;
const SONG_ID = /\/song\/(?:[^/]+\/)?(\d+)/;
const ISO_DURATION = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/;
const STORE_SUFFIX = /\s*(?:[|·-]\s*)?(?:on|sur)\s+(?:TIDAL|Amazon Music|Apple Music|Qobuz|Napster|Deezer)\s*$|\s*\|\s*(?:TIDAL|Amazon Music|Qobuz).*$/i;

async function request(url) {
  const response = await guardedFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), maxRedirects: 5 });
  if (!response.ok) {
    release(response);
    throw new Error(`Plateforme indisponible (HTTP ${response.status}).`);
  }
  return response;
}

async function text(url, { maxBytes = PAGE_MAX_BYTES, truncate = false } = {}) {
  return (await readLimited(await request(url), maxBytes, { truncate })).toString("utf8");
}

const json = async (url) => JSON.parse(await text(url));

function entry(title, artist, durationSeconds) {
  const cleanTitle = String(title ?? "").trim();
  const cleanArtist = String(artist ?? "").trim();
  return {
    title: cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle,
    query: cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle,
    durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : null,
  };
}

function isoSeconds(value) {
  const match = ISO_DURATION.exec(value ?? "");
  return match ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) : null;
}

async function spotify(type, id, limit) {
  const html = await text(`https://open.spotify.com/embed/${type}/${id}`);
  const data = NEXT_DATA.exec(html);
  const entity = data ? JSON.parse(data[1])?.props?.pageProps?.state?.data?.entity : null;
  if (!entity) {
    throw new Error("Lien Spotify illisible.");
  }
  if (type === "track") {
    const artists = (entity.artists ?? []).map((artist) => artist.name).join(", ");
    return { title: null, entries: [entry(entity.name ?? entity.title, artists, entity.duration / 1000)] };
  }
  const list = entity.trackList ?? [];
  return {
    title: entity.name ?? entity.title ?? null,
    entries: list.slice(0, limit).map((track) => entry(track.title, track.subtitle, track.duration / 1000)),
  };
}

async function deezer(type, id, limit) {
  const data = await json(`https://api.deezer.com/${type}/${id}`);
  if (data.error) {
    throw new Error("Lien Deezer introuvable.");
  }
  if (type === "track") {
    return { title: null, entries: [entry(data.title, data.artist?.name, data.duration)] };
  }
  const list = data.tracks?.data ?? [];
  return {
    title: data.title ?? null,
    entries: list.slice(0, limit).map((track) => entry(track.title, track.artist?.name, track.duration)),
  };
}

async function itunesLookup(ids, country, withSongs = false) {
  const params = new URLSearchParams({ id: ids.join(","), country, limit: "200" });
  if (withSongs) {
    params.set("entity", "song");
  }
  const data = await json(`https://itunes.apple.com/lookup?${params}`);
  return data.results ?? [];
}

async function apple(url, country, kind, id, limit) {
  const parsed = new URL(url);
  const trackId = parsed.searchParams.get("i");
  if (kind === "song" || trackId) {
    const [song] = await itunesLookup([trackId ?? id], country);
    if (!song) {
      throw new Error("Morceau Apple Music introuvable.");
    }
    return { title: null, entries: [entry(song.trackName, song.artistName, song.trackTimeMillis / 1000)] };
  }
  if (kind === "album") {
    const results = await itunesLookup([id], country, true);
    const album = results.find((result) => result.wrapperType === "collection");
    const songs = results.filter((result) => result.wrapperType === "track");
    return {
      title: album?.collectionName ?? null,
      entries: songs.slice(0, limit).map((song) => entry(song.trackName, song.artistName, song.trackTimeMillis / 1000)),
    };
  }
  const html = await text(url);
  const ld = LD_JSON.exec(html);
  const playlist = ld ? JSON.parse(ld[1]) : null;
  const tracks = (playlist?.track ?? []).slice(0, limit);
  if (tracks.length === 0) {
    throw new Error("Playlist Apple Music illisible.");
  }
  const ids = tracks.map((track) => SONG_ID.exec(track.url ?? "")?.[1]).filter(Boolean);
  const songs = ids.length ? await itunesLookup(ids, country).catch(() => []) : [];
  const byId = new Map(songs.map((song) => [String(song.trackId), song]));
  return {
    title: playlist.name ?? null,
    entries: tracks.map((track) => {
      const song = byId.get(SONG_ID.exec(track.url ?? "")?.[1]);
      return song
        ? entry(song.trackName, song.artistName, song.trackTimeMillis / 1000)
        : entry(track.name, null, isoSeconds(track.duration));
    }),
  };
}

export function isBridged(url) {
  return SPOTIFY.test(url) || DEEZER.test(url) || APPLE.test(url) || SHORT.test(url);
}

export async function bridge(url, limit) {
  let target = url;
  if (SHORT.test(target)) {
    const response = await request(target);
    target = response.url;
    release(response);
  }
  const spotifyMatch = SPOTIFY.exec(target);
  if (spotifyMatch) {
    return spotify(spotifyMatch[1].toLowerCase(), spotifyMatch[2], limit);
  }
  const deezerMatch = DEEZER.exec(target);
  if (deezerMatch) {
    return deezer(deezerMatch[1].toLowerCase(), deezerMatch[2], limit);
  }
  const appleMatch = APPLE.exec(target);
  if (appleMatch) {
    return apple(target, appleMatch[1].toLowerCase(), appleMatch[2].toLowerCase(), appleMatch[3], limit);
  }
  throw new Error("Lien non reconnu.");
}

export async function pageTitle(url) {
  const html = await text(url, { maxBytes: TITLE_SCAN_BYTES, truncate: true });
  const match = OG_TITLE.exec(html);
  const title = match?.[1]
    ?.replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, "\"")
    .replace(STORE_SUFFIX, "")
    .replace(/\s+by\s+/i, " ")
    .trim();
  if (!title) {
    throw new Error("Impossible de lire ce lien.");
  }
  return { title: null, entries: [entry(title, null, null)] };
}
