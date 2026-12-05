import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ASSETS } from "../brand.js";
import { findAlbumCover, trackLabels } from "../media/cover-art.js";
import { downloadImage, isVideoThumbnail, thumbnailCandidates } from "../media/http.js";
import { kernDisplay } from "./display-kerning.js";
import { markupFrom, text } from "./draw.js";
import { escapeMarkup } from "./fonts.js";
import { GLYPHS, glyphForCommand, glyphForToast, glyphForWord } from "./rouge-icons.js";
import { ICON } from "./theme.js";

const WIDTH = 1200;
const HEIGHT = Math.round(WIDTH / (550 / 350));
const OUTER = 20;
const GAP = 14;
const RADIUS = 28;
const PAD = 26;
const INNER_WIDTH = WIDTH - OUTER * 2;
const INNER_HEIGHT = HEIGHT - OUTER * 2;
const SCALES = Object.freeze([1, 0.93, 0.86, 0.8, 0.74, 0.68]);
const IMAGE_TIMEOUT_MS = 3_000;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const TOAST_MIN = 560;
const TOAST_MAX = 1080;
const GRAIN_TILE = 120;
const BANNER_FOCUS = Object.freeze({ x: 0.56, y: 0.42 });
const FONT_DIR = fileURLToPath(new URL("../../assets/fonts/", import.meta.url)).replaceAll("\\", "/");
const DISPLAY_TRACKING = 0.03;
const FALLBACK_METRICS = Object.freeze({ cap: 0.19, base: 0.9, box: 1.12 });
const SCALE = 2;
const CARD_MAX_BYTES = 8 * 1024 * 1024;
const WEBP_QUALITIES = Object.freeze([95, 90, 84, 76]);
const TABLE_SCALES = Object.freeze([1.6, 1.45, 1.3, 1.18, 1.08, 1, 0.93, 0.86, 0.8]);

export const RED = Object.freeze({
  white: "#ffffff",
  soft: "#ffffffd9",
  dim: "#ffffffa6",
  faint: "#ffffff66",
  hot: "#ff1f2c",
  core: "#e10613",
  deep: "#5c0006",
  night: "#060606",
  border: "#ff2a36",
});

function fontFace(family, file, fallbackFamily, fallbackFile) {
  const path = `${FONT_DIR}${file}`;
  return existsSync(path) ? { family, file: path } : { family: fallbackFamily, file: `C:/Windows/Fonts/${fallbackFile}` };
}

const TYPE = Object.freeze({
  regular: fontFace("Satoshi", "Satoshi-Regular.ttf", "Segoe UI", "segoeui.ttf"),
  medium: fontFace("Satoshi Medium", "Satoshi-Medium.ttf", "Segoe UI Semibold", "seguisb.ttf"),
  semibold: fontFace("Satoshi Bold", "Satoshi-Bold.ttf", "Segoe UI Semibold", "seguisb.ttf"),
  bold: fontFace("Satoshi Bold", "Satoshi-Bold.ttf", "Segoe UI Bold", "segoeuib.ttf"),
  extrabold: fontFace("Satoshi Black", "Satoshi-Black.ttf", "Segoe UI Black", "seguibl.ttf"),
  display: fontFace("Clash Display Semibold", "ClashDisplay-Semibold.ttf", "Segoe UI Semibold", "seguisb.ttf"),
  brand: fontFace("Ace Records", "AceRecords-Regular.ttf", "Segoe UI Semibold", "seguisb.ttf"),
});

const BRAND_KERNING = Object.freeze(TYPE.brand.family === "Ace Records" ? { UJ: -0.12 } : {});
const BRAND_SIZE = 46;
const BRAND_HALO = 7;
const BRAND_HALO_DENSITY = 2.4;

const MARKUP = Object.freeze({ colors: { mention: RED.white, code: RED.white }, fonts: { mono: { family: TYPE.semibold.family } } });

const MESHES = Object.freeze({
  flame: { base: RED.core, blobs: [[0.08, 0.45, 0.32, 0.75, RED.hot, 0.9], [0.56, 0.38, 0.13, 0.95, "#000000", 1, -24], [0.74, -0.05, 0.3, 0.32, "#000000", 0.95], [0.9, 0.92, 0.32, 0.4, RED.hot, 0.95], [0.42, 1.05, 0.22, 0.25, "#1a0002", 0.7]] },
  ember: { base: RED.core, blobs: [[0.15, 0.2, 0.4, 0.6, RED.hot, 0.85], [1.02, 0.55, 0.32, 0.95, "#000000", 1], [0.62, 1.1, 0.3, 0.35, "#2a0003", 0.8]] },
  blaze: { base: RED.core, blobs: [[0.62, 0.42, 0.2, 0.62, "#000000", 1, 18], [0.12, 0.85, 0.3, 0.4, RED.hot, 0.85], [0.95, 0.15, 0.25, 0.3, RED.hot, 0.6]] },
  rise: { base: RED.night, blobs: [[0.2, 1.08, 0.75, 0.42, RED.core, 1], [0.85, 1.02, 0.45, 0.3, RED.hot, 0.85], [0.5, 0.62, 0.55, 0.22, RED.deep, 0.55]] },
  night: { base: RED.night, blobs: [[0.85, 0.15, 0.45, 0.45, RED.deep, 0.75], [0.1, 0.95, 0.35, 0.3, "#2a0003", 0.6]] },
  dusk: { base: "#0b0102", blobs: [[0.0, 0.0, 0.55, 0.7, RED.core, 0.85], [0.35, 0.1, 0.25, 0.3, RED.hot, 0.5], [0.9, 0.9, 0.4, 0.4, RED.deep, 0.6]] },
});

const TOAST_WORDS = Object.freeze({
  ok: "Fait", error: "Erreur", warn: "Attention", queue: "Ajouté", volume: "Volume", skip: "Suivant", stop: "Arrêt", leave: "Départ", join: "Arrivée",
  lock: "Silence", ban: "Banni", shield: "Accès", time: "Délai", broom: "Ménage", note: "Noms", music: "Musique", video: "Vidéo",
});
const TOAST_LABELS = new Map(Object.entries(ICON).map(([key, icon]) => [icon, TOAST_WORDS[key] ?? "Info"]));
const TOAST_KEYS = new Map(Object.entries(ICON).map(([key, icon]) => [icon, key]));

export function toastLabelOf(icon) {
  return { word: TOAST_LABELS.get(icon) ?? "Info", glyph: glyphForToast(TOAST_KEYS.get(icon)) };
}
const NOTE_IMAGE_PIXELS = 100_000_000;

const THORNS_SHARE = 0.9;
const THORNS_FADE = Object.freeze({ from: 0.6, floor: 0.1 });

let grainTile = null;
const thornCutouts = new Map();

export function forgetRougeImages() {
  thornCutouts.clear();
}
let fontsLoaded = null;
const FONT_METRICS = new Map();

function px(value) {
  return Math.round(value);
}

function device(value) {
  return Math.round(value * SCALE);
}

function deviceSize(value) {
  return Math.max(1, device(value));
}

function svg(width, height, body) {
  const w = deviceSize(width);
  const h = deviceSize(height);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w / SCALE} ${h / SCALE}">${body}</svg>`);
}

