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
const LOGO_WIDTH = [...WORD].reduce((total, letter) => total + LETTERS[letter][0].length, 0);
const LOGO_LEFT = 3;
const BANNER_ROWS = 9;
const BANNER_MIN = LOGO_LEFT + LOGO_WIDTH + 14;
const BANNER_MAX = 96;
const WIDE = 90;
const LEAD = "musique · vidéo · go live · infos";
const DUST = [[1, 3], [3, 9], [5, 2], [6, 12], [8, 6], [2, 14]];

const COLORS = {
  lacquer: "#0a0404",
  border: "#ff2a36",
  core: "#e10613",
  hot: "#ff1f2c",
  deep: "#5c0006",
  crimson: "#ff5a66",
  gold: "#e2b866",
  goldLight: "#fbe6b4",
  goldDark: "#8f5d22",
  amber: "#f2a65a",
  ivory: "#fbf3ea",
  soft: "#e8d9cc",
  muted: "#a8968a",
  faint: "#6e5d55",
  ink: "#1a0b02",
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
  info: "·",
};

const BADGES = {
  normal: { fg: COLORS.ivory, bg: COLORS.core },
  gold: { fg: COLORS.ink, bg: COLORS.gold },
  warn: { fg: COLORS.ink, bg: COLORS.amber },
  error: { fg: COLORS.core, bg: COLORS.ivory },
};

