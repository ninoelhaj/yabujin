import { plainFrom } from "./draw.js";

export const NFO_WIDTH = 34;
const LIMIT = 1990;
const ESC = "\u001b[";
const COLOR = Object.freeze({ dim: "30", red: "31", yellow: "33", blue: "34", cyan: "36", white: "37", title: "1;37" });
const ICONS = new Map([
  ["♫", "♫"], ["▶", "►"], ["✦", "√"], ["✖", "‼"], ["⚠", "!"], ["☰", "≡"], ["◈", "♪"], ["⏭", "»"], ["◼", "■"],
  ["⇥", "→"], ["⇤", "←"], ["⛓", "!"], ["⛔", "‼"], ["⛨", "√"], ["⌛", "°"], ["✂", "≈"], ["✎", "¶"],
]);
const GLYPHS = {
  Y: ["█ █", "█ █", " █ ", " █ ", " █ "],
  A: [" ██ ", "█  █", "████", "█  █", "█  █"],
  B: ["███ ", "█  █", "███ ", "█  █", "███ "],
  U: ["█  █", "█  █", "█  █", "█  █", " ██ "],
  J: ["   █", "   █", "   █", "█  █", " ██ "],
  I: ["███", " █ ", " █ ", " █ ", "███"],
  N: ["█  █", "██ █", "█ ██", "█  █", "█  █"],
};

function halfBlocks(rows) {
  const padded = [...rows, " ".repeat(rows[0].length)];
  const lines = [];
  for (let index = 0; index < padded.length; index += 2) {
    const top = padded[index];
    const bottom = padded[index + 1];
    lines.push([...top].map((char, column) => {
      const up = char !== " ";
      const down = bottom[column] !== " ";
      return up && down ? "█" : up ? "▀" : down ? "▄" : " ";
    }).join(""));
  }
  return lines;
}

const LOGO = halfBlocks([0, 1, 2, 3, 4].map((row) => [..."YABUJIN"].map((letter) => GLYPHS[letter][row]).join(" ")));

function paint(color, text) {
  return text ? `${ESC}${color}m${text}${ESC}0m` : "";
}

