import path from "node:path";
import sharp from "sharp";
import { ROOT } from "../config.js";
import { NAME } from "../brand.js";
import { markupFrom, picture, plainFrom, text } from "./draw.js";
import { escapeMarkup, FONTS } from "./fonts.js";
import { sectionBlock } from "./profile-card.js";

const WIDTH = 1000;
const LEFT = 53;
const RIGHT = WIDTH - LEFT;
const INNER = RIGHT - LEFT;
const DISPLAY_TOP = 146;
const CONTENT_TOP = DISPLAY_TOP + 27;
const BOTTOM = 81;
const IVORY = "#fff3ee";
const MUTED = "#e0b8bb";
const PINK = "#ff9da5";
const INK = "#2c252b";
const MONO = { family: "Consolas", file: "C:\\Windows\\Fonts\\consola.ttf" };
const TABS = [["help", "Commandes"], ["play", "Lecture"], ["queue", "File"], ["notes", "Carnet"]];
const APP = path.join(ROOT, "assets", "pp", "yabujin-sang.png");
const SEGMENTS = [[5, 3, 22, 3], [25, 6, 25, 19], [25, 26, 25, 39], [5, 42, 22, 42], [2, 26, 2, 39], [2, 6, 2, 19], [5, 22, 22, 22]];
const DIGITS = ["012345", "12", "01643", "01623", "5612", "05623", "056234", "012", "0123456", "012356"];

const DISPLAY_THEME = {
  colors: { mention: PINK, code: PINK, command: PINK, text: IVORY, title: IVORY, muted: MUTED, heading: PINK, badgeText: PINK },
  fonts: { body: FONTS.regular, strong: FONTS.bold, mono: MONO },
};

let emblem;

function svg(width, height, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);
}

function shape(width, height, color, radius = 0) {
  return svg(width, height, `<rect width="${width}" height="${height}" rx="${radius}" fill="${color}"/>`);
}

function layer(layers, part, left, top) {
  layers.push({ input: part.data, left, top: Math.round(top) });
}

function label(value, size, color = IVORY, font = FONTS.regular, width) {
  return text(escapeMarkup(value), { size, color, font, width });
}

function markup(value, context, size, color = IVORY, font = FONTS.regular, width = INNER) {
  return text(markupFrom(value, context, DISPLAY_THEME), { size, color, font, width });
}

