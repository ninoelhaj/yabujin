import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { tiktokLink } from "../media/tiktok.js";
import { isPrivateHostname, resolvesToPrivate } from "./network.js";

const LOCAL_REFUSED = "Adresse réseau locale refusée.";
const HTTP = /^https?:\/\//i;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const BARE_LIVE_LINK = /^(?:(?:www|m|clips)\.)?(?:twitch\.tv|kick\.com)\/\S+$/i;
const LIVE_SHORTCUT = /^(twitch|ttv|kick)\s*:\s*([A-Za-z0-9_-]{2,30})$/i;
const LIVE_HOMES = Object.freeze({ twitch: "https://www.twitch.tv/", ttv: "https://www.twitch.tv/", kick: "https://kick.com/" });

function liveLink(query) {
  const tiktok = tiktokLink(query)?.url;
  if (tiktok) {
    return tiktok;
  }
  const shortcut = LIVE_SHORTCUT.exec(query);
  if (shortcut) {
    return `${LIVE_HOMES[shortcut[1].toLowerCase()]}${shortcut[2].toLowerCase()}`;
  }
  return BARE_LIVE_LINK.test(query) ? `https://${query}` : query;
}

export async function privateTargetError(request, { isOwner }) {
  if (isOwner || request?.kind !== "url") {
    return null;
  }
  return (await resolvesToPrivate(new URL(request.value).hostname)) ? LOCAL_REFUSED : null;
}

export function sanitizeQuery(raw, { isOwner, maxLength }) {
  const query = raw.replace(CONTROL, " ").trim();
  if (!query) {
    return { error: "Donne un lien ou une recherche." };
  }
  if (query.length > maxLength) {
    return { error: `Requête trop longue (${maxLength} caractères max).` };
  }

  const link = liveLink(query);
  if (HTTP.test(link)) {
    let url;
    try {
      url = new URL(link);
    } catch {
      return { error: "Lien invalide." };
    }
    if (url.username || url.password) {
      return { error: "Lien refusé." };
    }
    if (!isOwner && isPrivateHostname(url.hostname)) {
      return { error: LOCAL_REFUSED };
    }
    return { kind: "url", value: url.href, trusted: isOwner };
  }

  const localPath = query.replace(/^(["'])(.+)\1$/, "$2").trim();
  if (isOwner && (path.isAbsolute(localPath) || localPath.startsWith("."))) {
    try {
      if (existsSync(localPath) && statSync(localPath).isFile()) {
        return { kind: "file", value: path.resolve(localPath), trusted: true };
      }
    } catch {}
  }

  return { kind: "search", value: query, trusted: isOwner };
}
