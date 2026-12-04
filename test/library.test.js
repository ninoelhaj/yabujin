import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { ActionError, createActions, voiceChannelFor } from "../src/dashboard/actions.js";
import { Journal } from "../src/dashboard/journal.js";
import { cleanFileName, createLibrary, mediaKind } from "../src/dashboard/library.js";
import { createDashboard } from "../src/dashboard/server.js";
import { parseDuration } from "../src/media/resolver.js";
import { MEMBER, OWNER, PROJECT_ROOT, temporaryFolder } from "./helpers.js";

function makeLibrary(t, maxUploadBytes) {
  const folder = temporaryFolder(t);
  const music = path.join(folder, "Musique");
  mkdirSync(path.join(music, "Rap", "Vieux"), { recursive: true });
  writeFileSync(path.join(music, "On smoke clip officiel.mp3"), "son");
  writeFileSync(path.join(music, "Rap", "Vieux", "Classique.flac"), "son");
  writeFileSync(path.join(music, "Rap", "notes.txt"), "pas un son");
  writeFileSync(path.join(folder, "secret.mp3"), "hors bibliothèque");
  const library = createLibrary({ roots: [{ id: "musique", label: "Dossier Musique", dir: music }], uploadDir: path.join(folder, "envois"), maxUploadBytes });
  return { library, folder, music };
}

describe("bibliothèque du dashboard", () => {
  it("reconnaît les formats audio et vidéo", () => {
    assert.equal(mediaKind("son.MP3"), "music");
    assert.equal(mediaKind("clip.mkv"), "video");
    assert.equal(mediaKind("script.js"), null);
    assert.equal(mediaKind("pas-d-extension"), null);
  });

  it("lit la durée d'un fichier local dans la sortie de ffmpeg", () => {
    assert.equal(parseDuration("  Duration: 00:06:12.40, start: 0.025011, bitrate: 192 kb/s"), 372.4);
    assert.equal(parseDuration("Duration: 01:00:00.00"), 3600);
    assert.equal(parseDuration("Duration: N/A, bitrate: N/A"), null);
    assert.equal(parseDuration(""), null);
  });

  it("nettoie les noms de fichiers envoyés", () => {
    assert.equal(cleanFileName("On smoke: clip <officiel>.mp3"), "On smoke clip officiel.mp3");
    assert.equal(cleanFileName("..\\..\\Windows\\win.mp3"), "win.mp3");
    assert.equal(cleanFileName("../../etc/passwd.mp3"), "passwd.mp3");
    assert.equal(cleanFileName("CON.mp3"), null);
    assert.equal(cleanFileName("virus.exe"), null);
    assert.equal(cleanFileName("...mp3"), null);
  });

  it("liste les sons des sous-dossiers, sans les autres fichiers", async (t) => {
    const { library } = makeLibrary(t);
    const [music, uploads] = await library.list();
    assert.equal(music.id, "musique");
    assert.deepEqual(music.files.map((file) => file.id).sort(), ["musique/On smoke clip officiel.mp3", "musique/Rap/Vieux/Classique.flac"]);
    assert.equal(music.files.find((file) => file.name === "Classique.flac").folder, "Rap/Vieux");
    assert.equal(music.removable, false);
    assert.equal(uploads.removable, true);
    assert.deepEqual(uploads.files, []);
  });

  it("ne sort jamais de ses dossiers", async (t) => {
    const { library, music } = makeLibrary(t);
    assert.equal((await library.resolve("musique/On smoke clip officiel.mp3")).file, path.join(music, "On smoke clip officiel.mp3"));
    for (const id of ["musique/../secret.mp3", "musique/Rap/../../secret.mp3", "inconnu/son.mp3", "musique/", "musique/Rap/notes.txt", `musique/${path.join(music, "On smoke clip officiel.mp3")}`, "musique/absent.mp3"]) {
      await assert.rejects(library.resolve(id), ActionError, id);
    }
  });

  it("enregistre un envoi sous un nom propre et unique", async (t) => {
    const { library, folder } = makeLibrary(t);
    const first = await library.save("mon son.mp3", Readable.from([Buffer.from("abc")]));
    const second = await library.save("mon son.mp3", Readable.from([Buffer.from("def")]));
    assert.equal(first.id, "envois/mon son.mp3");
    assert.equal(second.name, "mon son (2).mp3");
    assert.equal(readFileSync(path.join(folder, "envois", "mon son (2).mp3"), "utf8"), "def");
    assert.equal((await library.list())[1].files.length, 2);
  });

  it("refuse un envoi trop lourd sans laisser de morceau", async (t) => {
    const { library, folder } = makeLibrary(t, 4);
    await assert.rejects(library.save("gros.mp3", Readable.from([Buffer.from("abc"), Buffer.from("def")])), /trop lourd/);
    await assert.rejects(library.save("gros.mp3", Readable.from([]), 99), /trop lourd/);
    await assert.rejects(library.save("vide.mp3", Readable.from([])), /vide/);
    await assert.rejects(library.save("page.html", Readable.from([Buffer.from("x")])), /Formats/);
    assert.deepEqual(readdirSync(path.join(folder, "envois")), []);
  });

  it("ne supprime que les fichiers envoyés depuis le dashboard", async (t) => {
    const { library, music, folder } = makeLibrary(t);
    const saved = await library.save("a.mp3", Readable.from([Buffer.from("x")]));
    await assert.rejects(library.remove("musique/On smoke clip officiel.mp3"), /Seuls/);
    assert.ok(existsSync(path.join(music, "On smoke clip officiel.mp3")));
    assert.equal(await library.remove(saved.id), "a.mp3");
    assert.ok(!existsSync(path.join(folder, "envois", "a.mp3")));
  });
});

