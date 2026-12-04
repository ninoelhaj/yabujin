import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ASSETS } from "../brand.js";
import { FONTS, escapeMarkup, fontFile } from "../ui/fonts.js";
import { downloadImage, isVideoThumbnail, thumbnailCandidates } from "./http.js";
import { embeddedCover, findAlbumCover, trackLabels as labels } from "./cover-art.js";
import { findLyrics } from "./lyrics.js";

export const CANVAS = Object.freeze({ width: 1280, height: 720, fps: 30 });

const COVER = Object.freeze({ x: 104, y: 136, size: 448, radius: 30 });
const COLUMN = Object.freeze({ x: 616, width: 576 });
const SPECTRUM = Object.freeze({ x: COLUMN.x, width: COLUMN.width, bars: 32, fill: 0.6, pad: 24, gap: 40, minHeight: 96, maxHeight: 200 });
const PROGRESS = Object.freeze({ x: COLUMN.x, y: 560, width: COLUMN.width, height: 6, knob: 18 });
const CLOCK = Object.freeze({ y: 578, size: 20 });
const HALO = Object.freeze({ size: 760, spread: 150 });
const LYRICS = Object.freeze({ x: 190, y: 612, width: 900, pitch: 48, size: 34, minSize: 20, scroll: 0.3, glow: 7, glowBoost: 1.9, pad: 14, edge: 40, dim: 0.42, next: 0.3, budgetMs: 2_500, maxLines: 120 });
const SNOW = Object.freeze({ opacity: 0.85 });

export const LAYOUT = Object.freeze({ cover: COVER, progress: PROGRESS, clock: CLOCK, halo: HALO, lyrics: LYRICS, snow: SNOW });

const FALLBACK_COLOR = [242, 193, 78];
const THUMBNAIL_TIMEOUT_MS = 3_500;
const THUMBNAIL_MAX_BYTES = 8 * 1024 * 1024;
const MAX_ARTWORK_PIXELS = 25_000_000;
const BAR_TRIM_THRESHOLD = 18;
const MIN_TRIMMED_AREA = 0.3;
const VISUAL_PREFIX = "yabujin-visual-";
const SWEPT_PREFIXES = [VISUAL_PREFIX, "yabujin-tiktok-", "yabujin-quran-"];
const STALE_VISUAL_MS = 4 * 60 * 60_000;
const REQUIRED_FILTERS = ["showcqt", "showwaves", "lagfun", "alphamerge", "blend", "gblur", "geq", "treble"];

let filterCheck = null;

export function availableFilters() {
  filterCheck ??= new Promise((resolve) => {
    execFile(process.env.FFMPEG_PATH || "ffmpeg", ["-hide_banner", "-filters"], { timeout: 10_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      const names = new Set(String(stdout ?? "").split(/\r?\n/).map((line) => line.trim().split(/\s+/)[1]).filter(Boolean));
      resolve(error ? null : { ready: REQUIRED_FILTERS.every((name) => names.has(name)), drawtext: names.has("drawtext") });
    });
  });
  return filterCheck;
}

function download(url) {
  return downloadImage(url, { timeoutMs: THUMBNAIL_TIMEOUT_MS, maxBytes: THUMBNAIL_MAX_BYTES });
}

async function withoutBars(image) {
  try {
    const meta = await sharp(image).metadata();
    const { data, info } = await sharp(image).trim({ threshold: BAR_TRIM_THRESHOLD }).png().toBuffer({ resolveWithObject: true });
    const trimmed = info.width < meta.width || info.height < meta.height;
    if (trimmed && info.width * info.height >= meta.width * meta.height * MIN_TRIMMED_AREA) {
      return data;
    }
  } catch {}
  return image;
}

async function withoutCorners(image) {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height || width / height < 1.3) return image;
  const left = Math.round(width * 0.09);
  const top = Math.round(height * 0.06);
  return sharp(image)
    .extract({ left, top, width: width - left * 2, height: height - top - Math.round(height * 0.12) })
    .png()
    .toBuffer();
}

async function usableWidth(image) {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  return width * height <= MAX_ARTWORK_PIXELS ? width : 0;
}

