import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Handoff, OPUS_SILENCE } from "../src/media/handoff.js";

function fakeTimers() {
  const scheduled = new Map();
  let next = 1;
  return {
    timers: {
      set: (action, milliseconds) => {
        const id = next++;
        scheduled.set(id, { action, milliseconds });
        return id;
      },
      clear: (id) => scheduled.delete(id),
    },
    get count() {
      return scheduled.size;
    },
    fire() {
      for (const [id, { action }] of [...scheduled]) {
        scheduled.delete(id);
        action();
      }
    },
  };
}

function fakeMedia(log, name) {
  return {
    webRtcParams: { audioSsrc: 1, videoSsrc: 2 },
    setSpeaking: (speaking) => log.push(`${name}:speaking:${speaking}`),
    setVideoAttributes: (enabled, attributes) => log.push(`${name}:attributes:${enabled}${attributes ? `:${attributes.width}` : ""}`),
  };
}

function fakeConn(log, name) {
  const sent = [];
  return {
    sent,
    ready: true,
    mediaConnection: fakeMedia(log, name),
    setPacketizer(codec) {
      log.push(`${name}:packetizer:${codec}`);
      return this;
    },
    sendAudioFrame: (frame) => sent.push(["audio", frame]),
    sendVideoFrame: (frame) => sent.push(["video", frame]),
  };
}

function fakeStreamer() {
  const log = [];
  const voiceConn = fakeConn(log, "voix");
  const streamer = {
    log,
    voiceConn,
    created: [],
    voiceConnection: { webRtcConn: voiceConn, streamConnection: undefined },
    signalVideo: (enabled) => log.push(`camera:${enabled}`),
    stopStream() {
      log.push("live:stop");
      streamer.voiceConnection.streamConnection = undefined;
    },
    async createStream() {
      const conn = fakeConn(log, `live${streamer.created.length + 1}`);
      streamer.created.push(conn);
      streamer.voiceConnection.streamConnection = { webRtcConn: conn };
      log.push("live:create");
      return conn;
    },
  };
  return streamer;
}

const ATTRIBUTES = { width: 1280, height: 720, fps: 30 };

function playCamera(transport) {
  transport.signalVideo(true);
  const conn = transport.voiceConnection.webRtcConn;
  conn.setPacketizer("H264");
  conn.mediaConnection.setSpeaking(true);
  conn.mediaConnection.setVideoAttributes(true, ATTRIBUTES);
  return conn;
}

function stopCamera(transport, conn) {
  transport.signalVideo(false);
  conn.mediaConnection.setSpeaking(false);
  conn.mediaConnection.setVideoAttributes(false);
}

async function playLive(transport, attributes = ATTRIBUTES) {
  const conn = await transport.createStream();
  conn.setPacketizer("H264");
  conn.mediaConnection.setSpeaking(true);
  conn.mediaConnection.setVideoAttributes(true, attributes);
  return conn;
}

function stopLive(transport, conn) {
  transport.stopStream();
  conn.mediaConnection.setSpeaking(false);
  conn.mediaConnection.setVideoAttributes(false);
}

const instant = () => Promise.resolve();