function chrome(height, displayBottom, active) {
  const tabs = TABS.map(([id], i) => {
    const x = 34 + 169 * i;
    const on = id === active;
    return `<rect x="${x}" y="88" width="153" height="39" rx="7" fill="url(#${on ? "wine" : "key"})" stroke="${on ? "#54222d" : "#756d73"}"/><path d="M${x + 8} 91h137" stroke="${on ? "#ae5b6a" : "#fffafa"}" stroke-opacity=".75"/>`;
  }).join("");
  const vents = Array.from({ length: 19 }, (_, i) => {
    const x = 788 + i * 9;
    return `<path d="M${x} 98v18" stroke="#81777d" stroke-width="2"/><path d="M${x + 2} 98v18" stroke="#f5eded"/>`;
  }).join("");
  return svg(WIDTH, height, `
    <defs>
      <linearGradient id="metal" x2="0" y2="1"><stop stop-color="#fbf5ef"/><stop offset=".19" stop-color="#d7d2d3"/><stop offset=".47" stop-color="#9e979b"/><stop offset=".71" stop-color="#dad4d3"/><stop offset="1" stop-color="#777079"/></linearGradient>
      <linearGradient id="wine" x2="0" y2="1"><stop stop-color="#702f40"/><stop offset=".22" stop-color="#4a1a2a"/><stop offset="1" stop-color="#220d18"/></linearGradient>
      <linearGradient id="key" x2="0" y2="1"><stop stop-color="#fbf6f1"/><stop offset=".48" stop-color="#dfd9da"/><stop offset="1" stop-color="#a49da3"/></linearGradient>
      <linearGradient id="lip" x2="0" y2="1"><stop stop-color="#3a3037"/><stop offset=".40" stop-color="#80767d"/><stop offset="1" stop-color="#e1d9d8"/></linearGradient>
      <linearGradient id="lcd" x2="0" y2="1"><stop stop-color="#431827"/><stop offset=".50" stop-color="#32101f"/><stop offset="1" stop-color="#200b16"/></linearGradient>
      <pattern id="brush" width="4" height="5" patternUnits="userSpaceOnUse"><path d="M0 .5h4" stroke="#fff" stroke-opacity=".09"/><path d="M0 3.5h4" stroke="#271923" stroke-opacity=".07"/></pattern>
      <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 3.5h4" stroke="#0b0509" stroke-opacity=".21"/></pattern>
    </defs>
    <rect x="1" y="1" width="998" height="${height - 2}" rx="22" fill="url(#metal)" stroke="#59525a" stroke-width="2"/>
    <rect x="5" y="5" width="990" height="${height - 10}" rx="19" fill="url(#brush)" stroke="#f5eeee"/>
    <rect x="15" y="15" width="970" height="57" rx="11" fill="url(#wine)" stroke="#3a2029" stroke-width="2"/>
    <path d="M26 19h948" stroke="#bd7680" stroke-opacity=".77"/>
    ${tabs}${vents}
    <rect x="33" y="${DISPLAY_TOP}" width="934" height="${displayBottom - DISPLAY_TOP}" rx="15" fill="url(#lip)" stroke="#746a72" stroke-width="2"/>
    <rect x="40" y="${DISPLAY_TOP + 7}" width="920" height="${displayBottom - DISPLAY_TOP - 14}" rx="10" fill="url(#lcd)" stroke="#1e0811" stroke-width="2"/>
    <rect x="42" y="${DISPLAY_TOP + 9}" width="916" height="${displayBottom - DISPLAY_TOP - 18}" rx="9" fill="url(#scan)"/>
    <path d="M52 ${DISPLAY_TOP + 10}h896" stroke="#ba6b7b" stroke-opacity=".65"/>
    <rect x="34" y="${displayBottom + 16}" width="932" height="46" rx="9" fill="url(#key)" stroke="#81767d"/>
    <path d="M44 ${displayBottom + 19}h912" stroke="#faf4ef"/>
  `);
}

function groupOf(command) {
  if (["video", "tiktok", "tiktoklive", "quran", "coran"].includes(command)) return "play";
  if (["note", "delnote", "prevnames", "delnames"].includes(command)) return "notes";
  return command;
}

async function durationReadout(layers, top, value) {
  const readoutWidth = 302;
  const readoutHeight = 78;
  const plate = svg(readoutWidth, readoutHeight, `<rect x="1" y="1" width="300" height="76" rx="9" fill="#220b16" stroke="#885166"/><path d="M10 3h282" stroke="#522838"/>`);
  layers.push({ input: plate, left: LEFT, top });
  if (/^\d{1,3}(?::\d{2}){1,2}$/.test(value)) {
    let x = 4;
    const parts = [];
    for (const digit of value) {
      if (digit === ":") {
        parts.push(`<circle cx="${x + 4}" cy="15" r="2" fill="${PINK}"/><circle cx="${x + 4}" cy="30" r="2" fill="${PINK}"/>`);
        x += 14;
        continue;
      }
      for (const [index, [x1, y1, x2, y2]] of SEGMENTS.entries()) {
        const color = DIGITS[Number(digit)].includes(String(index)) ? PINK : "#4f2739";
        parts.push(`<path d="M${x + x1} ${y1}L${x + x2} ${y2}" stroke="${color}" stroke-width="4" stroke-linecap="round"/>`);
      }
      x += 34;
    }
    const digits = svg(220, 46, `<svg viewBox="0 0 ${Math.max(220, x)} 46" width="220" height="46" preserveAspectRatio="xMinYMid meet">${parts.join("")}</svg>`);
    layers.push({ input: digits, left: LEFT + 13, top: top + 16 });
  } else {
    layer(layers, await label(value.toUpperCase(), 39, PINK, MONO), LEFT + 18, top + 20);
  }
  const caption = await label(value === "live" ? "STATUT" : "DURÉE", 16, MUTED, MONO);
  layer(layers, caption, LEFT + readoutWidth - caption.width - 13, top + 30);
  return top + readoutHeight;
}

