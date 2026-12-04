import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const QURAN = Object.freeze({
  maxSeconds: 40 * 60,
  attempts: 5,
  memory: 40,
  surahShare: 0.85,
  leadIn: 0.25,
  tail: 0.4,
});

export const MP3QURAN = Object.freeze({ origin: "https://cdn.mp3quran.net" });

const FOLDER = /^[a-z0-9-]+\/r\d+$/;

const reciter = (id, name, arabic, match, { nick = [], folder, missing = [], passages = {} }) => ({ id, name, arabic, match, nick, folder, missing, passages });

export const RECITERS = Object.freeze([
  reciter("alafasy", "Mishary Rashid Alafasy", "مشاري راشد العفاسي", ["alafasy", "al afasy", "al-afasy", "afasy", "affasy", "alafasi", "العفاسي"], {
    nick: ["mishary", "mishari"],
    folder: "mishary-alafasy/r1",
    passages: { kursi: [6392.06, 6446.24], "baqara-fin": [7454.92, 7539.06] },
  }),
  reciter("sudais", "Abdul Rahman Al-Sudais", "عبد الرحمن السديس", ["sudais", "sudays", "soudais", "sudaes", "السديس"], {
    folder: "abdulrahman-sudais/r1",
    passages: { kursi: [4751.42, 4787.54], "baqara-fin": [5557.22, 5624.38] },
  }),
  reciter("muaiqly", "Maher Al-Muaiqly", "ماهر المعيقلي", ["muaiqly", "muaiqli", "mueaqly", "muaqly", "maaiqly", "meaqli", "المعيقلي"], {
    nick: ["maher"],
    folder: "maher-muaiqly/r1",
  }),
  reciter("dosari", "Yasser Al-Dosari", "ياسر الدوسري", ["dosari", "dossari", "dousari", "dawsari", "الدوسري"], {
    nick: ["yasser", "yasir"],
    folder: "yasser-dosari/r1",
    passages: { kursi: [6079.68, 6134.14], "baqara-fin": [7155.52, 7245.78] },
  }),
  reciter("ghamdi", "Saad Al-Ghamdi", "سعد الغامدي", ["ghamdi", "ghamidi", "الغامدي"], {
    folder: "saad-ghamdi/r1",
    passages: { kursi: [5921.62, 5971.54], "baqara-fin": [6969.84, 7053.38] },
  }),
  reciter("abdulbasit", "Abdul Basit Abdul Samad", "عبد الباسط عبد الصمد", ["abdul basit", "abdulbasit", "abdel basset", "abdelbasset", "abd al-basit", "abdul baset", "عبد الباسط", "عبدالباسط"], {
    nick: ["basit", "abdelbasset"],
    folder: "abdulbasit-abdulsamad/r3",
    passages: { kursi: [8458.01, 8512.43], "baqara-fin": [9594.7, 9690.03] },
  }),
  reciter("minshawi", "Muhammad Siddiq Al-Minshawi", "محمد صديق المنشاوي", ["minshawi", "menshawi", "minshawy", "المنشاوي"], {
    folder: "muhammad-minshawi/r1",
    passages: { kursi: [6797.54, 6865.42], "baqara-fin": [8111.6, 8211.13] },
  }),
  reciter("husary", "Mahmoud Khalil Al-Husary", "محمود خليل الحصري", ["husary", "hussary", "hosary", "husari", "الحصري"], {
    folder: "mahmoud-husary/r1",
    passages: { kursi: [10193.04, 10253.75], "baqara-fin": [11813.2, 11956.19] },
  }),
  reciter("sobhi", "Islam Sobhi", "إسلام صبحي", ["sobhi", "subhi", "صبحي"], {
    folder: "islam-sobhi/r1",
  }),
  reciter("kurdi", "Raad Muhammad Al-Kurdi", "رعد محمد الكردي", ["kurdi", "الكردي"], {
    nick: ["raad"],
    folder: "raad-kurdi/r1",
    passages: { kursi: [7282.28, 7339.36], "baqara-fin": [8496.14, 8591.9] },
  }),
  reciter("qatami", "Nasser Al-Qatami", "ناصر القطامي", ["qatami", "qtami", "katami", "القطامي"], {
    folder: "nasser-qatami/r1",
    passages: { kursi: [6421.28, 6470.28], "baqara-fin": [7466.1, 7550.9] },
  }),
  reciter("balushi", "Hazza Al-Balushi", "هزاع البلوشي", ["balushi", "baloushi", "bloushi", "blushi", "البلوشي"], {
    nick: ["hazza"],
    folder: "hazza-balushi/r1",
    missing: [59],
  }),
  reciter("baleela", "Bandar Baleela", "بندر بليلة", ["baleela", "balila", "balilah", "baleelah", "بليلة", "بليله"], {
    nick: ["bandar"],
    folder: "bandar-baleela/r1",
    passages: { kursi: [5338.5, 5378.88], "baqara-fin": [6258.96, 6327.72] },
  }),
  reciter("juhany", "Abdullah Al-Juhany", "عبد الله الجهني", ["juhany", "juhani", "juhaini", "johany", "الجهني"], {
    folder: "abdullah-juhani/r1",
  }),
  reciter("shuraim", "Saud Al-Shuraim", "سعود الشريم", ["shuraim", "shuraym", "shureim", "الشريم"], {
    folder: "saud-shuraim/r1",
    passages: { kursi: [4425.32, 4462.58], "baqara-fin": [5163.55, 5221.52] },
  }),
  reciter("ajmi", "Ahmed Al-Ajmi", "أحمد العجمي", ["ajmi", "ajmy", "ajamy", "ajami", "العجمي"], {
    folder: "ahmad-ajmi/r1",
    passages: { kursi: [5660.54, 5704.33], "baqara-fin": [6627.73, 6703.91] },
  }),
  reciter("abkar", "Idris Abkar", "إدريس أبكر", ["abkar", "abkr", "أبكر", "ابكر"], {
    nick: ["idris", "idrees"],
    folder: "idrees-abkar/r1",
    passages: { kursi: [5810.4, 5865.8], "baqara-fin": [6897.4, 7031.7] },
  }),
  reciter("luhaidan", "Muhammad Al-Luhaidan", "محمد اللحيدان", ["luhaidan", "lohaidan", "luhaydan", "اللحيدان"], {
    folder: "muhammad-luhaidan/r1",
  }),
  reciter("muhaisni", "Muhammad Al-Muhaisni", "محمد المحيسني", ["muhaisni", "mohaisany", "muhaysini", "muhaisny", "muhasny", "المحيسني"], {
    folder: "muhammad-muhaisni/r1",
  }),
]);