async function firstImage(urls, prepare = (image) => image) {
  for (const url of urls) {
    try {
      const image = await download(url);
      if (image && (await usableWidth(image)) >= 200) {
        return await prepare(image);
      }
    } catch {}
  }
  return null;
}

async function albumArtwork(track) {
  const { title, artist } = labels(track);
  const url = await findAlbumCover({ artist, title, duration: track.durationSeconds });
  return url ? firstImage([url]) : null;
}

async function artwork(track, { albumCover = false } = {}) {
  const localFile = track.inputs?.[0]?.local ? track.inputs[0].url : null;
  if (localFile && !track.thumbnail) {
    const embedded = await embeddedCover(localFile);
    const size = embedded ? await usableWidth(embedded).catch(() => 0) : 0;
    if (size >= 120) return { image: embedded, real: true };
  }
  const wantAlbum = albumCover && !track.isLive && (!track.thumbnail || isVideoThumbnail(track.thumbnail));
  const albumTask = wantAlbum ? albumArtwork(track).catch(() => null) : Promise.resolve(null);
  const thumbnailTask = firstImage(thumbnailCandidates(track.thumbnail), async (image) => withoutCorners(await withoutBars(image)));
  const album = await albumTask;
  if (album) return { image: album, real: true };
  const thumbnail = await thumbnailTask;
  if (thumbnail) return { image: thumbnail, real: true };
  const fallback = await readFile(ASSETS.cover).catch(() => null);
  return { image: fallback ?? await sharp({ create: { width: 720, height: 720, channels: 3, background: "#0d1117" } }).png().toBuffer(), real: false };
}

function hsl([r, g, b]) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness];
  }
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue;
  if (max === red) {
    hue = (green - blue) / delta + (green < blue ? 6 : 0);
  } else if (max === green) {
    hue = (blue - red) / delta + 2;
  } else {
    hue = (red - green) / delta + 4;
  }
  return [hue / 6, saturation, lightness];
}

function rgb([hue, saturation, lightness]) {
  if (saturation === 0) {
    const gray = Math.round(lightness * 255);
    return [gray, gray, gray];
  }
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  const channel = (offset) => {
    let t = hue + offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(1 / 3), channel(0), channel(-1 / 3)].map((value) => Math.round(value * 255));
}

