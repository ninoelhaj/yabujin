import { WORDMARK, fraktur } from "../brand.js";

export const ICON = Object.freeze({
  music: "♫",
  video: "▶",
  ok: "✦",
  error: "✖",
  warn: "⚠",
  queue: "☰",
  volume: "◈",
  skip: "⏭",
  stop: "◼",
  leave: "⇥",
  join: "⇤",
  lock: "⛓",
  ban: "⛔",
  shield: "⛨",
  time: "⌛",
  broom: "✂",
  note: "✎",
});

const ESC = "\u001b[";
const RESET = `${ESC}0m`;
const INK = Object.freeze({ crimson: "1;31", blood: "31", gold: "33", bone: "37", ash: "30" });

const MARKDOWN = /([\\*_~`|<>#[\]])/g;
const MENTION = /@/g;
const BACKTICK = /`/g;
const UNSAFE_CODE = /[\u0000-\u001f\u007f`]/g;
const ACCENTS = /\p{M}/gu;
const DIVIDERS = new Map();

function cut(value, max) {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function clean(text, max = 90) {
  return cut(text, max).replace(MARKDOWN, "\\$1").replace(MENTION, "@\u200b");
}

export function plain(text, max = 90) {
  return cut(String(text ?? "").replace(UNSAFE_CODE, (char) => (char === "`" ? "ˋ" : " ")), max);
}

export function caps(text) {
  return String(text).normalize("NFD").replace(ACCENTS, "").toUpperCase();
}

export function code(text) {
  return `\`${String(text).replace(BACKTICK, "ˋ")}\``;
}

export function link(label, url) {
  return `[${clean(label, 40)}](<${url}>)`;
}

export function duration(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "--:--";
  }
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function span(seconds) {
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) {
    return `${total}s`;
  }
  if (total < 3600) {
    return `${Math.round(total / 60)}min`;
  }
  if (total < 86_400) {
    return `${Math.round(total / 3600)}h`;
  }
  return `${Math.round(total / 86_400)}j`;
}

export function progress(ratio, size = 18) {
  const filled = Math.min(size, Math.max(0, Math.round(ratio * size)));
  return "▰".repeat(filled) + "▱".repeat(size - filled);
}

export function tags(values) {
  return values.filter(Boolean).map((value) => `‹${value}›`).join(" ");
}

export function divider(name) {
  let line = DIVIDERS.get(name);
  if (!line) {
    line = `-# ◆━━━━━━━ ✦ ${WORDMARK} · ${fraktur(name)} ✦ ━━━━━━━◆`;
    DIVIDERS.set(name, line);
  }
  return line;
}

export const ink = Object.freeze({
  crimson: (text) => `${ESC}${INK.crimson}m${text}${RESET}`,
  blood: (text) => `${ESC}${INK.blood}m${text}${RESET}`,
  gold: (text) => `${ESC}${INK.gold}m${text}${RESET}`,
  bone: (text) => `${ESC}${INK.bone}m${text}${RESET}`,
  ash: (text) => `${ESC}${INK.ash}m${text}${RESET}`,
});

export function plate({ name, title, label, body = [], chips = [], status, after }) {
  const lines = [];
  if (title) {
    lines.push(ink.crimson(plain(title, 70)));
  }
  if (label) {
    lines.push(ink.blood(caps(label)));
  }
  for (const line of body) {
    if (line) {
      lines.push(line);
    }
  }
  if (chips.length) {
    lines.push(ink.gold(tags(chips)));
  }
  if (status) {
    lines.push(ink.ash(caps(status)));
  }
  const out = [divider(name), "```ansi", ...lines, "```"];
  if (after) {
    out.push(`-# ${after}`);
  }
  return out.join("\n");
}

export function toast(icon, text) {
  return `-# ${icon} ${text}`;
}
