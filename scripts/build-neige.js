import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FFMPEG_SETUP } from "../src/env.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(root, "assets", "neige.mp4");
const WIDTH = 640;
const HEIGHT = 360;
const FPS = 30;
const LOOP_SECONDS = 16;
const MARGIN = 12;
const TRAVEL = HEIGHT + MARGIN * 2;

const LAYERS = [
  { count: 110, radius: [0.6, 1.1], laps: 1, alpha: [0.3, 0.5], sway: [2, 6] },
  { count: 55, radius: [1.1, 1.7], laps: 2, alpha: [0.55, 0.8], sway: [4, 10] },
  { count: 16, radius: [2, 2.8], laps: 3, alpha: [0.75, 0.95], sway: [6, 14] },
];

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const next = random(20261203);
const between = ([low, high]) => low + (high - low) * next();

const flakes = LAYERS.flatMap((layer) =>
  Array.from({ length: layer.count }, () => ({
    x: next() * WIDTH,
    y: next() * TRAVEL,
    radius: between(layer.radius),
    alpha: between(layer.alpha),
    laps: layer.laps,
    sway: between(layer.sway),
    swayTurns: 1 + Math.floor(next() * 3),
    phase: next() * Math.PI * 2,
  })),
);

function drawFlake(frame, centerX, centerY, radius, alpha) {
  const reach = radius + 1.5;
  const left = Math.max(0, Math.floor(centerX - reach));
  const right = Math.min(WIDTH - 1, Math.ceil(centerX + reach));
  const top = Math.max(0, Math.floor(centerY - reach));
  const bottom = Math.min(HEIGHT - 1, Math.ceil(centerY + reach));
  for (let row = top; row <= bottom; row += 1) {
    for (let column = left; column <= right; column += 1) {
      const distance = Math.hypot(column + 0.5 - centerX, row + 0.5 - centerY);
      const coverage = Math.min(1, Math.max(0, radius + 0.8 - distance) / 1.6);
      if (coverage <= 0) continue;
      const index = row * WIDTH + column;
      const value = Math.round(255 * alpha * coverage);
      if (value > frame[index]) frame[index] = value;
    }
  }
}

function renderFrame(index) {
  const frame = Buffer.alloc(WIDTH * HEIGHT);
  const progress = index / (FPS * LOOP_SECONDS);
  for (const flake of flakes) {
    const y = ((flake.y + progress * flake.laps * TRAVEL) % TRAVEL) - MARGIN;
    const drift = flake.sway * Math.sin(progress * Math.PI * 2 * flake.swayTurns + flake.phase);
    const x = (((flake.x + drift) % WIDTH) + WIDTH) % WIDTH;
    drawFlake(frame, x, y, flake.radius, flake.alpha);
    if (x < flake.radius + 2) drawFlake(frame, x + WIDTH, y, flake.radius, flake.alpha);
    if (x > WIDTH - flake.radius - 2) drawFlake(frame, x - WIDTH, y, flake.radius, flake.alpha);
  }
  return frame;
}

const encoder = spawn(FFMPEG_SETUP.path, [
  "-hide_banner", "-loglevel", "error", "-y",
  "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${WIDTH}x${HEIGHT}`, "-r", String(FPS), "-i", "pipe:0",
  "-c:v", "libx264", "-pix_fmt", "gray", "-preset", "slow", "-crf", "12", "-g", String(FPS * 2), "-movflags", "+faststart",
  OUTPUT,
], { stdio: ["pipe", "inherit", "inherit"], windowsHide: true });

const finished = new Promise((resolve, reject) => {
  encoder.on("error", reject);
  encoder.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg a quitté avec le code ${code}`))));
});

for (let index = 0; index < FPS * LOOP_SECONDS; index += 1) {
  if (!encoder.stdin.write(renderFrame(index))) {
    await new Promise((resolve) => encoder.stdin.once("drain", resolve));
  }
}
encoder.stdin.end();
await finished;
console.log("assets/neige.mp4");