async function dominantColor(image) {
  const { data, info } = await sharp(image).resize(36, 36, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bins = Array.from({ length: 18 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let total = 0;
  for (let index = 0; index < data.length; index += info.channels) {
    const pixel = [data[index], data[index + 1], data[index + 2]];
    const [hue, saturation, lightness] = hsl(pixel);
    if (lightness < 0.08 || lightness > 0.94) {
      continue;
    }
    const weight = saturation ** 1.5 * (1 - Math.abs(lightness - 0.5) * 1.4);
    if (weight <= 0) {
      continue;
    }
    const bin = bins[Math.min(17, Math.floor(hue * 18))];
    bin.weight += weight;
    bin.r += pixel[0] * weight;
    bin.g += pixel[1] * weight;
    bin.b += pixel[2] * weight;
    total += weight;
  }
  const best = bins.reduce((top, bin) => (bin.weight > top.weight ? bin : top));
  if (total < 6 || best.weight === 0) {
    return FALLBACK_COLOR;
  }
  const [hue, saturation] = hsl([best.r / best.weight, best.g / best.weight, best.b / best.weight]);
  return rgb([hue, Math.max(saturation, 0.72), 0.62]);
}

export function mix(color, other, amount) {
  return color.map((value, index) => Math.round(value + (other[index] - value) * amount));
}

export function css(color, alpha = 1) {
  return `rgba(${color.join(",")},${alpha})`;
}

function hex(color) {
  return `0x${color.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

export function clock(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

async function renderText(markup, { font, size, width = 0, wrap = false }) {
  const { data, info } = await sharp({
    text: {
      text: markup,
      font: `${font.family} ${size}px`,
      fontfile: fontFile(font),
      rgba: true,
      dpi: 72,
      ...(wrap ? { width, wrap: "word-char" } : { wrap: "none" }),
    },
  }).png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export async function fittedText(text, { font, size, color, alpha = 1, maxWidth, maxLines = 1, spacing = 0 }) {
  const span = (value) => `<span foreground="${color}" fgalpha="${Math.round(alpha * 100)}%"${spacing ? ` letter_spacing="${spacing}"` : ""}>${escapeMarkup(value)}</span>`;
  const limit = size * 1.42 * maxLines;
  const fits = (layer) => layer.width <= maxWidth && layer.height <= limit;
  const render = (value) => renderText(span(value), { font, size, width: maxWidth, wrap: maxLines > 1 });
  const value = String(text).trim();
  const whole = await render(value);
  if (fits(whole)) return whole;
  let low = 1;
  let high = value.length - 1;
  let best = await render(`${value.slice(0, 1)}…`);
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const attempt = await render(`${value.slice(0, middle).trimEnd()}…`);
    if (fits(attempt)) {
      best = attempt;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}

export function roundedRect(width, height, radius, fill) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="${fill}"/></svg>`);
}

function backdropShade(color) {
  const { width, height } = CANVAS;
  const cx = COVER.x + COVER.size / 2;
  const cy = COVER.y + COVER.size / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="0.45" stop-color="#000" stop-opacity="0.32"/><stop offset="1" stop-color="#000" stop-opacity="0.58"/></linearGradient>
<radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></radialGradient>
<radialGradient id="ambient" cx="${cx}" cy="${cy}" r="${COVER.size}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${css(color)}" stop-opacity="0.30"/><stop offset="1" stop-color="${css(color)}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="100%" height="100%" fill="url(#side)"/>
<rect width="100%" height="100%" fill="url(#ambient)"/>
<rect width="100%" height="100%" fill="url(#vignette)"/>
</svg>`);
}

async function background(image, color) {
  const { width, height } = CANVAS;
  const small = await sharp(image)
    .resize(192, 108, { fit: "cover", position: sharp.strategy.attention })
    .blur(7)
    .modulate({ brightness: 0.5, saturation: 1.35 })
    .png()
    .toBuffer();
  return sharp(small)
    .resize(width, height, { kernel: "cubic" })
    .composite([{ input: backdropShade(color) }])
    .png()
    .toBuffer();
}

async function coverLayers(image, real) {
  const { size, radius } = COVER;
  const fit = real ? { fit: "cover", position: sharp.strategy.attention } : { fit: "contain", background: "#0d1117" };
  const square = await sharp(image)
    .resize(size, size, fit)
    .modulate({ saturation: 1.06 })
    .png()
    .toBuffer();
  const cover = await sharp(square)
    .ensureAlpha()
    .composite([{ input: roundedRect(size, size, radius, "#fff"), blend: "dest-in" }, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="0.5" y="0.5" width="${size - 1}" height="${size - 1}" rx="${radius}" fill="none" stroke="#fff" stroke-opacity="0.14"/></svg>`) }])
    .png()
    .toBuffer();
  const spread = 40;
  const shadow = await sharp({ create: { width: size + spread * 2, height: size + spread * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: roundedRect(size - 24, size - 24, radius, "rgba(0,0,0,0.62)"), left: spread + 12, top: spread + 12 }])
    .blur(26)
    .png()
    .toBuffer();
  return [
    { input: shadow, left: COVER.x - spread, top: COVER.y - spread + 22 },
    { input: cover, left: COVER.x, top: COVER.y },
  ];
}

