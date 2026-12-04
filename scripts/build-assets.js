import { FFMPEG_SETUP } from "../src/env.js";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = (name) => path.join(root, "assets", name);

const LOGO = path.join(root, "assets", "source", "logo.png");

const EMBER_WIDTH = 640;
const EMBER_HEIGHT = 360;
const EMBER_SCALE = EMBER_HEIGHT / 480;
const EMBER_FRAMES = 144;
const EMBER_COUNT = 42;

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function emberField() {
  const random = seeded(1337);
  const between = (low, high) => low + random() * (high - low);
  return Array.from({ length: EMBER_COUNT }, () => ({
    x: between(10, EMBER_WIDTH - 10),
    phase: random(),
    cycles: random() < 0.55 ? 1 : 2,
    travel: between(170, 470) * EMBER_SCALE,
    sway: between(4, 24) * EMBER_SCALE,
    swayWaves: 1 + Math.floor(random() * 3),
    swayPhase: random(),
    flicker: 3 + Math.floor(random() * 6),
    flickerPhase: random(),
    radius: between(1.3, 2.9) * EMBER_SCALE,
    strength: between(0.45, 1),
  }));
}

function emberFrame(field, frame) {
  const circles = field.map((ember) => {
    const progress = (ember.phase + (ember.cycles * frame) / EMBER_FRAMES) % 1;
    const fade = Math.sin(Math.PI * progress) ** 1.3;
    const flicker = 0.72 + 0.28 * Math.sin(2 * Math.PI * (progress * ember.flicker + ember.flickerPhase));
    const alpha = (ember.strength * fade * flicker).toFixed(3);
    const x = (ember.x + Math.sin(2 * Math.PI * (progress * ember.swayWaves + ember.swayPhase)) * ember.sway).toFixed(1);
    const y = (EMBER_HEIGHT + 8 * EMBER_SCALE - progress * ember.travel).toFixed(1);
    const halo = (ember.radius * 4.2).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${halo}" fill="url(#halo)" opacity="${alpha}"/><circle cx="${x}" cy="${y}" r="${ember.radius.toFixed(2)}" fill="#fff" opacity="${alpha}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${EMBER_WIDTH}" height="${EMBER_HEIGHT}"><defs><radialGradient id="halo"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>${circles.join("")}</svg>`;
}

async function embers() {
  const field = emberField();
  const work = await mkdtemp(path.join(tmpdir(), "yabujin-embers-"));
  try {
    await Promise.all(
      Array.from({ length: EMBER_FRAMES }, (_, frame) =>
        sharp(Buffer.from(emberFrame(field, frame))).png().toFile(path.join(work, `ember_${String(frame).padStart(3, "0")}.png`)),
      ),
    );
    execFileSync(FFMPEG_SETUP.path ?? "ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-framerate", "24", "-i", path.join(work, "ember_%03d.png"),
      "-plays", "0", "-pred", "mixed", "-f", "apng", output("embers.apng"),
    ]);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const REVERB = Object.freeze({
  rate: 48000,
  seconds: 2,
  rt60: 1.7,
  predelay: 0.014,
  reflections: 12,
  tailStart: 0.022,
  tailFade: 0.035,
  brightness: 0.62,
  darkness: 0.1,
});

function roomChannel(random) {
  const { rate, seconds, rt60, predelay, reflections, tailStart, tailFade, brightness, darkness } = REVERB;
  const length = Math.round(rate * seconds);
  const samples = new Float32Array(length);
  for (let index = 0; index < reflections; index += 1) {
    const time = predelay + random() * 0.07;
    const position = Math.round(time * rate);
    const strength = (0.55 - (index / reflections) * 0.35) * (random() < 0.5 ? -1 : 1);
    samples[position] += strength * Math.exp((-6.907755 * time) / rt60);
  }
  let filtered = 0;
  for (let index = Math.round(tailStart * rate); index < length; index += 1) {
    const time = index / rate;
    const fade = Math.min(1, (time - tailStart) / tailFade);
    const envelope = Math.exp((-6.907755 * time) / rt60) * fade;
    const progress = time / seconds;
    const coefficient = brightness + (darkness - brightness) * Math.sqrt(progress);
    filtered += coefficient * ((random() * 2 - 1) - filtered);
    samples[index] += filtered * envelope * 0.9;
  }
  let energy = 0;
  for (const value of samples) {
    energy += value * value;
  }
  const scale = 1 / Math.sqrt(energy);
  return samples.map((value) => value * scale);
}

function floatWav(channels, rate) {
  const frames = channels[0].length;
  const dataBytes = frames * channels.length * 4;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20);
  buffer.writeUInt16LE(channels.length, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * channels.length * 4, 28);
  buffer.writeUInt16LE(channels.length * 4, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (const channel of channels) {
      buffer.writeFloatLE(channel[frame], offset);
      offset += 4;
    }
  }
  return buffer;
}

async function reverb() {
  const left = roomChannel(seeded(2024));
  const right = roomChannel(seeded(4242));
  await writeFile(output("reverb.wav"), floatWav([left, right], REVERB.rate));
}

async function build() {
  await mkdir(output(""), { recursive: true });
  await sharp(LOGO).resize(512, 512).png().toFile(output("logo.png"));
  await embers();
  await reverb();

  console.log("Assets générés dans assets/");
}

await build();