export const NOT_IN_LIBRARY = Object.freeze([
  { name: "Abdulrahman Mossad", match: ["mossad", "mosad", "massad", "مسعد"] },
  { name: "Omar Hisham Al-Arabi", match: ["omar hisham", "hisham", "عمر هشام"] },
]);

const surah = (number, translit, french, arabic, match, weight = 1) => ({ kind: "surah", number, translit, french, arabic, match, weight });

export const SURAHS = Object.freeze([
  surah(1, "Al-Fatiha", "L'Ouverture", "الفاتحة", ["fatiha", "fatihah", "faatiha", "الفاتحة"], 0.6),
  surah(18, "Al-Kahf", "La Caverne", "الكهف", ["kahf", "kahaf", "al-kahf", "الكهف"], 1.2),
  surah(19, "Maryam", "Marie", "مريم", ["maryam", "mariam", "مريم"]),
  surah(31, "Luqman", "Luqman", "لقمان", ["luqman", "lukman", "لقمان"]),
  surah(32, "As-Sajda", "La Prosternation", "السجدة", ["sajda", "sajdah", "as-sajda", "السجدة"]),
  surah(36, "Ya-Sin", "Ya-Sin", "يس", ["yasin", "yaseen", "ya-sin", "ya sin", "ya-seen", "yassin", "سورة يس"], 1.5),
  surah(44, "Ad-Dukhan", "La Fumée", "الدخان", ["dukhan", "dukhaan", "الدخان"]),
  surah(49, "Al-Hujurat", "Les Appartements", "الحجرات", ["hujurat", "hujuraat", "الحجرات"]),
  surah(50, "Qaf", "Qaf", "ق", ["surah qaf", "surat qaf", "sourate qaf", "sura qaf", "سورة ق"]),
  surah(55, "Ar-Rahman", "Le Tout Miséricordieux", "الرحمن", ["rahman", "rahmaan", "ar-rahman", "الرحمن"], 1.6),
  surah(56, "Al-Waqi'a", "L'Événement", "الواقعة", ["waqiah", "waqia", "waqi'a", "waqiaa", "waqiya", "الواقعة"], 1.3),
  surah(59, "Al-Hashr", "L'Exode", "الحشر", ["hashr", "hashar", "الحشر"]),
  surah(67, "Al-Mulk", "La Royauté", "الملك", ["mulk", "al-mulk", "tabarak", "الملك"], 1.6),
  surah(69, "Al-Haqqa", "Celle qui montre la vérité", "الحاقة", ["haqqa", "haaqqa", "haqqah", "al-haqqah", "الحاقة"]),
  surah(71, "Nuh", "Noé", "نوح", ["surah nuh", "surah nooh", "surat nuh", "sourate nuh", "سورة نوح"]),
  surah(73, "Al-Muzzammil", "L'Enveloppé", "المزمل", ["muzzammil", "muzammil", "المزمل"]),
  surah(74, "Al-Muddaththir", "Le Revêtu d'un manteau", "المدثر", ["muddathir", "muddaththir", "mudathir", "muddassir", "المدثر"]),
  surah(75, "Al-Qiyama", "La Résurrection", "القيامة", ["qiyama", "qiyamah", "al-qiyamah", "القيامة"]),
  surah(76, "Al-Insan", "L'Homme", "الإنسان", ["insan", "insaan", "al-insan", "الإنسان", "الانسان"]),
  surah(78, "An-Naba", "La Nouvelle", "النبأ", ["naba", "nabaa", "naba'", "an-naba", "النبأ", "النبا"], 1.2),
  surah(79, "An-Nazi'at", "Les Anges qui arrachent", "النازعات", ["naziat", "nazi'at", "naziaat", "النازعات"]),
  surah(80, "Abasa", "Il s'est renfrogné", "عبس", ["abasa", "سورة عبس"]),
  surah(81, "At-Takwir", "L'Obscurcissement", "التكوير", ["takwir", "takweer", "التكوير"]),
  surah(83, "Al-Mutaffifin", "Les Fraudeurs", "المطففين", ["mutaffifin", "mutaffifeen", "المطففين"]),
  surah(85, "Al-Buruj", "Les Constellations", "البروج", ["buruj", "burooj", "البروج"]),
  surah(87, "Al-A'la", "Le Très-Haut", "الأعلى", ["al-a'la", "al a'la", "al-ala", "al ala", "al-aala", "surah aala", "الأعلى", "الاعلى"]),
  surah(88, "Al-Ghashiya", "L'Enveloppante", "الغاشية", ["ghashiya", "ghashiyah", "الغاشية"]),
  surah(89, "Al-Fajr", "L'Aube", "الفجر", ["surah fajr", "surah al fajr", "surah al-fajr", "surat al fajr", "سورة الفجر"]),
  surah(91, "Ash-Shams", "Le Soleil", "الشمس", ["surah shams", "surah ash shams", "surah ash-shams", "سورة الشمس"]),
  surah(93, "Ad-Duha", "Le Jour montant", "الضحى", ["duha", "dhuha", "ad-duha", "الضحى"]),
  surah(94, "Ash-Sharh", "L'Ouverture de la poitrine", "الشرح", ["sharh", "inshirah", "ash-sharh", "الشرح"]),
  surah(97, "Al-Qadr", "La Destinée", "القدر", ["surah qadr", "surah al qadr", "surah al-qadr", "سورة القدر"]),
  surah(112, "Al-Ikhlas", "Le Monothéisme pur", "الإخلاص", ["ikhlas", "ikhlaas", "al-ikhlas", "الإخلاص", "الاخلاص"], 0.6),
]);

