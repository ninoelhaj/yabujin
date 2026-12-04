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
