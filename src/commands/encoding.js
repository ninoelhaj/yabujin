import { createHash } from "node:crypto";
import { cleanLabel, plainSmallCaps } from "../fold.js";
import { view } from "../ui/views.js";

const OUTPUT_MAX = 1_700;
const INPUT_MAX = 4_000;
const DECODE_LAYERS = 6;
const SCRIPTS = [
  ["Latin", "latin"], ["Cyrillic", "cyrillique"], ["Greek", "grec"], ["Arabic", "arabe"], ["Hebrew", "hébreu"], ["Han", "chinois"],
  ["Hiragana", "hiragana"], ["Katakana", "katakana"], ["Hangul", "coréen"], ["Thai", "thaï"], ["Devanagari", "devanagari"],
  ["Armenian", "arménien"], ["Georgian", "géorgien"], ["Cherokee", "cherokee"],
].map(([script, label]) => [new RegExp(`^\\p{Script=${script}}$`, "u"), label]);
const MORSE = new Map(Object.entries({
  a: ".-", b: "-...", c: "-.-.", d: "-..", e: ".", f: "..-.", g: "--.", h: "....", i: "..", j: ".---", k: "-.-", l: ".-..", m: "--",
  n: "-.", o: "---", p: ".--.", q: "--.-", r: ".-.", s: "...", t: "-", u: "..-", v: "...-", w: ".--", x: "-..-", y: "-.--", z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...",
  ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", "_": "..--.-", "\"": ".-..-.", "@": ".--.-.",
}));
const FROM_MORSE = new Map([...MORSE].map(([letter, code]) => [code, letter]));
const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true });

export class EncodingError extends Error {}

function strip(text) {
  return String(text ?? "").slice(0, INPUT_MAX);
}

function utf8(buffer) {
  try {
    return STRICT_UTF8.decode(buffer);
  } catch {
    return null;
  }
}

function readable(text) {
  if (!text) return false;
  const characters = [...text];
  const printable = characters.filter((character) => /[\p{L}\p{N}\p{P}\p{S}\p{Zs}\n\r\t]/u.test(character)).length;
  return printable / characters.length >= 0.9;
}

export function toBase64(text) {
  return Buffer.from(strip(text), "utf8").toString("base64");
}

export function fromBase64(text) {
  const raw = strip(text).trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.replace(/=+$/, "").length % 4 === 1) throw new EncodingError("Ce n'est pas du base64 valide.");
  const decoded = utf8(Buffer.from(raw, "base64"));
  if (decoded === null || !readable(decoded)) throw new EncodingError("Base64 valide, mais le résultat n'est pas du texte lisible (sans doute un fichier).");
  return decoded;
}

export function toHex(text) {
  return Buffer.from(strip(text), "utf8").toString("hex").replace(/(..)(?!$)/g, "$1 ");
}

export function fromHex(text) {
  const raw = strip(text).trim().replace(/^0x/i, "").replace(/[\s:]|\\x|0x/gi, "");
  if (!raw || raw.length % 2 || !/^[0-9a-f]+$/i.test(raw)) throw new EncodingError("Ce n'est pas de l'hexadécimal valide (paires de chiffres 0-9 et a-f).");
  const decoded = utf8(Buffer.from(raw, "hex"));
  if (decoded === null || !readable(decoded)) throw new EncodingError("Hexadécimal valide, mais le résultat n'est pas du texte lisible.");
  return decoded;
}

export function toBinary(text) {
  return [...Buffer.from(strip(text), "utf8")].map((byte) => byte.toString(2).padStart(8, "0")).join(" ");
}

export function fromBinary(text) {
  const raw = strip(text).replace(/\s+/g, "");
  if (!raw || raw.length % 8 || !/^[01]+$/.test(raw)) throw new EncodingError("Ce n'est pas du binaire valide (groupes de 8 chiffres 0 et 1).");
  const decoded = utf8(Buffer.from(raw.match(/.{8}/g).map((group) => Number.parseInt(group, 2))));
  if (decoded === null || !readable(decoded)) throw new EncodingError("Binaire valide, mais le résultat n'est pas du texte lisible.");
  return decoded;
}

export function urlEncode(text) {
  return encodeURIComponent(strip(text));
}