export const PASSAGES = Object.freeze([
  { kind: "passage", id: "kursi", surah: 2, translit: "Ayat al-Kursi", french: "Le verset du Trône", arabic: "آية الكرسي", match: ["kursi", "kursy", "kursee", "الكرسي"] },
  { kind: "passage", id: "baqara-fin", surah: 2, translit: "Fin d'Al-Baqara", french: "Les deux derniers versets", arabic: "خواتيم سورة البقرة", match: ["baqara", "baqarah", "البقرة", "خواتيم"] },
]);

export const CHANNELS = Object.freeze({ quranTv: "UCos52azQNBgW63_9uDJoPDA" });

const ARABIC_MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const OCCULT_STRONG_LATIN = /\b(magi[ce]\w*|sihr|sehr|djinns?|jnoun|taw[ie]+z\w*|ta'?weez\w*|talism\w*|amulet\w*|spells?|curses?|hex|witch\w*|sorc\w*|occult\w*|envo[uû]t\w*|d[eé]senvo[uû]t\w*|marabout\w*|wazif\w*|ja+du|bandish|vashikaran|exorc\w*|retour affectif|love back|lost love|husband back|wife back|charms?|horoscope|astrolog\w*|voyance)\b/i;
const OCCULT_BROAD_LATIN = /\b(jinns?|jins?|possess\w*|evil eye|nazar|r[ou]?q[iy]+a+h?|rukya+h?|satan\w*|shayt[ao]n\w*|shaitan\w*|demons?|mauvais (?:oeil|œil)|protection|cure|cancer|healing|rizq|rizk|money|wealth|richesse)\b/i;
const OCCULT_STRONG_FRAGMENTS = [
  "سحر", "ساحر", "مسحور", "شعوذ", "مشعوذ", "طلاسم", "طلسم", "تعويذ", "تعاويذ", "تسخير", "جلب الحبيب", "عزائم", "كهانة", "كاهن",
  "العراف", "عرافة", "طرد الجن", "اخراج الجن", "مس الجن", "جادو", "تعویذ", "وظیفہ", "بندش", "عملیات",
].map(plainText);
const OCCULT_BROAD_FRAGMENTS = [
  "رقية", "رقيه", "الرقى", "تحصين", "الحسد", "الحاسد", "مجربة", "مجرب", "روحاني", "جلب", "عزيمة", "الشيطان", "شيطان", "الشياطين",
  "الرزق", "رزق",
].map(plainText);
const OCCULT_WORDS = ["جن", "الجن", "والجن", "للجن", "بالجن", "الجان", "جني", "مس", "المس", "حسد"];
const POLITICS = /\b(mujahid\w*|moudjahid\w*|jihad\w*|djihad\w*|caliphate|khilafa\w*|califat)\b/i;
const POLITICS_FRAGMENTS = ["مجاهد", "جهاد", "الخلافة"].map(plainText);
const WORD = /[\p{L}\p{N}]/u;

export function normalize(text) {
  return String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\u2018\u2019\u0060\u00b4]/g, "'");
}

