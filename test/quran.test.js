import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import {
  CHANNELS,
  LIVE_URL,
  NOT_IN_LIBRARY,
  PASSAGES,
  QURAN,
  RECITERS,
  SURAHS,
  createQuranSession,
  forbiddenContent,
  forbiddenDescription,
  offers,
  parseFocus,
  passageClip,
  pickRecitation,
  recitationTrack,
  recitationUrl,
  trustedTrack,
} from "../src/media/quran.js";
import { prepareQuranScene, quranLines } from "../src/media/quran-scene.js";
import { probeRemote } from "../src/media/resolver.js";
import { spawnSource } from "../src/media/source.js";
import { CANVAS } from "../src/media/visual.js";
import { temporaryFolder } from "./helpers.js";

const ffmpeg = FFMPEG_SETUP.path;
const ffprobe = ffmpeg?.replace(/ffmpeg(\.exe)?$/i, (_, extension) => `ffprobe${extension ?? ""}`);
const ready = Boolean(ffmpeg && ffprobe && existsSync(ffprobe));

const reciterOf = (id) => RECITERS.find((entry) => entry.id === id);
const surahOf = (number) => SURAHS.find((entry) => entry.number === number);
const passageOf = (id) => PASSAGES.find((entry) => entry.id === id);
const STRANGER = "UCabcdefghijklmnopqrstuv";