export function urlDecode(text) {
  try {
    return decodeURIComponent(strip(text).replace(/\+/g, " "));
  } catch {
    throw new EncodingError("Encodage d'adresse invalide (un % n'est pas suivi de deux chiffres hexadécimaux).");
  }
}

export function caesar(text, shift) {
  const step = ((Math.trunc(shift) % 26) + 26) % 26;
  return strip(text).replace(/[a-z]/gi, (letter) => {
    const base = letter <= "Z" ? 65 : 97;
    return String.fromCharCode(((letter.charCodeAt(0) - base + step) % 26) + base);
  });
}

export function rot13(text) {
  return caesar(text, 13);
}

export function toMorse(text) {
  const words = strip(text).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim().split(/\s+/);
  return words.map((word) => [...word].map((character) => MORSE.get(character)).filter(Boolean).join(" ")).filter(Boolean).join(" / ");
}

export function fromMorse(text) {
  const raw = strip(text).trim().replace(/[·•]/g, ".").replace(/[–—_]/g, "-");
  if (!raw || !/^[.\-\s/|]+$/.test(raw)) throw new EncodingError("Ce n'est pas du morse (points, tirets, espaces et / entre les mots).");
  return raw.split(/\s*[/|]\s*/).map((word) => word.split(/\s+/).map((code) => FROM_MORSE.get(code) ?? "?").join("")).join(" ");
}

export function asciiCodes(text) {
  return [...strip(text)].slice(0, 200).map((character) => `${character === " " ? "␣" : character} ${character.codePointAt(0)}`).join(" · ");
}

function scriptOf(character) {
  if (/\p{M}/u.test(character)) return "accent ajouté";
  return SCRIPTS.find(([pattern]) => pattern.test(character))?.[1] ?? (/\p{L}/u.test(character) ? "autre écriture" : null);
}

