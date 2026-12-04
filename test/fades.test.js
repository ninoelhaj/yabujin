import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { FADE_IN_SECONDS, musicFadeOutAt, outputLevel, spawnSource } from "../src/media/source.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const RATE = 48000;

function loudness(samples, fromSeconds, toSeconds) {
  const start = Math.floor(fromSeconds * RATE) * 2;
  const end = Math.min(samples.length, Math.floor(toSeconds * RATE) * 2);
  let sum = 0;
  for (let index = start; index < end; index += 1) sum += samples[index] ** 2;
  return Math.sqrt(sum / Math.max(1, end - start));
}

describe("fondus entre les pistes", () => {
  it("ajoute un fondu d'entrée à chaque piste", () => {
    assert.match(outputLevel(1), new RegExp(`afade=t=in:st=0:d=${FADE_IN_SECONDS}$`));
    assert.doesNotMatch(outputLevel(1), /t=out/);
  });

  it("place le fondu de sortie à la fin de la musique ou de la limite", () => {
    assert.equal(musicFadeOutAt({ durationSeconds: 200 }, 600), 198.5);
    assert.equal(musicFadeOutAt({ durationSeconds: 900 }, 600), 598.5);
    assert.equal(musicFadeOutAt({ durationSeconds: null }, 600), 598.5);
    assert.match(outputLevel(0.8, 198.5), /afade=t=out:st=198\.50:d=1\.5$/);
  });

  it("ne fond pas les lives ni les sons trop courts", () => {
    assert.equal(musicFadeOutAt({ durationSeconds: 200, isLive: true }, 600), null);
    assert.equal(musicFadeOutAt({ durationSeconds: 12 }, 600), null);
    assert.equal(musicFadeOutAt({ durationSeconds: null }, Infinity), null);
  });

  it("reprend à la position demandée et garde le fondu de fin au bon moment", { skip: !ffmpeg && "ffmpeg absent" }, async (t) => {
    const folder = temporaryFolder(t);
    const tone = path.join(folder, "son.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=30,volume=0.4", "-ac", "2", tone]);
    const output = path.join(folder, "rendu.nut");
    const track = { durationSeconds: 26, inputs: [{ url: tone, headers: {}, local: true }] };
    const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: 26, gain: 0.6, startAt: 20 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    const raw = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", output, "-map", "0:a:0", "-f", "s16le", "-ac", "2", "-ar", String(RATE), "pipe:1"], { maxBuffer: 64 << 20 });
    const samples = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
    const seconds = samples.length / 2 / RATE;
    assert.ok(Math.abs(seconds - 6) < 0.2, `durée ${seconds} s au lieu de 6 s`);
    const middle = loudness(samples, 2, 3);
    assert.ok(middle > 300, `son trop faible (${middle})`);
    assert.ok(loudness(samples, 5.6, 6) < middle * 0.4, "le fondu de fin doit rester calé sur la vraie fin");
  });

  it("monte en douceur au début et s'éteint à la fin", { skip: !ffmpeg && "ffmpeg absent" }, async (t) => {
    const folder = temporaryFolder(t);
    const tone = path.join(folder, "son.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=24,volume=0.4", "-ac", "2", tone]);
    const output = path.join(folder, "rendu.nut");
    const track = { durationSeconds: 22, inputs: [{ url: tone, headers: {}, local: true }] };
    const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: 22, gain: 0.6 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    const raw = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", output, "-map", "0:a:0", "-f", "s16le", "-ac", "2", "-ar", String(RATE), "pipe:1"], { maxBuffer: 64 << 20 });
    const samples = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
    const middle = loudness(samples, 8, 12);
    assert.ok(middle > 500, `son trop faible au milieu (${middle})`);
    assert.ok(loudness(samples, 0, 0.05) < middle * 0.4, "le début doit monter en fondu");
    assert.ok(loudness(samples, 21.6, 22) < middle * 0.4, "la fin doit s'éteindre en fondu");
  });
});