function fakeWorker({ inVoice = false, ownerChannel = null } = {}) {
  const calls = [];
  const queue = [];
  const player = {
    calls,
    queue,
    current: null,
    channelId: inVoice ? "salon" : null,
    room: 10,
    paused: false,
    seekable: true,
    async connect(channel) {
      calls.push(["connect", channel.id]);
      this.channelId = channel.id;
    },
    enqueue(items, options) {
      calls.push(["enqueue", items.length, Boolean(options?.front)]);
      if (options?.front) queue.unshift(...items);
      else queue.push(...items);
      if (!this.current) this.current = queue.shift();
      return { added: items.length, position: this.current === items[0] ? 0 : queue.indexOf(items[0]) + 1 };
    },
    skip() {
      calls.push(["skip"]);
      this.current = queue.shift() ?? null;
      return true;
    },
    seek(seconds) {
      calls.push(["seek", seconds]);
      return true;
    },
    pause() {
      calls.push(["pause"]);
      this.paused = true;
      return true;
    },
    resume() {
      calls.push(["resume"]);
      const was = this.paused;
      this.paused = false;
      return was;
    },
    idleSoon() {
      calls.push(["idleSoon"]);
    },
  };
  const channels = new Map(inVoice ? [["salon", { id: "salon" }]] : []);
  const guild = { id: "serveur", voiceStates: { cache: new Map(ownerChannel ? [[OWNER, { channel: ownerChannel }]] : []) } };
  const client = { channels: { cache: channels }, guilds: { cache: new Map([["serveur", guild]]) } };
  return { index: 0, label: "compte 1", player, client };
}

function fakeResolver() {
  const seen = [];
  return {
    seen,
    async expand(request, mode, take) {
      seen.push({ request, mode, take });
      const title = request.kind === "file" ? path.basename(request.value) : `Résultat ${request.value}`;
      return { title: null, items: [{ request, track: { title, durationSeconds: 200 } }] };
    },
  };
}

function actionsFor(worker, library = null) {
  const resolver = fakeResolver();
  const actions = createActions({
    fleet: { workers: [worker] },
    access: {},
    guard: {},
    screen: { event() {} },
    maxVolume: 200,
    resolver,
    library,
    limits: { maxQueue: 50, maxPlaylistItems: 25, maxQueryLength: 300 },
    ownerIds: [OWNER],
  });
  return { actions, resolver };
}