export function unicodeReport(text) {
  const characters = [...strip(text)].slice(0, 60);
  const lines = characters.map((character) => {
    const point = `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
    const script = scriptOf(character);
    const shown = /[\p{C}\p{Z}]/u.test(character) && character !== " " ? "(invisible)" : character === " " ? "␣" : character;
    return `${shown}  ${point}${script ? `  ${script}` : ""}`;
  });
  const scripts = new Set(characters.map(scriptOf).filter((script) => script && script !== "accent ajouté" && script !== "autre écriture"));
  return { lines, mixed: scripts.size > 1 ? [...scripts] : null };
}

export function unmask(text) {
  const source = strip(text);
  const shown = source
    .split(/\r?\n/)
    .map((line) => plainSmallCaps(cleanLabel(line.normalize("NFKC"), 400)).normalize("NFC").replace(/\p{M}/gu, ""))
    .join("\n")
    .trim();
  const removed = [...source].length - [...shown].length;
  return { text: shown, changed: shown !== source.trim(), removed: Math.max(0, removed) };
}

export function hashes(text) {
  const data = Buffer.from(strip(text), "utf8");
  return ["md5", "sha1", "sha256", "sha512"].map((name) => [name.toUpperCase().replace("SHA", "SHA-"), createHash(name).update(data).digest("hex")]);
}

const DETECTORS = [
  ["adresse encodée", (text) => (/%[0-9a-f]{2}/i.test(text) ? urlDecode(text) : null)],
  ["binaire", (text) => (/^[01\s]+$/.test(text.trim()) && text.replace(/\s/g, "").length >= 8 ? fromBinary(text) : null)],
  ["morse", (text) => (/^[.\-\s/|·•–—]+$/.test(text.trim()) && /[.\-·•]/.test(text) ? fromMorse(text) : null)],
  ["hexadécimal", (text) => (/^(?:0x)?[0-9a-f\s:]+$/i.test(text.trim()) && text.replace(/[\s:]|^0x/gi, "").length >= 4 ? fromHex(text) : null)],
  ["base64", (text) => (/^[A-Za-z0-9+/_\-\s]+={0,2}$/.test(text.trim()) && text.replace(/\s/g, "").length >= 8 ? fromBase64(text) : null)],
];

export function decodeLayers(text) {
  const layers = [];
  let current = strip(text).trim();
  for (let depth = 0; depth < DECODE_LAYERS; depth += 1) {
    let next = null;
    for (const [kind, attempt] of DETECTORS) {
      try {
        const value = attempt(current);
        if (value !== null && value !== current && value.trim()) {
          next = { kind, value };
          break;
        }
      } catch {}
    }
    if (!next) break;
    layers.push(next);
    current = next.value.trim();
  }
  return layers;
}

export function codeBlock(text) {
  const safe = String(text ?? "").replace(/`/g, "ˋ");
  const cut = safe.length > OUTPUT_MAX ? `${safe.slice(0, OUTPUT_MAX)}…` : safe;
  return `\`\`\`\n${cut || " "}\n\`\`\``;
}

const TOOL_SECONDS = 90;
const COMMON_PAIRS = new Set(["es", "le", "de", "en", "re", "nt", "on", "er", "te", "ou", "an", "ne", "se", "ur", "it", "ti", "me", "la", "ai", "is", "us", "ie", "et", "ra", "qu", "ue", "ce", "in", "il", "tr", "th", "he", "nd", "ha", "at", "or", "ar", "st", "to", "ng", "ea", "ve", "co", "ro", "io", "al", "ri", "ma", "ns", "ss", "em", "je", "jo", "bo", "so", "pa", "po", "ch", "ll", "mo", "ca", "no", "pe", "pr", "da", "sa", "su", "lu", "ta", "vo", "ui", "oi", "au", "eu"]);
const COMMON_WORDS = new Set(["le", "la", "les", "de", "des", "un", "une", "et", "est", "je", "tu", "il", "on", "nous", "vous", "pas", "que", "qui", "pour", "dans", "sur", "avec", "mais", "the", "and", "you", "is", "are", "to", "of", "it", "in", "that", "this", "bonjour", "salut", "merci", "hello", "secret", "message"]);

export function plausibility(text) {
  const words = text.toLowerCase().split(/[^a-zà-ÿ]+/).filter(Boolean);
  let pairs = 0;
  let hits = 0;
  for (const word of words) {
    for (let index = 0; index < word.length - 1; index += 1) {
      pairs += 1;
      if (COMMON_PAIRS.has(word.slice(index, index + 2))) hits += 1;
    }
  }
  const known = words.filter((word) => COMMON_WORDS.has(word)).length;
  return (pairs ? hits / pairs : 0) + known * 0.5;
}

export function toolReply(kicker, title, rows, options = {}) {
  return view.toolCard({ kicker, title, rows, ...options });
}

export function sendTool(ctx, payload, seconds = TOOL_SECONDS) {
  if (!payload.full) return ctx.reply(payload, seconds);
  return ctx.app.messenger.sendWithFiles(ctx.message.channel, payload, [{ attachment: Buffer.from(payload.full, "utf8"), name: "resultat.txt" }], seconds, ctx.message.author.id);
}

function needsText(ctx, usage) {
  const text = ctx.args.trim();
  if (!text) {
    void ctx.fail(`Usage : ${usage}`);
    return null;
  }
  return text;
}

function simple(names, usage, title, transform) {
  return {
    names,
    async run(ctx) {
      const text = needsText(ctx, usage);
      if (text === null) return null;
      try {
        return sendTool(ctx, toolReply(title, title, [{ label: "Texte", value: text }, { label: "Résultat", value: transform(text), mono: true }]));
      } catch (error) {
        if (error instanceof EncodingError) return ctx.fail(error.message);
        throw error;
      }
    },
  };
}

export const encodingCommands = [
  simple(["b64", "base64"], "b64 <texte>", "Base64", toBase64),
  simple(["b64d", "base64d", "unb64"], "b64d <base64>", "Base64 décodé", fromBase64),
  simple(["hex"], "hex <texte>", "Hexadécimal", toHex),
  simple(["hexd", "unhex"], "hexd <hexadécimal>", "Hexadécimal décodé", fromHex),
  simple(["bin", "binaire"], "bin <texte>", "Binaire", toBinary),
  simple(["bind", "unbin"], "bind <01001000 …>", "Binaire décodé", fromBinary),
  simple(["urlenc"], "urlenc <texte>", "Encodage d'adresse", urlEncode),
  simple(["urldec"], "urldec <texte>", "Adresse décodée", urlDecode),
  simple(["rot13"], "rot13 <texte>", "ROT13", rot13),
  simple(["morse"], "morse <texte>", "Morse", toMorse),
  simple(["morsed", "unmorse"], "morsed <.- -... …>", "Morse décodé", fromMorse),
  simple(["ascii"], "ascii <texte>", "Codes des caractères", asciiCodes),
  {
    names: ["cesar", "césar", "caesar"],
    async run(ctx) {
      const shift = /^-?\d{1,2}$/.test(ctx.argv[0] ?? "") ? Number(ctx.argv[0]) : null;
      const text = (shift === null ? ctx.args : ctx.args.replace(/^\s*-?\d{1,2}\s*/, "")).trim();
      if (!text) return ctx.fail("Usage : cesar 3 <texte> · ou cesar <texte> pour essayer les 25 décalages");
      if (shift !== null) return sendTool(ctx, toolReply("César", `César, décalage ${shift}`, [{ label: "Texte", value: text }, { label: "Résultat", value: caesar(text, shift) }]));
      const sample = text.slice(0, 60);
      const tries = Array.from({ length: 25 }, (_, index) => ({ shift: index + 1, value: caesar(sample, index + 1) }))
        .sort((left, right) => plausibility(right.value) - plausibility(left.value))
        .slice(0, 12);
      return sendTool(ctx, toolReply("César", "César, les meilleurs décalages", tries.map((entry) => ({ label: `+${entry.shift}`, value: entry.value })), { subtitle: `les 12 décalages qui ressemblent le plus à du vrai texte${text.length > 60 ? " · 60 premiers caractères" : ""}` }));
    },
  },
  {
    names: ["unicode", "uni"],
    async run(ctx) {
      const text = needsText(ctx, "unicode <texte>");
      if (text === null) return null;
      const report = unicodeReport(text);
      const subtitle = report.mixed ? `⚠ écritures mélangées : ${report.mixed.join(", ")} (souvent une lettre déguisée)` : "chaque caractère avec son code et son alphabet";
      const rows = report.lines.map((line) => {
        const [character, ...rest] = line.split(/\s{2,}/);
        return { label: character, value: rest.join(" · ") || "?" };
      });
      return sendTool(ctx, toolReply("Unicode", "Caractères", rows, { subtitle, tone: report.mixed ? "warn" : null }));
    },
  },
  {
    names: ["decode", "dec", "auto"],
    async run(ctx) {
      const text = needsText(ctx, "decode <texte encodé>");
      if (text === null) return null;
      const layers = decodeLayers(text);
      if (!layers.length) return ctx.fail("Rien reconnu : ni base64, ni hexadécimal, ni binaire, ni adresse encodée, ni morse.");
      const path = layers.map((layer) => layer.kind).join(" → ");
      return sendTool(ctx, toolReply("Décodage", `Décodé en ${layers.length} couche${layers.length > 1 ? "s" : ""}`, [{ label: "Couches", value: path }, { label: "Résultat", value: layers.at(-1).value }], { subtitle: "les liens et mentions décodés ne sont jamais actifs" }));
    },
  },
  {
    names: ["vrai", "demasque", "démasque", "unmask"],
    async run(ctx) {
      const text = needsText(ctx, "vrai <texte piégé ou en police fantaisie>");
      if (text === null) return null;
      const result = unmask(text);
      const subtitle = !result.changed ? "rien de caché" : result.removed ? `${result.removed} caractère${result.removed > 1 ? "s" : ""} caché${result.removed > 1 ? "s" : ""} ou déguisé${result.removed > 1 ? "s" : ""} retiré${result.removed > 1 ? "s" : ""}` : "polices déguisées remises en lettres normales";
      return sendTool(ctx, toolReply("Démasquage", "Texte réel", [{ label: "Avant", value: text }, { label: "Réel", value: result.text || "(rien de visible)" }], { subtitle }));
    },
  },
  {
    names: ["hash"],
    async run(ctx) {
      const text = needsText(ctx, "hash <texte>");
      if (text === null) return null;
      return sendTool(ctx, toolReply("Empreintes", "Empreintes", hashes(text).map(([name, value]) => ({ label: name, value, mono: true }))));
    },
  },
];
