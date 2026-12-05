import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { ASSETS } from "../brand.js";
import { FONTS, fontFile } from "../ui/fonts.js";
import { subjectArabic, subjectTitle } from "./quran.js";
import { CANVAS, availableFilters, fittedText, progressLayers, progressPieces } from "./visual.js";

const QURAN_LAYOUT = Object.freeze({
  progress: Object.freeze({ x: 56, y: 684, width: 1168, height: 5, knob: 16 }),
  clock: Object.freeze({ y: 650, size: 20 }),
  wave: Object.freeze({ x: 56, y: 180, width: 1168, height: 170, alpha: 0.5 }),
});

const GOLD = [232, 200, 114];
const WAVE_COLOR = `0x${GOLD.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const TEXT_X = 56;
const TEXT_WIDTH = 860;
const TEXT_BOTTOM = 634;
const LOGO_HEIGHT = 104;
const LOGO_MARGIN = 34;

let emblem = null;

export function forgetQuranImages() {
  emblem = null;
}

function emblemLayer() {
  emblem ??= existsSync(ASSETS.emblem)
    ? sharp(ASSETS.emblem).trim().resize({ height: LOGO_HEIGHT, fit: "inside" }).png().toBuffer({ resolveWithObject: true }).catch(() => null)
    : Promise.resolve(null);
  return emblem;
}

function shade(logo) {
  const { width, height } = CANVAS;
  const glow = logo
    ? `<ellipse cx="${width - LOGO_MARGIN - logo.width / 2}" cy="${LOGO_MARGIN + logo.height / 2}" rx="${logo.width * 0.95}" ry="${logo.height * 0.95}" fill="url(#halo)"/>`
    : "";
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<linearGradient id="foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.5" stop-color="#000" stop-opacity="0.5"/><stop offset="1" stop-color="#000" stop-opacity="0.9"/></linearGradient>
<radialGradient id="corner" cx="0.2" cy="0.85" r="0.6"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<radialGradient id="halo" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
</defs>
<rect y="${Math.round(height * 0.4)}" width="${width}" height="${Math.round(height * 0.6)}" fill="url(#foot)"/>
<rect width="${width}" height="${height}" fill="url(#corner)"/>
${glow}
</svg>`);
}

function night() {
  const { width, height } = CANVAS;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#071431"/><stop offset="0.55" stop-color="#040a1c"/><stop offset="1" stop-color="#02040b"/></linearGradient>
<radialGradient id="blue" cx="0.12" cy="0.04" r="0.75"><stop offset="0" stop-color="#3d7bff" stop-opacity="0.24"/><stop offset="1" stop-color="#3d7bff" stop-opacity="0"/></radialGradient>
<radialGradient id="gold" cx="0.5" cy="0.38" r="0.42"><stop offset="0" stop-color="#e8c872" stop-opacity="0.14"/><stop offset="1" stop-color="#e8c872" stop-opacity="0"/></radialGradient>
<radialGradient id="fade" cx="0.5" cy="0.4" r="0.62"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="soft"><rect width="${width}" height="${height}" fill="url(#fade)"/></mask>
<pattern id="stars" width="84" height="84" patternUnits="userSpaceOnUse"><g fill="none" stroke="#e8c872" stroke-opacity="0.08" stroke-width="1.2"><rect x="23" y="23" width="38" height="38"/><rect x="23" y="23" width="38" height="38" transform="rotate(45 42 42)"/></g></pattern>
</defs>
<rect width="${width}" height="${height}" fill="url(#sky)"/>
<rect width="${width}" height="${height}" fill="url(#stars)" mask="url(#soft)"/>
<rect width="${width}" height="${height}" fill="url(#blue)"/>
<rect width="${width}" height="${height}" fill="url(#gold)"/>
</svg>`);
}

export function quranLines(pick) {
  const { subject, reciter, live } = pick;
  if (live) {
    return { kicker: "● EN DIRECT · LA MECQUE", arabic: subject.arabic, title: `${subject.translit} · ${subject.french}`, voice: "Masjid al-Haram  ·  المسجد الحرام" };
  }
  const kicker = subject.kind === "passage" ? `● CORAN · SOURATE ${subject.surah} · PASSAGE` : `● CORAN · SOURATE ${subject.number}`;
  return {
    kicker,
    arabic: subjectArabic(subject),
    title: `${subjectTitle(subject)} · ${subject.french}`,
    voice: `${reciter.name}  ·  ${reciter.arabic}`,
  };
}

async function textLayers(pick) {
  const lines = quranLines(pick);
  const accent = `#${GOLD.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  const [kicker, arabic, title, voice] = await Promise.all([
    fittedText(lines.kicker, { font: FONTS.bold, size: 17, color: accent, maxWidth: TEXT_WIDTH, spacing: 3200 }),
    fittedText(lines.arabic, { font: FONTS.heavy, size: 54, color: "#ffffff", maxWidth: TEXT_WIDTH }),
    fittedText(lines.title, { font: FONTS.bold, size: 28, color: "#ffffff", alpha: 0.92, maxWidth: TEXT_WIDTH }),
    fittedText(lines.voice, { font: FONTS.regular, size: 22, color: "#ffffff", alpha: 0.72, maxWidth: TEXT_WIDTH }),
  ]);
  const stack = [[kicker, 10], [arabic, 4], [title, 10], [voice, 0]];
  const total = stack.reduce((sum, [layer, gap]) => sum + layer.height + gap, 0);
  let top = TEXT_BOTTOM - total;
  return stack.map(([layer, gap]) => {
    const placed = { input: layer.data, left: TEXT_X, top };
    top += layer.height + gap;
    return placed;
  });
}

export async function prepareQuranScene(pick, track, folder) {
  const filters = await availableFilters();
  if (!filters?.ready) throw new Error("ffmpeg n'a pas les filtres de la scène Coran.");
  const duration = !pick.live && track.durationSeconds > 0 ? track.durationSeconds : 0;
  const pieces = progressPieces(GOLD, QURAN_LAYOUT);
  const [logo, texts, progress, fill, knob] = await Promise.all([
    emblemLayer(),
    textLayers(pick),
    duration ? progressLayers({ durationSeconds: duration }, QURAN_LAYOUT) : [],
    pieces.fill,
    pieces.knob,
  ]);
  const layers = [{ input: shade(logo?.info), left: 0, top: 0 }, ...texts, ...progress];
  if (logo) layers.push({ input: logo.data, left: CANVAS.width - LOGO_MARGIN - logo.info.width, top: LOGO_MARGIN });
  const file = (name) => path.join(folder, name);
  await sharp({ create: { width: CANVAS.width, height: CANVAS.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png({ compressionLevel: 3 })
    .toFile(file("overlay.png"));
  await Promise.all([writeFile(file("fill.png"), fill), writeFile(file("knob.png"), knob)]);
  const audioOnly = !pick.live;
  if (audioOnly) await sharp(night()).png({ compressionLevel: 3 }).toFile(file("background.png"));
  return {
    background: audioOnly ? file("background.png") : null,
    wave: audioOnly ? QURAN_LAYOUT.wave : null,
    waveColor: WAVE_COLOR,
    overlay: file("overlay.png"),
    fill: file("fill.png"),
    knob: file("knob.png"),
    layout: QURAN_LAYOUT,
    progress: duration,
    fadeOutAt: null,
    clockFont: filters.drawtext ? fontFile(FONTS.bold) ?? null : null,
    dispose: () => Promise.resolve(),
  };
}
