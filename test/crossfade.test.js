import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { OPUS_SILENCE } from "../src/media/handoff.js";
import { Player } from "../src/player.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const TRACK_SECONDS = 31;
const CROSSFADE_SECONDS = 6;
const START_AT = 21;
const SWITCH_AFTER_MS = (TRACK_SECONDS - CROSSFADE_SECONDS - START_AT) * 1000;

function tone(folder, name, frequency) {
  const file = path.join(folder, `${name}.wav`);
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=f=${frequency}:d=${TRACK_SECONDS},volume=0.4`, "-ac", "2", "-ar", "48000", file]);
  return file;
}

function item(file, title, startAt = 0) {
  return {
    mode: "music",
    request: { kind: "file", value: file, trusted: true },
    requester: { id: "owner", name: "owner" },
    track: { title, durationSeconds: TRACK_SECONDS, isLive: false, inputs: [{ url: file, headers: {}, local: true }], resolvedAt: Date.now() },
    startAt,
  };
}

function recordingStreamer() {
  const log = { audio: [], video: 0, events: [] };
  const conn = {
    setPacketizer() {
      return this;
    },
    sendAudioFrame(frame, frametime) {
      log.audio.push({ at: performance.now(), ms: frametime, silent: Buffer.compare(Buffer.from(frame), OPUS_SILENCE) === 0 });
    },
    sendVideoFrame() {
      log.video += 1;
    },
    mediaConnection: {
      setSpeaking: (speaking) => log.events.push(`speaking:${speaking}`),
      setVideoAttributes: (enabled) => log.events.push(`attributes:${enabled}`),
    },
  };
  return {
    log,
    streamer: {
      voiceConnection: { webRtcConn: conn },
      signalVideo: (enabled) => log.events.push(`camera:${enabled}`),
      createStream: async () => conn,
      stopStream: () => log.events.push("live:stop"),
      setStreamPreview: async () => {},
    },
  };
}

function waitFor(check, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`attente dépassée (${timeoutMs} ms)`));
      }
    }, 20);
  });
}

describe("fondu enchaîné entre deux musiques", { skip: !ffmpeg && "ffmpeg absent" }, () => {
  it("lance la musique suivante avant la fin, sans trou ni caméra coupée", async (t) => {
    const folder = temporaryFolder(t);
    const first = item(tone(folder, "premier", 330), "premier", START_AT);
    const second = item(tone(folder, "second", 550), "second");
    const { log, streamer } = recordingStreamer();
    const starts = [];
    const ends = [];
    const errors = [];
    const player = new Player({
      streamer,
      resolver: {},
      media: { ffmpegPath: ffmpeg, musicDisplay: "camera", musicVisualizer: false, crossfadeSeconds: CROSSFADE_SECONDS, audioBitrateKbps: 128, prefetchAhead: 0 },
      limits: { defaultVolume: 60, maxQueue: 5, idleLeaveSeconds: 60, maxTrackMinutes: 180 },
      hooks: {
        onStart: (entry) => starts.push({ title: entry.track.title, at: performance.now() }),
        onEnd: (entry) => ends.push(entry.track.title),
        onError: (_entry, error) => errors.push(error.message),
        onAbort: (_entry, error) => errors.push(error.message),
        onRetry: (_entry, error) => errors.push(error.message),
      },
      encoder: {},
    });
    t.after(() => player.stop());
    player.enqueue([first, second]);
    await waitFor(() => log.audio.length > 0, 15_000);
    const firstFrame = log.audio[0].at;
    await waitFor(() => starts.length === 2 || errors.length > 0, SWITCH_AFTER_MS + 10_000);
    assert.deepEqual(errors, []);
    await waitFor(() => log.audio.length > 0 && log.audio.at(-1).at - starts[1].at > 1_500, 10_000);
    const beforeStop = log.audio.slice();
    const cameraBeforeStop = log.events.slice();
    player.stop();

    assert.deepEqual(starts.map((entry) => entry.title), ["premier", "second"]);
    assert.deepEqual(ends, ["premier"]);
    const switchedAfter = starts[1].at - firstFrame;
    assert.ok(switchedAfter > SWITCH_AFTER_MS - 300 && switchedAfter < SWITCH_AFTER_MS + 1_500, `bascule après ${Math.round(switchedAfter)} ms au lieu d'environ ${SWITCH_AFTER_MS} ms`);
    const around = beforeStop.filter((frame) => Math.abs(frame.at - (firstFrame + SWITCH_AFTER_MS)) < 1_500);
    let widestGap = 0;
    for (let index = 1; index < around.length; index += 1) widestGap = Math.max(widestGap, around[index].at - around[index - 1].at);
    assert.ok(widestGap < 150, `trou de ${Math.round(widestGap)} ms dans le son au moment du fondu`);
    assert.equal(beforeStop.filter((frame) => frame.silent).length, 0, "aucune trame de silence pendant le fondu");
    assert.ok(!cameraBeforeStop.includes("camera:false"), "la caméra reste allumée");
    assert.ok(!cameraBeforeStop.includes("speaking:false"), "le bot reste en train de parler");
    assert.ok(log.video > 0);
  });
});
