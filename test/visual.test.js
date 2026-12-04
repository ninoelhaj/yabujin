import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { spawnSource } from "../src/media/source.js";
import { CANVAS, LAYOUT, prepareVisual } from "../src/media/visual.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const ffprobe = ffmpeg?.replace(/ffmpeg(\.exe)?$/i, (_, extension) => `ffprobe${extension ?? ""}`);
const ready = Boolean(ffmpeg && ffprobe && existsSync(ffprobe));

function probe(file) {
  return JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames", "-of", "json", file], { encoding: "utf8" })).streams;
}

async function render(t, track, seconds, startAt = 0) {
  const folder = temporaryFolder(t);
  const audio = path.join(folder, "son.wav");
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=f=110:d=${startAt + seconds + 1},volume=0.5`, "-ac", "2", audio]);
  const visual = await prepareVisual(track);
  assert.ok(visual, "la scène doit être prête avec ce ffmpeg");
  t.after(() => visual.dispose());
  const output = path.join(folder, "rendu.nut");
  const source = spawnSource({ ...track, inputs: [{ url: audio, headers: {}, local: true }] }, "music", { ffmpegPath: ffmpeg, maxSeconds: startAt + seconds, visual, gain: 0.6, startAt }, new AbortController().signal);
  await pipeline(source.stdout, createWriteStream(output));
  await source.closed;
  assert.equal(source.lastErrors(), "");
  return { streams: probe(output), visual };
}

describe("visualiseur caméra (rendu ffmpeg réel)", { skip: !ready && "ffmpeg ou ffprobe introuvable" }, () => {
  it("rend un titre en 1280×720 à 30 i/s avec le son", async (t) => {
    const { streams, visual } = await render(t, { title: "Artiste - Titre de test (Clip Officiel)", thumbnail: null, durationSeconds: 120, isLive: false }, 3);
    const video = streams.find((stream) => stream.codec_type === "video");
    assert.equal(video.width, CANVAS.width);
    assert.equal(video.height, CANVAS.height);
    assert.ok(Math.abs(Number(video.nb_read_frames) - 3 * CANVAS.fps) <= 3, `images : ${video.nb_read_frames}`);
    assert.ok(streams.some((stream) => stream.codec_type === "audio"));
    assert.ok(visual.spectrum.y + visual.spectrum.height <= CANVAS.height);
    assert.equal(visual.progress, 120);
  });

  it("allume la ligne de paroles au bon moment, même après une reprise, avec la neige", async (t) => {
    const folder = temporaryFolder(t);
    const audio = path.join(folder, "son.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=110:d=14,volume=0.5", "-ac", "2", audio]);
    const lines = [
      { time: 1.5, text: "Première ligne de test bien visible" },
      { time: 4, text: "Deuxième ligne de test" },
      { time: 11, text: "Troisième ligne de test" },
    ];
    const track = { title: "Artiste - Titre", thumbnail: null, durationSeconds: 60, isLive: false, inputs: [{ url: audio, headers: {}, local: true }] };
    const visual = await prepareVisual(track, { lyrics: lines, snow: false });
    t.after(() => visual.dispose());
    assert.equal(visual.lyrics.lines.length, 3);
    const { x, y, width, pitch } = LAYOUT.lyrics;
    const brightness = async (startAt, seconds, at) => {
      const output = path.join(folder, `rendu-${startAt}.nut`);
      const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: startAt + seconds, visual, gain: 0.6, startAt }, new AbortController().signal);
      await pipeline(source.stdout, createWriteStream(output));
      await source.closed;
      assert.equal(source.lastErrors(), "");
      const pixels = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(at), "-i", output, "-frames:v", "1", "-vf", `crop=${width}:${pitch}:${x}:${y},format=gray`, "-f", "rawvideo", "pipe:1"], { maxBuffer: 8 * 1024 * 1024 });
      return pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
    };
    const before = await brightness(0, 4, 0.8);
    const sung = await brightness(0, 4, 3.5);
    assert.ok(sung > before + 8, `ligne allumée : ${before.toFixed(1)} puis ${sung.toFixed(1)}`);
    const resumed = await brightness(8, 2, 1);
    assert.ok(resumed > before + 8, `reprise à 8 s : ${resumed.toFixed(1)}`);

    const snowy = await prepareVisual(track, { lyrics: lines, snow: true });
    t.after(() => snowy.dispose());
    if (snowy.snow) {
      const output = path.join(folder, "neige.nut");
      const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: 2, visual: snowy, gain: 0.6 }, new AbortController().signal);
      await pipeline(source.stdout, createWriteStream(output));
      await source.closed;
      assert.equal(source.lastErrors(), "");
      const video = probe(output).find((stream) => stream.codec_type === "video");
      assert.ok(Math.abs(Number(video.nb_read_frames) - 2 * CANVAS.fps) <= 3, `images : ${video.nb_read_frames}`);
    }
  });

  it("rend l'onde sur la scène de la bannière quand le visualiseur est coupé", async (t) => {
    const folder = temporaryFolder(t);
    const audio = path.join(folder, "son.wav");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=110:d=3,volume=0.5", "-ac", "2", audio]);
    const output = path.join(folder, "scene.nut");
    const track = { title: "Titre", thumbnail: null, durationSeconds: 60, isLive: false, inputs: [{ url: audio, headers: {}, local: true }] };
    const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds: 2, visual: null, gain: 0.6 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    assert.equal(source.lastErrors(), "");
    const streams = probe(output);
    const video = streams.find((stream) => stream.codec_type === "video");
    assert.equal(video.width, 640);
    assert.equal(video.height, 360);
    assert.ok(Number(video.nb_read_frames) >= 25, `images : ${video.nb_read_frames}`);
    assert.ok(streams.some((stream) => stream.codec_type === "audio"));
  });

  it("rend un live sans barre de progression", async (t) => {
    const { streams, visual } = await render(t, { title: "Un live avec un titre beaucoup trop long pour tenir sur une seule ligne du lecteur", thumbnail: null, durationSeconds: null, isLive: true }, 2);
    assert.equal(visual.progress, 0);
    assert.ok(streams.some((stream) => stream.codec_type === "video" && stream.width === CANVAS.width));
  });

  it("reprend au milieu d'un titre avec le chrono et la barre recalés", async (t) => {
    const { streams } = await render(t, { title: "Reprise", thumbnail: null, durationSeconds: 120, isLive: false }, 2, 75);
    const video = streams.find((stream) => stream.codec_type === "video");
    assert.ok(Math.abs(Number(video.nb_read_frames) - 2 * CANVAS.fps) <= 3, `images : ${video.nb_read_frames}`);
    assert.ok(streams.some((stream) => stream.codec_type === "audio"));
  });

  it("efface ses fichiers temporaires", async () => {
    const visual = await prepareVisual({ title: "Nettoyage", thumbnail: null, durationSeconds: 10, isLive: false });
    assert.ok(existsSync(visual.base));
    await visual.dispose();
    assert.equal(existsSync(visual.base), false);
  });
});