async function textBlock(track, color, live) {
  const { title, artist } = labels(track);
  const accent = `#${hex(mix(color, [255, 255, 255], 0.25)).slice(2)}`;
  const kicker = await fittedText(live ? "● EN DIRECT" : "EN ÉCOUTE", { font: FONTS.bold, size: 17, color: live ? "#ff4d5e" : accent, maxWidth: COLUMN.width, spacing: 3200 });
  const heading = await fittedText(title, { font: FONTS.heavy, size: 54, color: "#ffffff", maxWidth: COLUMN.width, maxLines: 2 });
  const byline = artist ? await fittedText(artist, { font: FONTS.regular, size: 30, color: "#ffffff", alpha: 0.72, maxWidth: COLUMN.width }) : null;
  const layers = [];
  let top = COVER.y + 6;
  layers.push({ input: kicker.data, left: COLUMN.x, top });
  top += kicker.height + 14;
  layers.push({ input: heading.data, left: COLUMN.x - 2, top });
  top += heading.height + 14;
  if (byline) {
    layers.push({ input: byline.data, left: COLUMN.x, top });
    top += byline.height;
  }
  const brand = await fittedText("YABUJIN", { font: FONTS.bold, size: 15, color: "#ffffff", alpha: 0.32, maxWidth: 200, spacing: 4200 });
  layers.push({ input: brand.data, left: CANVAS.width - 56 - brand.width, top: CANVAS.height - 34 - brand.height });
  return { layers, bottom: top };
}

function spectrumBox(textBottom) {
  const top = textBottom + SPECTRUM.gap;
  const bottom = PROGRESS.y - SPECTRUM.gap;
  const room = bottom - top;
  const height = 2 * Math.round(Math.min(SPECTRUM.maxHeight, Math.max(SPECTRUM.minHeight, room)) / 2);
  const y = room >= height ? Math.round(top + (room - height) / 2) : bottom - height;
  return { x: SPECTRUM.x, y, width: SPECTRUM.width, height, bars: SPECTRUM.bars, fill: SPECTRUM.fill, pad: SPECTRUM.pad };
}

export async function progressLayers(track, layout = LAYOUT) {
  const { x, y, width, height } = layout.progress;
  const layers = [{ input: roundedRect(width, height, height / 2, "rgba(255,255,255,0.16)"), left: x, top: y }];
  const total = await fittedText(clock(track.durationSeconds), { font: FONTS.bold, size: layout.clock.size, color: "#ffffff", alpha: 0.6, maxWidth: 140 });
  layers.push({ input: total.data, left: x + width - total.width, top: layout.clock.y });
  return layers;
}

function haloMask() {
  const { size, spread } = HALO;
  const half = COVER.size / 2 - COVER.radius;
  const data = Buffer.alloc(size * size);
  const center = size / 2;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const dx = Math.max(Math.abs(column + 0.5 - center) - half, 0);
      const dy = Math.max(Math.abs(row + 0.5 - center) - half, 0);
      const distance = Math.hypot(dx, dy) - COVER.radius;
      const value = distance <= 0 ? 0 : Math.max(0, 1 - distance / spread) ** 2.4;
      data[row * size + column] = Math.round(value * 255);
    }
  }
  return sharp(data, { raw: { width: size, height: size, channels: 1 } }).png().toBuffer();
}

function barGradient(color, box) {
  const { width, height, pad } = box;
  const tip = css(mix(color, [255, 255, 255], 0.6));
  const core = css(mix(color, [255, 255, 255], 0.12));
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width + pad * 2}" height="${height + pad * 2}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tip}"/><stop offset="0.5" stop-color="${core}"/><stop offset="1" stop-color="${tip}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`)).png().toBuffer();
}

function barRest(box) {
  const { x, y, width, height, bars, fill } = box;
  const pitch = width / bars;
  const bar = Math.max(2, Math.round(pitch * fill));
  const rest = 4;
  const rects = Array.from({ length: bars }, (_, index) => `<rect x="${Math.round(index * pitch + (pitch - bar) / 2)}" y="${height / 2 - rest / 2}" width="${bar}" height="${rest}" rx="${rest / 2}" fill="#fff" fill-opacity="0.16"/>`).join("");
  return { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects}</svg>`), left: x, top: y };
}

function barComb(box) {
  const { width, height, bars, fill, pad } = box;
  const pitch = width / bars;
  const bar = Math.max(2, Math.round(pitch * fill));
  const rects = Array.from({ length: bars }, (_, index) => `<rect x="${pad + Math.round(index * pitch + (pitch - bar) / 2)}" y="${pad}" width="${bar}" height="${height}" rx="${Math.min(4, bar / 2)}" fill="#fff"/>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width + pad * 2}" height="${height + pad * 2}"><rect width="100%" height="100%" fill="#000"/>${rects}</svg>`)).greyscale().png().toBuffer();
}