describe("demande du mode Coran", () => {
  it("lance un tirage libre sans argument", () => assert.deepEqual(parseFocus(""), { focus: {} }));

  it("reconnaît le direct de La Mecque", () => {
    for (const text of ["live", "en direct", "La Mecque", "makkah"]) assert.deepEqual(parseFocus(text), { live: true }, text);
  });

  it("trouve le récitateur par nom, surnom ou écriture arabe, voix revenues comprises", () => {
    assert.deepEqual(parseFocus("Sudais"), { focus: { reciter: "sudais" } });
    assert.deepEqual(parseFocus("maher"), { focus: { reciter: "muaiqly" } });
    assert.deepEqual(parseFocus("abdelbasset"), { focus: { reciter: "abdulbasit" } });
    assert.deepEqual(parseFocus("عبد الباسط"), { focus: { reciter: "abdulbasit" } });
    assert.deepEqual(parseFocus("husary"), { focus: { reciter: "husary" } });
    assert.deepEqual(parseFocus("Minshawi"), { focus: { reciter: "minshawi" } });
    assert.deepEqual(parseFocus("العجمي"), { focus: { reciter: "ajmi" } });
    assert.deepEqual(parseFocus("idris"), { focus: { reciter: "abkar" } });
  });

  it("trouve la sourate par numéro, nom ou article, et les passages", () => {
    assert.deepEqual(parseFocus("67"), { focus: { subject: "surah-67" } });
    assert.deepEqual(parseFocus("sourate al-mulk"), { focus: { subject: "surah-67" } });
    assert.deepEqual(parseFocus("Ar-Rahman"), { focus: { subject: "surah-55" } });
    assert.deepEqual(parseFocus("yasin"), { focus: { subject: "surah-36" } });
    assert.deepEqual(parseFocus("qaf"), { focus: { subject: "surah-50" } });
    assert.deepEqual(parseFocus("kursi"), { focus: { subject: "kursi" } });
    assert.deepEqual(parseFocus("baqara"), { focus: { subject: "baqara-fin" } });
  });

  it("refuse les douâs et les voix absentes de la base mp3quran, avec la raison", () => {
    for (const text of ["dua", "douâ", "Invocations", "qunut"]) assert.match(parseFocus(text).refused, /douâs ne sont pas dans la base coranique mp3quran/, text);
    assert.match(parseFocus("mossad").refused, /^Abdulrahman Mossad n'est pas dans la base coranique mp3quran/);
    assert.match(parseFocus("omar hisham").refused, /^Omar Hisham Al-Arabi n'est pas dans la base coranique mp3quran/);
  });

  it("refuse une demande inconnue", () => {
    for (const text of ["pizza", "72", "al-jinn", "roqya"]) assert.deepEqual(parseFocus(text), { error: true }, text);
  });
});

describe("catalogue mp3quran", () => {
  it("a 19 voix, chacune avec son propre dossier mp3quran bien formé", () => {
    assert.equal(RECITERS.length, 19);
    assert.equal(new Set(RECITERS.map((entry) => entry.id)).size, RECITERS.length);
    assert.equal(new Set(RECITERS.map((entry) => entry.folder)).size, RECITERS.length);
    for (const entry of RECITERS) assert.match(entry.folder, /^[a-z0-9-]+\/r\d+$/, entry.id);
    for (const missing of NOT_IN_LIBRARY) assert.equal(RECITERS.some((entry) => entry.name === missing.name), false, missing.name);
  });

  it("construit l'adresse du fichier de la sourate sur le serveur mp3quran", () => {
    assert.equal(recitationUrl(reciterOf("alafasy"), surahOf(1)), "https://cdn.mp3quran.net/audio/mishary-alafasy/r1/001.mp3");
    assert.equal(recitationUrl(reciterOf("husary"), surahOf(112)), "https://cdn.mp3quran.net/audio/mahmoud-husary/r1/112.mp3");
    assert.equal(recitationUrl(reciterOf("sudais"), passageOf("kursi")), "https://cdn.mp3quran.net/audio/abdulrahman-sudais/r1/002.mp3");
    for (const voice of RECITERS) {
      for (const subject of [...SURAHS, ...PASSAGES].filter((entry) => offers(voice, entry))) {
        assert.match(recitationUrl(voice, subject), /^https:\/\/cdn\.mp3quran\.net\/audio\/[a-z0-9-]+\/r\d+\/\d{3}\.mp3$/);
      }
    }
  });

  it("refuse un dossier ou un numéro de sourate trafiqué", () => {
    assert.throws(() => recitationUrl({ folder: "../../etc" }, surahOf(1)), /Dossier mp3quran invalide/);
    assert.throws(() => recitationUrl({ folder: "x/r1?u=http://127.0.0.1" }, surahOf(1)), /Dossier mp3quran invalide/);
    assert.throws(() => recitationUrl(reciterOf("alafasy"), { kind: "surah", number: 115 }), /Sourate invalide/);
  });

  it("a un minutage cohérent pour Ayat al-Kursi et la fin d'Al-Baqara", () => {
    const timed = RECITERS.filter((entry) => Object.keys(entry.passages).length);
    assert.equal(timed.length, 13);
    for (const voice of timed) {
      const kursi = passageClip(voice, passageOf("kursi"));
      const ending = passageClip(voice, passageOf("baqara-fin"));
      assert.ok(kursi.length > 20 && kursi.length < 120, `${voice.id} kursi ${kursi.length}`);
      assert.ok(ending.length > 40 && ending.length < 200, `${voice.id} fin ${ending.length}`);
      assert.ok(kursi.start + kursi.length < ending.start, voice.id);
    }
  });

  it("garde une marge avant et après les versets", () => {
    assert.deepEqual(passageClip(reciterOf("alafasy"), passageOf("kursi")), { start: 6391.81, length: 54.83 });
  });

  it("ne propose que ce que la voix a vraiment", () => {
    assert.equal(offers(reciterOf("balushi"), surahOf(59)), false);
    assert.equal(offers(reciterOf("balushi"), surahOf(67)), true);
    assert.equal(offers(reciterOf("muaiqly"), passageOf("kursi")), false);
    assert.equal(offers(reciterOf("alafasy"), passageOf("kursi")), true);
  });
});

describe("tirage d'une récitation", () => {
  it("respecte la sourate demandée", () => {
    const pick = pickRecitation({ random: () => 0.5, focus: { subject: "surah-56" } });
    assert.equal(pick.subject.number, 56);
    assert.equal(pick.key, `${pick.reciter.id}:surah-56`);
  });

  it("garde le récitateur demandé", () => {
    for (let roll = 0; roll < 1; roll += 0.1) assert.equal(pickRecitation({ random: () => roll, focus: { reciter: "kurdi" } }).reciter.id, "kurdi");
  });

  it("répartit sourates et passages", () => {
    const kindAt = (roll) => pickRecitation({ random: () => roll }).subject.kind;
    assert.equal(kindAt(0.1), "surah");
    assert.equal(kindAt(QURAN.surahShare + 0.01), "passage");
  });

  it("ne donne un passage qu'à une voix minutée", () => {
    for (let roll = 0; roll < 1; roll += 0.05) {
      const pick = pickRecitation({ random: () => roll, focus: { subject: "kursi" } });
      assert.ok(Array.isArray(pick.reciter.passages.kursi), pick.reciter.id);
    }
    assert.equal(pickRecitation({ random: () => 0.99, focus: { reciter: "muaiqly" } }).subject.kind, "surah");
  });

  it("ne tire rien d'impossible", () => {
    assert.equal(pickRecitation({ random: () => 0, focus: { reciter: "balushi", subject: "surah-59" } }), null);
  });

  it("évite les voix et sourates entendues récemment", () => {
    const recent = RECITERS.filter((entry) => entry.id !== "kurdi").map((entry) => entry.id);
    assert.equal(pickRecitation({ random: () => 0, focus: { subject: "surah-67" }, recent }).reciter.id, "kurdi");
    const heard = SURAHS.filter((entry) => entry.number !== 19).map((entry) => `surah-${entry.number}`);
    assert.equal(pickRecitation({ random: () => 0.3, recent: heard }).subject.number, 19);
  });
});

describe("piste mp3quran", () => {
  it("sonde la durée d'une sourate entière", async () => {
    const asked = [];
    const track = await recitationTrack({ reciter: reciterOf("husary"), subject: surahOf(67) }, async (url) => {
      asked.push(url);
      return 673.13;
    });
    assert.deepEqual(asked, ["https://cdn.mp3quran.net/audio/mahmoud-husary/r1/067.mp3"]);
    assert.equal(track.title, "Sourate Al-Mulk · Mahmoud Khalil Al-Husary");
    assert.equal(track.artist, "Mahmoud Khalil Al-Husary");
    assert.equal(track.durationSeconds, 673.13);
    assert.equal(track.clip, null);
    assert.equal(track.isLive, false);
    assert.deepEqual(track.inputs, [{ url: asked[0], headers: {}, local: false }]);
  });

  it("découpe un passage sans sonder le fichier", async () => {
    let probed = false;
    const track = await recitationTrack({ reciter: reciterOf("alafasy"), subject: passageOf("kursi") }, async () => {
      probed = true;
      return 9000;
    });
    assert.equal(probed, false);
    assert.deepEqual(track.clip, { start: 6391.81, length: 54.83 });
    assert.equal(track.durationSeconds, 54.83);
  });

  it("abandonne un fichier introuvable", async () => {
    assert.equal(await recitationTrack({ reciter: reciterOf("alafasy"), subject: surahOf(67) }, async () => null), null);
  });

  it("ne sonde jamais autre chose qu'une adresse https", async () => {
    assert.equal(await probeRemote("ffmpeg-absent", "http://127.0.0.1/x.mp3"), null);
    assert.equal(await probeRemote("ffmpeg-absent", "file:///C:/Windows/win.ini"), null);
  });
});

describe("filtre anti-magie du direct", () => {
  it("bloque magie, sorcellerie, ruqya et charlatanisme, en français, anglais, arabe et ourdou", () => {
    for (const text of [
      "Ruqyah Shariah against black magic",
      "Surah Baqarah for protection from evil eye",
      "Désenvoûtement et retour affectif",
      "علاج السحر",
      "السِّحْر الأسود",
      "رقية شرعية للعين والحسد",
      "جلب الحبيب",
      "کالا جادو کا توڑ",
      "Nasheed mujahideen",
    ]) assert.equal(forbiddenContent(text), true, text);
  });

  it("laisse passer les mots du Coran qui ressemblent", () => {
    for (const text of ["سورة الرحمن", "سورة الشمس", "صلاة العشاء من المسجد الحرام", "جنة الفردوس", "تدمع لها العين", "بث مباشر || قناة القرآن الكريم"]) {
      assert.equal(forbiddenContent(text), false, text);
    }
  });

  it("ne bloque une description que pour un terme sans équivoque", () => {
    assert.equal(forbiddenDescription("قوائم التشغيل : الرقية الشرعية"), false);
    assert.equal(forbiddenDescription("علاج السحر"), true);
  });

  it("n'accepte que la chaîne officielle vérifiée KSA Qur'an TV", () => {
    const source = { channel: CHANNELS.quranTv };
    const track = { title: "بث مباشر", channelId: CHANNELS.quranTv, channelVerified: true, description: "", tags: [] };
    assert.equal(trustedTrack(track, source), true);
    assert.equal(trustedTrack({ ...track, channelVerified: false }, source), false);
    assert.equal(trustedTrack({ ...track, channelId: STRANGER }, source), false);
    assert.equal(trustedTrack({ ...track, tags: ["رقية"] }, source), false);
    assert.equal(trustedTrack(null, source), false);
  });
});

function liveResolver(answer) {
  const calls = [];
  return {
    calls,
    async resolve(request, mode) {
      calls.push({ request, mode });
      if (answer instanceof Error) throw answer;
      return { title: "", channelId: null, channelVerified: true, description: "", tags: [], isLive: false, inputs: [], url: request.value, ...answer };
    },
  };
}

function prober(...answers) {
  const calls = [];
  return {
    calls,
    async probe(url) {
      calls.push(url);
      const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

describe("session du mode Coran", () => {
  it("sonde le fichier mp3quran et prépare la scène dans un dossier jetable", async () => {
    const files = prober(455.44);
    const scenes = [];
    const session = createQuranSession({ probe: files.probe, focus: { reciter: "alafasy", subject: "surah-67" }, random: () => 0, prepareScene: async (pick, track, folder) => {
      scenes.push(folder);
      return { pick, track, folder };
    } });
    const result = await session.next();
    assert.deepEqual(files.calls, ["https://cdn.mp3quran.net/audio/mishary-alafasy/r1/067.mp3"]);
    assert.deepEqual(result.entry, { id: "alafasy:surah-67", url: files.calls[0], title: "Sourate Al-Mulk · Mishary Rashid Alafasy" });
    assert.equal(result.track.durationSeconds, 455.44);
    assert.equal(result.scene.folder, scenes[0]);
    assert.match(path.basename(scenes[0]), /^yabujin-quran-/);
    assert.ok(existsSync(scenes[0]));
    await result.dispose();
    assert.equal(existsSync(scenes[0]), false);
    await session.close();
  });

  it("passe un fichier absent, en erreur ou trop long et change de voix", async () => {
    const files = prober(null, new Error("réseau"), 3_000, 300);
    const session = createQuranSession({ probe: files.probe, focus: { subject: "surah-67" }, random: () => 0, maxSeconds: 2_400, prepareScene: async () => ({}) });
    const result = await session.next();
    assert.equal(files.calls.length, 4);
    assert.equal(new Set(files.calls).size, 4);
    assert.equal(result.track.durationSeconds, 300);
    assert.equal(result.entry.url, files.calls[3]);
    await result.dispose();
    await session.close();
  });

  it("abandonne après plusieurs essais sans rien jouer", async () => {
    const files = prober(null);
    const session = createQuranSession({ probe: files.probe, random: () => 0, prepareScene: async () => ({}) });
    await assert.rejects(session.next(), /Aucune récitation disponible pour l'instant sur mp3quran/);
    assert.equal(files.calls.length, QURAN.attempts);
    await session.close();
  });

  it("ne cherche rien quand la demande est impossible", async () => {
    const files = prober(300);
    const session = createQuranSession({ probe: files.probe, focus: { reciter: "balushi", subject: "surah-59" }, prepareScene: async () => ({}) });
    await assert.rejects(session.next(), /Aucune récitation disponible/);
    assert.equal(files.calls.length, 0);
  });

  it("efface le dossier si la scène échoue", async () => {
    let staged = null;
    const session = createQuranSession({ probe: prober(300).probe, random: () => 0, prepareScene: async (_pick, _track, folder) => {
      staged = folder;
      throw new Error("scène cassée");
    } });
    await assert.rejects(session.next(), /scène cassée/);
    assert.equal(existsSync(staged), false);
    await session.close();
  });

  it("prend le direct sur la page live de la chaîne officielle KSA Qur'an TV", async () => {
    const resolver = liveResolver({ isLive: true, channelId: CHANNELS.quranTv, title: "بث مباشر || قناة القرآن الكريم" });
    const session = createQuranSession({ resolver, prepareScene: async () => ({ ok: true }) });
    const result = await session.live();
    assert.equal(LIVE_URL, `https://www.youtube.com/channel/${CHANNELS.quranTv}/live`);
    assert.deepEqual(resolver.calls, [{ request: { kind: "url", value: LIVE_URL, trusted: false }, mode: "quran" }]);
    assert.equal(result.pick.live, true);
    assert.equal(result.pick.reciter, null);
    assert.equal(result.entry.url, LIVE_URL);
    await result.dispose();
    await session.close();
  });

  it("refuse un direct absent, hors chaîne, sans badge, suspect ou en erreur", async () => {
    for (const answer of [
      { isLive: false, channelId: CHANNELS.quranTv },
      { isLive: true, channelId: STRANGER },
      { isLive: true, channelId: CHANNELS.quranTv, channelVerified: false },
      { isLive: true, channelId: CHANNELS.quranTv, title: "رقية شرعية" },
      new Error("hors ligne"),
    ]) {
      const session = createQuranSession({ resolver: liveResolver(answer), prepareScene: async () => ({}) });
      await assert.rejects(session.live(), /direct officiel de La Mecque \(KSA Qur'an TV\) n'est pas disponible/);
      await session.close();
    }
  });

  it("nettoie tout à l'arrêt et refuse ensuite de chercher", async () => {
    let staged = null;
    const session = createQuranSession({ probe: prober(300).probe, random: () => 0, prepareScene: async (_pick, _track, folder) => {
      staged = folder;
      return {};
    } });
    await session.next();
    assert.ok(existsSync(staged));
    await session.close();
    assert.equal(existsSync(staged), false);
    await assert.rejects(session.next(), /Mode Coran arrêté/);
  });

  it("s'interrompt quand le lecteur annule", async () => {
    const controller = new AbortController();
    controller.abort();
    const session = createQuranSession({ probe: prober(300).probe, prepareScene: async () => ({}) });
    await assert.rejects(session.next(controller.signal), { name: "AbortError" });
  });
});

describe("textes de la scène Coran", () => {
  it("présente une sourate", () => {
    assert.deepEqual(quranLines({ reciter: reciterOf("muaiqly"), subject: surahOf(67) }), {
      kicker: "● CORAN · SOURATE 67",
      arabic: "سورة الملك",
      title: "Sourate Al-Mulk · La Royauté",
      voice: "Maher Al-Muaiqly  ·  ماهر المعيقلي",
    });
  });

  it("présente un passage et le direct", () => {
    const kursi = quranLines({ reciter: reciterOf("sudais"), subject: passageOf("kursi") });
    assert.equal(kursi.kicker, "● CORAN · SOURATE 2 · PASSAGE");
    assert.equal(kursi.title, "Ayat al-Kursi · Le verset du Trône");
    const live = quranLines({ reciter: null, live: true, subject: { kind: "live", translit: "En direct de La Mecque", french: "Masjid al-Haram", arabic: "بث مباشر" } });
    assert.equal(live.kicker, "● EN DIRECT · LA MECQUE");
  });
});

describe("scène Coran (rendu ffmpeg réel)", { skip: !ready && "ffmpeg ou ffprobe introuvable" }, () => {
  async function render(t, { pick, track, maxSeconds = 3 }) {
    const folder = temporaryFolder(t);
    const scene = await prepareQuranScene(pick, track, folder);
    const output = path.join(folder, "rendu.nut");
    const source = spawnSource(track, "quran", { ffmpegPath: ffmpeg, maxSeconds, visual: scene, gain: 0.6 }, new AbortController().signal);
    await pipeline(source.stdout, createWriteStream(output));
    await source.closed;
    assert.equal(source.lastErrors(), "");
    await scene.dispose?.();
    const streams = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames", "-of", "json", output], { encoding: "utf8" })).streams;
    const loudness = spawnSync(ffmpeg, ["-hide_banner", "-nostdin", "-i", output, "-vn", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    return { scene, streams, output, loudness };
  }

  function makeFile(t, name, args) {
    const file = path.join(temporaryFolder(t), name);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args, file]);
    return file;
  }

  function assertCamera(streams, frames) {
    const picture = streams.find((stream) => stream.codec_type === "video");
    assert.equal(picture.width, CANVAS.width);
    assert.equal(picture.height, CANVAS.height);
    assert.ok(Math.abs(Number(picture.nb_read_frames) - frames) <= 3, `images : ${picture.nb_read_frames}`);
    assert.ok(streams.some((stream) => stream.codec_type === "audio"));
  }

  it("rend une sourate en audio seul : fond étoilé, onde dorée et barre de progression", async (t) => {
    const file = makeFile(t, "sourate.m4a", ["-f", "lavfi", "-i", "sine=f=330:d=4", "-c:a", "aac"]);
    const track = { title: "test", durationSeconds: 245, isLive: false, clip: null, inputs: [{ url: file, headers: {}, local: true }] };
    const { scene, streams } = await render(t, { pick: { reciter: reciterOf("muaiqly"), subject: surahOf(67) }, track });
    assert.ok(scene.background && scene.wave);
    assertCamera(streams, 90);
  });

  it("coupe un passage au bon endroit et à la bonne longueur", async (t) => {
    const file = makeFile(t, "baqara.m4a", ["-f", "lavfi", "-i", "aevalsrc='if(lt(t,3),0,0.5*sin(2*PI*440*t))':d=7", "-c:a", "aac"]);
    const track = { title: "test", durationSeconds: 2, isLive: false, clip: { start: 3, length: 2 }, inputs: [{ url: file, headers: {}, local: true }] };
    const { streams, loudness } = await render(t, { pick: { reciter: reciterOf("alafasy"), subject: passageOf("kursi") }, track, maxSeconds: 30 });
    assertCamera(streams, 60);
    const mean = Number(/mean_volume:\s*(-?[\d.]+)/.exec(loudness)?.[1]);
    assert.ok(mean > -30, `volume moyen ${mean} dB : la coupe a pris le silence d'avant`);
  });

  it("rend un direct vertical sans fond ni barre de progression", async (t) => {
    const file = makeFile(t, "direct.mp4", ["-f", "lavfi", "-i", "testsrc2=s=576x1024:r=30:d=3", "-f", "lavfi", "-i", "sine=f=330:d=3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]);
    const track = { title: "test", durationSeconds: null, isLive: true, inputs: [{ url: file, headers: {}, local: true }] };
    const pick = { reciter: null, live: true, subject: { kind: "live", translit: "En direct de La Mecque", french: "Masjid al-Haram", arabic: "بث مباشر من المسجد الحرام" } };
    const { scene, streams } = await render(t, { pick, track });
    assert.equal(scene.background, null);
    assertCamera(streams, 90);
  });
});
