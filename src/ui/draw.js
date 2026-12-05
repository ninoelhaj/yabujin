import sharp from "sharp";
import { ASSETS } from "../brand.js";
import { downloadImage } from "../media/http.js";
import { escapeMarkup, fontFile } from "./fonts.js";

const IMAGE_TIMEOUT_MS = 2_500;
const IMAGE_MAX_BYTES = 6 * 1024 * 1024;
const STRUT = "|";
const UNIFORM_STRUT = "ÊÇg|";
const JOINER = String.fromCharCode(0x2060);
const NBSP = String.fromCharCode(0xa0);
const TOKEN = /\\([\\*_~`|<>#[\]()])|`([^`]+)`|\*\*(.+?)\*\*|\*([^*]+)\*|<@!?(\d{15,21})>|<t:(\d+)(?::([a-zA-Z]))?>|\[([^\]]+)\]\(<?([^)>\s]+)>?\)/g;

const logos = new Map();

export function forgetLogos() {
  logos.clear();
}
const strutAdvances = new Map();

function relative(time) {
  const seconds = Math.round((time - Date.now()) / 1000);
  const past = seconds <= 0;
  const value = Math.abs(seconds);
  if (value < 45) {
    return past ? "à l'instant" : "dans un instant";
  }
  for (const [size, unit] of [[86_400, "j"], [3_600, "h"], [60, "min"]]) {
    if (value >= size) {
      const amount = Math.round(value / size);
      return (past ? `il y a ${amount} ${unit}` : `dans ${amount} ${unit}`).replaceAll(" ", NBSP);
    }
  }
  return past ? "à l'instant" : "dans un instant";
}

function absolute(time) {
  return new Date(time).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function markupFrom(markdown, context, theme) {
  const { colors, fonts } = theme;
  const text = String(markdown ?? "");
  let output = "";
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    output += escapeMarkup(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [, escaped, inline, bold, italic, mention, stamp, style, label] = match;
    if (escaped) {
      output += escapeMarkup(escaped);
    } else if (inline !== undefined) {
      output += `<span font_desc="${fonts.mono.family}" foreground="${colors.code}">${escapeMarkup(inline)}</span>`;
    } else if (bold !== undefined) {
      output += `<b>${markupFrom(bold, context, theme)}</b>`;
    } else if (italic !== undefined) {
      output += `<i>${markupFrom(italic, context, theme)}</i>`;
    } else if (mention) {
      output += `<span foreground="${colors.mention}"><b>@${escapeMarkup(context.nameOf(mention))}</b></span>`;
    } else if (stamp) {
      const time = Number(stamp) * 1000;
      output += escapeMarkup(style === "R" || !style ? relative(time) : absolute(time));
    } else if (label !== undefined) {
      output += `<u>${escapeMarkup(label)}</u>`;
    }
  }
  return output + escapeMarkup(text.slice(last)).replace(/\u200b/g, "");
}

export function segmentsFrom(markdown, context) {
  const text = String(markdown ?? "");
  const segments = [];
  const push = (value) => {
    const clean = String(value ?? "").replace(/\u200b/g, "");
    if (clean) {
      segments.push({ text: clean });
    }
  };
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    push(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [, escaped, inline, bold, italic, mention, stamp, style, label] = match;
    if (escaped) {
      push(escaped);
    } else if (inline !== undefined) {
      segments.push({ code: inline });
    } else if (bold !== undefined) {
      segments.push({ bold: segmentsFrom(bold, context) });
    } else if (italic !== undefined) {
      segments.push({ italic: segmentsFrom(italic, context) });
    } else if (mention) {
      segments.push({ mention: String(context?.nameOf?.(mention) ?? "user") });
    } else if (stamp) {
      const time = Number(stamp) * 1000;
      push(style === "R" || !style ? relative(time) : absolute(time));
    } else if (label !== undefined) {
      segments.push({ link: label });
    }
  }
  push(text.slice(last));
  return segments;
}

export function plainFrom(markdown, context) {
  return String(markdown ?? "").replace(TOKEN, (_, escaped, inline, bold, italic, mention, stamp, style, label) => {
    if (escaped) {
      return escaped;
    }
    if (inline !== undefined) {
      return inline;
    }
    if (bold !== undefined) {
      return plainFrom(bold, context);
    }
    if (italic !== undefined) {
      return plainFrom(italic, context);
    }
    if (mention) {
      return `@${context.nameOf(mention)}`;
    }
    if (stamp) {
      const time = Number(stamp) * 1000;
      return style === "R" || !style ? relative(time) : absolute(time);
    }
    return label ?? "";
  });
}

async function measure(markup, font, size) {
  const info = await sharp({ text: { text: markup, font: `${font.family} ${size}px`, fontfile: fontFile(font), dpi: 72 } }).metadata();
  return info.width;
}

async function strutAdvance(font, size, glyphs) {
  const key = `${font.family}|${size}|${glyphs}`;
  if (!strutAdvances.has(key)) {
    strutAdvances.set(key, Promise.all([measure(`M${glyphs}M`, font, size), measure("MM", font, size)]).then(([wide, narrow]) => wide - narrow));
  }
  return strutAdvances.get(key);
}

async function strut(font, size) {
  const advance = await strutAdvance(font, size, STRUT);
  return `<span fgalpha="1" letter_spacing="${-Math.round(advance * 1024)}">${STRUT}</span>`;
}

async function uniformStruts(font, size, spacing, align) {
  const advance = await strutAdvance(font, size, UNIFORM_STRUT);
  const opening = advance + (align === "left" ? spacing / 2 : 0);
  const slots = [...UNIFORM_STRUT].length + 1;
  const span = (amount, share, content) => `<span fgalpha="1" letter_spacing="${-Math.round((amount / share) * 1024)}">${content}</span>`;
  return { lead: span(opening, slots - 0.5, `${UNIFORM_STRUT}${JOINER}`), trail: span(advance, slots - 1, `${JOINER}${UNIFORM_STRUT}`) };
}

async function inkColumns(png) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let left = width;
  let right = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * channels;
    for (let x = 0; x < left; x += 1) {
      if (data[row + x * channels + 3] > 0) {
        left = x;
        break;
      }
    }
    for (let x = width - 1; x > right; x -= 1) {
      if (data[row + x * channels + 3] > 0) {
        right = x;
        break;
      }
    }
  }
  if (right < left) {
    return { data: png, width, height };
  }
  const trimmed = await sharp(data, { raw: info }).extract({ left, top: 0, width: right - left + 1, height }).png().toBuffer();
  return { data: trimmed, width: right - left + 1, height };
}

async function gradientFill(rendered, [from, to]) {
  const { width, height } = rendered;
  const fill = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#t)"/></svg>`);
  const data = await sharp(fill).composite([{ input: rendered.data, blend: "dest-in" }]).png().toBuffer();
  return { ...rendered, data };
}

async function plainText(markup, { size, font, color, width, align, spacing, uniform, leading }) {
  const { lead, trail } = uniform ? await uniformStruts(font, size, spacing, align) : { lead: await strut(font, size), trail: "" };
  const body = `${lead}${markup}${trail}`;
  const lines = leading ? `<span line_height="${leading}">${body}</span>` : body;
  const rendered = await sharp({
    text: {
      text: `<span foreground="${color}"${spacing ? ` letter_spacing="${Math.round(spacing * 1024)}"` : ""}>${lines}</span>`,
      font: `${font.family} ${size}px`,
      fontfile: fontFile(font),
      rgba: true,
      dpi: 72,
      width,
      wrap: width ? "word-char" : "none",
      align,
    },
  }).png().toBuffer({ resolveWithObject: true });
  if (uniform) {
    return inkColumns(rendered.data);
  }
  return { data: rendered.data, width: rendered.info.width, height: rendered.info.height };
}

export async function text(markup, { size, font, color, width, align = "left", spacing = 0, gradient = null, uniform = false, leading = null }) {
  const plain = await plainText(markup, { size, font, color: gradient ? "#ffffff" : color, width, align, spacing, uniform, leading });
  return gradient ? gradientFill(plain, gradient) : plain;
}

export function logo(size) {
  if (!logos.has(size)) {
    logos.set(size, sharp(ASSETS.logo).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer());
  }
  return logos.get(size);
}

export async function picture(url, size, round, radius = 18) {
  if (!url) {
    return null;
  }
  try {
    const raw = await downloadImage(url, { timeoutMs: IMAGE_TIMEOUT_MS, maxBytes: IMAGE_MAX_BYTES });
    if (!raw) {
      return null;
    }
    const mask = round ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/>` : `<rect width="${size}" height="${size}" rx="${radius}" fill="#fff"/>`;
    return await sharp(raw)
      .resize(size, size, { fit: "cover" })
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${mask}</svg>`), blend: "dest-in" }])
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

export function pill(width, height, fill, opacity = 1, stroke = null) {
  const outline = stroke ? ` stroke="${stroke}" stroke-opacity="0.55"` : "";
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${height / 2}" fill="${fill}" fill-opacity="${opacity}"${outline}/></svg>`);
}
