import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets", "logo.png");
const OUTPUT = path.join(ROOT, "assets", "pp");
const SIZE = 512;
const LOGO = { size: 372, left: 70, top: 44 };
const FPS = 20;
const LOOP = 3;
const FRAMES = FPS * LOOP;
const DETACH = 0.62;
const GRAVITY = 1900;
const MATTE = [14, 4, 6];
const EDGE_CUT = 110;
const RAMP = [[0, [30, 0, 3]], [110, [52, 0, 6]], [140, [100, 0, 12]], [176, [176, 6, 26]], [200, [222, 28, 46]], [228, [255, 104, 116]], [255, [255, 222, 226]]];

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function ramp(luminance) {
  for (let index = 1; index < RAMP.length; index += 1) {
    const [end, to] = RAMP[index];
    if (luminance <= end) {
      const [start, from] = RAMP[index - 1];
      const amount = (luminance - start) / (end - start);
      return from.map((channel, band) => Math.round(channel + (to[band] - channel) * amount));
    }
  }
  return RAMP.at(-1)[1];
}

async function redLogo() {
  const { data, info } = await sharp(SOURCE).resize(LOGO.size, LOGO.size).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let offset = 0; offset < data.length; offset += 4) {
    if (!data[offset + 3]) {
      continue;
    }
    const luminance = 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
    const [red, green, blue] = ramp(luminance);
    data[offset] = red;
    data[offset + 1] = green;
    data[offset + 2] = blue;
  }
  const placed = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer(), left: LOGO.left, top: LOGO.top }])
    .png()
    .toBuffer();
  const alpha = await sharp(placed).extractChannel(3).raw().toBuffer();
  return { placed, alpha };
}

function dripSources(alpha, random) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && alpha[y * SIZE + x] > 140;
  const edges = [];
  for (let x = 4; x < SIZE - 4; x += 1) {
    for (let y = 2; y < SIZE - 40; y += 1) {
      if (inside(x, y) && !inside(x, y + 1) && !inside(x, y + 6) && !inside(x, y + 14) && inside(x - 2, y) && inside(x + 2, y)) {
        edges.push({ x, y });
      }
    }
  }
  const lowest = edges.filter((point) => !edges.some((other) => Math.abs(other.x - point.x) <= 7 && other.y > point.y + 1 && Math.abs(other.y - point.y) < 12));
  const ranked = [...lowest].sort((a, b) => b.y - a.y || random() - 0.5);
  const chosen = [];
  for (const point of ranked) {
    if (chosen.length >= 12) {
      break;
    }
    if (chosen.every((other) => Math.hypot(other.x - point.x, other.y - point.y) > 30)) {
      chosen.push(point);
    }
  }
  return chosen.map((point, index) => ({
    ...point,
    phase: (index * 0.37 + random() * 0.2) % 1,
    length: 44 + random() * 58,
    width: 10 + random() * 6,
    speed: 0.85 + random() * 0.3,
  }));
}

function gradient(id, x, width) {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${(x - width).toFixed(1)}" y1="0" x2="${(x + width).toFixed(1)}" y2="0"><stop offset="0" stop-color="#160002"/><stop offset=".22" stop-color="#5e000a"/><stop offset=".42" stop-color="#b00820"/><stop offset=".52" stop-color="#e2324a"/><stop offset=".64" stop-color="#8c0012"/><stop offset="1" stop-color="#160002"/></linearGradient>`;
}

function dripSvg(drip, time) {
  const cycle = (time / LOOP * drip.speed + drip.phase) % 1;
  const growing = cycle < DETACH;
  const grow = growing ? cycle / DETACH : 0;
  const length = growing ? drip.length * grow ** 1.6 : drip.length * 0.35 * (1 - (cycle - DETACH) / (1 - DETACH));
  const radius = drip.width * (growing ? 0.55 + 0.4 * grow : 0.45);
  const x = drip.x;
  const y = drip.y;
  const id = `g${x}${y}`;
  const defs = [gradient(id, x, drip.width)];
  const shapes = [`<ellipse cx="${x}" cy="${y - 1}" rx="${(drip.width * 0.75).toFixed(1)}" ry="${(drip.width * 0.45).toFixed(1)}" fill="url(#${id})"/>`];
  if (length > 1) {
    const bottom = y + length;
    const half = drip.width / 2;
    shapes.push(`<path d="M${(x - half).toFixed(1)},${y - 3} Q${(x - half * 0.7).toFixed(1)},${(y + length * 0.5).toFixed(1)} ${(x - radius * 0.82).toFixed(1)},${(bottom - radius * 0.3).toFixed(1)} A${radius.toFixed(1)},${radius.toFixed(1)} 0 1 0 ${(x + radius * 0.82).toFixed(1)},${(bottom - radius * 0.3).toFixed(1)} Q${(x + half * 0.7).toFixed(1)},${(y + length * 0.5).toFixed(1)} ${(x + half).toFixed(1)},${y - 3} Z" fill="url(#${id})"/>`);
    shapes.push(`<path d="M${(x - half * 0.35).toFixed(1)},${y} L${(x - radius * 0.35).toFixed(1)},${(bottom - radius * 0.2).toFixed(1)}" stroke="#ffb3bc" stroke-opacity=".3" stroke-width="1.4" stroke-linecap="round"/>`);
    shapes.push(`<circle cx="${(x - radius * 0.35).toFixed(1)}" cy="${(bottom - radius * 0.1).toFixed(1)}" r="${(radius * 0.28).toFixed(1)}" fill="#ffe0e4" fill-opacity=".5"/>`);
  }
  if (!growing) {
    const fall = (cycle - DETACH) * LOOP / drip.speed;
    const dropY = y + drip.length + 0.5 * GRAVITY * fall * fall + 40 * fall;
    if (dropY < SIZE + 30) {
      const stretch = 1.15 + Math.min(1.2, fall * 2.2);
      const dropRadius = drip.width * 0.62;
      const dropId = `${id}d`;
      defs.push(gradient(dropId, x, dropRadius * 1.2));
      shapes.push(`<ellipse cx="${x}" cy="${dropY.toFixed(1)}" rx="${(dropRadius * 0.92).toFixed(1)}" ry="${(dropRadius * stretch).toFixed(1)}" fill="url(#${dropId})"/><ellipse cx="${(x - dropRadius * 0.3).toFixed(1)}" cy="${(dropY - dropRadius * stretch * 0.3).toFixed(1)}" rx="${(dropRadius * 0.22).toFixed(1)}" ry="${(dropRadius * 0.38).toFixed(1)}" fill="#fff" fill-opacity=".6"/>`);
    }
  }
  return { defs: defs.join(""), shapes: shapes.join("") };
}