function hex(color) {
  const value = Number.parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(from, to, amount) {
  const t = Math.min(1, Math.max(0, amount));
  const [a, b] = [hex(from), hex(to)];
  return `#${a.map((value, index) => Math.round(value + (b[index] - value) * t).toString(16).padStart(2, "0")).join("")}`;
}

function time(short) {
  const stamp = new Date().toLocaleTimeString("fr-FR", { hour12: false });
  return short ? stamp.slice(0, 5) : stamp;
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

function spaced(text) {
  return text.toUpperCase().split("").join(" ");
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

  #paint(text, color, { bold = false, dim = false, bg = null } = {}) {
    if (!this.#color || !text) {
      return text;
    }
    const codes = [];
    if (bold) codes.push("1");
    if (dim) codes.push("2");
    if (color) codes.push(`38;2;${hex(color).join(";")}`);
    if (bg) codes.push(`48;2;${hex(bg).join(";")}`);
    return `\u001b[${codes.join(";")}m${text}\u001b[0m`;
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

  get #wide() {
    return this.#width >= WIDE;
  }

  #fit(parts, limit = this.#width - 1) {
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

  #gutter(color = COLORS.border) {
    return [" ▌ ", color];
  }

  #badge(glyph, tone) {
    const style = BADGES[tone] ?? BADGES.normal;
    return [` ${glyph} `, style.fg, { bold: true, bg: style.bg }];
  }

  #logoCells(row) {
    const cells = [];
    [...WORD].forEach((letter, index) => {
      const palette = index === GOLD_LETTER ? GOLD_ROWS : RED_ROWS;
      for (const char of LETTERS[letter][row]) {
        const shadow = SHADOW.test(char);
        cells.push([char, palette[row], { bold: !shadow, dim: shadow && index !== GOLD_LETTER }]);
      }
    });
    return cells;
  }

  #plainBanner(subtitle) {
    this.#write();
    this.#write(`   ${spaced(subtitle)}`);
    for (let row = 0; row < 6; row += 1) {
      this.#write(`   ${[...WORD].map((letter) => LETTERS[letter][row]).join("")}`);
    }
    this.#write(`   ${LEAD}`);
    this.#write();
  }

  #narrowBanner(subtitle) {
    const letters = [...WORD].map((letter, index) => this.#paint(letter, index === GOLD_LETTER ? COLORS.goldLight : COLORS.ivory, { bold: true, bg: COLORS.core })).join(this.#paint(" ", null, { bg: COLORS.core }));
    const pill = `${this.#paint(" ", null, { bg: COLORS.core })}${letters}${this.#paint(" ", null, { bg: COLORS.core })}`;
    const room = this.#width - 20;
    this.#write();
    this.#write(` ${pill}${room > 6 ? `  ${this.#paint(cut(subtitle.toUpperCase(), room), COLORS.gold, { bold: true })}` : ""}`);
    this.#write();
  }

  banner(subtitle = "Console owner") {
    this.title("YABUJIN");
    if (!this.#color) {
      this.#plainBanner(subtitle);
      return;
    }
    const width = Math.min(this.#width - 2, BANNER_MAX);
    if (width < BANNER_MIN) {
      this.#narrowBanner(subtitle);
      return;
    }
    const inner = width - 2;
    const panelAtBottom = LOGO_LEFT + LOGO_WIDTH + 3;
    const wordColumn = inner - 4;
    const lacquer = { bg: COLORS.lacquer };
    this.#write();
    this.#write(` ${this.#paint("▄".repeat(width), COLORS.border)}`);
    for (let row = 0; row < BANNER_ROWS; row += 1) {
      const edge = panelAtBottom + (BANNER_ROWS - 1 - row);
      let content = [];
      if (row === 0) {
        content = [...spaced(cut(subtitle, 20))].map((char) => [char, COLORS.gold, { bold: true }]);
      } else if (row >= 2 && row <= 7) {
        content = this.#logoCells(row - 2);
      } else if (row === BANNER_ROWS - 1) {
        const rule = Array.from({ length: 10 }, (_, index) => ["━", mix(COLORS.goldDark, COLORS.goldLight, index / 9)]);
        content = [...rule, ...[..." · "].map((char) => [char, COLORS.gold, { bold: true }]), ...[...cut(LEAD, edge - LOGO_LEFT - 15)].map((char) => [char, COLORS.soft])];
      }
      const cells = [];
      for (let column = 0; column < edge - 1; column += 1) {
        const index = column - LOGO_LEFT;
        const [char, color, options] = index >= 0 && index < content.length ? content[index] : [" ", null, {}];
        cells.push(this.#paint(char, color, { ...options, ...lacquer }));
      }
      cells.push(this.#paint("/", COLORS.gold, { bold: true, ...lacquer }));
      const span = inner - edge;
      for (let column = edge; column < inner; column += 1) {
        const across = (column - edge) / Math.max(1, span - 1);
        const shade = mix(mix(COLORS.deep, COLORS.core, across * 1.6), COLORS.hot, Math.max(0, across - 0.6) * 2);
        const background = mix(shade, "#000000", (row / (BANNER_ROWS - 1)) * 0.35);
        const letter = column === wordColumn && row >= 1 && row <= WORD.length ? WORD[row - 1] : null;
        const dust = DUST.some(([dustRow, offset]) => dustRow === row && inner - 1 - offset === column && column !== wordColumn);
        if (letter) {
          cells.push(this.#paint(letter, COLORS.goldLight, { bold: true, bg: background }));
        } else if (dust) {
          cells.push(this.#paint("·", COLORS.gold, { bold: true, bg: background }));
        } else {
          cells.push(this.#paint(" ", null, { bg: background }));
        }
      }
      this.#write(` ${this.#paint("▐", COLORS.border)}${cells.join("")}${this.#paint("▌", COLORS.border)}`);
    }
    this.#write(` ${this.#paint("▀".repeat(width), COLORS.border)}`);
  }

  section(name) {
    const label = ` ♦ ${name.toUpperCase()} `;
    const length = Math.max(0, Math.min(this.#width - 2, BANNER_MAX) - label.length - 2);
    this.#write();
    if (!this.#color) {
      this.#write(` ${label.trim()} ${"─".repeat(Math.max(2, length))}`);
      return;
    }
    const rule = Array.from({ length }, (_, index) => this.#paint("━", mix(COLORS.gold, COLORS.lacquer, index / Math.max(1, length - 1)))).join("");
    this.#write(` ${this.#paint(label, COLORS.ivory, { bold: true, bg: COLORS.core })} ${rule}`);
  }

  step(label, state, detail = "") {
    this.#journal?.record({ icon: state === "ok" ? "ok" : state === "warn" ? "warn" : "error", who: "système", action: label, detail, tone: state === "fail" ? "error" : state === "warn" ? "warn" : "normal" });
    const mark = state === "ok" ? this.#badge("√", "gold") : state === "warn" ? this.#badge("!", "warn") : this.#badge("×", "error");
    this.#write(this.#fit([
      this.#gutter(),
      mark,
      [` ${label.padEnd(this.#wide ? 14 : 11)} `, COLORS.ivory, { bold: true }],
      [detail, state === "fail" ? COLORS.crimson : COLORS.muted],
    ]));
  }

  event(icon, who, action, detail = "", tone = "normal") {
    this.#journal?.record({ icon, who, action, detail, tone });
    const badge = tone === "error" ? "error" : tone === "warn" ? "warn" : tone === "gold" ? "gold" : "normal";
    const color = tone === "error" ? COLORS.crimson : tone === "gold" || tone === "warn" ? COLORS.goldLight : COLORS.ivory;
    const whoWidth = this.#wide ? 16 : 10;
    this.#write(this.#fit([
      this.#gutter(),
      [`${time(!this.#wide)} `, COLORS.faint],
      this.#badge(ICONS[icon] ?? cut(icon, 1), badge),
      [` ${cut(who, whoWidth).padEnd(whoWidth)} `, COLORS.crimson, { bold: true }],
      [this.#wide ? cut(action, 34).padEnd(34) : action, color],
      [detail ? `${this.#wide ? "  " : " · "}${detail}` : "", COLORS.muted],
    ]));
  }

  info(text) {
    this.#journal?.record({ icon: "info", action: text });
    this.#write(this.#fit([this.#gutter(COLORS.deep), [text, COLORS.muted]]));
  }

  privately(text) {
    this.#write(` ${this.#paint("►", COLORS.gold, { bold: true })} ${this.#paint(sanitized(text), COLORS.goldLight, { bold: true })}`);
  }
}
