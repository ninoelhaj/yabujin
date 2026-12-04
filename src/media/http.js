import { resolvesToPrivate } from "../security/network.js";

const MAX_REDIRECTS = 3;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export class BlockedAddressError extends Error {}
export class BodyTooLargeError extends Error {}

export function release(response) {
  response?.body?.cancel().catch(() => {});
}

export async function guardedFetch(url, { signal, headers = {}, maxRedirects = MAX_REDIRECTS } = {}) {
  let target = url;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsed = new URL(target);
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) {
      throw new BlockedAddressError("Lien refusé.");
    }
    if (await resolvesToPrivate(parsed.hostname)) {
      throw new BlockedAddressError("Adresse réseau locale refusée.");
    }
    const response = await fetch(parsed, { redirect: "manual", signal, headers });
    const location = response.headers.get("location");
    if (REDIRECTS.has(response.status) && location) {
      release(response);
      target = new URL(location, parsed).href;
      continue;
    }
    return response;
  }
  throw new Error("Trop de redirections.");
}

export async function readLimited(response, maxBytes, { truncate = false } = {}) {
  if (!truncate && Number(response.headers.get("content-length") ?? 0) > maxBytes) {
    release(response);
    throw new BodyTooLargeError("Réponse trop lourde.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    const room = maxBytes - size;
    if (chunk.length > room) {
      if (!truncate) throw new BodyTooLargeError("Réponse trop lourde.");
      chunks.push(chunk.subarray(0, room));
      size = maxBytes;
      break;
    }
    chunks.push(chunk);
    size += chunk.length;
  }
  return Buffer.concat(chunks, size);
}

export async function fetchJson(url, { maxBytes, signal, headers = {}, fetcher = guardedFetch }) {
  let response;
  try {
    response = await fetcher(url, { signal, headers: { accept: "application/json", ...headers } });
  } catch (error) {
    if (error instanceof BlockedAddressError) return null;
    throw error;
  }
  if (!response.ok) {
    release(response);
    return null;
  }
  try {
    return JSON.parse((await readLimited(response, maxBytes)).toString("utf8"));
  } catch (error) {
    if (error instanceof BodyTooLargeError || error instanceof SyntaxError) return null;
    throw error;
  }
}

export function isVideoThumbnail(url) {
  return /^https:\/\/i\d?\.ytimg\.com\//i.test(url ?? "");
}

export function thumbnailCandidates(url) {
  const youtube = /^https:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\//i.exec(url ?? "");
  if (!youtube) return url ? [url] : [];
  const id = youtube[1];
  return [...new Set([url, `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`])];
}

export async function downloadImage(url, { timeoutMs, maxBytes }) {
  let response;
  try {
    response = await guardedFetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "Mozilla/5.0" } });
  } catch (error) {
    if (error instanceof BlockedAddressError) return null;
    throw error;
  }
  if (!response.ok || !/^image\//i.test(response.headers.get("content-type") ?? "image/")) {
    release(response);
    return null;
  }
  try {
    return await readLimited(response, maxBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return null;
    throw error;
  }
}
