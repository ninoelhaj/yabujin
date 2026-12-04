import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { openBrowser } from "./edge.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets", "profil.svg");
const OUTPUT = path.join(ROOT, "assets", "page");
const PAGE = { width: 1000, height: 1470 };
const SCALE = 0.5;
const WINDOW = { from: 8, to: 16 };
const FPS = 10;
const TOP_END = 928;
const RIBBON = { x: 100, y: 715.1, width: 800, height: 195.1 };
const REMOVED = ['<svg x="0.0" y="928.2"', '<svg x="6.0" y="1062.2"', '<svg x="504.0" y="1062.2"'];

function removeSection(svg, opening) {
  const start = svg.indexOf(opening);
  if (start < 0) {
    throw new Error(`section introuvable : ${opening}`);
  }
  let depth = 0;
  const pattern = /<svg\b|<\/svg>/g;
  pattern.lastIndex = start;
  for (let match = pattern.exec(svg); match; match = pattern.exec(svg)) {
    depth += match[0] === "</svg>" ? -1 : 1;
    if (depth === 0) {
      return svg.slice(0, start) + svg.slice(match.index + match[0].length);
    }
  }
  throw new Error(`fin de section introuvable : ${opening}`);
}

async function encode(frames, width, height, file) {
  const stacked = Buffer.concat(frames);
  await sharp(stacked, { raw: { width, height: height * frames.length, channels: 4, pageHeight: height } })
    .webp({ quality: 94, alphaQuality: 100, effort: 5, loop: 0, delay: frames.map(() => Math.round(1000 / FPS)) })
    .toFile(file);
}

async function main() {
  let svg = readFileSync(SOURCE, "utf8");
  for (const opening of REMOVED) {
    svg = removeSection(svg, opening);
  }
  const template = path.join(tmpdir(), `yabujin-page-${process.pid}.svg`);
  writeFileSync(template, svg);
  mkdirSync(OUTPUT, { recursive: true });
  const browser = await openBrowser({ width: PAGE.width, height: PAGE.height });
  const top = [];
  const width = Math.round(PAGE.width * SCALE);
  const topHeight = Math.round(TOP_END * SCALE);
  try {
    await browser.load(pathToFileURL(template).href);
    const count = Math.round((WINDOW.to - WINDOW.from) * FPS);
    for (let index = 0; index < count; index += 1) {
      await browser.seek(WINDOW.from + index / FPS);
      const shot = await browser.shot({ x: 0, y: 0, width: PAGE.width, height: TOP_END }, SCALE);
      const meta = await sharp(shot).metadata();
      top.push(await sharp(shot).ensureAlpha().extract({ left: 0, top: 0, width: Math.min(width, meta.width), height: topHeight }).raw().toBuffer());
      if (index % 20 === 0) {
        console.log(`image ${index + 1}/${count}`);
      }
    }
  } finally {
    await browser.close();
    rmSync(template, { force: true });
  }
  await encode(top, width, topHeight, path.join(OUTPUT, "haut.webp"));
  rmSync(path.join(OUTPUT, "bas.webp"), { force: true });
  const ribbon = { x: RIBBON.x * SCALE, y: RIBBON.y * SCALE, width: RIBBON.width * SCALE, height: RIBBON.height * SCALE };
  writeFileSync(path.join(OUTPUT, "page.json"), JSON.stringify({ width, top: topHeight, fps: FPS, frames: top.length, scale: SCALE, ribbon }, null, 2));
  console.log(`page animée : ${top.length} images · haut ${width}x${topHeight}`);
}

await main();
