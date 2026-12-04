const LETTERS = {
  Y: ["██╗   ██╗", "╚██╗ ██╔╝", " ╚████╔╝ ", "  ╚██╔╝  ", "   ██║   ", "   ╚═╝   "],
  A: [" █████╗ ", "██╔══██╗", "███████║", "██╔══██║", "██║  ██║", "╚═╝  ╚═╝"],
  B: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔══██╗", "██████╔╝", "╚═════╝ "],
  U: ["██╗   ██╗", "██║   ██║", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "],
  J: ["     ██╗", "     ██║", "     ██║", "██   ██║", "╚█████╔╝", " ╚════╝ "],
  I: ["██╗", "██║", "██║", "██║", "██║", "╚═╝"],
  N: ["███╗   ██╗", "████╗  ██║", "██╔██╗ ██║", "██║╚██╗██║", "██║ ╚████║", "╚═╝  ╚═══╝"],
};
const WORD = "YABUJIN";
const GOLD_LETTER = 3;
const RED_ROWS = ["#ff5a62", "#ff2a3c", "#e3061f", "#b3122b", "#8a0012", "#5c0614"];
const GOLD_ROWS = ["#fff1b0", "#ffd27a", "#f2c14e", "#d9a33a", "#b8741e", "#7a4810"];
const SHADOW = /[╗╔╝╚═║]/;

const COLORS = {
  crimson: "#e3061f",
  blood: "#b3122b",
  gold: "#f2c14e",
  bone: "#e8e2d6",
  ash: "#8b8f99",
  green: "#6fcf73",
};

const ICONS = {
  music: "♫",
  video: "►",
  ok: "♦",
  error: "×",
  warn: "!",
  lock: "‡",
  ban: "×",
  shield: "+",
  note: "¶",
  voice: "»",
  leave: "«",
  command: "›",
};

function hex(color) {
  const value = Number.parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function time() {
  return new Date().toLocaleTimeString("fr-FR", { hour12: false });
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g;

function sanitized(text) {
  return String(text ?? "").replace(CONTROL, " ");
}

function cut(text, max) {
  const value = sanitized(text).replace(/\s+/g, " ");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function clip(text, max) {
  const value = sanitized(text);
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export class OwnerConsole {
  #color;
  #out;
  #journal;

  constructor(stream = process.stdout, { journal = null } = {}) {
    this.#out = stream;
    this.#color = Boolean(stream.isTTY) && !process.env.NO_COLOR;
    this.#journal = journal;
  }

  #paint(text, color, { bold = false, dim = false } = {}) {
    if (!this.#color) {
      return text;
    }
    const [r, g, b] = hex(color);
    return `\u001b[${bold ? "1;" : ""}${dim ? "2;" : ""}38;2;${r};${g};${b}m${text}\u001b[0m`;
  }

  #write(line = "") {
    this.#out.write(`${line}\n`);
  }

  title(text) {
    if (this.#color) {
      this.#out.write(`\u001b]0;${text}\u0007`);
    }
  }

  get #width() {
    return this.#out.columns || 80;
  }

  get #compact() {
    return this.#width < 90;
  }

  #fit(parts) {
    const limit = this.#width - 1;
    let used = 0;
    const out = [];
    for (const [text, color, options] of parts) {
      if (used >= limit) {
        break;
      }
      const piece = clip(text, Math.max(1, limit - used));
      used += piece.length;
      out.push(this.#paint(piece, color, options));
    }
    return out.join("");
  }

  banner(tagline) {
    this.title("YABUJIN");
    if (this.#compact) {
      const letters = [...WORD].map((letter, index) => this.#paint(letter, index === GOLD_LETTER ? GOLD_ROWS[1] : RED_ROWS[index % 3 + 1], { bold: true })).join(" ");
      const room = this.#width - 21;
      this.#write(` ${this.#paint("♦", COLORS.blood)} ${letters} ${this.#paint("♦", COLORS.blood)}${room > 8 ? ` ${this.#paint(cut(tagline.toLowerCase(), room), COLORS.ash)}` : ""}`);
      return;
    }
    this.#write();
    for (let row = 0; row < 6; row += 1) {
      const parts = [...WORD].map((letter, index) => {
        const shape = LETTERS[letter][row];
        const palette = index === GOLD_LETTER ? GOLD_ROWS : RED_ROWS;
        return [...shape].map((char) => (char === " " ? char : this.#paint(char, palette[row], { bold: !SHADOW.test(char), dim: SHADOW.test(char) && index !== GOLD_LETTER }))).join("");
      });
      this.#write(`   ${parts.join("")}`);
    }
    const rule = "━".repeat(17);
    this.#write(`   ${this.#paint(`◆${rule}`, COLORS.blood)} ${this.#paint(`✦ ${tagline} ✦`, COLORS.gold)} ${this.#paint(`${rule}◆`, COLORS.blood)}`);
    this.#write();
  }

  section(name) {
    if (this.#compact) {
      const label = ` ${name.toLowerCase()} `;
      const side = Math.max(2, Math.floor((this.#width - 2 - label.length) / 2));
      this.#write(` ${this.#paint(`${"─".repeat(side)}${label}${"─".repeat(side)}`, COLORS.blood)}`);
      return;
    }
    this.#write();
    this.#write(`   ${this.#paint(name.toUpperCase().split("").join(" "), COLORS.crimson, { bold: true })}`);
  }

  step(label, state, detail = "") {
    this.#journal?.record({ icon: state === "ok" ? "ok" : state === "warn" ? "warn" : "error", who: "système", action: label, detail, tone: state === "fail" ? "error" : state === "warn" ? "warn" : "normal" });
    const tone = state === "ok" ? COLORS.green : state === "warn" ? COLORS.gold : COLORS.crimson;
    if (this.#compact) {
      const mark = state === "ok" ? "√" : state === "warn" ? "!" : "×";
      this.#write(this.#fit([[" ", COLORS.ash], [mark, tone, { bold: true }], [` ${label.padEnd(10)} `, COLORS.bone, { bold: true }], [detail, state === "fail" ? COLORS.crimson : COLORS.ash]]));
      return;
    }
    const mark = this.#paint(state === "ok" ? "✔" : state === "warn" ? "⚠" : "✖", tone, { bold: true });
    this.#write(`   ${mark} ${this.#paint(label.padEnd(14), COLORS.bone, { bold: true })} ${this.#paint(detail, state === "fail" ? COLORS.crimson : COLORS.ash)}`);
  }

  event(icon, who, action, detail = "", tone = "normal") {
    this.#journal?.record({ icon, who, action, detail, tone });
    const color = tone === "error" ? COLORS.crimson : tone === "gold" ? COLORS.gold : tone === "warn" ? COLORS.gold : COLORS.bone;
    if (this.#compact) {
      this.#write(this.#fit([
        [` ${time().slice(0, 5)} `, COLORS.ash],
        [ICONS[icon] ?? icon, tone === "error" ? COLORS.crimson : COLORS.gold, { bold: true }],
        [` ${cut(who, 9).padEnd(9)} `, COLORS.crimson, { bold: true }],
        [action, color],
        [detail ? ` · ${detail}` : "", COLORS.ash],
      ]));
      return;
    }
    const line = [
      this.#paint(time(), COLORS.ash),
      this.#paint((ICONS[icon] ?? icon).padEnd(2), tone === "error" ? COLORS.crimson : COLORS.gold, { bold: true }),
      this.#paint(cut(who, 16).padEnd(16), COLORS.crimson, { bold: true }),
      this.#paint(cut(action, 34).padEnd(34), color),
      this.#paint(cut(detail, 60), COLORS.ash),
    ];
    this.#write(`   ${line.join("  ")}`);
  }

  info(text) {
    this.#journal?.record({ icon: "info", action: text });
    this.#write(`   ${this.#paint(text, COLORS.ash)}`);
  }

  privately(text) {
    this.#write(`   ${this.#paint(text, COLORS.gold, { bold: true })}`);
  }
}
