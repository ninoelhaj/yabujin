import path from "node:path";
import sharp from "sharp";
import { ROOT } from "../config.js";
import { escapeMarkup, FONTS } from "../ui/fonts.js";
import { text } from "../ui/draw.js";
import { downloadImage } from "./http.js";

const WIDTH = 1024;
const HEIGHT = 576;
const ART = { left: 30, top: 30, width: 550, height: 516 };
const CONTENT = { left: 625, width: 335 };
const EMBLEM = path.join(ROOT, "assets", "pp", "yabujin-sang.png");

const svg = (width, height, content) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`);

const CHASSIS = svg(WIDTH, HEIGHT, `
  <defs>
    <linearGradient id="metal" x2="0" y2="1"><stop stop-color="#f6f0ed"/><stop offset=".23" stop-color="#b7afb4"/><stop offset=".68" stop-color="#716570"/><stop offset="1" stop-color="#d1c8cd"/></linearGradient>
    <linearGradient id="wine" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#411626"/><stop offset=".52" stop-color="#220d18"/><stop offset="1" stop-color="#10090e"/></linearGradient>
    <pattern id="scan" width="4" height="6" patternUnits="userSpaceOnUse"><path d="M0 5h4" stroke="#080408" stroke-opacity=".3"/></pattern>
  </defs>
  <rect width="1024" height="576" fill="#140d14"/>
  <rect x="5" y="5" width="1014" height="566" rx="32" fill="url(#metal)" stroke="#ece5e7" stroke-width="2"/>
  <rect x="15" y="15" width="994" height="546" rx="24" fill="url(#wine)" stroke="#4a3340" stroke-width="3"/>
  <rect x="602" y="26" width="396" height="526" rx="19" fill="url(#scan)"/>
  <path d="M602 51v474" stroke="#8a455c" stroke-width="2"/><path d="M625 157h335" stroke="#9b5368" stroke-width="2"/>
  <rect x="625" y="135" width="71" height="5" rx="2.5" fill="#ed8193"/>
`);

const ART_MASK = svg(ART.width, ART.height,
  `<rect width="${ART.width}" height="${ART.height}" rx="19" fill="#fff"/>`);

const ART_BG = svg(ART.width, ART.height, `
  <defs><radialGradient id="light"><stop stop-color="#572337"/><stop offset="1" stop-color="#130a13"/></radialGradient>
  <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0v25" fill="none" stroke="#e08aa9" stroke-opacity=".08"/></pattern></defs>
  <rect width="${ART.width}" height="${ART.height}" fill="url(#light)"/>
  <rect width="${ART.width}" height="${ART.height}" fill="url(#grid)"/>
  <circle cx="275" cy="258" r="173" fill="none" stroke="#a75c74" stroke-width="1" stroke-opacity=".6"/>
  <circle cx="275" cy="258" r="158" fill="#160c14" fill-opacity=".64" stroke="#b9778c" stroke-opacity=".45"/>
`);

let logoArt;

async function frameArt(artwork) {
  let image;
  if (artwork) {
    const [background, foreground] = await Promise.all([
      sharp(artwork).autoOrient().resize(ART.width, ART.height, { fit: "cover" }).blur(22).modulate({ brightness: 0.45 }).toBuffer(),
      sharp(artwork).autoOrient().resize(ART.width, ART.height, { fit: "inside" }).toBuffer(),
    ]);
    image = await sharp(background).composite([{ input: foreground, gravity: "centre" }]).png().toBuffer();
  } else {
    logoArt ??= sharp(EMBLEM).resize(316, 316).png().toBuffer();
    image = await sharp(ART_BG).composite([{ input: await logoArt, gravity: "centre" }]).png().toBuffer();
  }
  return sharp(image).ensureAlpha().composite([{ input: ART_MASK, blend: "dest-in" }]).png().toBuffer();
}

function clipped(value, max) {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  return normalized.length > max ? normalized.slice(0, max - 1) + "…" : normalized;
}

async function renderHeading(title) {
  let heading;
  for (const size of [41, 35, 29, 24]) {
    heading = await text(escapeMarkup(title), { size, font: FONTS.heavy, color: "#fff4f1", width: CONTENT.width });
    if (heading.height <= 220) return heading;
  }
  return heading;
}

export async function renderStreamPreview({ track = {}, topic, mode } = {}) {
  const thumb = track.thumbnail ? await downloadImage(track.thumbnail, { timeoutMs: 1800, maxBytes: 6 * 1024 * 1024 }).catch(() => null) : null;
  const title = clipped(track.title, 76) || "Go Live";
  const detail = clipped(topic, 32) || clipped(track.artist, 38) || (mode === "music" ? "Musique" : "");
  const [art, brand, heading, caption] = await Promise.all([
    frameArt(thumb).catch(() => frameArt(null)),
    text("YABUJIN", { size: 51, font: FONTS.heavy, color: "#fff4f1" }),
    renderHeading(title),
    detail ? text(escapeMarkup(detail.toUpperCase()), { size: 24, font: FONTS.bold, color: "#f9a9ba", width: CONTENT.width }) : null,
  ]);
  const layers = [
    { input: art, left: ART.left, top: ART.top },
    { input: brand.data, left: CONTENT.left, top: 66 },
    { input: heading.data, left: CONTENT.left, top: 201 },
  ];
  if (caption) layers.push({ input: caption.data, left: CONTENT.left, top: 205 + heading.height + 22 });
  return sharp(CHASSIS).composite(layers).jpeg({ quality: 89, mozjpeg: true }).toBuffer();
}
