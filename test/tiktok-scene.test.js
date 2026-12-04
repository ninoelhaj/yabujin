import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { spawnSource } from "../src/media/source.js";
import { TIKTOK_TOPICS } from "../src/media/tiktok-feed.js";
import { TIKTOK_BOX, ageLabel, captionText, fitClip, prepareTikTokScene, viewsLabel } from "../src/media/tiktok-scene.js";
import { CANVAS } from "../src/media/visual.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const ffprobe = ffmpeg?.replace(/ffmpeg(\.exe)?$/i, (_, extension) => `ffprobe${extension ?? ""}`);
const ready = Boolean(ffmpeg && ffprobe && existsSync(ffprobe));

describe("textes de la scène TikTok", () => {
  it("retire les hashtags d'une vraie légende", () => {
    assert.equal(captionText("Une petite histoire 😂 #France #PourToi"), "Une petite histoire 😂");
  });
  it("garde trois hashtags quand il n'y a que ça", () => {
    assert.equal(captionText("#Sketch #TikTokFrance #PourToi #HumourFrance #viral"), "#Sketch #TikTokFrance #PourToi");
  });
  it("écrit les vues à la française", () => {
    assert.equal(viewsLabel(3_200_000), "3,2 M vues");
    assert.equal(viewsLabel(20_400), "20 k vues");
    assert.equal(viewsLabel(1), "1 vue");
    assert.equal(viewsLabel(0), null);
  });
  it("écrit l'ancienneté", () => {
    const now = Date.UTC(2026, 10, 27);
    assert.equal(ageLabel(now - 5 * 60_000, now), "il y a 5 min");
    assert.equal(ageLabel(now - 3 * 3_600_000, now), "il y a 3 h");
    assert.equal(ageLabel(now - 19 * 86_400_000, now), "il y a 19 j");
    assert.equal(ageLabel(now - 800 * 86_400_000, now), "il y a 2 ans");
  });
});

describe("cadrage de la vidéo", () => {
  it("place une vidéo verticale en pleine hauteur", () => {
    const fit = fitClip(576, 1024);
    assert.equal(fit.height, TIKTOK_BOX.height);
    assert.equal(fit.width, 378);
    assert.equal(fit.x, TIKTOK_BOX.x + (TIKTOK_BOX.width - 378) / 2);
  });
  it("place une vidéo horizontale en pleine largeur", () => {
    const fit = fitClip(1280, 720);
    assert.equal(fit.width, TIKTOK_BOX.width);
    assert.equal(fit.height, 252);
  });
  it("suppose du 9:16 sans dimensions", () => assert.equal(fitClip(null, null).height, TIKTOK_BOX.height));
});

describe("scène TikTok (rendu ffmpeg réel)", { skip: !ready && "ffmpeg ou ffprobe introuvable" }, () => {
  it("rend un clip vertical en 1280×720 à 30 i/s avec le son", async (t) => {
    const folder = temporaryFolder(t);
    const file = path.join(folder, "clip.mp4");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=576x1024:r=30:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
    const topic = TIKTOK_TOPICS.find((entry) => entry.id === "humour");
    const clip = { handle: "test.compte", title: "Une vidéo de test #humour", views: 12_345, createdAt: Date.now() - 3_600_000, duration: 3, width: 576, height: 1024 };
    const scene = await prepareTikTokScene(clip, topic, folder);
    const output = path.join(folder, "rendu.nut");
    const source = spawnSource({ title: clip.title, inputs: [{ url: file, headers: {}, local: true }] }, "tiktok", { ffmpegPath: ffmpeg, maxSeconds: 3, visual: scene, gain: 0.6 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    assert.equal(source.lastErrors(), "");
    const streams = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames", "-of", "json", output], { encoding: "utf8" })).streams;
    const video = streams.find((stream) => stream.codec_type === "video");
    assert.equal(video.width, CANVAS.width);
    assert.equal(video.height, CANVAS.height);
    assert.ok(Math.abs(Number(video.nb_read_frames) - 90) <= 3, `images : ${video.nb_read_frames}`);
    assert.ok(streams.some((stream) => stream.codec_type === "audio"));
  });

  it("coupe un reportage trop long avec un fondu au noir", async (t) => {
    const folder = temporaryFolder(t);
    const file = path.join(folder, "actu.mp4");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=576x1024:r=30:d=4", "-f", "lavfi", "-i", "sine=f=330:d=4", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
    const topic = TIKTOK_TOPICS.find((entry) => entry.id === "actu");
    const clip = { handle: "infos", title: "Un reportage", views: 10, createdAt: Date.now(), duration: 2, cut: true, width: 576, height: 1024 };
    const scene = await prepareTikTokScene(clip, topic, folder);
    assert.equal(scene.fadeOutAt, 1.4);
    const output = path.join(folder, "coupe.nut");
    const source = spawnSource({ inputs: [{ url: file, headers: {}, local: true }] }, "tiktok", { ffmpegPath: ffmpeg, maxSeconds: 2, visual: scene, gain: 0.6 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    assert.equal(source.lastErrors(), "");
    const frames = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "json", output], { encoding: "utf8" })).streams[0].nb_read_frames;
    assert.ok(Math.abs(Number(frames) - 60) <= 3, `images : ${frames}`);
    const last = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-sseof", "-0.05", "-i", output, "-frames:v", "1", "-vf", "scale=1:1:flags=area,format=gray", "-f", "rawvideo", "-"]);
    assert.ok(last[0] < 40, `dernière image trop claire : ${last[0]}`);
  });
});