export function progressPieces(color, layout = LAYOUT) {
  const { width, height, knob } = layout.progress;
  const fill = mix(color, [255, 255, 255], 0.15);
  return {
    fill: sharp(roundedRect(width, height, height / 2, css(fill))).png().toBuffer(),
    knob: sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${knob}" height="${knob}"><circle cx="${knob / 2}" cy="${knob / 2}" r="${knob / 2 - 1}" fill="#fff"/></svg>`)).png().toBuffer(),
  };
}

async function lyricText(text, { font, size, color, alpha = 1 }) {
  const render = (pixels) => renderText(`<span foreground="${color}" fgalpha="${Math.round(alpha * 100)}%">${escapeMarkup(text)}</span>`, { font, size: pixels });
  let layer = await render(size);
  if (layer.width > LYRICS.width - LYRICS.pad * 2) {
    const smaller = Math.max(LYRICS.minSize, Math.floor((size * (LYRICS.width - LYRICS.pad * 2)) / layer.width));
    if (smaller < size) layer = await render(smaller);
  }
  if (layer.width > LYRICS.width - LYRICS.pad * 2) {
    const { data, info } = await sharp(layer.data).resize({ width: LYRICS.width - LYRICS.pad * 2 }).png().toBuffer({ resolveWithObject: true });
    layer = { data, width: info.width, height: info.height };
  }
  return layer;
}