function plainText(text) {
  return normalize(text).replace(ARABIC_MARKS, "");
}

export function mentions(text, words) {
  return words.some((raw) => {
    const word = normalize(raw);
    let from = 0;
    while (word) {
      const at = text.indexOf(word, from);
      if (at < 0) return false;
      const before = at > 0 ? text[at - 1] : "";
      const after = text[at + word.length] ?? "";
      if (!WORD.test(before) && !WORD.test(after)) return true;
      from = at + 1;
    }
    return false;
  });
}

export function subjectTitle(subject) {
  return subject.kind === "surah" ? `Sourate ${subject.translit}` : subject.translit;
}

export function subjectArabic(subject) {
  return subject.kind === "surah" ? `سورة ${subject.arabic}` : subject.arabic;
}

export function subjectKey(subject) {
  return subject.kind === "surah" ? `surah-${subject.number}` : subject.id;
}

function strongMatch(plain) {
  return OCCULT_STRONG_LATIN.test(plain)
    || POLITICS.test(plain)
    || OCCULT_STRONG_FRAGMENTS.some((fragment) => plain.includes(fragment))
    || POLITICS_FRAGMENTS.some((fragment) => plain.includes(fragment));
}

function joined(texts) {
  return plainText(texts.flat().filter((text) => typeof text === "string").join(" \n "));
}