function backdrop(time) {
  const pulse = 0.5 + 0.12 * Math.sin((time / LOOP) * Math.PI * 2);
  const centerX = LOGO.left + LOGO.size / 2;
  const centerY = LOGO.top + LOGO.size / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><defs><radialGradient id="glow" cx="${centerX}" cy="${centerY}" r="270" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6a0010" stop-opacity="${pulse.toFixed(3)}"/><stop offset=".55" stop-color="#2a0005" stop-opacity="${(pulse * 0.55).toFixed(3)}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><rect width="100%" height="100%" fill="#000"/><rect width="100%" height="100%" fill="url(#glow)"/></svg>`);
}

function sheen(time) {
  const travel = ((time / LOOP) * 1.6 - 0.3) * SIZE * 1.6 - SIZE * 0.3;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#ffd0d6" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect x="${travel.toFixed(1)}" y="-200" width="70" height="${SIZE + 400}" fill="url(#s)" transform="rotate(-32 ${SIZE / 2} ${SIZE / 2})"/></svg>`);
}

function hardEdges(rgba) {
  const output = Buffer.from(rgba);
  for (let offset = 0; offset < output.length; offset += 4) {
    const alpha = output[offset + 3];
    if (alpha < EDGE_CUT) {
      output.fill(0, offset, offset + 4);
      continue;
    }
    const keep = alpha / 255;
    for (let band = 0; band < 3; band += 1) {
      output[offset + band] = Math.round(output[offset + band] * keep + MATTE[band] * (1 - keep));
    }
    output[offset + 3] = 255;
  }
  return output;
}

async function main() {
  mkdirSync(OUTPUT, { recursive: true });
  const { placed, alpha } = await redLogo();
  const drips = dripSources(alpha, seeded(7));
  const clear = [];
  const black = [];
  for (let index = 0; index < FRAMES; index += 1) {
    const time = (index / FRAMES) * LOOP;
    const parts = drips.map((drip) => dripSvg(drip, time));
    const dripLayer = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><defs>${parts.map((part) => part.defs).join("")}</defs>${parts.map((part) => part.shapes).join("")}</svg>`);
    const shine = await sharp(sheen(time)).composite([{ input: placed, blend: "dest-in" }]).png().toBuffer();
    const layer = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: placed }, { input: shine, blend: "screen" }, { input: dripLayer }])
      .raw()
      .toBuffer();
    clear.push(layer);
    black.push(await sharp(backdrop(time)).composite([{ input: layer, raw: { width: SIZE, height: SIZE, channels: 4 } }]).removeAlpha().raw().toBuffer());
  }
  const delay = clear.map(() => Math.round(1000 / FPS));
  const stack = (frames, channels) => sharp(Buffer.concat(frames), { raw: { width: SIZE, height: SIZE * FRAMES, channels, pageHeight: SIZE } });
  const gifOptions = { loop: 0, delay, effort: 8, dither: 0.6, interFrameMaxError: 3, interPaletteMaxError: 4 };
  const files = {
    "yabujin-sang.gif": await stack(clear.map(hardEdges), 4).gif(gifOptions).toBuffer(),
    "yabujin-sang.webp": await stack(clear, 4).webp({ loop: 0, delay, quality: 90, alphaQuality: 100, effort: 5 }).toBuffer(),
    "yabujin-sang-fond-noir.gif": await stack(black, 3).gif(gifOptions).toBuffer(),
    "yabujin-sang.png": await sharp(clear[Math.round(FRAMES * 0.55)], { raw: { width: SIZE, height: SIZE, channels: 4 } }).png().toBuffer(),
  };
  for (const [name, data] of Object.entries(files)) {
    writeFileSync(path.join(OUTPUT, name), data);
  }
  console.log(`photo de profil : ${FRAMES} images · ${drips.length} coulées · ${Object.entries(files).map(([name, data]) => `${name} ${(data.length / 1024).toFixed(0)} Ko`).join(" · ")}`);
}

await main();