async function glowOf(layer, color) {
  const spread = LYRICS.glow * 3;
  const alpha = await sharp(layer.data)
    .ensureAlpha()
    .extend({ top: spread, bottom: spread, left: spread, right: spread, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extractChannel(3)
    .blur(LYRICS.glow)
    .linear(LYRICS.glowBoost, 0)
    .png()
    .toBuffer();
  const tinted = await sharp({ create: { width: layer.width + spread * 2, height: layer.height + spread * 2, channels: 3, background: color } })
    .joinChannel(alpha)
    .png()
    .toBuffer();
  return { data: tinted, spread };
}

function sungSeconds(line, next) {
  const gap = (next?.time ?? line.time + 5) - line.time;
  const estimate = line.text ? Math.max(0.8, line.text.length / 14) : gap;
  return Math.max(0.35, Math.min(gap * 0.92, estimate));
}

function fadeMask() {
  const { width, pitch } = LYRICS;
  const height = pitch * 2;
  const rows = Buffer.alloc(width * height);
  for (let row = 0; row < height; row += 1) {
    const topRamp = Math.min(1, row / 8);
    const bottomRamp = Math.min(1, (height - 1 - row) / 10);
    const slot = row < pitch - 4 ? LYRICS.dim : row > pitch + 4 ? LYRICS.next : LYRICS.dim + ((row - (pitch - 4)) / 8) * (LYRICS.next - LYRICS.dim);
    rows.fill(Math.round(255 * slot * topRamp * bottomRamp), row * width, (row + 1) * width);
  }
  return sharp(rows, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

function wipeEdge() {
  const { width, pitch, edge } = LYRICS;
  const columns = width * 2;
  const row = Buffer.alloc(columns);
  for (let column = 0; column < columns; column += 1) {
    row[column] = column < width ? 255 : column < width + edge ? Math.round(255 * (1 - (column - width) / edge)) : 0;
  }
  const data = Buffer.alloc(columns * pitch);
  for (let line = 0; line < pitch; line += 1) row.copy(data, line * columns);
  return sharp(data, { raw: { width: columns, height: pitch, channels: 1 } }).png().toBuffer();
}

export async function lyricsSprite(lines, color = FALLBACK_COLOR) {
  const pause = "• • •";
  const shown = lines.slice(0, LYRICS.maxLines);
  const { width, pitch, size } = LYRICS;
  const litColor = `#${hex(mix(color, [255, 255, 255], 0.4)).slice(2)}`;
  const glowColor = { r: color[0], g: color[1], b: color[2] };
  const unique = new Map();
  const shapeFor = (text) => {
    if (!unique.has(text)) {
      unique.set(text, (async () => {
        const [plain, lit] = await Promise.all([
          lyricText(text, { font: FONTS.heavy, size, color: "#ffffff" }),
          lyricText(text, { font: FONTS.heavy, size, color: litColor }),
        ]);
        const sameSize = lit.width === plain.width && lit.height === plain.height ? lit : { data: await sharp(lit.data).resize(plain.width, plain.height, { fit: "fill" }).png().toBuffer(), width: plain.width, height: plain.height };
        return { plain, lit: sameSize, glow: await glowOf(sameSize, glowColor) };
      })());
    }
    return unique.get(text);
  };
  const dimLayers = [];
  const litLayers = [];
  const geometry = await Promise.all(shown.map(async (line, index) => {
    const text = line.text || pause;
    const shape = await shapeFor(text);
    const left = Math.round((width - shape.plain.width) / 2);
    const top = (index + 1) * pitch + Math.round((pitch - shape.plain.height) / 2);
    dimLayers.push({ input: shape.plain.data, left, top });
    litLayers.push({ input: shape.glow.data, left: left - shape.glow.spread, top: top - shape.glow.spread });
    litLayers.push({ input: shape.lit.data, left, top });
    return { time: line.time, left: Math.max(0, left - LYRICS.pad), width: Math.min(width, shape.plain.width + LYRICS.pad * 2), seconds: sungSeconds(line, shown[index + 1]) };
  }));
  const height = (shown.length + 2) * pitch;
  const canvas = () => sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const clampLayers = async (layers) => Promise.all(layers.map(async (layer) => {
    const meta = await sharp(layer.input).metadata();
    const cutLeft = Math.max(0, -layer.left);
    const cutTop = Math.max(0, -layer.top);
    const left = Math.max(0, layer.left);
    const top = Math.max(0, layer.top);
    const keepWidth = Math.min(meta.width - cutLeft, width - left);
    const keepHeight = Math.min(meta.height - cutTop, height - top);
    if (cutLeft === 0 && cutTop === 0 && keepWidth === meta.width && keepHeight === meta.height) return layer;
    const input = await sharp(layer.input).extract({ left: cutLeft, top: cutTop, width: keepWidth, height: keepHeight }).png().toBuffer();
    return { input, left, top };
  }));
  const [dim, lit, fade, edge] = await Promise.all([
    canvas().composite(dimLayers).png({ compressionLevel: 6 }).toBuffer(),
    clampLayers(litLayers).then((layers) => canvas().composite(layers).png({ compressionLevel: 6 }).toBuffer()),
    fadeMask(),
    wipeEdge(),
  ]);
  return { dim, lit, fade, edge, lines: geometry };
}

function lyricsShade() {
  const { width, height } = CANVAS;
  const top = LYRICS.y - 44;
  return { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height - top}"><defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.45" stop-color="#000" stop-opacity="0.4"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#l)"/></svg>`), left: 0, top };
}

function withinBudget(task, milliseconds) {
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(resolve, milliseconds, null);
  });
  return Promise.race([task, expired]).finally(() => clearTimeout(timer));
}

function timedLyrics(track) {
  if (track.isLive) return Promise.resolve(null);
  const { title, artist } = labels(track);
  return withinBudget(findLyrics({ artist, title, duration: track.durationSeconds }), LYRICS.budgetMs);
}

export function prefetchVisual(track, { lyrics = false, albumCover = false } = {}) {
  if (!track || track.isLive) return;
  const { title, artist } = labels(track);
  if (lyrics) void findLyrics({ artist, title, duration: track.durationSeconds }).catch(() => null);
  if (albumCover && (!track.thumbnail || isVideoThumbnail(track.thumbnail))) void findAlbumCover({ artist, title, duration: track.durationSeconds }).catch(() => null);
}

async function snowMask(layers) {
  const { width, height } = CANVAS;
  const foreground = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer();
  const free = await sharp(foreground).extractChannel(3).negate().linear(SNOW.opacity, 0).png().toBuffer();
  const band = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0.78" stop-color="#fff"/><stop offset="1" stop-color="#777"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/></svg>`);
  return sharp(free).toColourspace("b-w").composite([{ input: band, blend: "multiply" }]).extractChannel(0).png().toBuffer();
}

export async function sweepVisuals() {
  const entries = await readdir(tmpdir(), { withFileTypes: true }).catch(() => []);
  const limit = Date.now() - STALE_VISUAL_MS;
  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && SWEPT_PREFIXES.some((prefix) => entry.name.startsWith(prefix)))
      .map(async (entry) => {
        const folder = path.join(tmpdir(), entry.name);
        const info = await stat(folder).catch(() => null);
        if (info && info.mtimeMs < limit) {
          await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
        }
      }),
  );
}