export function forbiddenContent(...texts) {
  const plain = joined(texts);
  return strongMatch(plain)
    || OCCULT_BROAD_LATIN.test(plain)
    || OCCULT_BROAD_FRAGMENTS.some((fragment) => plain.includes(fragment))
    || mentions(plain, OCCULT_WORDS);
}

export function forbiddenDescription(...texts) {
  return strongMatch(joined(texts));
}

export function offers(voice, subject) {
  return subject.kind === "surah" ? !voice.missing.includes(subject.number) : Array.isArray(voice.passages[subject.id]);
}

export function recitationUrl(voice, subject) {
  if (!FOLDER.test(String(voice.folder))) throw new Error("Dossier mp3quran invalide.");
  const number = subject.kind === "surah" ? subject.number : subject.surah;
  if (!(Number.isInteger(number) && number >= 1 && number <= 114)) throw new Error("Sourate invalide.");
  return `${MP3QURAN.origin}/audio/${voice.folder}/${String(number).padStart(3, "0")}.mp3`;
}

export function passageClip(voice, subject) {
  const [start, end] = voice.passages[subject.id];
  const from = Math.max(0, start - QURAN.leadIn);
  return { start: Number(from.toFixed(2)), length: Number((end + QURAN.tail - from).toFixed(2)) };
}

function weighted(list, random) {
  const total = list.reduce((sum, entry) => sum + (entry.weight ?? 1), 0);
  let roll = random() * total;
  for (const entry of list) {
    roll -= entry.weight ?? 1;
    if (roll < 0) return entry;
  }
  return list.at(-1);
}

function oneOf(list, random) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

const LIVE_WORDS = new Set(["live", "direct", "en direct", "mecque", "la mecque", "makkah", "mecca"]);
const DUA_WORDS = new Set(["dua", "doua", "douaa", "duaa", "invocation", "invocations", "duas", "douas", "qunut", "qunoot"]);
const ARTICLE = /^(?:(?:sourate|surah|surat|sura)\s+)?(?:(?:al|an|ar|as|ash|ad|at|az)[\s-])?/;

export function parseFocus(text) {
  const value = normalize(text).replace(/\s+/g, " ").trim();
  if (!value) return { focus: {} };
  if (LIVE_WORDS.has(value)) return { live: true };
  if (DUA_WORDS.has(value)) return { refused: "Les douâs ne sont pas dans la base coranique mp3quran : le mode Coran ne passe que le Coran, sourates et passages." };
  const found = RECITERS.find((entry) => mentions(value, [...entry.match, ...entry.nick]));
  if (found) return { focus: { reciter: found.id } };
  const missing = NOT_IN_LIBRARY.find((entry) => mentions(value, entry.match));
  if (missing) return { refused: `${missing.name} n'est pas dans la base coranique mp3quran, d'où vient tout le son du mode Coran.` };
  const bare = value.replace(ARTICLE, "").trim();
  const subjects = [...SURAHS, ...PASSAGES];
  const subject = subjects.find((entry) => entry.kind === "surah" && String(entry.number) === bare)
    ?? subjects.find((entry) => normalize(entry.translit).replace(ARTICLE, "") === bare)
    ?? subjects.find((entry) => entry.match.some((word) => {
      const known = normalize(word);
      return known === value || known === bare || known.replace(ARTICLE, "") === bare;
    }))
    ?? subjects.find((entry) => mentions(value, entry.match));
  if (subject) return { focus: { subject: subjectKey(subject) } };
  return { error: true };
}

