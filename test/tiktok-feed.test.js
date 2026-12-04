import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import { DEFAULT_TIKTOK_SOURCES, TIKTOK_TOPICS, TikTokCatalog, isArtificial, isLowQuality, isPromotion, mp4Info, popularEnough, scoreClip, topicSources } from "../src/media/tiktok-feed.js";
import { profileHandle, tiktokCreatedAt } from "../src/media/tiktok.js";
import { temporaryDatabase } from "./helpers.js";

const NOW = Date.UTC(2026, 10, 27, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function idAt(time, suffix = 1) {
  return String((BigInt(Math.floor(time / 1000)) << 32n) | BigInt(suffix));
}

function fakeMp4({ seconds, width = 576, height = 1024 }) {
  const mvhd = Buffer.alloc(108);
  mvhd.writeUInt32BE(108, 0);
  mvhd.write("mvhd", 4, "ascii");
  mvhd.writeUInt32BE(1000, 8 + 12);
  mvhd.writeUInt32BE(Math.round(seconds * 1000), 8 + 16);
  const tkhd = Buffer.alloc(92);
  tkhd.writeUInt32BE(92, 0);
  tkhd.write("tkhd", 4, "ascii");
  tkhd.writeUInt32BE((width << 16) >>> 0, 8 + 76);
  tkhd.writeUInt32BE((height << 16) >>> 0, 8 + 80);
  return Buffer.concat([Buffer.from("\u0000\u0000\u0000\u0008ftyp", "latin1"), mvhd, tkhd]);
}

function clip(handle, { ageHours = 2, views = 100_000, title = "une vidéo", suffix = 1, seconds = 30 } = {}) {
  return { id: idAt(NOW - ageHours * HOUR, suffix), handle, url: `https://www.tiktok.com/@${handle}/video/${suffix}`, title, views, createdAt: NOW - ageHours * HOUR, playAddr: `https://v16.tiktokcdn.com/${handle}/${suffix}.mp4`, seconds };
}

function catalogWith(t, profiles, options = {}) {
  const { db } = temporaryDatabase(t);
  const sources = { humour: ["drole"], musique: ["underground"], actu: ["infos"], ...options.sources };
  const catalog = new TikTokCatalog({ db, sources, maxSeconds: 180, perProfile: 12, now: () => NOW, fetchProfile: async (handle) => profiles[handle] ?? [] });
  return { catalog, db };
}

function fakeDownload(byUrl) {
  return async (url, file) => {
    const found = byUrl.get(url);
    if (!found) throw new Error("lien mort");
    const buffer = fakeMp4({ seconds: found.seconds });
    writeFileSync(file, buffer);
    return buffer;
  };
}

describe("outils TikTok", () => {
  it("lit la date cachée dans l'ID", () => assert.equal(tiktokCreatedAt(idAt(NOW)), Math.floor(NOW / 1000) * 1000));
  it("refuse un ID illisible", () => assert.equal(tiktokCreatedAt("abc"), null));
  it("normalise les pseudos", () => {
    assert.equal(profileHandle("@8Ruki33"), "8ruki33");
    assert.equal(profileHandle("la.feve"), "la.feve");
    assert.equal(profileHandle("pas bon"), null);
  });
  it("lit durée et taille d'un MP4", () => assert.deepEqual(mp4Info(fakeMp4({ seconds: 42.5, width: 720, height: 1280 })), { duration: 42.5, width: 720, height: 1280 }));
  it("ne plante pas sur un fichier sans en-tête", () => assert.deepEqual(mp4Info(Buffer.from("rien")), { duration: null, width: null, height: null }));
  it("prend la sélection Yabujin quand une liste est vide", () => {
    const sources = topicSources({ humour: [], musique: ["@8Ruki33", "pas bon"], actu: undefined });
    assert.deepEqual(sources.humour, [...DEFAULT_TIKTOK_SOURCES.humour]);
    assert.deepEqual(sources.musique, ["8ruki33"]);
    assert.deepEqual(sources.actu, [...DEFAULT_TIKTOK_SOURCES.actu]);
  });
});

describe("filtres de contenu", () => {
  for (const title of ["Une histoire incroyable #IA #fyp", "Vidéo générée par l'IA 😂", "made with AI", "#Sora2 #funny", "#aivideo", "créé avec une IA", "Intelligence artificielle : il parle à son chat"]) {
    it(`écarte l'IA : « ${title} »`, () => assert.equal(isArtificial(title), true));
  }
  for (const title of ["J'ai rigolé 😂 #snapfr", "Il a dit quoi là ? #drole", "Le maire parle de son projet", "Ai-je raison ?", "#snapfr #humour #mdr"]) {
    it(`garde : « ${title} »`, () => assert.equal(isArtificial(title), false));
  }
  it("repère les pubs et les concours", () => {
    assert.equal(isPromotion("Code promo -20 % lien en bio"), true);
    assert.equal(isPromotion("Concours : gagne un iPhone"), true);
    assert.equal(isPromotion("KAIZEN au cinéma le 13 septembre, ouverture de la billetterie dans 72h"), true);
    assert.equal(isPromotion("Rdv le 3 juillet 2027 à tous les Bordelais"), true);
    assert.equal(isPromotion("Le meilleur du snap fr pt.93"), false);
  });
  it("écarte un clip annoncé « en IA »", () => assert.equal(isArtificial("Nouveau clip en IA « +2SANG12 » avec La Fouine"), true));
  for (const title of ["Attends la fin 😂", "Regarde jusqu'à la fin", "Partie 2 de l'histoire", "#fake #pourtoi", "Suite en commentaire", "Like si t'as ri"]) {
    it(`écarte le cringe ou le faux : « ${title} »`, () => assert.equal(isLowQuality(title), true));
  }
  for (const title of ["Le meilleur du snap fr pt.93 🤣", "Tag ton pote", "Il a fini à la fin du match", "Ribéry is in all our dreams"]) {
    it(`garde : « ${title} »`, () => assert.equal(isLowQuality(title), false));
  }
});

describe("seuils de vues", () => {
  const topic = (id) => TIKTOK_TOPICS.find((entry) => entry.id === id);
  it("ne garde que les vidéos qui ont vraiment marché", () => {
    assert.equal(popularEnough({ views: 49_000 }, topic("pourtoi")), false);
    assert.equal(popularEnough({ views: 60_000 }, topic("pourtoi")), true);
    assert.equal(popularEnough({ views: 15_000 }, topic("humour")), false);
    assert.equal(popularEnough({ views: 1_500 }, topic("musique")), true);
  });
  it("laisse passer un Spotlight aux vues masquées", () => {
    assert.equal(popularEnough({ platform: "snapchat", views: 0 }, topic("snap")), true);
    assert.equal(popularEnough({ platform: "snapchat", views: 900 }, topic("snap")), false);
  });
});

describe("score des vidéos", () => {
  it("fait passer l'actu qui monte vite avant l'actu tiède", () => {
    const hot = scoreClip({ views: 400_000, createdAt: NOW - 5 * HOUR }, "actu", NOW);
    const old = scoreClip({ views: 400_000, createdAt: NOW - 60 * HOUR }, "actu", NOW);
    assert.ok(hot > old);
  });
  it("donne un bonus aux sons sortis depuis moins de 3 jours", () => {
    const fresh = scoreClip({ views: 5_000, createdAt: NOW - 24 * HOUR }, "musique", NOW);
    const stale = scoreClip({ views: 5_000, createdAt: NOW - 10 * DAY }, "musique", NOW);
    assert.ok(fresh > stale);
  });
  it("classe l'humour surtout par popularité", () => {
    assert.ok(scoreClip({ views: 3_000_000, createdAt: NOW - 60 * DAY }, "humour", NOW) > scoreClip({ views: 2_000, createdAt: NOW - HOUR }, "humour", NOW));
  });
});

describe("catalogue TikTok", () => {
  it("écarte l'actu périmée et les pubs", async (t) => {
    const { catalog } = catalogWith(t, {
      drole: [clip("drole", { title: "Code promo dans la bio", suffix: 1 }), clip("drole", { suffix: 2, ageHours: 24 * 300 })],
      infos: [clip("infos", { ageHours: 100, suffix: 3 }), clip("infos", { ageHours: 3, suffix: 4 })],
    });
    await catalog.ready();
    assert.equal(catalog.poolSize("humour"), 1);
    assert.equal(catalog.poolSize("actu"), 1);
    assert.equal(catalog.pick("actu").id, idAt(NOW - 3 * HOUR, 4));
  });

  it("ne repropose pas une vidéo déjà vue tant qu'il y a du neuf", async (t) => {
    const { catalog } = catalogWith(t, { drole: [clip("drole", { suffix: 1, views: 900_000 }), clip("drole", { suffix: 2, views: 30_000 })] });
    await catalog.ready();
    const first = catalog.pick("humour", new Set(), () => 0);
    catalog.markSeen(first.id);
    const second = catalog.pick("humour", new Set(), () => 0);
    assert.notEqual(second.id, first.id);
    catalog.markSeen(second.id);
    assert.ok(catalog.pick("humour", new Set(), () => 0), "reprend une vidéo vue plutôt que de s'arrêter");
  });

  it("garde l'ancien catalogue si TikTok ne répond plus", async (t) => {
    let online = true;
    const { db } = temporaryDatabase(t);
    let now = NOW;
    const catalog = new TikTokCatalog({ db, sources: { humour: ["drole"], musique: ["m"], actu: ["a"] }, now: () => now, fetchProfile: async () => (online ? [clip("drole")] : []) });
    await catalog.ready();
    online = false;
    now += 11 * 60_000;
    await catalog.ready();
    assert.equal(catalog.poolSize("humour"), 1);
  });

  it("dit clairement quand TikTok ne répond pas du tout", async (t) => {
    const { catalog } = catalogWith(t, {});
    await assert.rejects(catalog.ready(), /TikTok ne répond pas/);
  });
});

describe("session du mode TikTok", () => {
  it("alterne les catégories, saute les vidéos trop longues et nettoie", async (t) => {
    const clips = {
      drole: [clip("drole", { suffix: 1, seconds: 25 })],
      underground: [clip("underground", { suffix: 2, seconds: 400, views: 99_999 }), clip("underground", { suffix: 3, seconds: 60, views: 5_000 })],
      infos: [clip("infos", { suffix: 4, seconds: 45 })],
    };
    const { catalog } = catalogWith(t, clips);
    const byUrl = new Map(Object.values(clips).flat().map((entry) => [entry.playAddr, entry]));
    const scenes = [];
    const session = catalog.session({
      download: fakeDownload(byUrl),
      prepareScene: async (info, topic) => {
        scenes.push(`${topic.id}:${info.handle}:${info.duration}`);
        return { topic: topic.id };
      },
      random: () => 0,
    });
    t.after(() => session.close());
    const signal = new AbortController().signal;
    const first = await session.next(signal);
    const second = await session.next(signal);
    const third = await session.next(signal);
    assert.deepEqual([first.topic.id, second.topic.id, third.topic.id], ["humour", "musique", "actu"]);
    assert.equal(second.clip.id, idAt(NOW - 2 * HOUR, 3));
    assert.deepEqual(scenes, ["humour:drole:25", "musique:underground:60", "actu:infos:20"]);
    assert.equal(third.playSeconds, 20);
    assert.equal(third.clip.cut, true);
    assert.equal(first.playSeconds, null);
    assert.ok(existsSync(first.file));
    await first.dispose();
    assert.equal(existsSync(first.file), false);
    await session.close();
    assert.equal(readdirSync(tmpdir()).some((name) => second.file.includes(name)), false);
  });

  it("coupe un long reportage au lieu de le sauter, et garde un court tel quel", async (t) => {
    const clips = { infos: [clip("infos", { suffix: 8, seconds: 281, views: 99_999 }), clip("infos", { suffix: 9, seconds: 12, views: 20_000 })] };
    const { db } = temporaryDatabase(t);
    const catalog = new TikTokCatalog({ db, newsSeconds: 20, now: () => NOW, sources: { humour: ["x"], snap: ["x"], musique: ["x"], actu: ["infos"] }, fetchProfile: async (handle) => clips[handle] ?? [] });
    const byUrl = new Map(clips.infos.map((entry) => [entry.playAddr, entry]));
    const session = catalog.session({ download: fakeDownload(byUrl), prepareScene: async () => ({}), random: () => 0 });
    t.after(() => session.close());
    const signal = new AbortController().signal;
    const long = await session.next(signal);
    const short = await session.next(signal);
    assert.deepEqual([long.clip.duration, long.playSeconds, long.clip.cut], [20, 20, true]);
    assert.deepEqual([short.clip.duration, short.playSeconds, short.clip.cut], [12, null, false]);
    await session.close();
  });

  it("passe par yt-dlp quand le lien direct est mort", async (t) => {
    const clips = { drole: [clip("drole", { suffix: 7, seconds: 20 })] };
    const { catalog } = catalogWith(t, clips, { sources: { humour: ["drole"], musique: ["vide"], actu: ["vide"] } });
    const fallbacks = [];
    const session = catalog.session({
      download: async () => { throw new Error("403"); },
      fallbackDownload: async (entry, file) => {
        fallbacks.push(entry.url);
        writeFileSync(file, fakeMp4({ seconds: 20 }));
      },
      prepareScene: async () => ({}),
    });
    t.after(() => session.close());
    const item = await session.next(new AbortController().signal);
    assert.equal(item.clip.duration, 20);
    assert.deepEqual(fallbacks, ["https://www.tiktok.com/@drole/video/7"]);
    await session.close();
  });

  it("abandonne proprement si rien ne se télécharge", async (t) => {
    const { catalog } = catalogWith(t, { drole: [clip("drole")] });
    const session = catalog.session({ download: async () => { throw new Error("mort"); }, prepareScene: async () => ({}) });
    t.after(() => session.close());
    await assert.rejects(session.next(new AbortController().signal), /Aucune vidéo TikTok/);
    await session.close();
  });

  it("s'arrête dès que le mode est coupé", async (t) => {
    const { catalog } = catalogWith(t, { drole: [clip("drole")] });
    const controller = new AbortController();
    controller.abort(new Error("coupé"));
    const session = catalog.session({ download: fakeDownload(new Map()), prepareScene: async () => ({}) });
    t.after(() => session.close());
    await assert.rejects(session.next(controller.signal), /coupé/);
    await session.close();
  });
});
