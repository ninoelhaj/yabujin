import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets", "source", "profil-sk8rt.svg");
const WORDMARK = path.join(ROOT, "assets", "wordmark.png");
const OUTPUT = path.join(ROOT, "assets", "profil.svg");
const CANVAS = { width: 1806, height: 1080 };
const FIT = { width: 1720, height: 1000 };
const EIGHT = { x: 760, y: 212, width: 268, height: 575 };
const REMOVED = ['<svg x="0.0" y="1478.2"', '<svg x="200.0" y="1889.2"'];
const HEIGHT = { from: 2029, to: 1470 };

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

function replaceOnce(text, pattern, replacement, label) {
  const match = text.match(pattern);
  if (!match) {
    throw new Error(`introuvable dans la page d'origine : ${label}`);
  }
  return text.replace(pattern, typeof replacement === "function" ? replacement : () => replacement);
}

async function placedWordmark() {
  const fitted = await sharp(WORDMARK).resize(FIT.width, FIT.height, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const left = Math.round((CANVAS.width - fitted.info.width) / 2);
  const top = Math.round((CANVAS.height - fitted.info.height) / 2);
  return sharp({ create: { ...CANVAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: fitted.data, left, top }])
    .raw()
    .toBuffer({ resolveWithObject: true });
}

function goldMask({ data, info }) {
  const mask = Buffer.alloc(info.width * info.height);
  let minX = info.width;
  let minY = info.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const offset = (y * info.width + x) * 4;
      const [red, green, blue, alpha] = [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
      if (alpha > 40 && green - blue > 18 && green > red * 0.35) {
        mask[y * info.width + x] = Math.min(255, alpha);
        if (alpha > 160) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
      }
    }
  }
  return { mask, box: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } };
}

function mapper(box) {
  const scaleX = box.width / EIGHT.width;
  const scaleY = box.height / EIGHT.height;
  return {
    scaleX,
    scaleY,
    x: (value) => box.x + (value - EIGHT.x) * scaleX,
    y: (value) => box.y + (value - EIGHT.y) * scaleY,
  };
}

const round = (value) => Math.round(value * 10) / 10;

async function main() {
  let svg = readFileSync(SOURCE, "utf8");
  const placed = await placedWordmark();
  const { mask, box } = goldMask(placed);
  const logo = await sharp(placed.data, { raw: { ...CANVAS, channels: 4 } }).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toBuffer();
  const goldLayer = await sharp(mask, { raw: { ...CANVAS, channels: 1 } }).blur(1.2).webp({ quality: 90, effort: 6 }).toBuffer();
  const map = mapper(box);

  svg = replaceOnce(svg, /(<image x="217\.59" y="15\.25" width="564\.375" height="337\.500" href=")data:image\/\w+;base64,[^"]+"/, (_, head) => `${head}data:image/webp;base64,${logo.toString("base64")}"`, "logo SK8RT");
  const start = svg.indexOf('id="p0-masque-huit"');
  const end = svg.indexOf('<svg x="190.0"', start);
  if (start < 0 || end < 0) {
    throw new Error("brillance du 8 introuvable");
  }
  let shine = svg.slice(start, end);
  shine = replaceOnce(shine, /href="data:image\/\w+;base64,[^"]+"/, `href="data:image/webp;base64,${goldLayer.toString("base64")}"`, "masque du 8");
  shine = replaceOnce(shine, /<rect x="760" y="212" width="268" height="575"/, `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.width)}" height="${round(box.height)}"`, "lueur du 8");
  shine = replaceOnce(shine, /values="520 0;1268 0;1268 0"/, `values="${round(map.x(520))} 0;${round(map.x(1268))} 0;${round(map.x(1268))} 0"`, "reflet du 8");
  shine = shine.replace(/<rect x="(-?[\d.]+)" y="92" width="([\d.]+)" height="815"/g, (_, x, width) => `<rect x="${round(Number(x) * map.scaleX)}" y="${round(map.y(92))}" width="${round(Number(width) * map.scaleX)}" height="${round(815 * map.scaleY)}"`);
  shine = shine.replace(/translate\(([\d.]+),([\d.]+)\)/g, (_, x, y) => `translate(${round(map.x(Number(x)))},${round(map.y(Number(y)))})`);
  shine = shine.replace(/values="0 0;0 0;(\d+) \1;0 0;0 0"/g, (_, size) => {
    const scaled = round(Number(size) * Math.sqrt(map.scaleX * map.scaleY));
    return `values="0 0;0 0;${scaled} ${scaled};0 0;0 0"`;
  });
  svg = svg.slice(0, start) + shine + svg.slice(end);
  for (const opening of REMOVED) {
    svg = removeSection(svg, opening);
  }
  svg = replaceOnce(svg, `viewBox="0 0 1000 ${HEIGHT.from}" width="1000" height="${HEIGHT.from}"`, `viewBox="0 0 1000 ${HEIGHT.to}" width="1000" height="${HEIGHT.to}"`, "taille de la page");
  if (/SK8RT/.test(svg.replace(/data:[^"]+/g, ""))) {
    throw new Error("SK8RT encore présent dans le texte de la page");
  }
  writeFileSync(OUTPUT, svg);
  console.log(`profil.svg · ${(svg.length / 1024 / 1024).toFixed(2)} Mo · U doré ${box.width}x${box.height} à ${box.x},${box.y}`);
}

await main();
