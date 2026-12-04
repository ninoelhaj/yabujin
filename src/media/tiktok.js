const HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"]);
const HANDLE = /^[\w.-]{1,24}$/;
const PROFILE = /^\/@([\w.-]+)\/?$/;
const VIDEO = /^\/@([\w.-]+)\/video\/(\d+)\/?$/;
const LIVE = /^\/@([\w.-]+)\/live\/?$/;
const COLLECTION = /^\/@([\w.-]+)\/collection\/([^/]+-\d+)\/?$/;
const LEGACY_LIVE = /^\/share\/live\/\d+\/?$/;
const SHORT = /^\/(?:t\/)?\w+\/?$/;
const EMBED_STATE = /<script\b[^>]*\bid\s*=\s*["']__FRONTITY_CONNECT_STATE__["'][^>]*>([\s\S]*?)<\/script>/i;
const PROFILE_HANDLE = /^[\w.]{2,24}$/;
const PROFILE_TIMEOUT_MS = 8_000;
const BROWSER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

function canonical(pathname, kind, id = null) {
  return { kind, url: "https://www.tiktok.com" + pathname, id };
}

export function tiktokLink(input) {
  const raw = String(input ?? "").trim().replace(/^<([^<>]+)>$/, "$1");
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
  } catch {
    return null;
  }
  const { hostname, pathname } = url;
  if (!HOSTS.has(hostname) || url.username || url.password || url.port) {
    return null;
  }
  if (hostname === "vm.tiktok.com" || hostname === "vt.tiktok.com") {
    return SHORT.test(pathname) ? { kind: "short", url: "https://" + hostname + pathname } : null;
  }
  const video = VIDEO.exec(pathname);
  if (video) return canonical("/@" + video[1] + "/video/" + video[2], "video", video[2]);
  const live = LIVE.exec(pathname);
  if (live) return canonical("/@" + live[1] + "/live", "live");
  if (hostname === "m.tiktok.com" && LEGACY_LIVE.test(pathname)) {
    return { kind: "live", url: "https://m.tiktok.com" + pathname };
  }
  const collection = COLLECTION.exec(pathname);
  if (collection) return canonical("/@" + collection[1] + "/collection/" + collection[2], "collection");
  const profile = PROFILE.exec(pathname);
  if (profile) return canonical("/@" + profile[1], "profile");
  return /^\/t\/\w+\/?$/.test(pathname) ? canonical(pathname, "short") : null;
}

export function tiktokLiveTarget(input) {
  const value = input.trim();
  const link = tiktokLink(value);
  if (link?.kind === "live" || link?.kind === "short") return link.url;
  if (link?.kind === "profile") return link.url + "/live";
  const handle = value.replace(/^@/, "");
  return HANDLE.test(handle) ? canonical("/@" + handle + "/live", "live").url : null;
}

export function tiktokCreatedAt(id) {
  try {
    const seconds = Number(BigInt(String(id)) >> 32n);
    return seconds > 1_400_000_000 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

function httpsUrl(value) {
  return typeof value === "string" && /^https:\/\/[^\s]+$/.test(value) ? value : null;
}

export function profileHandle(value) {
  const name = String(value ?? "").trim().replace(/^@/, "").toLowerCase();
  return PROFILE_HANDLE.test(name) ? name : null;
}

export async function tiktokProfile(handle, signal) {
  const name = profileHandle(handle);
  if (!name) return [];
  const route = `/embed/@${name}`;
  const timeout = AbortSignal.timeout(PROFILE_TIMEOUT_MS);
  const response = await fetch(`https://www.tiktok.com${route}`, {
    redirect: "error",
    headers: { "user-agent": BROWSER_AGENT, "accept-language": "fr-FR,fr;q=0.9" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return [];
  }
  const script = EMBED_STATE.exec(await response.text())?.[1];
  if (!script) return [];
  const videos = JSON.parse(script)?.source?.data?.[route]?.videoList;
  if (!Array.isArray(videos)) return [];
  return videos
    .filter((video) => typeof video?.id === "string" && /^\d{15,20}$/.test(video.id) && !video.privateItem
      && (!video.authorUniqueId || String(video.authorUniqueId).toLowerCase() === name))
    .map((video) => ({
      id: video.id,
      handle: name,
      url: `https://www.tiktok.com/@${name}/video/${video.id}`,
      title: String(video.desc ?? "").replace(/\s+/g, " ").trim(),
      views: Math.max(0, Number(video.playCount) || 0),
      createdAt: tiktokCreatedAt(video.id),
      playAddr: httpsUrl(video.playAddr),
      cover: httpsUrl(video.originCoverUrl) ?? httpsUrl(video.coverUrl),
      width: Number(video.width) || null,
      height: Number(video.height) || null,
    }));
}

export { BROWSER_AGENT };
