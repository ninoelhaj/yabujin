import path from "node:path";
import sharp from "sharp";
import { PROFILE_FALLBACK } from "../profile.js";
import { renderCard } from "../ui/cards.js";
import { renderNfo } from "../ui/nfo.js";
import { view } from "../ui/views.js";
import { THEMES } from "./settings-schema.js";

const MEDIA = {
  banniere: ["pp/banniere.png", 1024],
  pochette: ["pp/pochette.png", 480],
  camera: ["pp/apercu-camera.jpg", 800],
  miniature: ["pp/miniature.jpg", 800],
  scene: ["pp/scene.png", 640],
  embers: ["embers.apng", 640],
  page: ["page/haut.webp", 440],
  draco: ["centipede/draco.png", 360],
  logo: ["logo.png", 256],
};
const TITLES = new Set(["blacklist", "commandes", "etat", "file", "fonctionnalites", "gardien", "lecture", "musique", "ombre", "plateformes", "prevnames", "stream", "whitelist", "yabujin"]);
const ANSI = /\u001b\[[0-9;]*m/g;

function sampleCard(selfId) {
  const track = {
    title: "Gazo - Illimité",
    artist: "Gazo",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    durationSeconds: 211,
    isLive: false,
    thumbnail: null,
  };
  const item = { mode: "music", request: { kind: "url", value: track.url }, track, requester: { id: selfId ?? "0", name: "Yabujin" } };
  return view.nowPlaying(item, { volume: 60, pending: 2 }).card;
}

export function createPreviews({ assetsDir, context }) {
  const cache = new Map();
  let chain = Promise.resolve();

  function serial(task) {
    const run = chain.then(task, task);
    chain = run.catch(() => {});
    return run;
  }

  function cached(key, build) {
    if (!cache.has(key)) {
      const promise = serial(build);
      cache.set(key, promise);
      promise.catch(() => cache.delete(key));
    }
    return cache.get(key);
  }

  function cardContext() {
    const base = context?.() ?? null;
    return base ?? { prefix: "yabujin ", profile: () => PROFILE_FALLBACK, nameOf: () => "Yabujin", avatarOf: () => null };
  }

  return {
    forget() {
      cache.clear();
    },
    media(id) {
      const [file, width] = Object.hasOwn(MEDIA, id) ? MEDIA[id] : id.startsWith("title-") && TITLES.has(id.slice(6)) ? [`titres/${id.slice(6)}.png`, 520] : [];
      if (!file) return null;
      return cached(`media:${id}`, () => sharp(path.join(assetsDir, file), { pages: 1 })
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 84, alphaQuality: 92 })
        .toBuffer());
    },
    theme(name) {
      if (!THEMES.includes(name)) return null;
      return cached(`theme:${name}`, async () => {
        const base = cardContext();
        const still = await renderCard(sampleCard(base.selfId?.()), { ...base, theme: name, animate: false });
        return sharp(still).resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
      });
    },
    nfo() {
      return cached("nfo", async () => {
        const base = cardContext();
        const text = renderNfo(sampleCard(base.selfId?.()), { ...base, theme: "profil" }) ?? "";
        return text.replace(ANSI, "").replace(/^```\w*\n?|\n?```$/gm, "").trim();
      });
    },
  };
}