async function volumeReadout(layers, top, volume) {
  const width = 330;
  const left = RIGHT - width;
  const level = Number.parseFloat(volume);
  const maximum = level > 100 ? 200 : 100;
  const lit = Math.max(0, Math.min(24, Math.round(level / maximum * 24)));
  const ticks = Array.from({ length: 24 }, (_, i) => `<rect x="${14 + i * 12.7}" y="46" width="8" height="18" rx="1.5" fill="${i < lit ? "#ed8797" : "#583044"}"/>`).join("");
  const plate = svg(width, 78, `<rect x="1" y="1" width="328" height="76" rx="9" fill="#220b16" stroke="#885166"/><path d="M10 3h310" stroke="#522838"/>${ticks}`);
  layers.push({ input: plate, left, top });
  const [caption, setting] = await Promise.all([
    label("VOLUME", 17, MUTED, MONO),
    label(volume, 22, IVORY, MONO),
  ]);
  layer(layers, caption, left + 14, top + 16);
  layer(layers, setting, RIGHT - 14 - setting.width, top + 13);
}

function stripPrefix(command, prefix) {
  return prefix && command.startsWith(prefix) ? command.slice(prefix.length) : command;
}

function modeTitle(group, card) {
  if (group === "play") {
    if (card.kind === "toast" && card.command === "tiktok") return "Défilement TikTok";
    if (card.kind === "toast" && card.command === "quran") return "Récitation du Coran";
    if (!card.activity) return "Ajout à la file";
    return card.command === "video" || card.command === "tiktoklive" ? "Go Live" : "En lecture";
  }
  if (group === "queue") return "File d’attente";
  if (group === "notes") return card.command === "notes" ? "Carnet de notes" : card.kicker?.replace(/^[^\p{L}]+/u, "");
  if (group === "help") return "Commandes";
  return card.kicker?.replace(/^[^\p{L}]+/u, "") ?? ({ error: "Erreur", warn: "Attention" })[card.tone] ?? "Yabujin";
}

async function sections(layers, top, card, context) {
  const groups = card.sections?.filter(({ rows }) => rows?.length) ?? [];
  if (!groups.length) return top;
  const parallel = groups.length > 1;
  const gap = 14;
  const width = Math.floor((INNER - gap * (groups.length - 1)) / groups.length);
  const blocks = await Promise.all(groups.map((group) => sectionBlock({
    ...group,
    rows: group.rows.map((row) => row.command === undefined ? row : {
      ...row,
      command: stripPrefix(row.command, context.prefix),
    }),
  }, width, parallel, context, DISPLAY_THEME, 1.2)));
  blocks.forEach((block, i) => {
    for (const item of block.layers) {
      layers.push({ ...item, left: item.left + LEFT + i * (width + gap), top: item.top + top });
    }
  });
  return top + Math.max(...blocks.map(({ height }) => height));
}

async function progress(layers, top, meter) {
  const fitted = Math.max(0, Math.min(1, meter.ratio || 0));
  const filled = Math.round(INNER * fitted);
  const [left, right] = await Promise.all([
    label(meter.left ?? "", 26, IVORY, MONO),
    label(meter.right ?? "", 23, MUTED, MONO),
  ]);
  layers.push({ input: shape(INNER, 10, "#623045", 5), left: LEFT, top });
  if (filled > 0) {
    layers.push({ input: shape(filled, 10, "#ee8897", 5), left: LEFT, top });
  }
  layer(layers, left, LEFT, top + 19);
  layer(layers, right, RIGHT - right.width, top + 19);
  return top + 19 + Math.max(left.height, right.height);
}