function composed(layers) {
  return layers.map((layer) => ({ ...layer, left: device(layer.left), top: device(layer.top) }));
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function seedOf(value) {
  return [...String(value ?? "yabujin")].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
}

function cut(value, max) {
  const chars = [...String(value ?? "")];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
}

function upper(value) {
  return String(value ?? "").toLocaleUpperCase("fr-FR");
}

function plainOf(markdown) {
  return String(markdown ?? "").replace(/\*\*|__|`|\*/g, "");
}

function label(kicker) {
  return String(kicker ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

function put(layers, item, left, top) {
  if (item?.data) {
    layers.push({ input: item.data, left, top });
  }
}

function place(layers, block, left, top) {
  for (const layer of block.layers) {
    layers.push({ ...layer, left: layer.left + left, top: layer.top + top });
  }
}

const NBSP = String.fromCharCode(0xa0);
const THIN_NBSP = String.fromCharCode(0x202f);
const APOSTROPHE = String.fromCharCode(0x2019);
const SEPARATOR = " · ";
const WHOLE_ITEM = 18;

function keepItemsWhole(text, opens, closes) {
  const items = text.split(SEPARATOR);
  return items
    .map((item, index) => {
      const complete = (index > 0 || opens) && (index < items.length - 1 || closes);
      return complete && item.trim().length <= WHOLE_ITEM ? item.replace(/(\S) (?=\S)/g, `$1${NBSP}`) : item;
    })
    .join(`${NBSP}· `);
}

function typographic(text) {
  return text
    .replace(/(\p{L})(?:&apos;|')(?=\p{L})/gu, `$1${APOSTROPHE}`)
    .replace(/ ([:;!?»])/g, `${NBSP}$1`)
    .replace(/« /g, `«${NBSP}`)
    .replace(/ ([—–→]) /g, ` $1${NBSP}`)
    .replace(/(\p{L}\.) (?=\p{N})/gu, `$1${NBSP}`)
    .replace(/(\p{N}) ?%/gu, `$1${THIN_NBSP}%`)
    .replace(/(?<=^|[\s(«])([\p{L}\p{N}]{1,2}) (?=[\p{L}\p{N}])/gu, `$1${NBSP}`);
}

function frenchSpacing(markup) {
  const parts = String(markup).split(/(<[^>]*>)/);
  return parts.map((part, index) => (index % 2 === 1 ? part : typographic(keepItemsWhole(part, index === 0, index === parts.length - 1)))).join("");
}

async function balanced(body, options, width, rendered) {
  const metrics = FONT_METRICS.get(options.font) ?? FALLBACK_METRICS;
  if (rendered.height <= metrics.box * options.size + 2) {
    return rendered;
  }
  let low = width * 0.45;
  let high = width;
  let best = rendered;
  for (let step = 0; step < 6; step += 1) {
    const middle = Math.round((low + high) / 2);
    const trial = await text(body, { ...options, width: middle });
    if (trial.height <= rendered.height) {
      best = trial;
      high = middle;
    } else {
      low = middle;
    }
  }
  return best;
}

async function typeset(markup, font, size, { color = RED.white, width, spacing, leading = null, align, balance = false } = {}) {
  const tracking = spacing ?? (font === TYPE.display ? size * DISPLAY_TRACKING : 0);
  const french = frenchSpacing(markup);
  const body = font === TYPE.display ? kernDisplay(french, device(size)) : french;
  const options = { size: device(size), font, color, spacing: tracking * SCALE, align, uniform: true, leading };
  const first = await text(body, { ...options, width: width ? device(width) : undefined });
  const rendered = balance && width ? await balanced(body, options, device(width), first) : first;
  const metrics = FONT_METRICS.get(font) ?? FALLBACK_METRICS;
  const height = rendered.height / SCALE;
  return { data: rendered.data, width: rendered.width / SCALE, height, cap: metrics.cap * size, base: metrics.base * size, last: height - (metrics.box - metrics.base) * size };
}

function write(value, font, size, options = {}) {
  return typeset(escapeMarkup(String(value ?? "")), font, size, options);
}

function rich(value, context, font, size, options = {}) {
  return typeset(markupFrom(value, context, MARKUP), font, size, options);
}

function hairline(width, opacity = 0.75) {
  return { data: svg(width, 1, `<rect width="${px(width)}" height="1" fill="#ffffff" fill-opacity="${opacity}"/>`), width, height: 1 };
}

function menuIcon(size = 26) {
  const height = px(size * 0.62);
  return { data: svg(size, height, `<rect width="${size}" height="2.2" fill="#ffffff"/><rect y="${(height - 2.2) / 2}" width="${size}" height="2.2" fill="#ffffff"/><rect y="${height - 2.2}" width="${size}" height="2.2" fill="#ffffff"/>`), width: size, height };
}

function snap(value) {
  return deviceSize(value) / SCALE;
}

function paint(name, left, top, size, color, weight = 1.8) {
  const body = (GLYPHS[name] ?? GLYPHS.info).replaceAll("currentColor", color);
  return `<g transform="translate(${left} ${top}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}

function glyph(name, size, { color = RED.white, opacity = 1, weight = 1.8 } = {}) {
  const box = snap(size);
  return { data: svg(box, box, `<g opacity="${opacity}">${paint(name, 0, 0, box, color, weight)}</g>`), width: box, height: box };
}

function badge(name, size, { solid = false, ratio = 0.5 } = {}) {
  const box = snap(size);
  const radius = box / 2;
  const icon = box * ratio;
  const disc = solid
    ? `<circle cx="${radius}" cy="${radius}" r="${radius}" fill="#ffffff"/>`
    : `<circle cx="${radius}" cy="${radius}" r="${radius - 0.7}" fill="#000000" fill-opacity="0.34" stroke="#ffffff" stroke-opacity="0.6" stroke-width="1.2"/>`;
  return { data: svg(box, box, `${disc}${paint(name, (box - icon) / 2, (box - icon) / 2, icon, solid ? RED.core : RED.white, 1.9)}`), width: box, height: box };
}

function waveform(width, height, seed, ratio = 0) {
  const box = { width: snap(width), height: snap(height) };
  const random = seeded(seed);
  const bar = 3.2;
  const count = Math.max(12, Math.floor(box.width / 6.4));
  const pitch = (box.width - bar) / (count - 1);
  const phases = [random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2];
  const played = Math.round(Math.max(0, Math.min(1, ratio)) * count);
  const bars = Array.from({ length: count }, (_, index) => {
    const swell = 0.5 + 0.5 * Math.sin((index / (count - 1)) * Math.PI);
    const motion = 0.55 + 0.25 * Math.sin(index * 0.21 + phases[0]) + 0.13 * Math.sin(index * 0.57 + phases[1]) + 0.07 * Math.sin(index * 1.31 + phases[2]);
    const level = Math.max(0.1, Math.min(1, swell * motion * (0.75 + random() * 0.55)));
    const tall = Math.max(bar, level * box.height);
    return `<rect x="${(index * pitch).toFixed(2)}" y="${((box.height - tall) / 2).toFixed(2)}" width="${bar}" height="${tall.toFixed(2)}" rx="${bar / 2}" fill="#ffffff" fill-opacity="${index < played ? 1 : 0.36}"/>`;
  }).join("");
  const head = Math.min(box.width - 2.4, played * pitch);
  return { data: svg(box.width, box.height, `${bars}<rect x="${head.toFixed(2)}" width="2.4" height="${box.height}" rx="1.2" fill="#ffffff"/>`), width: box.width, height: box.height };
}

function equalizer(width, height, seed, count = 5) {
  const box = { width: snap(width), height: snap(height) };
  const random = seeded(seed);
  const gap = 3;
  const bar = (box.width - gap * (count - 1)) / count;
  const levels = Array.from({ length: count }, () => 0.3 + random() * 0.7);
  const peak = Math.max(...levels);
  const bars = levels.map((level, index) => {
    const tall = (box.height * level) / peak;
    return `<rect x="${(index * (bar + gap)).toFixed(2)}" y="${(box.height - tall).toFixed(2)}" width="${bar.toFixed(2)}" height="${tall.toFixed(2)}" rx="${(bar / 2.4).toFixed(2)}" fill="#ffffff"/>`;
  }).join("");
  return { data: svg(box.width, box.height, bars), width: box.width, height: box.height };
}

function transport(size, playing = true) {
  const box = snap(size);
  const small = box * 0.4;
  const gap = box * 0.42;
  const width = snap(small * 2 + gap * 2 + box);
  const center = width / 2;
  const body = [
    paint("previous", 0, (box - small) / 2, small, RED.white),
    `<circle cx="${center}" cy="${box / 2}" r="${box / 2}" fill="#ffffff"/>`,
    paint(playing ? "pause" : "play", center - box * 0.21 + (playing ? 0 : box * 0.03), box * 0.29, box * 0.42, RED.core),
    paint("next", width - small, (box - small) / 2, small, RED.white),
  ].join("");
  return { data: svg(width, box, body), width, height: box };
}

function meter(width, ratio, { segments = 18, height = 7 } = {}) {
  const box = { width: snap(width), height: snap(height) };
  const gap = 2.5;
  const segment = (box.width - gap * (segments - 1)) / segments;
  const lit = Math.round(Math.max(0, Math.min(1, ratio)) * segments);
  const body = Array.from({ length: segments }, (_, index) => `<rect x="${(index * (segment + gap)).toFixed(2)}" width="${segment.toFixed(2)}" height="${box.height}" rx="1.6" fill="#ffffff" fill-opacity="${index < lit ? 1 : 0.22}"/>`).join("");
  return { data: svg(box.width, box.height, body), width: box.width, height: box.height };
}

function signal(size, level) {
  const box = snap(size);
  const bar = box / 5.5;
  const pitch = (box - bar) / 3;
  const body = [0, 1, 2, 3].map((index) => {
    const tall = box * (0.32 + (0.68 * (index + 1)) / 4);
    return `<rect x="${(index * pitch).toFixed(2)}" y="${(box - tall).toFixed(2)}" width="${bar.toFixed(2)}" height="${tall.toFixed(2)}" rx="${(bar / 3).toFixed(2)}" fill="#ffffff" fill-opacity="${index < level ? 1 : 0.24}"/>`;
  }).join("");
  return { data: svg(box, box, body), width: box, height: box };
}

function ring(size, ratio, stroke = 12) {
  const box = snap(size);
  const radius = (box - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, ratio)) * length;
  const center = box / 2;
  const arc = filled > 0 ? `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="#ffffff" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${filled.toFixed(2)} ${length.toFixed(2)}" transform="rotate(-90 ${center} ${center})"/>` : "";
  return { data: svg(box, box, `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="#ffffff" stroke-opacity="0.2" stroke-width="${stroke}"/>${arc}`), width: box, height: box };
}

async function inline(items, gap = 6) {
  const parts = items.filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  const height = Math.max(...parts.map((part) => part.height));
  const width = parts.reduce((sum, part) => sum + part.width, 0) + gap * (parts.length - 1);
  const layers = [];
  let left = 0;
  for (const part of parts) {
    put(layers, part, left, (height - part.height) / 2);
    left += part.width + gap;
  }
  const anchor = parts.find((part) => part.base !== undefined);
  const shift = anchor ? (height - anchor.height) / 2 : 0;
  return { data: await canvas(width, height, layers), width, height, ...(anchor ? { cap: shift + anchor.cap, base: shift + anchor.base, last: shift + anchor.last } : {}) };
}

async function canvas(width, height, layers) {
  return sharp({ create: { width: deviceSize(width) + 2, height: deviceSize(height) + 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composed(layers)).png().toBuffer();
}

async function labelled(name, textItem, size, gap = 7) {
  return name ? inline([glyph(name, size, { color: RED.white, opacity: 0.9 }), textItem], gap) : textItem;
}

async function tile(source, size, { radius = 9, tone = true } = {}) {
  if (!source) {
    return null;
  }
  try {
    const box = snap(size);
    const base = tone ? await redTone(source, box, box) : await (await framed(source, deviceSize(box), deviceSize(box))).png().toBuffer();
    if (!base) {
      return null;
    }
    const masked = await sharp(base).ensureAlpha().composite([{ input: svg(box, box, `<rect width="${box}" height="${box}" rx="${radius}" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer();
    const data = await sharp(masked).composite([{ input: svg(box, box, `<rect x="0.5" y="0.5" width="${box - 1}" height="${box - 1}" rx="${radius - 0.5}" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1"/>`) }]).png().toBuffer();
    return { data, width: box, height: box };
  } catch {
    return null;
  }
}

export async function localImage(file) {
  if (!file) {
    return null;
  }
  try {
    return await sharp(file, { limitInputPixels: NOTE_IMAGE_PIXELS }).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}

async function gallery(sources, size, gap = 6) {
  const tiles = (await Promise.all(sources.slice(0, 3).map((source) => tile(source, size, { radius: 7, tone: false })))).filter(Boolean);
  return inline(tiles, gap);
}

async function vertical(item) {
  if (!item) {
    return null;
  }
  const data = await sharp(item.data).rotate(90).png().toBuffer();
  return { data, width: item.height, height: item.width, edge: item.cap ?? 0 };
}

async function inkBounds(item) {
  const { data, info } = await sharp(item.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [left, right, top, bottom] = [info.width, -1, info.height, -1];
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] > 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (right < 0) {
    return item;
  }
  const extent = { left, top, width: right - left + 1, height: bottom - top + 1 };
  return { data: await sharp(data, { raw: info }).extract(extent).png().toBuffer(), width: extent.width / SCALE, height: extent.height / SCALE };
}

async function brandRail(word, size, color) {
  const joiner = String.fromCharCode(0x2060);
  const letters = [...upper(word)];
  const markup = letters
    .map((letter, index) => {
      const amount = BRAND_KERNING[`${letters[index - 1] ?? ""}${letter}`] ?? 0;
      return `${amount ? `<span letter_spacing="${Math.round(amount * device(size) * 1024)}">${joiner}</span>` : ""}${escapeMarkup(letter)}`;
    })
    .join("");
  const ink = await inkBounds(await text(markup, { size: device(size), font: TYPE.brand, color, uniform: true }));
  const data = await sharp(ink.data).rotate(90).png().toBuffer();
  const spread = Math.round(device(BRAND_HALO));
  const { width, height } = await sharp(data).metadata();
  const shape = await sharp({ create: { width, height, channels: 4, background: "#000000" } }).composite([{ input: data, blend: "dest-in" }]).png().toBuffer();
  const halo = await sharp(shape)
    .extend({ top: spread * 2, bottom: spread * 2, left: spread * 2, right: spread * 2, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .blur(spread)
    .linear([1, 1, 1, BRAND_HALO_DENSITY], [0, 0, 0, 0])
    .png()
    .toBuffer();
  return { data, width: ink.height, height: ink.width, halo: { data: halo, offset: (spread * 2) / SCALE } };
}

async function faded(item, [from, to]) {
  if (!item) {
    return null;
  }
  const mask = svg(item.width, item.height, `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${from}"/><stop offset="1" stop-color="#fff" stop-opacity="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#f)"/>`);
  return { ...item, data: await sharp(item.data).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer() };
}

async function grain() {
  if (!grainTile) {
    const random = seeded(2026);
    const pixels = Buffer.alloc(GRAIN_TILE * GRAIN_TILE * 4);
    for (let index = 0; index < GRAIN_TILE * GRAIN_TILE; index += 1) {
      const level = random() < 0.5 ? 0 : 255;
      pixels.fill(level, index * 4, index * 4 + 3);
      pixels[index * 4 + 3] = Math.round(random() * 11);
    }
    grainTile = sharp(pixels, { raw: { width: GRAIN_TILE, height: GRAIN_TILE, channels: 4 } }).png().toBuffer();
  }
  return grainTile;
}

async function fadedThorns(target) {
  const { data, info } = await sharp(ASSETS.thorns).resize({ width: target }).png().toBuffer({ resolveWithObject: true });
  const fade = `<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="${THORNS_FADE.from}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="${THORNS_FADE.floor}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#f)"/></svg>`;
  const faded = await sharp(data).composite([{ input: Buffer.from(fade), blend: "dest-in" }]).png().toBuffer();
  return { data: faded, width: info.width / SCALE, height: info.height / SCALE };
}

function thorns(width) {
  const target = deviceSize(width * THORNS_SHARE);
  if (!thornCutouts.has(target)) {
    thornCutouts.set(target, fadedThorns(target).catch(() => null));
  }
  return thornCutouts.get(target);
}

async function mesh(width, height, preset, seed) {
  const recipe = MESHES[preset] ?? MESHES.night;
  const small = { width: Math.max(12, px(width / 8)), height: Math.max(12, px(height / 8)) };
  const random = seeded(seed);
  const blobs = recipe.blobs.map(([cx, cy, rx, ry, color, opacity, angle = 0]) => {
    const x = (cx + (random() - 0.5) * 0.08) * small.width;
    const y = (cy + (random() - 0.5) * 0.08) * small.height;
    return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(rx * small.width).toFixed(1)}" ry="${(ry * small.height).toFixed(1)}" fill="${color}" fill-opacity="${opacity}" transform="rotate(${angle} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }).join("");
  const blur = Math.min(small.width, small.height) * 0.14;
  const body = `<defs><filter id="b" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${blur.toFixed(2)}"/></filter></defs><rect width="100%" height="100%" fill="${recipe.base}"/><g filter="url(#b)">${blobs}</g>`;
  const tiny = await sharp(svg(small.width, small.height, body)).png().toBuffer();
  return sharp(tiny).resize(deviceSize(width), deviceSize(height), { kernel: "cubic" }).png().toBuffer();
}

export async function fetchImage(url) {
  if (!url) {
    return null;
  }
  return downloadImage(url, { timeoutMs: IMAGE_TIMEOUT_MS, maxBytes: IMAGE_MAX_BYTES }).catch(() => null);
}

async function sharpestImage(url) {
  const images = (await Promise.all(thumbnailCandidates(url).map(fetchImage))).filter(Boolean);
  const measured = await Promise.all(images.map(async (image) => {
    const { width = 0, height = 0 } = await sharp(image).metadata().catch(() => ({}));
    return { image, area: width * height };
  }));
  return measured.filter((entry) => entry.area > 0).sort((a, b) => b.area - a.area)[0]?.image ?? null;
}

async function albumArt(hint, thumbnail) {
  if (!hint || hint.live || (thumbnail && !isVideoThumbnail(thumbnail))) {
    return null;
  }
  const { artist, title } = trackLabels(hint);
  const url = await findAlbumCover({ artist, title, duration: hint.duration }).catch(() => null);
  return url ? fetchImage(url) : null;
}

export async function coverOf(card) {
  const [album, thumbnail] = await Promise.all([albumArt(card.albumHint, card.thumbnail), sharpestImage(card.thumbnail)]);
  if (album) {
    return { image: album, real: true };
  }
  return thumbnail ? { image: await untrimmed(thumbnail), real: true } : { image: null, real: false };
}

function sharpening(enlarge) {
  return enlarge >= 1.3 ? { sigma: Math.min(1.4, 0.5 + 0.25 * enlarge), m1: 0.9, m2: 2.5 } : null;
}

async function framed(input, width, height, focus) {
  if (!focus) {
    return sharp(input).resize(width, height, { fit: "cover", position: sharp.strategy.attention });
  }
  const meta = await sharp(input).metadata();
  const scale = Math.max(width / meta.width, height / meta.height);
  const scaledWidth = Math.max(width, Math.ceil(meta.width * scale));
  const scaledHeight = Math.max(height, Math.ceil(meta.height * scale));
  const left = Math.max(0, Math.min(scaledWidth - width, Math.round(focus.x * scaledWidth - width / 2)));
  const top = Math.max(0, Math.min(scaledHeight - height, Math.round(focus.y * scaledHeight - height / 2)));
  const scaled = await sharp(input).resize(scaledWidth, scaledHeight, { fit: "fill" }).png().toBuffer();
  return sharp(scaled).extract({ left, top, width, height });
}

const TONE_STOPS = Object.freeze([[0, [0, 0, 0]], [0.38, [120, 0, 8]], [0.7, [226, 8, 22]], [0.9, [255, 120, 120]], [1, [255, 236, 236]]]);

function toneOf(level) {
  for (let index = 1; index < TONE_STOPS.length; index += 1) {
    const [stop, color] = TONE_STOPS[index];
    if (level <= stop) {
      const [previousStop, previous] = TONE_STOPS[index - 1];
      const mix = (level - previousStop) / (stop - previousStop);
      return previous.map((value, channel) => value + (color[channel] - value) * mix);
    }
  }
  return TONE_STOPS.at(-1)[1];
}

const TONE_TABLE = Array.from({ length: 256 }, (_, level) => toneOf(level / 255));

async function redTone(input, width, height, focus = null) {
  if (!input) {
    return null;
  }
  try {
    const meta = await sharp(input).metadata();
    const enlarge = Math.max(deviceSize(width) / (meta.width || 1), deviceSize(height) / (meta.height || 1));
    const toned = (await framed(input, deviceSize(width), deviceSize(height), focus)).grayscale().normalise({ lower: 1, upper: 99 });
    const crisp = sharpening(enlarge);
    const { data, info } = await (crisp ? toned.sharpen(crisp) : toned).raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.alloc(info.width * info.height * 3);
    for (let index = 0; index < info.width * info.height; index += 1) {
      const color = TONE_TABLE[data[index * info.channels]];
      out[index * 3] = color[0];
      out[index * 3 + 1] = color[1];
      out[index * 3 + 2] = color[2];
    }
    return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
  } catch {
    return null;
  }
}

async function untrimmed(raw) {
  try {
    const trimmed = await sharp(raw).trim({ threshold: 24 }).png().toBuffer({ resolveWithObject: true });
    return trimmed.info.width >= 64 && trimmed.info.height >= 64 ? trimmed.data : raw;
  } catch {
    return raw;
  }
}

async function circle(source, size, { ring = true, tone = false } = {}) {
  const inner = deviceSize(size) / SCALE;
  let face = null;
  if (source) {
    try {
      const base = tone ? await redTone(source, inner, inner) : await sharp(source).resize(device(inner), device(inner), { fit: "cover" }).png().toBuffer();
      face = await sharp(base).ensureAlpha().composite([{ input: svg(inner, inner, `<circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer();
    } catch {
      face = null;
    }
  }
  const outline = ring ? `<circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2 - 1}" fill="none" stroke="#ffffff" stroke-width="2"/>` : "";
  const backdrop = await sharp(svg(inner, inner, `<circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#000000"/>`)).png().toBuffer();
  const layers = face ? [{ input: face, left: 0, top: 0 }] : [];
  const data = await sharp(backdrop).composite([...layers, { input: svg(inner, inner, outline) }]).png().toBuffer();
  return { data, width: inner, height: inner };
}

async function emblem(context, size) {
  const box = deviceSize(size);
  const mark = existsSync(ASSETS.emblem) ? await sharp(ASSETS.emblem).resize(box, box, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer().catch(() => null) : null;
  if (!mark) {
    return circle(context.profile?.()?.avatar ?? null, size);
  }
  return { data: mark, width: box / SCALE, height: box / SCALE };
}

async function panel(width, height, { fill = "night", seed = 1, image = null, shade = null, layers = [] }) {
  const w = px(width);
  const h = px(height);
  const base = image ?? await mesh(w, h, fill, seed);
  const veil = shade ? [{ input: svg(w, h, shade) }] : [];
  const painted = await sharp(base).ensureAlpha().composite([...veil, ...composed(layers)]).png().toBuffer();
  const clipped = await sharp(painted).composite([{ input: svg(w, h, `<rect width="${w}" height="${h}" rx="${RADIUS}" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer();
  const data = await sharp(clipped).composite([{ input: svg(w, h, `<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="${RADIUS - 0.75}" fill="none" stroke="${RED.border}" stroke-width="1.5"/>`) }]).png().toBuffer();
  return { data, width: w, height: h };
}

async function board(placed) {
  const canvas = { create: { width: device(WIDTH), height: device(HEIGHT), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
  const inked = await sharp(canvas).composite(placed.map(([item, left, top]) => ({ input: item.data, left: device(left), top: device(top) }))).png().toBuffer();
  return encodeCard(await sharp(inked).composite([{ input: await grain(), tile: true, left: 0, top: 0, blend: "atop" }]).raw().toBuffer({ resolveWithObject: true }));
}

async function encodeCard({ data, info }) {
  const pixels = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  const lossless = await pixels().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  if (lossless.length <= CARD_MAX_BYTES) {
    return lossless;
  }
  for (const quality of WEBP_QUALITIES) {
    const encoded = await pixels().webp({ quality, smartSubsample: true, alphaQuality: 100 }).toBuffer();
    if (encoded.length <= CARD_MAX_BYTES) {
      return encoded;
    }
  }
  return pixels().resize({ width: Math.round(info.width / SCALE) }).webp({ quality: WEBP_QUALITIES.at(-1), smartSubsample: true, alphaQuality: 100 }).toBuffer();
}

async function navRow(labels, width, size = 13) {
  const rendered = await Promise.all(labels.filter(Boolean).slice(0, 4).map((value) => write(upper(cut(value, 22)), TYPE.medium, size, { spacing: 0.6 })));
  const items = [];
  let used = 0;
  for (const item of rendered) {
    if (items.length >= 2 && used + item.width + 28 * items.length > width) {
      break;
    }
    items.push(item);
    used += item.width;
  }
  const layers = [];
  const spacing = items.length > 1 ? (width - used) / (items.length - 1) : 0;
  let left = 0;
  for (const item of items) {
    put(layers, item, left, 0);
    left += item.width + spacing;
  }
  return { layers, height: Math.max(0, ...items.map((item) => item.height)), cap: items[0]?.cap ?? 0, last: items[0]?.last ?? 0 };
}

async function statRow(stats, width, k, { valueSize = 26, labelFirst = true } = {}) {
  const items = await Promise.all(stats.map(async ([name, value, icon]) => Promise.all([
    write(upper(name), TYPE.regular, 11 * k, { color: RED.soft, spacing: 0.4 }).then((text) => labelled(icon ?? glyphForWord(name), text, 13 * k, 6)),
    write(cut(value, 16), TYPE.medium, valueSize * k),
  ])));
  const column = width / Math.max(1, items.length);
  const layers = [];
  const gap = px(5 * k);
  const height = Math.max(0, ...items.map(([name, value]) => name.height + gap + value.height));
  items.forEach(([name, value], index) => {
    const left = index * column;
    if (labelFirst) {
      put(layers, name, left, 0);
      put(layers, value, left, name.height + gap);
    } else {
      put(layers, value, left, 0);
      put(layers, name, left, value.height + gap - 2);
    }
  });
  const [name, value] = items[0] ?? [];
  if (!name) {
    return { layers, height, cap: 0, last: height };
  }
  return labelFirst
    ? { layers, height, cap: name.cap ?? 0, last: name.height + gap + value.last }
    : { layers, height, cap: value.cap, last: value.height + gap - 2 + (name.last ?? name.height) };
}

async function stacked(lines, width, size, { bar = false } = {}) {
  const offset = bar ? px(size * 0.55) : 0;
  const content = lines.map(upper).join("\n");
  let block = await write(content, TYPE.display, size, { leading: 0.9 });
  if (block.width > width - offset) {
    block = await write(content, TYPE.display, Math.max(12, (size * (width - offset)) / block.width), { leading: 0.9 });
  }
  const layers = [];
  if (bar) {
    put(layers, { data: svg(px(size * 0.22), block.height - 6, `<rect width="100%" height="100%" fill="#ffffff"/>`) }, 0, 3);
  }
  put(layers, block, offset, 0);
  return { layers, height: block.height, width: block.width + offset };
}

async function titleCard(width, height, { fill, seed, title, context, size = 52, caption = null, captionIcon = null, figure = null, stats = null, image = null, k = 1, player = null, icon: mark = null }) {
  const inner = width - PAD * 2;
  const icon = menuIcon(26);
  const crest = mark ? badge(mark, 46 * Math.min(1, k + 0.15), { solid: true, ratio: 0.48 }) : null;
  const titleLeft = crest ? crest.width + 16 : 0;
  const controls = player ? transport(42 * Math.min(1, k + 0.1), player.playing !== false) : null;
  const [heading, big, row] = await Promise.all([
    rich(upper(title), context, TYPE.display, size * k, { width: inner - titleLeft - icon.width - 24, leading: 0.94, balance: true }),
    figure ? write(figure, TYPE.display, 40 * k) : null,
    stats ? statRow(stats, inner, k) : null,
  ]);
  const reserved = (big ? big.width + 24 : 0) + (controls ? controls.width + 28 : 0);
  const small = caption ? await rich(caption, context, TYPE.regular, 15 * k, { color: RED.soft, width: Math.max(120, controls ? inner - reserved : inner * 0.62) }).then((text) => labelled(captionIcon, text, 16 * k, 8)) : null;
  const layers = [];
  const capCenter = (heading.cap + heading.base) / 2;
  const titleTop = crest ? PAD - 2 + crest.height / 2 - capCenter : PAD - heading.cap;
  if (crest) {
    put(layers, crest, PAD, PAD - 2);
  }
  put(layers, heading, PAD + titleLeft, titleTop);
  put(layers, icon, width - PAD - icon.width, titleTop + capCenter - icon.height / 2);
  let baseline = height - PAD;
  if (row) {
    const rowTop = baseline - row.last;
    place(layers, row, PAD, rowTop);
    baseline = rowTop + row.cap - 18;
  }
  const tops = [];
  if (big) {
    put(layers, big, width - PAD - big.width, baseline - big.last);
    tops.push(baseline - big.last + big.cap);
  }
  if (small) {
    put(layers, small, PAD, baseline - small.last);
    tops.push(baseline - small.last + small.cap);
  }
  if (controls) {
    const anchor = big ?? small;
    const middle = anchor ? baseline - (anchor.base - anchor.cap) / 2 : baseline - controls.height / 2;
    put(layers, controls, width - PAD - (big ? big.width + 28 : 0) - controls.width, middle - controls.height / 2);
    tops.push(middle - controls.height / 2);
  }
  let ceiling = tops.length ? Math.min(...tops) : baseline;
  if (player) {
    const wave = waveform(inner, 46 * k, player.seed, player.ratio ?? 0);
    ceiling -= wave.height + 20;
    put(layers, wave, PAD, ceiling);
  }
  const fits = Math.max(titleTop + heading.last + 22, PAD - 2 + (crest?.height ?? 0) + 18) <= ceiling;
  const shade = image ? `<defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="0"><stop offset="0.25" stop-color="#000" stop-opacity="0.92"/><stop offset="0.75" stop-color="#000" stop-opacity="0.2"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>` : null;
  return { card: await panel(width, height, { fill, seed, image, shade, layers }), fits };
}

async function noteCard(width, height, { fill, seed, heading, headingIcon = null, body = null, rows = [], shout, context, k = 1, pulse = null }) {
  const inner = width - PAD * 2;
  const barsWidth = pulse === null ? 0 : snap(34 * k);
  const [top, paragraph, big, lines] = await Promise.all([
    heading ? write(heading, TYPE.regular, 16 * k, { width: inner - (headingIcon ? 26 : 0) }).then((text) => labelled(headingIcon, text, 19 * k, 9)) : null,
    body ? rich(body, context, TYPE.regular, 13 * k, { color: RED.soft, width: inner * 0.92, leading: 1.15, balance: true }) : null,
    shout ? write(upper(shout), TYPE.display, 34 * k, { width: inner - (barsWidth ? barsWidth + 14 : 0), leading: 0.95 }) : null,
    Promise.all(rows.map((row) => iconRow(row, context, inner, k))),
  ]);
  const layers = [];
  let y = PAD;
  if (top) {
    put(layers, top, PAD, PAD - top.cap);
    y = PAD - top.cap + top.height + 16;
  }
  const baseline = height - PAD;
  const floor = big ? baseline - big.last + big.cap : baseline;
  const rowGap = 9 * k;
  const listHeight = lines.reduce((sum, line) => sum + line.height, 0) + rowGap * Math.max(0, lines.length - 1);
  let listTop = Math.max(y, floor - 20 - listHeight);
  for (const line of lines) {
    place(layers, line, PAD, listTop);
    listTop += line.height + rowGap;
  }
  if (paragraph) {
    put(layers, paragraph, PAD, Math.max(y, floor - 22 - paragraph.last));
  }
  if (big) {
    put(layers, big, PAD, baseline - big.last);
    if (barsWidth) {
      const bars = equalizer(barsWidth, big.base - big.cap, pulse);
      put(layers, bars, width - PAD - bars.width, baseline - bars.height);
    }
  }
  return panel(width, height, { fill, seed, layers });
}

async function iconRow({ icon = null, avatar = null, cover = null, markup, over = null }, context, width, k) {
  const size = 32 * k;
  const visual = cover ? await tile(cover, size, { radius: 8 }) : avatar ? await circle(avatar, size, { ring: false }) : icon ? badge(icon, size) : null;
  const textWidth = width - (visual ? size + 12 : 0);
  const [main, below] = await Promise.all([
    rich(markup, context, TYPE.medium, 14.5 * k, { width: textWidth, leading: 1.02, balance: true }),
    over ? write(upper(over), TYPE.regular, 10.5 * k, { color: RED.dim, spacing: 0.5 }) : null,
  ]);
  const textHeight = main.height + (below ? below.height + 1 : 0);
  const height = Math.max(visual?.height ?? 0, textHeight);
  const layers = [];
  const textLeft = visual ? visual.width + 12 : 0;
  if (visual) {
    put(layers, visual, 0, (height - visual.height) / 2);
  }
  const textTop = (height - textHeight) / 2;
  if (below) {
    put(layers, below, textLeft, textTop);
    put(layers, main, textLeft, textTop + below.height + 1);
  } else {
    put(layers, main, textLeft, textTop);
  }
  return { layers, height };
}

async function packedList(list, font, size, width) {
  const items = String(list).split(" · ").map((item) => item.trim()).filter(Boolean);
  const rows = [];
  let row = "";
  for (const item of items) {
    const candidate = row ? `${row} · ${item}` : item;
    if (row && (await write(candidate, font, size)).width > width) {
      rows.push(row);
      row = item;
    } else {
      row = candidate;
    }
  }
  if (row) {
    rows.push(row);
  }
  return rows.join(String.fromCharCode(10));
}

async function imageCard(width, height, { source, focus = null, seed, context, crest = null, lines = [], side = null, paragraph = null, list = null, nav = [], fallback = "rise", decor = false }) {
  const inner = width - PAD * 2;
  const image = await redTone(source, width, height, focus);
  const rail = side ? await brandRail(cut(side, 24), BRAND_SIZE, RED.hot) : null;
  const [mark, words, body, footer, branches] = await Promise.all([
    crest ?? emblem(context, 52),
    lines.length ? stacked(lines, inner - (rail ? rail.width + 18 : 0), 26) : null,
    list
      ? packedList(list, TYPE.regular, 14, inner * 0.82).then((text) => rich(text, context, TYPE.regular, 14, { width: inner, leading: 1.15 }))
      : paragraph ? rich(paragraph, context, TYPE.regular, 14, { width: inner * 0.82, leading: 1.15, balance: true }) : null,
    nav.length ? navRow(nav, inner) : null,
    decor ? thorns(width) : null,
  ]);
  const layers = [];
  put(layers, branches, 0, height - branches?.height);
  put(layers, mark, PAD, PAD);
  if (words) {
    place(layers, words, PAD, PAD + mark.height + 18);
  }
  if (rail) {
    put(layers, rail.halo, width - PAD - rail.width - rail.halo.offset, PAD - rail.halo.offset);
    put(layers, rail, width - PAD - rail.width, PAD);
  }
  let baseline = height - PAD;
  if (footer) {
    const footerTop = baseline - footer.last;
    place(layers, footer, PAD, footerTop);
    baseline = footerTop + footer.cap - 22;
  }
  if (body) {
    put(layers, body, PAD, baseline - body.last);
  }
  const shade = `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.3" stop-color="#000" stop-opacity="0"/><stop offset="0.6" stop-color="#000" stop-opacity="0.1"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>`;
  return panel(width, height, { fill: fallback, seed, image, shade, layers });
}

function headerCells(columns, k) {
  return Promise.all(columns.map(async (column) => {
    if (!column.label) {
      return column.icon ? glyph(column.icon, 17 * k) : null;
    }
    const caption = await write(upper(column.label), TYPE.medium, 15.5 * k, { spacing: 0.3 });
    return labelled(column.icon ?? null, caption, 17 * k, 8);
  }));
}

async function mediaCell(value, context, width, k, column) {
  const size = (column.visual ?? 34) * k;
  const visual = value.cover ? await tile(value.cover, size, { radius: 8 }) : value.avatar ? await circle(value.avatar, size, { ring: false }) : value.icon ? badge(value.icon, size) : null;
  const gap = 12 * Math.min(1, k);
  const textWidth = width - (visual ? visual.width + gap : 0);
  const words = value.sub
    ? await stackCell([value.text, value.sub], context, textWidth, k)
    : await rich(value.text, context, column.strong ? TYPE.medium : TYPE.regular, (column.size ?? 15) * k, { width: textWidth, leading: 1.02, balance: true });
  return visual ? inline([visual, words], gap) : words;
}

async function tableRows(columns, rows, context, width, k) {
  const widths = columnWidths(columns, width);
  return Promise.all(rows.map(async (row) => {
    if (row.group) {
      const group = await write(upper(row.group), TYPE.semibold, 12.5 * k, { color: RED.soft, spacing: 1.2 });
      return { group, height: group.height };
    }
    const cells = await Promise.all(columns.map((column, index) => {
      const value = row[column.key];
      if (value === undefined || value === null || value === "") {
        return null;
      }
      const cellWidth = widths[index] - 12;
      if (column.kind === "rank") {
        return String(value).startsWith("#") ? write(value, TYPE.display, 19 * k) : write(value, TYPE.semibold, 11.5 * Math.min(k, 1.15), { spacing: 1 });
      }
      if (column.kind === "stack") {
        return stackCell(value, context, cellWidth, k);
      }
      if (column.kind === "media") {
        return mediaCell(value, context, cellWidth, k, column);
      }
      if (column.kind === "gallery") {
        return value.length ? gallery(value, (column.visual ?? 40) * k) : null;
      }
      return rich(value, context, column.strong ? TYPE.medium : TYPE.regular, (column.size ?? 15) * k, { color: column.dim ? RED.soft : RED.white, width: cellWidth, leading: 1.02, balance: true });
    }));
    const height = Math.max(...cells.map((cell) => cell?.height ?? 0));
    return { cells, height };
  }));
}

async function stackCell([main, sub], context, width, k) {
  const [top, bottom] = await Promise.all([
    rich(main, context, TYPE.medium, 15.5 * k, { width, leading: 1.02, balance: true }),
    sub ? rich(sub, context, TYPE.regular, 12.5 * k, { color: RED.dim, width, leading: 1.05, balance: true }) : null,
  ]);
  const layers = [];
  put(layers, top, 0, 0);
  if (bottom) {
    put(layers, bottom, 0, top.height + 2);
  }
  const height = top.height + (bottom ? bottom.height + 2 : 0);
  const data = await sharp({ create: { width: deviceSize(Math.max(top.width, bottom?.width ?? 0)), height: deviceSize(height), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composed(layers)).png().toBuffer();
  return { data, width: Math.max(top.width, bottom?.width ?? 0), height };
}

function columnWidths(columns, width) {
  const fixed = columns.reduce((sum, column) => sum + (column.width ?? 0), 0);
  const flexible = columns.filter((column) => !column.width);
  const share = flexible.reduce((sum, column) => sum + (column.flex ?? 1), 0);
  return columns.map((column) => column.width ?? ((width - fixed) * (column.flex ?? 1)) / Math.max(1, share));
}

async function tableCard(width, height, { fill, seed, columns, rows, context, footnote = null, scales = TABLE_SCALES, spread = true }) {
  const inner = width - PAD * 2;
  const widths = columnWidths(columns, inner);
  for (const k of scales) {
    const [header, laid, foot] = await Promise.all([
      headerCells(columns, k),
      tableRows(columns, rows, context, inner, k),
      footnote ? rich(footnote, context, TYPE.regular, 12.5 * Math.min(k, 1), { color: RED.soft, width: inner }) : null,
    ]);
    const basePad = px(12 * k);
    const headerHeight = Math.max(...header.map((cell) => cell?.height ?? 0));
    const footHeight = foot ? foot.height + 14 : 0;
    const available = height - PAD * 2 - headerHeight - 12 - footHeight;
    let used = 0;
    let shown = 0;
    for (const row of laid) {
      const need = row.height + basePad * 2 + 1;
      if (used + need > available) {
        break;
      }
      used += need;
      shown += 1;
    }
    if (shown < laid.length && k !== scales.at(-1)) {
      continue;
    }
    if (shown < laid.length) {
      while (shown > 1 && used + 26 > available) {
        shown -= 1;
        used -= laid[shown].height + basePad * 2 + 1;
      }
    }
    const spare = available - used - (shown < laid.length ? 26 : 0);
    const rowPad = spread && shown > 0 ? basePad + Math.min(px(18 * k), Math.max(0, Math.floor(spare / (shown * 2)))) : basePad;
    const layers = [];
    const lead = header.find((cell) => cell?.base !== undefined);
    const headerBase = lead ? PAD - lead.cap + lead.base : PAD + headerHeight;
    const headerMiddle = lead ? headerBase - (lead.base - lead.cap) / 2 : PAD + headerHeight / 2;
    let x = PAD;
    header.forEach((cell, index) => {
      if (cell) {
        const top = cell.base !== undefined ? headerBase - cell.base : headerMiddle - cell.height / 2;
        put(layers, cell, columns[index].align === "right" ? x + widths[index] - cell.width : x, top);
      }
      x += widths[index];
    });
    let y = headerBase + (lead ? lead.height - lead.base : 0) + 10;
    put(layers, hairline(inner, 0.9), PAD, y);
    y += 1;
    for (const row of laid.slice(0, shown)) {
      if (row.group) {
        put(layers, row.group, PAD, y + rowPad);
        y += row.height + rowPad * 2;
        put(layers, hairline(inner, 0.35), PAD, y);
        y += 1;
        continue;
      }
      let cellX = PAD;
      row.cells.forEach((cell, index) => {
        if (cell) {
          const left = columns[index].align === "right" ? cellX + widths[index] - cell.width : cellX;
          put(layers, cell, left, y + rowPad + (row.height - cell.height) / 2);
        }
        cellX += widths[index];
      });
      y += row.height + rowPad * 2;
      put(layers, hairline(inner, 0.75), PAD, y);
      y += 1;
    }
    const hidden = laid.length - shown;
    const note = hidden > 0 ? await write(`+${hidden} de plus`, TYPE.regular, 13 * k, { color: RED.soft }) : null;
    if (note) {
      put(layers, note, PAD, y + 10);
    }
    if (foot) {
      put(layers, foot, PAD, height - PAD + 4 - foot.height);
    }
    return { ...(await panel(width, height, { fill, seed, layers })), scale: k };
  }
  return null;
}

function commandsOf(prefix, command) {
  return prefix && command.startsWith(prefix) ? command.slice(prefix.length) : command;
}

async function helpPage(card, context) {
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const leftWidth = 300;
  const rightLeft = OUTER + leftWidth + GAP;
  const rightWidth = WIDTH - OUTER - rightLeft;
  const headerHeight = 156;
  const tableTop = OUTER + headerHeight + GAP;
  const tableHeight = HEIGHT - OUTER - tableTop;
  const count = Math.max(1, sections.length);
  const weights = sections.map((section) => Math.sqrt(section.rows.reduce((sum, row) => sum + String(row.command).length + String(row.description ?? "").length, 0)));
  const weightTotal = weights.reduce((sum, value) => sum + value, 0) || 1;
  const tableWidths = weights.map((value) => ((rightWidth - GAP * (count - 1)) * value) / weightTotal);
  const prefix = (context.prefix ?? "").trim();
  const fills = ["flame", "rise", "dusk"];
  const tableOf = (section, index, scales) => tableCard(tableWidths[index], tableHeight, {
    fill: fills[index % fills.length],
    seed: 20 + index,
    context,
    scales,
    spread: false,
    columns: [{ key: "entry", label: section.heading ?? "Commandes", icon: glyphForWord(section.heading, "terminal"), kind: "media", visual: 30 }],
    rows: section.rows.map((row) => {
      const command = commandsOf(context.prefix ?? "", row.command);
      return { entry: { text: commandMarkupPlain(command), sub: row.description ?? null, icon: glyphForCommand(command) } };
    }),
  });
  const [image, header, ...drafts] = await Promise.all([
    imageCard(leftWidth, INNER_HEIGHT, {
      source: context.profile?.()?.banner ?? null,
      focus: BANNER_FOCUS,
      seed: 3,
      context,
      lines: String(card.subtitle ?? "").split(/\s+/).filter(Boolean),
      side: "Yabujin",
      list: card.sources ?? null,
      paragraph: card.sources ? null : card.footer ?? null,
      nav: card.reach ?? ["Serveurs", "Groupes", "MP"],
    }),
    titleCard(rightWidth, headerHeight, {
      fill: "ember",
      seed: 11,
      title: label(card.kicker) || "Commandes",
      context,
      size: 50,
      stats: [...sections.map((section) => [section.heading ?? "Commandes", String(section.rows.length).padStart(2, "0")]), ["Préfixe", prefix || "aucun"], ["Total", String(total)]].slice(0, 5),
    }),
    ...sections.map((section, index) => tableOf(section, index, [1.08, ...SCALES])),
  ]);
  const shared = Math.min(...drafts.map((draft) => draft.scale));
  const tables = await Promise.all(drafts.map((draft, index) => (draft.scale === shared ? draft : tableOf(sections[index], index, [shared]))));
  const placed = [[image, OUTER, OUTER], [header.card, rightLeft, OUTER]];
  let left = rightLeft;
  tables.forEach((table, index) => {
    placed.push([table, left, tableTop]);
    left += tableWidths[index] + GAP;
  });
  return board(placed);
}

function commandMarkupPlain(command) {
  const [name, ...rest] = String(command).split(" ");
  return rest.length ? `**${name}** ${rest.join(" ")}` : `**${name}**`;
}

export function artistOf(hint) {
  if (!hint) {
    return "";
  }
  const name = hint.artist || trackLabels(hint).artist;
  return String(name ?? "").replace(/\s*-\s*topic$/i, "").replace(/(?<=\S)vevo$/i, "").trim();
}

function fieldOf(card, name) {
  return (card.fields ?? []).find(([label]) => label === name)?.[1] ?? null;
}

async function listenPage(card, context) {
  const cover = await coverOf(card);
  const source = cover.image ?? context.profile?.()?.banner ?? null;
  const leftWidth = 430;
  const rightLeft = OUTER + leftWidth + GAP;
  const rightWidth = WIDTH - OUTER - rightLeft;
  const topHeight = 430;
  const bottomTop = OUTER + topHeight + GAP;
  const bottomHeight = HEIGHT - OUTER - bottomTop;
  const noteWidth = 300;
  const statsWidth = rightWidth - noteWidth - GAP;
  const duration = fieldOf(card, "Durée");
  const by = fieldOf(card, "Par");
  const pending = fieldOf(card, "File");
  const live = card.activity?.toLowerCase().includes("go live");
  const hint = context.prefix ?? "";
  const artist = artistOf(card.albumHint);
  const mode = String(card.subtitle ?? "").split(" · ")[0].trim();
  const avatar = card.footerUser ? await fetchImage(context.avatarOf?.(card.footerUser)) : null;
  let title = null;
  for (const k of SCALES) {
    title = await titleCard(rightWidth, topHeight, { fill: "flame", seed: seedOf(card.title), title: cut(card.title, 110), context, size: titleSizeOf(card.title), caption: artist ? escapeName(cut(artist, 48)) : card.subtitle ?? null, captionIcon: live ? "video" : "music", figure: duration, player: { seed: seedOf(card.title), ratio: 0 }, k });
    if (title.fits) {
      break;
    }
  }
  const commands = [["next", "skip", "Passer le titre"], ["playlist", "queue", "Voir la file"], ["volume", "vol", "Régler le son"]];
  const [image, note, stats] = await Promise.all([
    imageCard(leftWidth, INNER_HEIGHT, {
      source,
      focus: cover.real ? null : BANNER_FOCUS,
      seed: 5,
      context,
      lines: [label(card.kicker) || "Lecture"],
      side: "Yabujin",
      nav: [mode, live ? "Go Live" : "Vocal"].filter(Boolean),
      decor: true,
    }),
    noteCard(noteWidth, bottomHeight, {
      fill: "rise",
      seed: 8,
      context,
      heading: "Raccourcis",
      headingIcon: "terminal",
      rows: commands.map(([icon, command, meaning]) => ({ icon, over: meaning, markup: `**${hint}${command}**` })),
      shout: live ? "En direct" : "En écoute",
      pulse: seedOf(card.title),
      k: 0.92,
    }),
    statsCard(statsWidth, bottomHeight, { fill: "night", seed: 9, context, rows: [["Source", fieldOf(card, "Source")?.split(" · ")[1] ?? fieldOf(card, "Source")], ["Volume", fieldOf(card, "Volume")], ["File", pending], ["Par", by]].filter(([, value]) => value), avatar }),
  ]);
  return board([[image, OUTER, OUTER], [title.card, rightLeft, OUTER], [note, rightLeft, bottomTop], [stats, rightLeft + noteWidth + GAP, bottomTop]]);
}

function percentOf(value) {
  const match = /^\s*(\d{1,3})\s*%\s*$/.exec(String(value ?? ""));
  return match ? Number(match[1]) : null;
}

function titleSizeOf(title) {
  const length = [...String(title ?? "")].length;
  return length <= 18 ? 64 : length <= 36 ? 54 : length <= 64 ? 46 : 40;
}

async function statsCard(width, height, { fill, seed, context, rows, avatar = null }) {
  const inner = width - PAD * 2;
  const columns = 2;
  const cellWidth = inner / columns;
  const face = avatar ? await circle(avatar, 30, { ring: false }) : null;
  const cells = await Promise.all(rows.slice(0, 4).map(async ([name, value]) => {
    const [title, figure] = await Promise.all([
      write(upper(name), TYPE.regular, 11.5, { color: RED.soft, spacing: 0.5 }).then((text) => labelled(glyphForWord(name), text, 14, 7)),
      rich(cut(value, 22), context, TYPE.medium, 25, { width: cellWidth - 12 - (name === "Par" && face ? 40 : 0) }),
    ]);
    const level = percentOf(value);
    const gauge = level === null ? null : meter(cellWidth - 30, level / 100);
    const portrait = name === "Par" ? face : null;
    const body = Math.max(figure.height, portrait?.height ?? 0);
    return { title, figure, gauge, portrait, body: Math.max(figure.height, portrait?.height ?? 0) };
  }));
  const lines = [];
  for (let index = 0; index < cells.length; index += columns) {
    lines.push(cells.slice(index, index + columns));
  }
  const layers = [];
  const floor = height - PAD;
  const shapes = lines.map((line) => {
    const head = Math.max(...line.map((cell) => cell.title.height));
    const body = Math.max(...line.map((cell) => cell.body));
    const tail = Math.max(...line.map((cell) => (cell.gauge ? 8 + cell.gauge.height : 0)));
    const settle = tail > 0 ? body + tail : Math.max(...line.map((cell) => (body - cell.figure.height) / 2 + cell.figure.last));
    return { head, body, height: head + 6 + body + tail, reach: head + 6 + settle, cap: line[0].title.cap ?? 0 };
  });
  const ceiling = PAD - (shapes[0]?.cap ?? 0);
  const tops = shapes.map((shape, row) => (row === 0 ? ceiling : floor - shape.reach));
  lines.forEach((line, row) => {
    const { head, body } = shapes[row];
    line.forEach((cell, column) => {
      const left = PAD + column * cellWidth;
      const top = tops[row];
      const valueTop = top + head + 6;
      put(layers, cell.title, left, top + head - cell.title.height);
      if (cell.portrait) {
        put(layers, cell.portrait, left, valueTop + (body - cell.portrait.height) / 2);
      }
      put(layers, cell.figure, left + (cell.portrait ? 40 : 0), valueTop + (body - cell.figure.height) / 2);
      if (cell.gauge) {
        put(layers, cell.gauge, left, valueTop + body + 8);
      }
    });
  });
  if (lines.length > 1) {
    const firstBottom = ceiling + shapes[0].height;
    const middle = px((firstBottom + tops[1]) / 2);
    lines[0].forEach((_, column) => put(layers, hairline(cellWidth - 18, 0.4), PAD + column * cellWidth, middle));
  }
  return panel(width, height, { fill, seed, layers });
}

async function queuePage(card, context) {
  const section = (card.sections ?? []).find((item) => item.rows?.length) ?? { rows: [] };
  const source = (await coverOf(card)).image;
  const topHeight = 440;
  const bottomTop = OUTER + topHeight + GAP;
  const bottomHeight = HEIGHT - OUTER - bottomTop;
  const noteWidth = 360;
  const titleWidth = INNER_WIDTH - noteWidth - GAP;
  const progress = card.progress ?? null;
  const tone = source ? await redTone(source, titleWidth, bottomHeight) : null;
  const [covers, faces, requester] = await Promise.all([
    Promise.all(section.rows.map(async (row) => {
      const image = await fetchImage(row.thumbnail);
      return image ? untrimmed(image) : null;
    })),
    Promise.all(section.rows.map((row) => (row.user ? fetchImage(context.avatarOf?.(row.user)) : null))),
    card.footerUser ? fetchImage(context.avatarOf?.(card.footerUser)) : null,
  ]);
  let current = null;
  for (const k of SCALES) {
    current = await titleCard(titleWidth, bottomHeight, { fill: "blaze", seed: seedOf(card.title), title: cut(card.title, 90), context, size: 40, caption: card.footer ?? null, captionIcon: "hourglass", figure: progress ? `${progress.left} / ${progress.right}` : null, image: tone, player: progress ? { seed: seedOf(card.title), ratio: progress.ratio } : null, k });
    if (current.fits) {
      break;
    }
  }
  const by = fieldOf(card, "Par");
  const volume = fieldOf(card, "Volume");
  const origin = fieldOf(card, "Source");
  const [table, note] = await Promise.all([
    tableCard(INNER_WIDTH, topHeight, {
      fill: "flame",
      seed: 31,
      context,
      columns: [
        { key: "rank", label: "#", width: 80, kind: "rank" },
        { key: "title", label: "Titre", icon: "music", flex: 2.2, strong: true, size: 17, kind: "media", visual: 36 },
        { key: "by", label: "Demandé par", icon: "user", flex: 1, size: 15, kind: "media", visual: 26 },
        { key: "time", label: "Durée", icon: "clock", width: 130, align: "right", size: 16 },
      ],
      rows: section.rows.map((row, index) => {
        const name = plainOf(row.by ?? "").replace(/^demandé par\s*/i, "");
        return {
          rank: row.badge ? `#${Number(row.badge) || row.badge}` : null,
          title: { text: row.text, cover: covers[index], icon: row.badge ? null : "plus" },
          by: name ? { text: name, avatar: faces[index], icon: faces[index] ? null : "user" } : null,
          time: row.aside ?? null,
        };
      }),
      scales: [1.15, 1.05, 1, 0.92, 0.85, 0.78],
    }),
    noteCard(noteWidth, bottomHeight, {
      fill: "rise",
      seed: 33,
      context,
      heading: card.activity?.toLowerCase().includes("go live") ? "En Go Live" : "Dans le vocal",
      headingIcon: card.activity?.toLowerCase().includes("go live") ? "video" : "headphones",
      rows: [
        origin ? { icon: "disc", over: "Source", markup: origin } : null,
        by ? { avatar: requester, icon: "user", over: "Demandé par", markup: `**${by}**` } : null,
        volume ? { icon: "volume", over: "Volume", markup: volume } : null,
      ].filter(Boolean),
      body: origin || by || volume ? null : card.subtitle ?? null,
      shout: "En écoute",
      pulse: seedOf(card.title),
      k: 0.9,
    }),
  ]);
  return board([[table, OUTER, OUTER], [note, OUTER, bottomTop], [current.card, OUTER + noteWidth + GAP, bottomTop]]);
}

async function toastPage(card, context) {
  const word = TOAST_LABELS.get(card.icon) ?? "Info";
  const error = card.tone === "error";
  const mark = badge(glyphForToast(TOAST_KEYS.get(card.icon)), 44, { solid: true, ratio: 0.5 });
  const raw = card.thumbnail ? await fetchImage(card.thumbnail) : null;
  const coverSize = 104;
  const cover = raw ? await tile(await untrimmed(raw), coverSize, { radius: 16 }) : null;
  const shift = cover ? cover.width + 22 : 0;
  const command = card.command ? `${context.prefix ?? ""}${String(card.command).replace(/<@!?(\d+)>/g, (_, id) => `@${context.nameOf?.(id) ?? "user"}`)}`.trim() : "";
  const [heading, body, prompt] = await Promise.all([
    write(upper(word), TYPE.display, 34),
    rich(card.markdown ?? "", context, TYPE.regular, 21, { color: RED.white, width: TOAST_MAX - PAD * 2 - 20 - shift, balance: true }),
    command ? write(cut(command, 40), TYPE.regular, 13, { color: RED.soft }).then((text) => labelled("terminal", text, 14, 7)) : null,
  ]);
  const headWidth = mark.width + 14 + heading.width;
  const width = Math.max(TOAST_MIN, Math.min(TOAST_MAX, PAD * 2 + shift + Math.max(headWidth + (prompt ? prompt.width + 40 : 0), body.width + 20)));
  const markTop = PAD - 6;
  const height = Math.max(120, markTop + mark.height + 24 + body.last - body.cap + PAD, cover ? coverSize + PAD * 2 - 6 : 0);
  const layers = [];
  if (cover) {
    put(layers, cover, PAD - 4, (height - cover.height) / 2);
  }
  const markCenter = markTop + mark.height / 2;
  put(layers, mark, PAD + shift, markTop);
  put(layers, heading, PAD + shift + mark.width + 14, markCenter - (heading.cap + heading.base) / 2);
  if (prompt) {
    put(layers, prompt, width - PAD - prompt.width, markCenter - (prompt.cap + prompt.base) / 2);
  }
  put(layers, body, PAD + shift, height - PAD - body.last);
  const painted = await panel(width, height, { fill: error ? "flame" : "ember", seed: seedOf(card.markdown), layers });
  return encodeCard(await sharp(painted.data).composite([{ input: await grain(), tile: true, left: 0, top: 0, blend: "atop" }]).raw().toBuffer({ resolveWithObject: true }));
}

async function profileCard(person, context, width, height) {
  const avatar = await fetchImage(person.avatar);
  const icon = menuIcon(26);
  const size = height - PAD * 2 - 8;
  const textLeft = PAD + size + 28;
  const textWidth = width - textLeft - PAD;
  const pick = (name) => person.tiles?.find((tile) => tile.label === name)?.value ?? null;
  const [face, name, handle, stats, tag, mark] = await Promise.all([
    circle(avatar, size),
    write(upper(cut(person.name, 26)), TYPE.display, 32),
    person.handle ? write(cut(person.handle, 48), TYPE.regular, 14.5, { color: RED.soft }) : null,
    statRow([["Commandes", pick("Commandes")], ["Sons", pick("Sons demandés")], ["Noms", pick("Noms portés")], ["Serveurs", pick("Serveurs en commun")], ["Notes", pick("Notes")]].filter(([, value]) => value !== null), textWidth, 1, { valueSize: 30, labelFirst: false }),
    person.tag ? write(person.tag, TYPE.semibold, 12, { spacing: 1.5 }) : null,
    emblem(context, 34),
  ]);
  const layers = [];
  put(layers, face, PAD, (height - size) / 2);
  const nameTop = PAD - name.cap;
  put(layers, name, textLeft, nameTop);
  put(layers, mark, textLeft + name.width + 12, nameTop + (name.cap + name.base) / 2 - mark.height / 2);
  put(layers, icon, width - PAD - icon.width, nameTop + (name.cap + name.base) / 2 - icon.height / 2);
  if (handle) {
    const handleTop = nameTop + name.base + 12 - handle.cap;
    put(layers, handle, textLeft, handleTop);
    if (tag) {
      const boxWidth = tag.width + 16;
      const boxHeight = tag.base - tag.cap + 10;
      const middle = handleTop + (handle.cap + handle.base) / 2;
      put(layers, { data: svg(boxWidth, boxHeight, `<rect x="0.75" y="0.75" width="${boxWidth - 1.5}" height="${boxHeight - 1.5}" rx="6" fill="none" stroke="#ffffff" stroke-width="1.5"/>`) }, textLeft + handle.width + 12, middle - boxHeight / 2);
      put(layers, tag, textLeft + handle.width + 20, middle - (tag.cap + tag.base) / 2);
    }
  }
  place(layers, stats, textLeft, height - PAD - stats.last);
  return panel(width, height, { fill: "night", seed: seedOf(person.id), layers });
}

async function sideCard(person, context, width, height) {
  const inner = width - PAD * 2;
  const avatar = await fetchImage(person.avatar);
  const chips = (person.chips ?? []).slice(0, 3).map((chip) => chip.label);
  const shortTiles = [["Compte", "Compte"], ["Suivi depuis", "Suivi"], ["Sur ce serveur", "Ici"]]
    .map(([name, short]) => {
      const tile = person.tiles?.find((item) => item.label === name);
      return tile ? `${short} ${tile.value}` : null;
    })
    .filter(Boolean);
  const glowSize = 150;
  const accounts = (person.accounts ?? []).slice(0, 2);
  const accountLines = (pick, options) => write(accounts.map(pick).join("\n"), TYPE.medium, 12.5, { leading: 1.25, ...options });
  const [mark, who, glow, words, bio, noteLabel, note, linked, rail, nav] = await Promise.all([
    emblem(context, 40),
    write(upper(cut(person.handle?.split(" · ")[0] ?? person.name, 24)), TYPE.semibold, 14, { spacing: 0.6 }),
    circle(avatar, glowSize, { ring: true, tone: true }),
    chips.length ? stacked(chips.map((chip) => cut(chip, 24)), inner - 70, 19, { bar: true }) : null,
    person.bio ? write(cut(person.bio, 150), TYPE.regular, 13.5, { width: inner - 64, leading: 1.18, balance: true }) : null,
    person.lastNote ? write(upper(`Dernière note · ${person.lastNote.when}`), TYPE.semibold, 11, { color: RED.soft, spacing: 0.8 }) : null,
    person.lastNote ? write(`« ${cut(person.lastNote.text, 100)} »`, TYPE.regular, 13, { width: inner - 64, leading: 1.15, color: RED.soft, balance: true }) : null,
    accounts.length
      ? Promise.all([accountLines((account) => upper(account.type), { color: RED.soft }), accountLines((account) => `${account.name}${account.verified ? " ✓" : ""}`)]).then(([labels, values]) => ({ labels, values, height: Math.max(labels.height, values.height) }))
      : null,
    vertical(await write(upper(cut(person.name, 18)), TYPE.display, 58, { color: RED.hot })),
    navRow(shortTiles, inner, 12),
  ]);
  const layers = [];
  const railFaded = await faded(rail, [0.05, 0.95]);
  const railLeft = width - PAD - railFaded.width + railFaded.edge;
  put(layers, railFaded, railLeft, PAD + 60);
  const railMark = await emblem(context, 46);
  put(layers, railMark, railLeft + (railFaded.width - railFaded.edge - railMark.width) / 2, PAD + 60 + railFaded.height + 14);
  put(layers, mark, PAD, PAD);
  put(layers, who, width - PAD - who.width, PAD + mark.height / 2 - (who.cap + who.base) / 2);
  const glowTop = PAD + mark.height + 26;
  const halo = svg(glowSize * 2, glowSize * 2, `<defs><radialGradient id="g"><stop offset="0" stop-color="${RED.hot}" stop-opacity="0.85"/><stop offset="0.5" stop-color="${RED.core}" stop-opacity="0.25"/><stop offset="1" stop-color="${RED.core}" stop-opacity="0"/></radialGradient></defs><circle cx="${glowSize}" cy="${glowSize}" r="${glowSize}" fill="url(#g)"/>`);
  put(layers, { data: halo }, PAD + (inner - 60) / 2 - glowSize, glowTop - glowSize / 2);
  put(layers, glow, PAD + (inner - 60) / 2 - glowSize / 2, glowTop);
  let y = glowTop + glowSize + 34;
  if (words) {
    place(layers, words, PAD, y);
    y += words.height + 22;
  }
  if (bio) {
    put(layers, bio, PAD, y);
    y += bio.height + 22;
  }
  const navTop = height - PAD - nav.last;
  if (note && y + noteLabel.height + 6 + note.height < navTop - 24) {
    put(layers, noteLabel, PAD, y);
    put(layers, note, PAD, y + noteLabel.height + 6);
    y += noteLabel.height + 6 + note.height + 18;
  }
  if (linked && y + linked.height < navTop - 20) {
    put(layers, linked.labels, PAD, y);
    put(layers, linked.values, PAD + linked.labels.width + 12, y);
  }
  place(layers, nav, PAD, navTop);
  return panel(width, height, { fill: "rise", seed: seedOf(person.id) + 7, layers });
}

async function sharedCard(person, context, width, height) {
  const inner = width - PAD * 2;
  const servers = (person.servers ?? []).slice(0, 4);
  const extra = (person.moreServers ?? 0) + Math.max(0, (person.servers ?? []).length - servers.length);
  const activity = (person.activity ?? []).slice(0, 4);
  const peak = Math.max(1, ...activity.map((item) => item.uses));
  const [headOne, serverRows, more, headTwo, activityRows] = await Promise.all([
    write("EN COMMUN", TYPE.medium, 15.5).then((text) => labelled("server", text, 17, 8)),
    Promise.all(servers.map(async (server) => Promise.all([
      circle(await fetchImage(server.icon), 30, { ring: false, tone: true }),
      write(cut(server.name, 22), TYPE.medium, 14.5),
      server.detail ? write(cut(server.detail, 28), TYPE.regular, 12, { color: RED.dim }) : null,
    ]))),
    extra > 0 ? write(`+${extra} de plus`, TYPE.regular, 12.5, { color: RED.soft }) : servers.length === 0 ? write("Aucun serveur visible", TYPE.regular, 13, { color: RED.soft }) : null,
    activity.length ? write("AVEC LE BOT", TYPE.medium, 15.5).then((text) => labelled("terminal", text, 17, 8)) : null,
    Promise.all(activity.map((item) => Promise.all([write(item.command, TYPE.semibold, 14).then((text) => labelled(glyphForCommand(item.command), text, 15, 7)), write(String(item.uses), TYPE.regular, 14, { color: RED.soft })]))),
  ]);
  const layers = [];
  let y = PAD - headOne.cap;
  put(layers, headOne, PAD, y);
  y += headOne.height + 10;
  put(layers, hairline(inner, 0.9), PAD, y);
  y += 12;
  for (const [face, name, detail] of serverRows) {
    const block = name.height + (detail ? detail.height + 2 : 0);
    const row = Math.max(30, block);
    put(layers, face, PAD, y + (row - 30) / 2);
    put(layers, name, PAD + 42, y + (row - block) / 2);
    if (detail) {
      put(layers, detail, PAD + 42, y + (row - block) / 2 + name.height + 2);
    }
    y += row + 10;
  }
  if (more) {
    put(layers, more, PAD, y);
    y += more.height + 10;
  }
  if (headTwo) {
    y += 14;
    put(layers, headTwo, PAD, y);
    y += headTwo.height + 10;
    put(layers, hairline(inner, 0.9), PAD, y);
    y += 12;
    const nameWidth = Math.max(...activityRows.map(([name]) => name.width)) + 14;
    activityRows.forEach(([name, uses], index) => {
      const row = Math.max(name.height, uses.height);
      const track = inner - nameWidth - uses.width - 12;
      const filled = Math.max(4, Math.round((activity[index].uses / peak) * track));
      put(layers, name, PAD, y);
      put(layers, { data: svg(track, 4, `<rect y="1.5" width="${track}" height="1" fill="#ffffff" fill-opacity="0.25"/><rect width="${filled}" height="4" rx="2" fill="#ffffff"/>`) }, PAD + nameWidth, y + (name.cap + name.base) / 2 - 2);
      put(layers, uses, PAD + inner - uses.width, y + name.base - uses.base);
      y += row + 8;
    });
  }
  return panel(width, height, { fill: "dusk", seed: seedOf(person.id) + 3, layers });
}

async function personPage(card, context) {
  const person = card.person;
  const sideWidth = 380;
  const mainWidth = INNER_WIDTH - sideWidth - GAP;
  const sideLeft = OUTER + mainWidth + GAP;
  const headerHeight = 196;
  const lowerTop = OUTER + headerHeight + GAP;
  const lowerHeight = HEIGHT - OUTER - lowerTop;
  const sharedWidth = 270;
  const tableWidth = mainWidth - sharedWidth - GAP;
  const [header, side, names, shared] = await Promise.all([
    profileCard(person, context, mainWidth, headerHeight),
    sideCard(person, context, sideWidth, INNER_HEIGHT),
    tableCard(tableWidth, lowerHeight, {
      fill: "flame",
      seed: seedOf(person.id) + 1,
      scales: [1.08, 1, 0.93, 0.86],
      context,
      columns: [
        { key: "rank", label: "#", width: 54, kind: "rank" },
        { key: "name", label: "Nom", flex: 1.4, strong: true, size: 15.5 },
        { key: "kind", label: "Type", flex: 1, size: 13, dim: true },
        { key: "when", label: "Période", width: 128, align: "right", size: 12.5 },
      ],
      rows: (person.timeline ?? []).map((entry, index) => ({ rank: `#${index + 1}`, name: entry.current ? `**${escapeName(entry.value)}**` : escapeName(entry.value), kind: entry.label, when: entry.detail })),
      footnote: person.hiddenNames > 0 ? `+${person.hiddenNames} autres noms · prevnames pour tout voir` : person.footer ?? null,
    }),
    sharedCard(person, context, sharedWidth, lowerHeight),
  ]);
  return board([[header, OUTER, OUTER], [names, OUTER, lowerTop], [shared, OUTER + tableWidth + GAP, lowerTop], [side, sideLeft, OUTER]]);
}

function mentions(count, texts) {
  return new RegExp(`(^|\\D)${count}(\\D|$)`).test(texts.map(plainOf).join(" "));
}

function entryLabel(card, rows) {
  if (rows.length > 0 && rows.every((row) => row.user)) {
    return "Membres";
  }
  const kicker = label(card.kicker);
  return { Prevnames: "Nom" }[kicker] ?? (kicker || "Entrées");
}

function escapeName(value) {
  return String(value ?? "").replace(/([\\*_~`|<>[\]()#])/g, "\\$1");
}

async function genericPage(card, context) {
  const leftWidth = 330;
  const rightLeft = OUTER + leftWidth + GAP;
  const rightWidth = WIDTH - OUTER - rightLeft;
  const headerHeight = 176;
  const tableTop = OUTER + headerHeight + GAP;
  const tableHeight = HEIGHT - OUTER - tableTop;
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  const fields = card.fields ?? [];
  const sourceRows = sections.flatMap((section) => section.rows);
  const [avatar, faces, pictures] = await Promise.all([
    card.avatarUser ? fetchImage(context.avatarOf?.(card.avatarUser)) : null,
    Promise.all(sourceRows.map((row) => (row.user ? fetchImage(context.avatarOf?.(row.user)) : null))),
    Promise.all(sourceRows.map(async (row) => (await Promise.all((row.images ?? []).slice(0, 3).map(localImage))).filter(Boolean))),
  ]);
  const crest = avatar ? await circle(avatar, 52) : null;
  const headStats = fields.length > 0 ? fields.slice(0, 4) : null;
  const rows = [];
  const grouped = sections.length > 1;
  let position = 0;
  for (const section of sections) {
    if (grouped && section.heading) {
      rows.push({ group: section.heading });
    }
    section.rows.forEach((row, index) => {
      const face = faces[position];
      rows.push({
        rank: row.badge ? (/^\d+$/.test(row.badge) ? `#${Number(row.badge)}` : upper(row.badge)) : `#${index + 1}`,
        entry: { text: row.text ?? "", sub: row.meta ?? null, avatar: face, icon: !face && row.user ? "user" : null },
        aside: row.aside ?? null,
        gallery: pictures[position],
      });
      position += 1;
    });
  }
  const hasAside = rows.some((row) => row.aside);
  const hasGallery = rows.some((row) => row.gallery?.length);
  const mark = glyphForWord(label(card.kicker), "info");
  const tableColumns = [
    { key: "rank", label: rows.every((row) => row.group || /^#\d+$/.test(row.rank)) ? "#" : "", width: 84, kind: "rank" },
    { key: "entry", label: sections.length === 1 && sections[0].heading ? sections[0].heading : entryLabel(card, sourceRows), icon: mark, kind: "media", visual: 38 },
    hasGallery ? { key: "gallery", label: "", icon: "image", width: 170, align: "right", kind: "gallery", visual: 46 } : null,
    hasAside ? { key: "aside", label: "", width: 110, align: "right", size: 15 } : null,
  ].filter(Boolean);
  const tileFields = fields.length > 4 ? fields.slice(4) : fields;
  const caption = headStats ? null : card.subtitle ?? card.footer ?? null;
  const footnote = caption === card.footer ? null : card.footer ?? null;
  const entries = rows.filter((row) => !row.group).length;
  let header = null;
  for (const k of SCALES) {
    header = await titleCard(rightWidth, headerHeight, { fill: card.tone === "error" ? "flame" : "ember", seed: seedOf(card.title) + 2, title: cut(card.title ?? label(card.kicker), 60), context, size: 44, caption, figure: headStats || entries === 0 || mentions(entries, [card.title, caption]) ? null : String(entries).padStart(2, "0"), stats: headStats, icon: mark, k });
    if (header.fits) {
      break;
    }
  }
  const [image, lower] = await Promise.all([
    imageCard(leftWidth, INNER_HEIGHT, {
      source: context.profile?.()?.banner ?? null,
      focus: BANNER_FOCUS,
      seed: seedOf(card.kicker),
      context,
      crest,
      lines: [label(card.kicker) || "Yabujin"],
      side: "Yabujin",
      nav: fields.length || sourceRows.length ? [] : (card.chips ?? []).filter(Boolean),
    }),
    rows.length || tileFields.length === 0
      ? tableCard(rightWidth, tableHeight, { fill: card.tone === "error" ? "dusk" : "flame", seed: seedOf(card.command), columns: tableColumns, rows, context, footnote }).then((table) => [[table, 0, 0]])
      : fieldTiles(rightWidth, tableHeight, tileFields, seedOf(card.command)),
  ]);
  return board([[image, OUTER, OUTER], [header.card, rightLeft, OUTER], ...lower.map(([item, left, top]) => [item, rightLeft + left, tableTop + top])]);
}

function tileFrames(count, width, height) {
  if (count === 1) {
    return [[0, 0, width, height]];
  }
  if (count === 3) {
    const lead = (width - GAP) * 0.52;
    const rest = width - GAP - lead;
    const half = (height - GAP) / 2;
    return [[0, 0, lead, height], [lead + GAP, 0, rest, half], [lead + GAP, half + GAP, rest, half]];
  }
  const columns = count === 2 || count === 4 ? 2 : 3;
  const lines = Math.ceil(count / columns);
  const cellWidth = (width - GAP * (columns - 1)) / columns;
  const cellHeight = (height - GAP * (lines - 1)) / lines;
  return Array.from({ length: count }, (_, index) => [(index % columns) * (cellWidth + GAP), Math.floor(index / columns) * (cellHeight + GAP), cellWidth, cellHeight]);
}

function fieldTiles(width, height, fields, seed) {
  const shown = fields.slice(0, 6);
  const fills = ["flame", "rise", "dusk", "ember", "blaze", "night"];
  return Promise.all(tileFrames(shown.length, width, height).map(async ([left, top, tileWidth, tileHeight], index) => [
    await fieldTile(px(tileWidth), px(tileHeight), shown[index], fills[index % fills.length], seed + index),
    px(left),
    px(top),
  ]));
}

function pingLevel(value) {
  const match = /^\s*(\d+)\s*ms\s*$/i.exec(String(value ?? ""));
  if (!match) {
    return null;
  }
  const ms = Number(match[1]);
  return ms < 80 ? 4 : ms < 150 ? 3 : ms < 300 ? 2 : 1;
}

async function fieldTile(width, height, [name, value], fill, seed) {
  const inner = width - PAD * 2;
  const icon = glyphForWord(name, "info");
  const level = percentOf(value);
  const bars = pingLevel(value);
  const room = Math.min(inner - 70, height - PAD * 2 - 90);
  const valueSize = Math.max(28, Math.min(66, height * 0.2, room * 0.42));
  const [caption, figure] = await Promise.all([
    write(upper(name), TYPE.medium, 13, { color: RED.soft, spacing: 0.6 }),
    write(cut(value, 18), TYPE.display, valueSize),
  ]);
  const fitted = figure.width > inner ? await write(cut(value, 18), TYPE.display, Math.max(18, (valueSize * inner) / figure.width)) : figure;
  const layers = [];
  const gaugeSize = Math.min(inner, height - PAD * 2 - 70, 300);
  if (level !== null && gaugeSize >= 180) {
    const gauge = ring(gaugeSize, level / 100, gaugeSize * 0.07);
    const [reading, legend] = await Promise.all([
      write(cut(value, 8), TYPE.display, gaugeSize * 0.22),
      write(upper(name), TYPE.medium, 13, { color: RED.soft, spacing: 0.8 }),
    ]);
    const gaugeLeft = (width - gauge.width) / 2;
    const gaugeTop = Math.max(PAD + 46 + 10, (height - gauge.height) / 2);
    put(layers, gauge, gaugeLeft, gaugeTop);
    const readingHeight = reading.base - reading.cap;
    const legendHeight = legend.base - legend.cap;
    const blockTop = gaugeTop + gauge.height / 2 - (readingHeight + 12 + legendHeight) / 2;
    put(layers, reading, (width - reading.width) / 2, blockTop - reading.cap);
    put(layers, legend, (width - legend.width) / 2, blockTop + readingHeight + 12 - legend.cap);
    return panel(width, height, { fill, seed, layers });
  }
  if (level !== null && room >= 90) {
    const gauge = ring(Math.min(room, 200), level / 100, Math.max(9, Math.min(room, 200) * 0.075));
    put(layers, gauge, width - PAD - gauge.width, PAD);
    put(layers, badge(icon, 46), PAD, PAD);
  } else if (bars !== null) {
    const strength = signal(Math.max(48, Math.min(room, 96)), bars);
    put(layers, strength, width - PAD - strength.width, PAD + 2);
    put(layers, badge(icon, 46), PAD, PAD);
  } else {
    const ghost = glyph(icon, Math.max(60, Math.min(room, 170)), { opacity: 0.16, weight: 1.5 });
    put(layers, ghost, width - PAD - ghost.width + 8, PAD - 4);
  }
  const figureTop = height - PAD - fitted.last;
  put(layers, fitted, PAD, figureTop);
  put(layers, caption, PAD, figureTop + fitted.cap - 12 - caption.last);
  return panel(width, height, { fill, seed, layers });
}

function isCommandSheet(card) {
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  return sections.length > 0 && sections.every((section) => section.rows.every((row) => row.command !== undefined));
}

async function fontMetrics(font) {
  const size = 200;
  const rendered = await text("H", { size, font, color: "#ffffff", uniform: true });
  const { data, info } = await sharp(rendered.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] > 127) {
        top = top < 0 ? y : top;
        bottom = y + 1;
        break;
      }
    }
  }
  return top < 0 ? FALLBACK_METRICS : { cap: top / size, base: bottom / size, box: info.height / size };
}

function loadFonts() {
  fontsLoaded ??= (async () => {
    await Promise.all(Object.values(TYPE).map((font) => sharp({ text: { text: "a", font: `${font.family} 8px`, fontfile: font.file, dpi: 72 } }).metadata().catch(() => null)));
    for (const font of Object.values(TYPE)) {
      FONT_METRICS.set(font, await fontMetrics(font).catch(() => FALLBACK_METRICS));
    }
  })();
  return fontsLoaded;
}

export async function renderRougeCard(card, context) {
  await loadFonts();
  if (card.kind === "toast") {
    return toastPage(card, context);
  }
  if (card.kind === "person" && card.person) {
    return personPage(card, context);
  }
  if (isCommandSheet(card)) {
    return helpPage(card, context);
  }
  if (card.progress && (card.sections ?? []).some((section) => section.rows?.length)) {
    return queuePage(card, context);
  }
  if (card.thumbnail || card.activity) {
    return listenPage(card, context);
  }
  return genericPage(card, context);
}