function channelLevel(samples, channel, fromSeconds, toSeconds) {
  const start = Math.floor(fromSeconds * RATE) * 2 + channel;
  const end = Math.min(samples.length, Math.floor(toSeconds * RATE) * 2);
  let sum = 0;
  let count = 0;
  for (let index = start; index < end; index += 2) {
    sum += samples[index] ** 2;
    count += 1;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

function toneLevel(samples, frequency, fromSeconds, toSeconds) {
  const start = Math.floor(fromSeconds * RATE);
  const end = Math.min(samples.length / 2, Math.floor(toSeconds * RATE));
  const step = (2 * Math.PI * frequency) / RATE;
  let real = 0;
  let imaginary = 0;
  for (let index = start; index < end; index += 1) {
    const mono = (samples[index * 2] + samples[index * 2 + 1]) / 2;
    real += mono * Math.cos(step * index);
    imaginary += mono * Math.sin(step * index);
  }
  return Math.hypot(real, imaginary) / Math.max(1, end - start);
}

function renderAudio(t, track, options) {
  const folder = temporaryFolder(t);
  const output = path.join(folder, "rendu.nut");
  const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, gain: 0.6, ...options }, new AbortController().signal);
  return pipeline(source.stdout, createWriteStream(output)).then(async () => {
    await source.closed;
    const raw = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", output, "-map", "0:a:0", "-f", "s16le", "-ac", "2", "-ar", String(RATE), "pipe:1"], { maxBuffer: 64 << 20 });
    return new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
  });
}

describe("son des musiques", { skip: !ffmpeg && "ffmpeg absent" }, () => {
  it("garde la stéréo d'origine, sans rotation 8D", async (t) => {
    const folder = temporaryFolder(t);
    const left = path.join(folder, "gauche.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=12:c=pink:a=0.25:r=48000:s=7", "-af", "pan=stereo|c0=c0|c1=0*c0", left]);
    const samples = await renderAudio(t, { durationSeconds: 12, inputs: [{ url: left, headers: {}, local: true }] }, { maxSeconds: 12 });
    const levels = [];
    for (let second = 1; second < 10; second += 1) {
      const l = channelLevel(samples, 0, second, second + 1);
      const r = channelLevel(samples, 1, second, second + 1);
      assert.ok(20 * Math.log10(r / l) < -20, `la droite reçoit le son de gauche à ${second} s`);
      levels.push(l);
    }
    const swing = 20 * Math.log10(Math.max(...levels) / Math.min(...levels));
    assert.ok(swing < 1.5, `le son tourne encore (${swing.toFixed(1)} dB d'écart)`);
  });

  it("fond la fin de la musique d'avant dans le début de la suivante", async (t) => {
    const folder = temporaryFolder(t);
    const before = path.join(folder, "avant.wav");
    const after = path.join(folder, "apres.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=20,volume=0.4", "-ac", "2", before]);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=550:d=20,volume=0.4", "-ac", "2", after]);
    const samples = await renderAudio(t, { durationSeconds: 20, inputs: [{ url: after, headers: {}, local: true }] }, {
      maxSeconds: 8,
      blend: { input: { url: before, headers: {}, local: true }, startAt: 12, seconds: 4 },
    });
    const db = (value, reference) => 20 * Math.log10(value / reference);
    assert.ok(db(toneLevel(samples, 550, 0, 0.3), toneLevel(samples, 330, 0, 0.3)) < -15, "le début reste sur la musique d'avant");
    const balances = [[0.5, 1], [1, 1.5], [1.5, 2.5], [2.5, 3], [3, 3.5]].map(([from, to]) => db(toneLevel(samples, 550, from, to), toneLevel(samples, 330, from, to)));
    balances.slice(1).forEach((balance, index) => assert.ok(balance > balances[index], `le fondu doit passer peu à peu à la suivante (${balances.map((value) => value.toFixed(1)).join(" → ")})`));
    assert.ok(db(toneLevel(samples, 330, 4.5, 6), toneLevel(samples, 550, 4.5, 6)) < -30, "la musique d'avant a disparu après le fondu");
    const steady = loudness(samples, 0.05, 0.1);
    for (let window = 0; window < 0.05; window += 0.01) {
      const level = loudness(samples, window, window + 0.01);
      assert.ok(level > steady * 0.7, `trou au début du fondu à ${Math.round(window * 1000)} ms (${Math.round(level)} contre ${Math.round(steady)})`);
    }
  });
});