async function display(layers, card, context, group) {
  const title = modeTitle(group, card);
  const track = card.activity && card.title;
  const cover = await picture(card.thumbnail, 112, false, 8);
  const width = INNER - (cover ? 136 : 0);
  const heading = await label(title ?? "Carnet de notes", 38, IVORY, FONTS.heavy, width);
  layer(layers, heading, LEFT, CONTENT_TOP);
  let y = CONTENT_TOP + heading.height + 17;
  if (cover) {
    layers.push({ input: cover, left: RIGHT - 112, top: CONTENT_TOP + 2 });
  }
  const body = card.kind === "toast" ? card.markdown : group === "help" ? null : card.title;
  if (body) {
    const rendered = await markup(body, context, track ? 36 : 26, IVORY, track ? FONTS.heavy : FONTS.strong, width);
    layer(layers, rendered, LEFT, y);
    y += rendered.height + 12;
  }
  if (card.subtitle) {
    const subtitle = await markup(card.subtitle, context, 24, MUTED, FONTS.regular, width);
    layer(layers, subtitle, LEFT, y);
    y += subtitle.height + 12;
  }
  if (cover) y = Math.max(y, CONTENT_TOP + 128);
  if (card.progress) y = await progress(layers, y + 8, card.progress) + 12;
  if (group === "play" && track) {
    const fields = new Map(card.fields);
    const duration = fields.get("Durée");
    const volume = fields.get("Volume");
    const top = Math.round(y + 5);
    if (volume) await volumeReadout(layers, top, volume);
    if (duration) {
      y = await durationReadout(layers, top, duration);
    } else if (volume) {
      y = top + 78;
    }
  }
  y = await sections(layers, Math.round(y + 12), card, context);
  if (card.footer && group !== "queue" && !(group === "notes" && card.command === "notes")) {
    const footer = await markup(card.footer, context, 21, MUTED);
    layer(layers, footer, LEFT, y + 10);
    y += footer.height + 12;
  }
  return Math.round(y + 28);
}

function footerOf(card, context, group) {
  if (group === "play" && card.activity) {
    const next = card.fields?.find(([key]) => key === "File")?.[1];
    return next ? `File · ${next}` : "";
  }
  if (group === "queue") return card.footer ?? "";
  if (group === "notes" && card.command === "notes") return plainFrom(card.footer, context);
  if (group === "help") return `${context.prefix.trim()} seul ouvre l’aide`;
  return (card.chips ?? []).filter(Boolean).join("  ·  ");
}

export async function renderRetroCard(card, context) {
  const command = card.command?.split(" ")[0];
  const group = groupOf(command);
  const commandText = card.command ? `${context.prefix}${plainFrom(card.command, context)}` : "";
  const headerText = commandText.length > 47 ? `${commandText.slice(0, 46)}…` : commandText;
  const layers = [];
  const [displayBottom, mark, name, action, badges] = await Promise.all([
    display(layers, card, context, group),
    (emblem ??= sharp(APP).resize(35, 35).png().toBuffer().catch(() => null)),
    label(NAME.toUpperCase(), 28, IVORY, FONTS.heavy),
    headerText ? label(headerText, 22, PINK, MONO, 690) : null,
    Promise.all(TABS.map(([id, title]) => label(title, 19, id === group ? IVORY : INK, FONTS.bold))),
  ]);
  if (mark) layers.push({ input: mark, left: 34, top: 25 });
  layer(layers, name, mark ? 81 : 34, 43 - name.height / 2);
  if (action) layer(layers, action, 964 - action.width, 43 - action.height / 2);
  badges.forEach((badge, i) => layer(layers, badge, 34 + 169 * i + Math.round((153 - badge.width) / 2), 107 - badge.height / 2));

  const footer = footerOf(card, context, group);
  if (footer) {
    const status = await label(footer, 21, INK, MONO, INNER - 40);
    layer(layers, status, LEFT, displayBottom + 39 - status.height / 2);
  }
  return sharp(chrome(displayBottom + BOTTOM, displayBottom, group))
    .composite(layers)
    .webp({ quality: 92, smartSubsample: true, alphaQuality: 100 })
    .toBuffer();
}
