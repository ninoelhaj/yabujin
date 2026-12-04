import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pp = (name) => path.join(root, "assets", "pp", name);

const BANNER = pp("banniere.png");
const EMBLEM = pp("yabujin-sang.png");
const NIGHT = "#050505";
const FACE_X = 0.56;

const svg = (width, height, content) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`);

function vignette(width, height, strength) {
  return svg(width, height, `
    <defs><radialGradient id="v" cx="50%" cy="45%" r="75%">
      <stop offset="55%" stop-color="#000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000" stop-opacity="${strength}"/>
    </radialGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#v)"/>`);
}

function floor(width, height, from, opacity) {
  return svg(width, height, `
    <defs><linearGradient id="f" x2="0" y2="1">
      <stop offset="${from}" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="${opacity}"/>
    </linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#f)"/>`);
}

async function bannerSize() {
  const { width, height } = await sharp(BANNER).metadata();
  return { width, height };
}

async function faceCrop(targetWidth, targetHeight) {
  const banner = await bannerSize();
  const scale = Math.max(targetWidth / banner.width, targetHeight / banner.height);
  const width = Math.round(banner.width * scale);
  const height = Math.round(banner.height * scale);
  const left = Math.min(Math.max(Math.round(width * FACE_X - targetWidth / 2), 0), width - targetWidth);
  return sharp(BANNER)
    .flatten({ background: NIGHT })
    .resize(width, height, { kernel: "lanczos3" })
    .extract({ left, top: Math.round((height - targetHeight) / 2), width: targetWidth, height: targetHeight })
    .toBuffer();
}

async function emblem(size) {
  return sharp(EMBLEM).resize(size, size).png().toBuffer();
}

async function cover() {
  const size = 720;
  const face = await sharp(await faceCrop(size, size)).sharpen({ sigma: 0.8 }).toBuffer();
  return sharp(face)
    .composite([
      { input: vignette(size, size, 0.85) },
      { input: floor(size, size, 0.62, 0.8) },
      { input: await emblem(132), left: size - 132 - 26, top: size - 132 - 22 },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function scene() {
  const width = 640;
  const height = 360;
  const face = await sharp(await faceCrop(width, height)).modulate({ brightness: 0.78 }).toBuffer();
  return sharp(face)
    .composite([
      { input: vignette(width, height, 0.7) },
      { input: floor(width, height, 0.45, 0.92) },
      { input: await emblem(64), left: 18, top: 16 },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function thumbnail() {
  const width = 1024;
  const height = 576;
  const banner = await bannerSize();
  const backdrop = await sharp(await faceCrop(width, height)).blur(40).modulate({ brightness: 0.22 }).toBuffer();
  const strip = await sharp(BANNER).flatten({ background: NIGHT }).resize(width, Math.round((banner.height * width) / banner.width)).png().toBuffer();
  const stripHeight = (await sharp(strip).metadata()).height;
  const stripTop = Math.round((height - stripHeight) / 2);
  const fade = svg(width, stripHeight, `
    <defs><linearGradient id="e" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.3" stop-color="#fff" stop-opacity="1"/>
      <stop offset="0.75" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient></defs>
    <rect width="${width}" height="${stripHeight}" fill="url(#e)"/>`);
  const softStrip = await sharp(strip).ensureAlpha().composite([{ input: fade, blend: "dest-in" }]).png().toBuffer();
  return sharp(backdrop)
    .composite([
      { input: softStrip, left: 0, top: stripTop },
      { input: vignette(width, height, 0.75) },
      { input: await emblem(190), left: 70, top: Math.round((height - 190) / 2) },
    ])
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

const outputs = {
  "pochette.png": cover,
  "scene.png": scene,
  "miniature.jpg": thumbnail,
};

for (const [name, build] of Object.entries(outputs)) {
  await sharp(await build()).toFile(pp(name));
  console.log(`assets/pp/${name}`);
}

async function cameraSnapshot() {
  const { FFMPEG_SETUP } = await import("../src/env.js");
  const { spawnSource } = await import("../src/media/source.js");
  const { prepareVisual } = await import("../src/media/visual.js");
  const ffmpeg = FFMPEG_SETUP.path;
  const folder = await mkdtemp(path.join(tmpdir(), "yabujin-apercu-"));
  try {
    const audio = path.join(folder, "son.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=90:d=4,volume=0.6[a];sine=f=440:d=4,volume=0.3[b];[a][b]amix=inputs=2", "-ac", "2", audio]);
    const track = { title: "Yabujin - En écoute", artist: "Yabujin", thumbnail: null, durationSeconds: 200, isLive: false, inputs: [{ url: audio, headers: {}, local: true }] };
    const lyrics = [{ time: 0.4, text: "Les paroles s'allument au rythme du son" }, { time: 2.6, text: "et la ligne suivante attend son tour" }];
    const visual = await prepareVisual(track, { lyrics, snow: true });
    const video = path.join(folder, "rendu.nut");
    try {
      const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: 3, visual, gain: 0.6, startAt: 0 }, new AbortController().signal);
      await pipeline(source.stdout, createWriteStream(video));
      await source.closed;
    } finally {
      visual?.dispose();
    }
    const frame = path.join(folder, "image.png");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", "1.5", "-i", video, "-frames:v", "1", frame]);
    await sharp(frame).resize(960).jpeg({ quality: 86, mozjpeg: true }).toFile(pp("apercu-camera.jpg"));
    console.log("assets/pp/apercu-camera.jpg");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

await cameraSnapshot();
