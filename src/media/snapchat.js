import { BROWSER_AGENT } from "./tiktok.js";

const SNAP_HANDLE = /^[a-z][a-z0-9._-]{2,29}$/;
const PROFILE_TIMEOUT_MS = 10_000;
const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;
const GENERIC_CAPTION = /^(?:another )?spotlight snap(?: brought to you by snapchat)?\.?$/i;
const MEDIA_HOST = /(?:^|\.)sc-cdn\.net$/i;

export function snapHandle(value) {
  const name = String(value ?? "").trim().replace(/^@/, "").toLowerCase();
  return SNAP_HANDLE.test(name) ? name : null;
}

function mediaUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && MEDIA_HOST.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function caption(text) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return GENERIC_CAPTION.test(value) ? "" : value;
}

function spotlightId(entry, playAddr) {
  const fromLink = /\/spotlight\/([\w-]{10,120})/.exec(String(entry?.deeplink ?? ""))?.[1];
  if (fromLink) return fromLink;
  return /\/d\/([\w-]{10,80})\./.exec(playAddr ?? "")?.[1] ?? null;
}

export function parseSnapchatProfile(html, handle) {
  const name = snapHandle(handle);
  const script = NEXT_DATA.exec(String(html ?? ""))?.[1];
  if (!name || !script) return [];
  const entries = JSON.parse(script)?.props?.pageProps?.spotlightStoryMetadata;
  if (!Array.isArray(entries)) return [];
  const clips = [];
  for (const entry of entries) {
    const video = entry?.videoMetadata;
    const playAddr = mediaUrl(video?.contentUrl);
    const id = spotlightId(entry, playAddr);
    if (!video || !playAddr || !id) continue;
    const uploaded = Number(video.uploadDateMs);
    const views = Number(entry.engagementStats?.viewCount ?? video.viewCount);
    const author = snapHandle(video.creator?.personCreator?.username) ?? name;
    clips.push({
      id: `snap-${id}`,
      handle: author,
      platform: "snapchat",
      url: `https://www.snapchat.com/spotlight/${id}`,
      title: caption(video.description),
      views: Number.isFinite(views) && views > 0 ? views : 0,
      createdAt: uploaded > 1_400_000_000_000 ? uploaded : null,
      playAddr,
      cover: mediaUrl(video.thumbnailUrl),
      width: Number(video.width) || null,
      height: Number(video.height) || null,
    });
  }
  return clips;
}

export async function snapchatProfile(handle, signal) {
  const name = snapHandle(handle);
  if (!name) return [];
  const timeout = AbortSignal.timeout(PROFILE_TIMEOUT_MS);
  const response = await fetch(`https://www.snapchat.com/@${name}`, {
    redirect: "error",
    headers: { "user-agent": BROWSER_AGENT, "accept-language": "fr-FR,fr;q=0.9" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return [];
  }
  return parseSnapchatProfile(await response.text(), name);
}