describe("lecture depuis le dashboard", () => {
  it("trouve le vocal de l'owner quand le bot n'y est pas", async () => {
    const channel = { id: "vocal-owner" };
    assert.equal(await voiceChannelFor(fakeWorker({ ownerChannel: channel }), [OWNER]), channel);
    assert.equal(await voiceChannelFor(fakeWorker({ ownerChannel: channel }), [OWNER], ["autre-serveur"], { syncMs: 0 }), null);
    assert.equal(await voiceChannelFor(fakeWorker(), [OWNER], [], { syncMs: 0 }), null);
    assert.equal((await voiceChannelFor(fakeWorker({ inVoice: true }), [OWNER])).id, "salon");
  });

  function groupCall({ ownerInCall = false, answerAfterMs = null, members = [OWNER, MEMBER] } = {}) {
    const worker = fakeWorker();
    const group = { id: "groupe-mp", type: "GROUP_DM", lastMessageId: "1300000000000000000", recipients: new Map(members.map((id) => [id, { id }])) };
    const other = { id: "mp-autre", type: "DM", lastMessageId: "1200000000000000000", recipient: { id: MEMBER } };
    worker.client.channels.cache.set(group.id, group);
    worker.client.channels.cache.set(other.id, other);
    const states = new Map(ownerInCall ? [[OWNER, { channelId: group.id }]] : []);
    const asked = [];
    worker.client.voiceStates = { cache: states };
    worker.client.ws = {
      broadcast(packet) {
        asked.push(packet.d.channel_id);
        if (answerAfterMs !== null && packet.d.channel_id === group.id) setTimeout(() => states.set(OWNER, { channelId: group.id }), answerAfterMs);
      },
    };
    return { worker, group, asked };
  }

  it("trouve l'owner dans un appel de groupe en MP", async () => {
    const { worker, group, asked } = groupCall({ ownerInCall: true });
    assert.equal(await voiceChannelFor(worker, [OWNER]), group);
    assert.deepEqual(asked, []);
  });

  it("demande l'état des appels à Discord quand le bot ne le connaît pas encore", async () => {
    const { worker, group, asked } = groupCall({ answerAfterMs: 50 });
    assert.equal(await voiceChannelFor(worker, [OWNER]), group);
    assert.deepEqual(asked, ["groupe-mp"]);
  });

  it("ignore les appels privés si ALLOW_PRIVATE_CALLS est coupé, et les MP sans l'owner", async () => {
    const off = groupCall({ ownerInCall: true });
    assert.equal(await voiceChannelFor(off.worker, [OWNER], [], { privateCalls: false }), null);
    const stranger = groupCall({ members: [MEMBER] });
    assert.equal(await voiceChannelFor(stranger.worker, [OWNER], [], { syncMs: 0 }), null);
    assert.deepEqual(stranger.asked, []);
  });

  it("lance un son dans l'appel de groupe depuis le panneau", async () => {
    const { worker } = groupCall({ ownerInCall: true });
    const { actions } = actionsFor(worker);
    assert.match(await actions.run("player.play", { account: 0, query: "8ruki", mode: "music" }), /Lecture/);
    assert.deepEqual(worker.player.calls[0], ["connect", "groupe-mp"]);
  });

  it("refuse de jouer si personne n'est en vocal", async () => {
    const { actions } = actionsFor(fakeWorker());
    await assert.rejects(actions.run("player.play", { account: 0, query: "8ruki" }), /Rejoins un salon vocal ou un appel/);
  });

  it("montre la vraie raison d'un échec de lecture, mais garde les bugs pour la console", async () => {
    const worker = fakeWorker({ inVoice: true });
    const { actions, resolver } = actionsFor(worker);
    resolver.expand = async () => {
      throw new Error("Ce live est hors ligne pour le moment.");
    };
    await assert.rejects(actions.run("player.play", { account: 0, query: "twitch:absent" }), (error) => error instanceof ActionError && error.message === "Ce live est hors ligne pour le moment.");
    assert.deepEqual(worker.player.calls.at(-1), ["idleSoon"]);
    resolver.expand = async () => {
      throw new TypeError("x is not a function");
    };
    await assert.rejects(actions.run("player.play", { account: 0, query: "8ruki" }), (error) => !(error instanceof ActionError) && error instanceof TypeError);
  });

  it("rejoint le vocal de l'owner et lance une recherche", async () => {
    const worker = fakeWorker({ ownerChannel: { id: "vocal-owner" } });
    const { actions, resolver } = actionsFor(worker);
    const message = await actions.run("player.play", { account: 0, query: "8ruki", now: false });
    assert.equal(message, "Lecture : Résultat 8ruki");
    assert.deepEqual(resolver.seen[0], { request: { kind: "search", value: "8ruki", trusted: true }, mode: "music", take: 10 });
    assert.deepEqual(worker.player.calls[0], ["connect", "vocal-owner"]);
    assert.equal(worker.player.current.requester.name, "dashboard");
    assert.equal(worker.player.current.channel, null);
  });

  it("« jouer maintenant » passe devant la file et coupe le titre en cours", async () => {
    const worker = fakeWorker({ inVoice: true });
    const { actions } = actionsFor(worker);
    await actions.run("player.play", { account: 0, query: "premier" });
    await actions.run("player.play", { account: 0, query: "second" });
    assert.equal(worker.player.queue.length, 1);
    const message = await actions.run("player.play", { account: 0, query: "https://open.spotify.com/track/abc", mode: "video", now: true });
    assert.match(message, /^Lecture/);
    assert.equal(worker.player.current.track.title, "Résultat https://open.spotify.com/track/abc");
    assert.equal(worker.player.current.mode, "video");
    assert.ok(worker.player.calls.some(([name]) => name === "skip"));
  });

  it("joue un fichier de la bibliothèque, en vidéo si c'en est une", async (t) => {
    const { library, music } = makeLibrary(t);
    writeFileSync(path.join(music, "clip.mp4"), "video");
    const worker = fakeWorker({ inVoice: true });
    const { actions, resolver } = actionsFor(worker, library);
    await actions.run("player.playFile", { account: 0, file: "musique/clip.mp4", now: true });
    assert.deepEqual(resolver.seen[0].request, { kind: "file", value: path.join(music, "clip.mp4"), trusted: true });
    assert.equal(resolver.seen[0].mode, "video");
    await assert.rejects(actions.run("player.playFile", { account: 0, file: "musique/../secret.mp3" }), ActionError);
  });

  it("avance, recule et met en pause", async () => {
    const worker = fakeWorker({ inVoice: true });
    const { actions } = actionsFor(worker);
    await assert.rejects(actions.run("player.seek", { account: 0, seconds: 30 }), /Rien en lecture/);
    worker.player.current = { track: { title: "Son" } };
    assert.equal(await actions.run("player.seek", { account: 0, seconds: 95.4 }), "Lecture à 1:35.");
    await assert.rejects(actions.run("player.seek", { account: 0, seconds: -3 }), /Position invalide/);
    await assert.rejects(actions.run("player.seek", { account: 0, seconds: "abc" }), /Position invalide/);
    assert.equal(await actions.run("player.pause", { account: 0 }), "En pause.");
    assert.equal(await actions.run("player.pause", { account: 0 }), "Déjà en pause.");
    assert.equal(await actions.run("player.resume", { account: 0 }), "Lecture reprise.");
    await assert.rejects(actions.run("player.resume", { account: 0 }), /Rien en pause/);
    worker.player.seekable = false;
    await assert.rejects(actions.run("player.seek", { account: 0, seconds: 10 }), /direct/);
  });
});

