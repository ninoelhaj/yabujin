const MARKS = /\p{M}/gu;
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;
const SPACES = /\s+/g;
const SMALL_CAPS = new Map([
  [0x1d00, "a"], [0x0299, "b"], [0x1d04, "c"], [0x1d05, "d"], [0x1d07, "e"], [0xa730, "f"], [0x0262, "g"],
  [0x029c, "h"], [0x026a, "i"], [0x1d0a, "j"], [0x1d0b, "k"], [0x029f, "l"], [0x1d0d, "m"], [0x0274, "n"],
  [0x1d0f, "o"], [0x1d18, "p"], [0x0280, "r"], [0xa731, "s"], [0x1d1b, "t"], [0x1d1c, "u"], [0x1d20, "v"],
  [0x1d21, "w"], [0x028f, "y"], [0x1d22, "z"],
].map(([point, letter]) => [String.fromCodePoint(point), letter]));
const SMALL_CAP = new RegExp(`[${[...SMALL_CAPS.keys()].join("")}]`, "gu");

export function plainSmallCaps(value) {
  return String(value ?? "").replace(SMALL_CAP, (letter) => SMALL_CAPS.get(letter));
}

export function foldName(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(MARKS, "")
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(SMALL_CAP, (letter) => SMALL_CAPS.get(letter))
    .toLowerCase()
    .replace(SPACES, " ")
    .trim();
}

const BACKSLASH = String.fromCharCode(92);
const HIDDEN_POINTS = [
  [0x0000, 0x001f], [0x007f, 0x009f], [0x00ad], [0x034f], [0x061c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f],
  [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x2800], [0x3164], [0xfe00, 0xfe0f], [0xfeff], [0xffa0], [0xe0000, 0xe007f],
];
const codePoint = (point) => `${BACKSLASH}u{${point.toString(16)}}`;
const HIDDEN = new RegExp(`[${HIDDEN_POINTS.map(([from, to]) => (to ? `${codePoint(from)}-${codePoint(to)}` : codePoint(from))).join("")}]`, "gu");
const STACKED_MARKS = /(\p{M}{2})\p{M}+/gu;
const OVERSIZED = /[\u{fdfd}\u{12000}-\u{1254f}\u{a9c5}\u{102a}\u{0bf5}\u{0b9f}]/gu;
const LABEL_SPACES = /\s+/gu;
export const INVISIBLE_NAME = "(nom invisible)";

export function cleanLabel(value, max = 32) {
  const text = String(value ?? "")
    .normalize("NFC")
    .replace(HIDDEN, "")
    .replace(STACKED_MARKS, "$1")
    .replace(OVERSIZED, "□")
    .replace(LABEL_SPACES, " ")
    .trim();
  const characters = [...text];
  return characters.length > max ? `${characters.slice(0, max - 1).join("").trimEnd()}…` : text;
}

export function nameLabel(value, max = 32) {
  return cleanLabel(value, max) || INVISIBLE_NAME;
}
