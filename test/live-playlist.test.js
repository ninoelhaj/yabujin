import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { after, before, describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { Resolver } from "../src/media/resolver.js";
import { spawnSource } from "../src/media/source.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const PLAY_LIMIT_MS = 20_000;
const CONTENT_TYPES = Object.freeze({ ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".wav": "audio/wav" });

function chunkedServer(folder, aliases) {
  const server = createServer((request, response) => {
    const route = new URL(request.url, "http://localhost").pathname;
    const name = aliases[route] ?? path.basename(route);
    let body;
    try {
      body = readFileSync(path.join(folder, name));
    } catch {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": CONTENT_TYPES[path.extname(name)] ?? "application/octet-stream" });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    response.write(body);
    response.end();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, url: (route) => `http://127.0.0.1:${server.address().port}${route}` }));
  });
}

async function renderedSeconds(t, track, maxSeconds) {
  const output = path.join(temporaryFolder(t), "rendu.nut");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PLAY_LIMIT_MS);
  const source = spawnSource(track, "music", { ffmpegPath: ffmpeg, maxSeconds, gain: 0.6 }, controller.signal);
  try {
    await Promise.race([pipeline(source.stdout, createWriteStream(output)), source.failure]);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    clearTimeout(timer);
  }
  await source.closed;
  assert.equal(controller.signal.aborted, false, `ffmpeg n'a pas fini en ${PLAY_LIMIT_MS / 1000} s : la playlist tourne en boucle`);
  const raw = execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", output, "-map", "0:a:0", "-f", "s16le", "-ac", "2", "-ar", "48000", "pipe:1"], { maxBuffer: 64 << 20 });
  return raw.length / 4 / 48000;
}

describe("lives HLS servis en morceaux (Kick, Twitch)", { skip: !ffmpeg && "ffmpeg absent" }, () => {
  let folder;
  let site;

  before(async () => {
    folder = mkdtempSync(path.join(tmpdir(), "yabujin-hls-"));
    execFileSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "sine=f=330:d=8,volume=0.4",
      "-ac", "2", "-c:a", "aac",
      "-f", "hls", "-hls_time", "2", "-hls_list_size", "0",
      "-hls_segment_filename", path.join(folder, "morceau%d.ts"),
      path.join(folder, "live.m3u8"),
    ]);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=6,volume=0.4", "-ac", "2", path.join(folder, "son.wav")]);
    site = await chunkedServer(folder, { "/direct": "live.m3u8" });
  });

  after(() => {
    site?.server.close();
    if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("lit une playlist HLS sans boucler sur sa relecture", async (t) => {
    const track = { isLive: true, durationSeconds: null, inputs: [{ url: site.url("/live.m3u8"), headers: {}, local: false, playlist: true }] };
    const seconds = await renderedSeconds(t, track, 4);
    assert.ok(Math.abs(seconds - 4) < 0.3, `durée ${seconds} s au lieu de 4 s`);
  });

  describe("avec le vrai extracteur", () => {
    let resolver;
    let ready = false;

    before(async () => {
      resolver = new Resolver({ pythonPath: process.env.PYTHON_PATH || "python", ytDlpPath: "yt-dlp", ffmpegPath: ffmpeg, videoMaxHeight: 720 });
      ready = (await resolver.init()) && resolver.backend.startsWith("module Python");
    });

    after(() => resolver?.stop());

    it("repère une playlist HLS par son chemin et la joue", async (t) => {
      if (!ready) return t.skip("module Python yt-dlp indisponible");
      const track = await resolver.resolve({ kind: "url", value: site.url("/live.m3u8"), trusted: true }, "music");
      assert.equal(track.inputs.length, 1);
      assert.equal(track.inputs[0].playlist, true);
      const seconds = await renderedSeconds(t, track, 4);
      assert.ok(Math.abs(seconds - 4) < 0.3, `durée ${seconds} s au lieu de 4 s`);
    });

    it("repère une playlist HLS par son protocole quand l'adresse ne finit pas par .m3u8", async (t) => {
      if (!ready) return t.skip("module Python yt-dlp indisponible");
      const track = await resolver.resolve({ kind: "url", value: site.url("/direct"), trusted: true }, "music");
      assert.equal(track.inputs[0].playlist, true);
    });

    it("garde la reconnexion des flux classiques", async (t) => {
      if (!ready) return t.skip("module Python yt-dlp indisponible");
      const track = await resolver.resolve({ kind: "url", value: site.url("/son.wav"), trusted: true }, "music");
      assert.equal(track.inputs[0].playlist, false);
    });
  });
});