describe("envoi de fichiers au dashboard", () => {
  const port = 49_500 + Math.floor(Math.random() * 400);
  const host = `127.0.0.1:${port}`;

  function call({ method = "GET", route, headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
      const outgoing = request({ host: "127.0.0.1", port, method, path: route, headers: { host, ...headers } }, (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode, json: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") }));
      });
      outgoing.on("error", reject);
      if (body !== null) outgoing.write(body);
      outgoing.end();
    });
  }

  it("reçoit un mp3, le liste, et refuse les envois piégés", async (t) => {
    const { library, folder } = makeLibrary(t, 64);
    const panel = createDashboard({
      port,
      keyFile: path.join(folder, "dashboard.key"),
      logoFile: path.join(PROJECT_ROOT, "assets", "logo.png"),
      state: { snapshot: () => ({ now: Date.now(), accounts: [] }) },
      journal: new Journal(),
      actions: { run: async () => "ok" },
      library,
      onError: () => {},
    });
    await panel.start();
    t.after(() => panel.stop());
    const key = readFileSync(path.join(folder, "dashboard.key"), "utf8").trim();
    const login = await new Promise((resolve) => {
      request({ host: "127.0.0.1", port, path: `/?k=${key}`, headers: { host } }, resolve).end();
    });
    const cookie = login.headers["set-cookie"][0].split(";")[0];
    const upload = (name, body, extra = {}) => call({
      method: "POST",
      route: "/api/upload",
      headers: { cookie, "x-yabujin": "1", "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(name), origin: `http://${host}`, ...extra },
      body,
    });

    assert.equal((await call({ route: "/api/library" })).status, 401);
    const sent = await upload("On smoke clip officiel block 13.mp3", Buffer.from("ID3 son"));
    assert.equal(sent.status, 200);
    assert.equal(sent.json.file.id, "envois/On smoke clip officiel block 13.mp3");
    const listed = await call({ route: "/api/library", headers: { cookie } });
    assert.equal(listed.json.folders.find((entry) => entry.id === "envois").files[0].name, "On smoke clip officiel block 13.mp3");

    assert.equal((await upload("a.mp3", Buffer.from("x"), { origin: "https://evil.example" })).status, 403);
    assert.equal((await upload("a.mp3", Buffer.from("x"), { "x-yabujin": "0" })).status, 403);
    assert.equal((await upload("a.mp3", Buffer.from("x"), { "content-type": "application/json" })).status, 415);
    assert.equal((await upload("../../evil.exe", Buffer.from("x"))).status, 400);
    assert.equal((await upload("gros.mp3", Buffer.alloc(200))).status, 400);
    assert.equal((await call({ method: "POST", route: "/api/upload", headers: { "x-yabujin": "1", "content-type": "application/octet-stream" }, body: Buffer.from("x") })).status, 401);
    assert.deepEqual(readdirSync(path.join(folder, "envois")), ["On smoke clip officiel block 13.mp3"]);
  });
});