export function pickRecitation({ random = Math.random, focus = {}, recent = [] } = {}) {
  const avoided = new Set(recent);
  const voices = focus.reciter ? RECITERS.filter((entry) => entry.id === focus.reciter) : RECITERS;
  const usable = (list) => list.filter((entry) => voices.some((voice) => offers(voice, entry)));
  let subject;
  if (focus.subject) {
    subject = [...SURAHS, ...PASSAGES].find((entry) => subjectKey(entry) === focus.subject);
  } else {
    const passages = usable(PASSAGES);
    if (random() < QURAN.surahShare || !passages.length) {
      const surahs = usable(SURAHS);
      const fresh = surahs.filter((entry) => !avoided.has(subjectKey(entry)));
      subject = weighted(fresh.length ? fresh : surahs, random);
    } else {
      subject = oneOf(passages, random);
    }
  }
  const pool = subject ? voices.filter((voice) => offers(voice, subject)) : [];
  if (!pool.length) return null;
  const fresh = pool.filter((entry) => !avoided.has(entry.id));
  const chosen = oneOf(fresh.length ? fresh : pool, random);
  return { reciter: chosen, subject, key: `${chosen.id}:${subjectKey(subject)}` };
}

export async function recitationTrack(pick, probe) {
  const url = recitationUrl(pick.reciter, pick.subject);
  const clip = pick.subject.kind === "passage" ? passageClip(pick.reciter, pick.subject) : null;
  const durationSeconds = clip ? clip.length : await probe(url);
  if (!(durationSeconds > 0)) return null;
  return {
    title: `${subjectTitle(pick.subject)} · ${pick.reciter.name}`,
    artist: pick.reciter.name,
    url,
    durationSeconds,
    isLive: false,
    clip,
    inputs: [{ url, headers: {}, local: false }],
    resolvedAt: Date.now(),
  };
}

export function trustedTrack(track, source) {
  return Boolean(track) && track.channelVerified === true && track.channelId === source.channel && !forbiddenContent(track.title, track.tags ?? []) && !forbiddenDescription(track.description);
}

export const LIVE_SOURCE = Object.freeze({ channel: CHANNELS.quranTv });
export const LIVE_URL = `https://www.youtube.com/channel/${CHANNELS.quranTv}/live`;

export function createQuranSession({ probe, resolver, prepareScene, focus = {}, maxSeconds = QURAN.maxSeconds, random = Math.random }) {
  const recent = [];
  const folders = new Set();
  let closed = false;

  const remember = (...keys) => {
    recent.push(...keys);
    recent.splice(0, Math.max(0, recent.length - QURAN.memory));
  };

  async function staged(pick, track) {
    const folder = await mkdtemp(path.join(tmpdir(), "yabujin-quran-"));
    folders.add(folder);
    const dispose = async () => {
      folders.delete(folder);
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    };
    try {
      return { scene: await prepareScene(pick, track, folder), dispose };
    } catch (error) {
      await dispose();
      throw error;
    }
  }

  return {
    async next(signal) {
      for (let attempt = 0; attempt < QURAN.attempts && !closed; attempt += 1) {
        signal?.throwIfAborted();
        const pick = pickRecitation({ random, focus, recent });
        if (!pick) break;
        remember(pick.key, pick.reciter.id, subjectKey(pick.subject));
        const track = await recitationTrack(pick, probe).catch(() => null);
        signal?.throwIfAborted();
        if (!track || track.durationSeconds > maxSeconds) continue;
        const entry = { id: pick.key, url: track.url, title: track.title };
        return { pick, entry, track, ...(await staged(pick, track)) };
      }
      throw new Error(closed ? "Mode Coran arrêté." : "Aucune récitation disponible pour l'instant sur mp3quran, réessaie dans un instant.");
    },
    async live(signal) {
      const track = await resolver.resolve({ kind: "url", value: LIVE_URL, trusted: false }, "quran").catch(() => null);
      signal?.throwIfAborted();
      if (!track?.isLive || !trustedTrack(track, LIVE_SOURCE)) throw new Error("Le direct officiel de La Mecque (KSA Qur'an TV) n'est pas disponible pour l'instant.");
      const pick = { reciter: null, subject: { kind: "live", translit: "En direct de La Mecque", french: "Masjid al-Haram", arabic: "بث مباشر من المسجد الحرام" }, live: true };
      const entry = { id: null, url: track.url ?? LIVE_URL, title: track.title, channelId: track.channelId };
      return { pick, entry, track, ...(await staged(pick, track)) };
    },
    async close() {
      closed = true;
      await Promise.all([...folders].map((folder) => rm(folder, { recursive: true, force: true }).catch(() => {})));
      folders.clear();
    },
  };
}