describe("relais entre deux pistes", () => {
  it("garde la caméra allumée quand une piste en suit une autre", () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const first = handoff.open("camera");
    stopCamera(first.transport, playCamera(first.transport));
    assert.equal(clock.count, 1);
    assert.equal(handoff.pending.length, 3);
    const second = handoff.open("camera");
    playCamera(second.transport);
    assert.deepEqual(streamer.log, [
      "camera:true",
      "voix:packetizer:H264",
      "voix:speaking:true",
      "voix:attributes:true:1280",
      "voix:packetizer:H264",
    ]);
    assert.equal(clock.count, 0);
    assert.deepEqual(handoff.pending, []);
  });

  it("éteint vraiment la caméra si rien ne suit avant la fin du délai", () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const { transport } = handoff.open("camera");
    stopCamera(transport, playCamera(transport));
    clock.fire();
    assert.deepEqual(streamer.log.slice(-3), ["camera:false", "voix:speaking:false", "voix:attributes:false"]);
    assert.deepEqual(handoff.pending, []);
  });

  it("settle coupe tout de suite (départ du vocal, file vide)", () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const { transport } = handoff.open("camera");
    stopCamera(transport, playCamera(transport));
    handoff.settle();
    assert.equal(clock.count, 0);
    assert.ok(streamer.log.includes("camera:false"));
    handoff.settle();
    assert.equal(streamer.log.filter((entry) => entry === "camera:false").length, 1);
  });

  it("renvoie les dimensions vidéo seulement si elles changent", () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const first = handoff.open("camera");
    stopCamera(first.transport, playCamera(first.transport));
    const second = handoff.open("camera");
    second.transport.signalVideo(true);
    const conn = second.transport.voiceConnection.webRtcConn;
    conn.mediaConnection.setSpeaking(true);
    conn.mediaConnection.setVideoAttributes(true, { width: 640, height: 360, fps: 30 });
    assert.equal(streamer.log.at(-1), "voix:attributes:true:640");
  });

  it("garde le même Go Live entre deux pistes", async () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    let ready = 0;
    const first = handoff.open("go-live", { onReady: () => { ready += 1; } });
    stopLive(first.transport, await playLive(first.transport));
    const second = handoff.open("go-live", { onReady: () => { ready += 1; } });
    await playLive(second.transport);
    assert.equal(streamer.created.length, 1);
    assert.equal(ready, 2);
    assert.ok(!streamer.log.includes("live:stop"));
    assert.deepEqual(handoff.pending, []);
  });

  it("recrée le Go Live si l'ancien n'est plus connecté", async () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const first = handoff.open("go-live");
    const conn = await playLive(first.transport);
    stopLive(first.transport, conn);
    streamer.created[0].ready = false;
    const second = handoff.open("go-live");
    await playLive(second.transport);
    assert.equal(streamer.created.length, 2);
    assert.deepEqual(streamer.log.filter((entry) => entry.startsWith("live:")), ["live:create", "live:stop", "live:create"]);
    assert.ok(streamer.log.includes("live2:speaking:true"));
  });

  it("ferme la caméra en attente quand la piste suivante passe en Go Live", async () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const camera = handoff.open("camera");
    stopCamera(camera.transport, playCamera(camera.transport));
    handoff.open("go-live");
    assert.ok(streamer.log.includes("camera:false"));
    assert.deepEqual(handoff.pending, []);
  });

  it("libère le Go Live si sa création échoue", async () => {
    const streamer = fakeStreamer();
    const handoff = new Handoff(streamer, { timers: fakeTimers().timers, wait: instant });
    const { transport } = handoff.open("go-live", {
      createStream: () => Promise.reject(new Error("refusé")),
    });
    await assert.rejects(transport.createStream(), /refusé/);
    assert.ok(streamer.log.includes("live:stop"));
  });

  it("coupe le son restant de l'ancienne piste et termine par du silence", async () => {
    const streamer = fakeStreamer();
    const handoff = new Handoff(streamer, { timers: fakeTimers().timers, wait: instant });
    const link = handoff.open("camera");
    const conn = playCamera(link.transport);
    conn.sendAudioFrame(Buffer.from([1]), 20);
    conn.sendVideoFrame(Buffer.from([2]), 33);
    await link.close();
    conn.sendAudioFrame(Buffer.from([3]), 20);
    conn.sendVideoFrame(Buffer.from([4]), 33);
    const sent = streamer.voiceConn.sent;
    assert.equal(sent.length, 7);
    assert.deepEqual(sent.slice(2).map(([kind, frame]) => [kind, frame]), Array(5).fill(["audio", OPUS_SILENCE]));
    await link.close();
    assert.equal(sent.length, 7);
  });

  it("ne fait rien à la fermeture si la piste n'a jamais démarré", async () => {
    const streamer = fakeStreamer();
    const handoff = new Handoff(streamer, { timers: fakeTimers().timers, wait: instant });
    await handoff.open("camera").close();
    assert.deepEqual(streamer.voiceConn.sent, []);
  });
});

describe("bascule du fondu enchaîné", () => {
  it("compte le son envoyé et coupe pile au moment demandé", () => {
    const streamer = fakeStreamer();
    const handoff = new Handoff(streamer, { timers: fakeTimers().timers, wait: instant });
    const link = handoff.open("camera");
    const conn = playCamera(link.transport);
    const reached = [];
    link.cutAt(60, () => {
      reached.push(link.sentMs);
      return true;
    });
    for (let frame = 0; frame < 5; frame += 1) {
      conn.sendAudioFrame(Buffer.from([frame]), 20);
      conn.sendVideoFrame(Buffer.from([frame]), 33);
    }
    assert.deepEqual(reached, [60]);
    assert.equal(link.sentMs, 60);
    assert.deepEqual(streamer.voiceConn.sent.filter(([kind]) => kind === "audio").map(([, frame]) => frame[0]), [0, 1, 2]);
    assert.deepEqual(streamer.voiceConn.sent.filter(([kind]) => kind === "video").map(([, frame]) => frame[0]), [0, 1]);
  });

  it("laisse jouer la piste si le fondu est refusé au dernier moment", () => {
    const streamer = fakeStreamer();
    const handoff = new Handoff(streamer, { timers: fakeTimers().timers, wait: instant });
    const link = handoff.open("camera");
    const conn = playCamera(link.transport);
    link.cutAt(40, () => false);
    for (let frame = 0; frame < 4; frame += 1) conn.sendAudioFrame(Buffer.from([frame]), 20);
    assert.equal(link.sentMs, 80);
    assert.equal(streamer.voiceConn.sent.length, 4);
  });

  it("passe la main sans silence ni caméra éteinte", async () => {
    const streamer = fakeStreamer();
    const clock = fakeTimers();
    const handoff = new Handoff(streamer, { timers: clock.timers, wait: instant });
    const first = handoff.open("camera");
    const firstConn = playCamera(first.transport);
    first.cutAt(20, () => true);
    firstConn.sendAudioFrame(Buffer.from([1]), 20);
    const second = handoff.open("camera");
    stopCamera(first.transport, firstConn);
    const secondConn = playCamera(second.transport);
    await first.close();
    secondConn.sendAudioFrame(Buffer.from([2]), 20);
    clock.fire();
    assert.deepEqual(streamer.voiceConn.sent.map(([, frame]) => frame[0]), [1, 2]);
    assert.ok(!streamer.log.includes("camera:false"));
    assert.ok(!streamer.log.includes("voix:speaking:false"));
  });
});