export async function prepareVisual(track, { lyrics = false, snow = false, albumCover = false } = {}) {
  const filters = await availableFilters();
  if (!filters?.ready) {
    return null;
  }
  const lyricsTask = Array.isArray(lyrics) ? Promise.resolve(lyrics) : lyrics ? timedLyrics(track).catch(() => null) : null;
  const { image, real } = await artwork(track, { albumCover });
  const color = await dominantColor(image);
  const live = Boolean(track.isLive);
  const duration = !live && track.durationSeconds > 0 ? track.durationSeconds : 0;
  const pieces = progressPieces(color);
  const [backdrop, cover, texts, progress, halo, fill, knob] = await Promise.all([
    background(image, color),
    coverLayers(image, real),
    textBlock(track, color, live),
    duration ? progressLayers(track) : [],
    haloMask(),
    pieces.fill,
    pieces.knob,
  ]);
  const spectrum = spectrumBox(texts.bottom);
  const foreground = [...cover, ...texts.layers, ...progress, barRest(spectrum)];
  const withSnow = snow && existsSync(ASSETS.snow);
  const lines = lyricsTask ? await lyricsTask : null;
  const [gradient, comb, sprite, mask] = await Promise.all([
    barGradient(color, spectrum),
    barComb(spectrum),
    lines?.length >= 2 ? lyricsSprite(lines, color).catch(() => null) : null,
    withSnow ? snowMask(foreground).catch(() => null) : null,
  ]);
  const folder = await mkdtemp(path.join(tmpdir(), VISUAL_PREFIX));
  const file = (name) => path.join(folder, name);
  try {
    await sharp(backdrop)
      .composite([...(sprite ? [lyricsShade()] : []), ...foreground])
      .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
      .toFile(file("base.jpg"));
    await Promise.all([
      writeFile(file("halo.png"), halo),
      writeFile(file("bars.png"), gradient),
      writeFile(file("comb.png"), comb),
      writeFile(file("fill.png"), fill),
      writeFile(file("knob.png"), knob),
      ...(sprite
        ? [
            writeFile(file("paroles.png"), sprite.dim),
            writeFile(file("paroles-surlignees.png"), sprite.lit),
            writeFile(file("paroles-fondu.png"), sprite.fade),
            writeFile(file("paroles-balayage.png"), sprite.edge),
          ]
        : []),
      ...(mask ? [writeFile(file("neige-masque.png"), mask)] : []),
    ]);
  } catch (error) {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    throw error;
  }
  const clockFont = filters.drawtext ? fontFile(FONTS.bold) ?? null : null;
  return {
    base: file("base.jpg"),
    halo: file("halo.png"),
    bars: file("bars.png"),
    comb: file("comb.png"),
    fill: file("fill.png"),
    knob: file("knob.png"),
    glow: hex(mix(color, [255, 255, 255], 0.2)),
    color,
    progress: duration,
    spectrum,
    lyrics: sprite
      ? { dim: file("paroles.png"), lit: file("paroles-surlignees.png"), fade: file("paroles-fondu.png"), edge: file("paroles-balayage.png"), lines: sprite.lines }
      : null,
    snow: mask ? { video: ASSETS.snow, mask: file("neige-masque.png") } : null,
    clockFont,
    dispose: () => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}),
  };
}
