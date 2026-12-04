import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { FONTS, fontFile } from "../ui/fonts.js";
import { CANVAS, LAYOUT, availableFilters, css, fittedText, mix, progressLayers, progressPieces } from "./visual.js";

export const TIKTOK_BOX = Object.freeze({ x: 104, y: 24, width: 448, height: 672, radius: 26 });

const PANEL_X = LAYOUT.progress.x;
const PANEL_WIDTH = LAYOUT.progress.width;

export function fitClip(width, height) {
  const ratio = width > 0 && height > 0 ? width / height : 9 / 16;
  let fitWidth = TIKTOK_BOX.width;
  let fitHeight = fitWidth / ratio;
  if (fitHeight > TIKTOK_BOX.height) {
    fitHeight = TIKTOK_BOX.height;
    fitWidth = fitHeight * ratio;
  }
  const even = (value) => Math.max(2, 2 * Math.round(value / 2));
  const w = even(fitWidth);
  const h = even(fitHeight);
  return {
    width: w,
    height: h,
    x: Math.round(TIKTOK_BOX.x + (TIKTOK_BOX.width - w) / 2),
    y: Math.round(TIKTOK_BOX.y + (TIKTOK_BOX.height - h) / 2),
  };
}

export function viewsLabel(views) {
  if (!Number.isFinite(views) || views <= 0) return null;
  const format = (value, unit) => `${value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
  if (views >= 1_000_000) return `${format(views / 1_000_000, "M")} vues`;
  if (views >= 1_000) return `${format(views / 1_000, "k")} vues`;
  return `${views} vue${views > 1 ? "s" : ""}`;
}

export function ageLabel(createdAt, now = Date.now()) {
  if (!createdAt) return null;
  const minutes = Math.max(1, Math.round((now - createdAt) / 60_000));
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `il y a ${days} j`;
  const months = Math.round(days / 30);
  return months < 12 ? `il y a ${months} mois` : `il y a ${Math.round(months / 12)} an${months >= 24 ? "s" : ""}`;
}

export function captionText(title) {
  const text = String(title ?? "").replace(/\s+/g, " ").trim();
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const words = text.replace(/#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").replace(/^[\s·|:,-]+|[\s·|:,-]+$/g, "").trim();
  if (/[\p{L}\p{N}]/u.test(words)) return words;
  return tags.slice(0, 3).join(" ");
}

function shadeLayer() {
  const { width, height } = CANVAS;
  const box = TIKTOK_BOX;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.2"/><stop offset="0.45" stop-color="#000" stop-opacity="0.38"/><stop offset="1" stop-color="#000" stop-opacity="0.66"/></linearGradient>
<radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/></radialGradient>
<filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18"/></filter>
</defs>
<rect width="100%" height="100%" fill="url(#side)"/>
<rect width="100%" height="100%" fill="url(#vignette)"/>
<rect x="${box.x + 10}" y="${box.y + 18}" width="${box.width - 20}" height="${box.height - 10}" rx="${box.radius}" fill="#000" fill-opacity="0.55" filter="url(#blur)"/>
</svg>`);
}

async function panelLayers(clip, topic, now) {
  const accent = `#${mix(topic.color, [255, 255, 255], 0.15).map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  const platform = (clip.platform ?? topic.platform) === "snapchat" ? "SNAPCHAT" : "TIKTOK";
  const kicker = await fittedText(`● ${platform}`, { font: FONTS.bold, size: 17, color: accent, maxWidth: PANEL_WIDTH, spacing: 3200 });
  const author = await fittedText(`@${clip.handle}`, { font: FONTS.heavy, size: 46, color: "#ffffff", maxWidth: PANEL_WIDTH });
  const text = captionText(clip.title);
  const caption = text ? await fittedText(text, { font: FONTS.regular, size: 27, color: "#ffffff", alpha: 0.86, maxWidth: PANEL_WIDTH, maxLines: 5 }) : null;
  const metaText = [viewsLabel(clip.views), ageLabel(clip.createdAt, now)].filter(Boolean).join("  ·  ");
  const meta = metaText ? await fittedText(metaText, { font: FONTS.bold, size: 21, color: "#ffffff", alpha: 0.58, maxWidth: PANEL_WIDTH }) : null;
  const layers = [];
  let top = 120;
  layers.push({ input: kicker.data, left: PANEL_X, top });
  top += kicker.height + 14;
  layers.push({ input: author.data, left: PANEL_X - 2, top });
  top += author.height + 16;
  if (caption) {
    layers.push({ input: caption.data, left: PANEL_X, top });
    top += caption.height + 18;
  }
  if (meta) layers.push({ input: meta.data, left: PANEL_X, top: Math.min(top, LAYOUT.progress.y - 70) });
  const brand = await fittedText("YABUJIN", { font: FONTS.bold, size: 15, color: "#ffffff", alpha: 0.32, maxWidth: 200, spacing: 4200 });
  layers.push({ input: brand.data, left: CANVAS.width - 56 - brand.width, top: CANVAS.height - 34 - brand.height });
  return layers;
}

function clipMask(width, height) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#000"/><rect width="${width}" height="${height}" rx="${TIKTOK_BOX.radius}" fill="#fff"/></svg>`))
    .greyscale()
    .png()
    .toBuffer();
}

export async function prepareTikTokScene(clip, topic, folder, now = Date.now()) {
  const filters = await availableFilters();
  if (!filters?.ready) throw new Error("ffmpeg n'a pas les filtres de la scène TikTok.");
  const fit = fitClip(clip.width, clip.height);
  const duration = clip.duration > 0 ? clip.duration : 0;
  const pieces = progressPieces(topic.color);
  const [panel, progress, mask, fill, knob] = await Promise.all([
    panelLayers(clip, topic, now),
    duration ? progressLayers({ durationSeconds: duration }) : [],
    clipMask(fit.width, fit.height),
    pieces.fill,
    pieces.knob,
  ]);
  const file = (name) => path.join(folder, name);
  await sharp({ create: { width: CANVAS.width, height: CANVAS.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: shadeLayer() }, ...panel, ...progress])
    .png({ compressionLevel: 3 })
    .toFile(file("overlay.png"));
  await Promise.all([writeFile(file("mask.png"), mask), writeFile(file("fill.png"), fill), writeFile(file("knob.png"), knob)]);
  return {
    overlay: file("overlay.png"),
    mask: file("mask.png"),
    fill: file("fill.png"),
    knob: file("knob.png"),
    fit,
    color: topic.color,
    glow: css(topic.color),
    progress: duration,
    fadeOutAt: clip.cut && duration > 1 ? duration - 0.6 : null,
    clockFont: filters.drawtext ? fontFile(FONTS.bold) ?? null : null,
    dispose: () => Promise.resolve(),
  };
}