function clean(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/`{3,}/g, "'''")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

function plain(markdown, context) {
  return clean(plainFrom(markdown, context));
}

function wrap(text, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) {
      line = word;
    } else if (line.length + 1 + word.length <= width) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
    while (line.length > width) {
      lines.push(line.slice(0, width));
      line = line.slice(width);
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

function flow(prefix, prefixWidth, text, color, suffix = "", suffixWidth = 0) {
  const lines = wrap(text, NFO_WIDTH - prefixWidth - suffixWidth);
  return lines.map((line, index) => `${index ? " ".repeat(prefixWidth) : prefix}${paint(color, line)}${index === lines.length - 1 && suffix ? ` ${suffix}` : ""}`);
}

function heading(text) {
  const upper = text.toUpperCase();
  const label = upper.length * 2 - 1 + 10 <= NFO_WIDTH - 2 ? [...upper].join(" ") : upper;
  return `─═[ ${label} ]═─`;
}

function centered(text) {
  return " ".repeat(Math.max(0, Math.floor((NFO_WIDTH - text.length) / 2))) + text;
}

function kickerOf(card) {
  return clean(card.kicker).replace(/^[^\p{L}\p{N}]+\s*/u, "") || "Yabujin";
}

function iconOf(icon) {
  const value = clean(icon);
  return ICONS.get(value) ?? (value && /^[\x20-\x7e\u00a0-ÿ░▒▓█▄▀▌▐■♪♫♥♦♣♠►◄↑↓→←≡≈±≥≤√°·∙‼¶§]$/u.test(value) ? value : "♦");
}

function toneColor(card) {
  return card.tone === "error" ? COLOR.red : card.tone === "warn" ? COLOR.yellow : COLOR.cyan;
}

function header(card, withLogo) {
  const kicker = paint(toneColor(card), centered(heading(kickerOf(card))));
  if (!withLogo) {
    return [`${paint(COLOR.blue, "░▒▓█")} ${paint(COLOR.title, "YABUJIN")} ${paint(COLOR.blue, `█▓▒░${"▄".repeat(NFO_WIDTH - 17)}`)}`, kicker];
  }
  const shades = [COLOR.title, COLOR.cyan, COLOR.blue];
  return [
    paint(COLOR.dim, ` ${"▄".repeat(NFO_WIDTH - 2)}`),
    ...LOGO.map((row, index) => paint(shades[index], ` ${row}`)),
    paint(COLOR.blue, `░▒▓█${"▀".repeat(NFO_WIDTH - 8)}█▓▒░`),
    kicker,
  ];
}

function sectionLines(section, context, rowLimit) {
  const rows = section.rows ?? [];
  const shown = rows.slice(0, rowLimit);
  const lines = [];
  for (const row of shown) {
    if (row.command !== undefined) {
      lines.push(...flow(`  ${paint(COLOR.blue, "►")} `, 4, clean(row.command), COLOR.white));
      lines.push(...flow("     ", 5, plain(row.description, context), COLOR.dim));
      continue;
    }
    const badge = clean(row.badge);
    const indent = badge ? badge.length + 3 : 2;
    lines.push(...flow(badge ? `  ${paint(COLOR.blue, badge)} ` : "  ", indent, plain(row.text, context), COLOR.white));
    if (row.meta) {
      lines.push(...flow(" ".repeat(indent), indent, plain(row.meta, context), COLOR.dim));
    }
  }
  if (rows.length > shown.length) {
    lines.push(`  ${paint(COLOR.dim, `+${rows.length - shown.length} autre${rows.length - shown.length > 1 ? "s" : ""}`)}`);
  }
  return lines;
}

function fullCard(card, context, { withLogo, rowLimit }) {
  const lines = [...header(card, withLogo), ""];
  if (card.title) {
    lines.push(...flow("  ", 2, plain(card.title, context), COLOR.title));
  }
  if (card.subtitle && !card.fields) {
    lines.push(...flow("  ", 2, plain(card.subtitle, context), COLOR.dim));
  }
  const facts = [];
  if (card.progress) {
    const ratio = Math.max(0, Math.min(1, card.progress.ratio ?? 0));
    const times = `${clean(card.progress.left)}/${clean(card.progress.right)}`;
    const cells = Math.max(6, NFO_WIDTH - 6 - times.length);
    const filled = Math.round(ratio * cells);
    facts.push(`  ${paint(COLOR.cyan, `[${"█".repeat(filled)}${"░".repeat(cells - filled)}]`)} ${paint(COLOR.white, times)}`);
  }
  for (const [label, value] of card.fields ?? []) {
    facts.push(...flow(`  ${paint(COLOR.dim, `${clean(label)} `.padEnd(10, "."))}${paint(COLOR.blue, ":")} `, 14, plain(value, context), COLOR.white));
  }
  if (!card.fields && card.chips?.length) {
    facts.push(...flow("  ", 2, card.chips.filter(Boolean).map((chip) => `■ ${clean(chip)}`).join("  "), COLOR.white));
  }
  if (facts.length) {
    lines.push("", ...facts);
  }
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  for (const section of sections) {
    lines.push("");
    if (section.heading) {
      lines.push(`  ${paint(COLOR.cyan, heading(clean(section.heading)))}`);
    }
    lines.push(...sectionLines(section, context, rowLimit));
  }
  if (card.footer && !card.fields) {
    lines.push("", ...flow("  ", 2, plain(card.footer, context), COLOR.dim));
  }
  lines.push("", `${paint(COLOR.blue, `░▒▓█${"▄".repeat(NFO_WIDTH - 24)}`)}${paint(COLOR.cyan, "[ yabujin crew ]")}${paint(COLOR.blue, "▄▄▄▄")}`);
  return fence(lines);
}

function toastCard(card, context) {
  const icon = paint(toneColor(card), iconOf(card.icon));
  return fence(flow(`${paint(COLOR.blue, "░▒▓█")} ${icon} `, 7, plain(card.markdown, context), COLOR.white, paint(COLOR.blue, "█▓▒░"), 5));
}

function fence(lines) {
  while (lines.length && !lines.at(-1)) {
    lines.pop();
  }
  return ["```ansi", ...lines, "```"].join("\n");
}

export function renderNfo(card, context) {
  if (card.kind === "toast") {
    const toast = toastCard(card, context);
    return toast.length <= LIMIT ? toast : null;
  }
  const longest = Math.max(1, ...(card.sections ?? []).map((section) => section.rows?.length ?? 0));
  for (const withLogo of [true, false]) {
    for (let rowLimit = longest; rowLimit >= 1; rowLimit -= 1) {
      const text = fullCard(card, context, { withLogo, rowLimit });
      if (text.length <= LIMIT) {
        return text;
      }
      if (withLogo) {
        break;
      }
    }
  }
  return null;
}
