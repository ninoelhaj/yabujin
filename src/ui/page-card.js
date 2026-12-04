import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ROOT } from "../config.js";
import { markupFrom, picture, plainFrom, text } from "./draw.js";
import { escapeMarkup, FONTS } from "./fonts.js";

const PAGE_DIR = path.join(ROOT, "assets", "page");
const TITLE_DIR = path.join(ROOT, "assets", "titres");
const COLUMN = 700;
const MARGIN = 14;
const GAP = 18;
const HEADER = Object.freeze({ left: 40, width: 420, scale: 1.3 });
const SECTION_GAP = 26;
const BASE = Object.freeze({ kicker: 66, subtitle: 19, title: 34, body: 27, meta: 19, chip: 19, command: 22, description: 22, heading: 19, footer: 16, badge: 19, times: 18, thumb: 150, tag: 34, badgeTag: 32, line: 44 });
const SCALES = [1.55, 1.4, 1.25, 1.12, 1, 0.9];
const DISCORD_RATIO = 550 / 350;

function layout(width) {
  return { width, card: { x: 2, width: width - 4, pad: 24 } };
}

function sizes(k) {
  return Object.fromEntries(Object.entries(BASE).map(([key, value]) => [key, Math.round(value * k)]));
}
const CRIMSON = "#b3122b";
const CRIMSON_LIGHT = "#e0435a";
const QUALITY = 82;
const BACKGROUND = "#313338";
const THEME = Object.freeze({
  colors: { mention: "#ff6a80", code: CRIMSON_LIGHT, text: "#e9dfe1", muted: "#9aa0aa", title: "#f6ecee" },
  fonts: { mono: FONTS.code, body: FONTS.serif, strong: FONTS.serifBold },
});
const TITLE_SLUGS = new Map([["lecture", "lecture"], ["file", "file"], ["commandes", "commandes"], ["notes", "notes"], ["note", "note"], ["carnet", "carnet"], ["etat", "etat"], ["prevnames", "prevnames"], ["whitelist", "whitelist"], ["blacklist", "blacklist"]]);

let pageAssets = null;
let headerCache = null;

function headerFrames(top) {
  headerCache ??= (async () => {
    const width = Math.round(HEADER.width * HEADER.scale);
    const height = Math.round(top.height * HEADER.scale);
    const frames = await Promise.all(top.frames.map((frame) => sharp(frame, { raw: { width: top.width, height: top.height, channels: 4 } })
      .extract({ left: HEADER.left, top: 0, width: HEADER.width, height: top.height })
      .resize(width, height)
      .raw()
      .toBuffer()));
    return { width, height, frames };
  })();
  headerCache.catch(() => {
    headerCache = null;
  });
  return headerCache;
}

function splitFrames(data, info) {
  const frameSize = info.width * info.pageHeight * 4;
  return Array.from({ length: info.pages }, (_, index) => data.subarray(index * frameSize, (index + 1) * frameSize));
}

async function decode(file) {
  const { data, info } = await sharp(file, { pages: -1 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pageHeight = info.pageHeight ?? info.height;
  return { width: info.width, height: pageHeight, frames: splitFrames(data, { width: info.width, pageHeight, pages: Math.round(info.height / pageHeight) }) };
}

export function pageReady() {
  return existsSync(path.join(PAGE_DIR, "page.json"));
}

export function loadPage() {
  pageAssets ??= (async () => {
    const meta = JSON.parse(readFileSync(path.join(PAGE_DIR, "page.json"), "utf8"));
    const top = await decode(path.join(PAGE_DIR, "haut.webp"));
    await headerFrames(top);
    return { meta, top };
  })();
  pageAssets.catch(() => {
    pageAssets = null;
  });
  return pageAssets;
}

function slugOf(kicker) {
  const word = String(kicker ?? "")
    .replace(/^[^\p{L}\p{N}]+\s*/u, "")
    .split(/\s/)[0]
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  return TITLE_SLUGS.get(word) ?? "yabujin";
}

function svg(width, height, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);
}

function plain(value, context) {
  return plainFrom(value ?? "", context).replace(/\s+/g, " ").trim();
}

function withoutPrefix(command, prefix) {
  const value = String(command ?? "");
  return prefix && value.toLowerCase().startsWith(prefix.toLowerCase()) ? value.slice(prefix.length) : value;
}

async function heading(card, S, col) {
  const title = await sharp(path.join(TITLE_DIR, `${slugOf(card.kicker)}.png`)).resize({ height: S.kicker }).png().toBuffer({ resolveWithObject: true });
  const height = S.kicker + 18;
  const center = col.width / 2;
  const gap = title.info.width / 2 + 20;
  const middle = height / 2;
  const line = (from, to) => `<line x1="${from}" y1="${middle}" x2="${to}" y2="${middle}" stroke="${CRIMSON}" stroke-width="1.4" stroke-opacity=".85"/>`;
  const diamond = (x) => `<path d="M${x} ${middle - 5}L${x + 5} ${middle}L${x} ${middle + 5}L${x - 5} ${middle}Z" fill="${CRIMSON}"/>`;
  return {
    height,
    layers: [
      { input: svg(col.width, height, `${line(10, center - gap)}${line(center + gap, col.width - 10)}${diamond(10)}${diamond(col.width - 10)}<circle cx="${center - gap}" cy="${middle}" r="2.4" fill="${CRIMSON}"/><circle cx="${center + gap}" cy="${middle}" r="2.4" fill="${CRIMSON}"/>`), left: 0, top: 0 },
      { input: title.data, left: Math.round(center - title.info.width / 2), top: Math.round((height - title.info.height) / 2) },
    ],
  };
}

function gem(x, y) {
  return `<path d="M${x},${y - 5}L${x + 3.5},${y}L${x},${y + 5}L${x - 3.5},${y}Z" fill="url(#gem)" stroke="#5c0614" stroke-width="1"/><path d="M${x},${y - 5}L${x + 3.5},${y}L${x},${y}Z" fill="#fff" opacity=".35"/>`;
}

function frame(width, height) {
  const cut = 18;
  const outer = `M${cut},1H${width - cut}L${width - 1},${cut}V${height - cut}L${width - cut},${height - 1}H${cut}L1,${height - cut}V${cut}Z`;
  const inner = `M${cut + 6},9H${width - cut - 6}L${width - 9},${cut + 6}V${height - cut - 6}L${width - cut - 6},${height - 9}H${cut + 6}L9,${height - cut - 6}V${cut + 6}Z`;
  return svg(width, height, `<defs><linearGradient id="gem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5a6e"/><stop offset=".5" stop-color="#b3122b"/><stop offset="1" stop-color="#3a0008"/></linearGradient></defs><path d="${outer}" fill="#140205" fill-opacity=".55" stroke="${CRIMSON}" stroke-width="1.5"/><path d="${inner}" fill="none" stroke="${CRIMSON}" stroke-opacity=".35"/>${gem(10, 10)}${gem(width - 10, 10)}${gem(10, height - 10)}${gem(width - 10, height - 10)}`);
}

function tag(width, height) {
  const tip = height / 2;
  return svg(width, height, `<path d="M1,${tip}l${tip - 1},${-(tip - 1)}h${width - height}l${tip - 1},${tip - 1}l${-(tip - 1)},${tip - 1}h${-(width - height)}z" fill="none" stroke="${CRIMSON}" stroke-width="1.3"/>`);
}

async function sectionItems(section, width, stacked, context, S) {
  const markup = (value) => markupFrom(value ?? "", context, THEME);
  const items = [];
  let pending = null;
  if (section.heading) {
    const label = await text(escapeMarkup(section.heading.toUpperCase()), { size: S.heading, font: FONTS.serifBold, color: CRIMSON_LIGHT, spacing: 2.2, width });
    pending = { height: label.height + 14, layers: [{ input: label.data, left: 0, top: 0 }, { input: svg(width, 2, `<rect width="${width}" height="1" fill="${CRIMSON}" fill-opacity=".45"/>`), left: 0, top: Math.round(label.height + 5) }] };
  }
  for (const row of section.rows) {
    const layers = [];
    const push = (image, x, at) => layers.push({ input: image.data, left: Math.round(x), top: Math.round(at) });
    let height = 0;
    if (row.command !== undefined) {
      const command = withoutPrefix(row.command, context.prefix);
      if (stacked) {
        const [name, description] = await Promise.all([
          text(escapeMarkup(command), { size: S.command, font: FONTS.code, color: THEME.colors.title, width }),
          text(markup(row.description), { size: S.description, font: FONTS.serif, color: THEME.colors.muted, width }),
        ]);
        push(name, 0, 0);
        push(description, 0, name.height);
        height = name.height + description.height + 8;
      } else {
        const split = Math.round(width * 0.5);
        const [name, description] = await Promise.all([
          text(escapeMarkup(command), { size: S.command, font: FONTS.code, color: THEME.colors.title, width: split - 10 }),
          text(markup(row.description), { size: S.description, font: FONTS.serif, color: THEME.colors.muted, width: width - split }),
        ]);
        push(name, 0, 0);
        push(description, split, 0);
        height = Math.max(name.height, description.height) + 6;
      }
    } else {
      let offset = 0;
      if (row.badge) {
        const badge = await text(escapeMarkup(row.badge), { size: S.badge, font: FONTS.code, color: CRIMSON_LIGHT });
        const badgeWidth = badge.width + 36;
        layers.push({ input: tag(badgeWidth, S.badgeTag), left: 0, top: 0 });
        push(badge, 18, (S.badgeTag - badge.height) / 2);
        offset = badgeWidth + 12;
      }
      const body = await text(markup(row.text), { size: S.body, font: FONTS.serif, color: THEME.colors.text, width: width - offset });
      push(body, offset, 0);
      height = body.height;
      if (row.meta) {
        const meta = await text(markup(row.meta), { size: S.meta, font: FONTS.code, color: THEME.colors.muted, width: width - offset });
        push(meta, offset, body.height + 2);
        height += meta.height + 2;
      }
      height = Math.max(height, row.badge ? S.badgeTag : 0) + 10;
    }
    if (pending) {
      items.push({ height: pending.height + height, layers: [...pending.layers, ...layers.map((layer) => ({ ...layer, top: layer.top + pending.height }))] });
      pending = null;
    } else {
      items.push({ height, layers });
    }
  }
  return items;
}

async function panel(card, context, top, S, col) {
  const markup = (value) => markupFrom(value ?? "", context, THEME);
  const inner = col.card.width - col.card.pad * 2;
  const thumb = card.thumbnail ? await picture(card.thumbnail, S.thumb, false, 10) : null;
  const textWidth = inner - (thumb ? S.thumb + 18 : 0);
  const left = col.card.x + col.card.pad;
  const layers = [];
  const push = (image, x, at) => layers.push({ input: image.data, left: Math.round(x), top: Math.round(at) });
  let y = top + 26;
  if (card.subtitle) {
    const subtitle = await text(escapeMarkup(plain(card.subtitle, context).toUpperCase()), { size: S.subtitle, font: FONTS.serifBold, color: CRIMSON_LIGHT, width: textWidth, spacing: 2 });
    push(subtitle, left, y);
    y += subtitle.height + 10;
  }
  if (card.title) {
    const title = await text(markup(card.title), { size: S.title, font: FONTS.serifBold, color: THEME.colors.title, width: textWidth });
    push(title, left, y);
    y += title.height + 8;
  }
  if (card.progress) {
    const ratio = Math.max(0, Math.min(1, card.progress.ratio ?? 0));
    layers.push({ input: svg(textWidth, 10, `<rect width="${textWidth}" height="10" rx="5" fill="${CRIMSON}" fill-opacity=".25"/><rect width="${Math.max(10, Math.round(textWidth * ratio))}" height="10" rx="5" fill="${CRIMSON_LIGHT}"/>`), left, top: Math.round(y + 6) });
    const [start, end] = await Promise.all([
      text(escapeMarkup(card.progress.left ?? ""), { size: S.times, font: FONTS.code, color: THEME.colors.muted }),
      text(escapeMarkup(card.progress.right ?? ""), { size: S.times, font: FONTS.code, color: THEME.colors.muted }),
    ]);
    push(start, left, y + 22);
    push(end, left + textWidth - end.width, y + 22);
    y += 22 + start.height + 10;
  }
  if (card.chips?.length) {
    const chips = await Promise.all(card.chips.filter(Boolean).map((chip) => text(escapeMarkup(plain(chip, context)), { size: S.chip, font: FONTS.code, color: CRIMSON_LIGHT })));
    let x = 0;
    y += 4;
    for (const chip of chips) {
      const width = chip.width + 40;
      if (x > 0 && x + width > textWidth) {
        x = 0;
        y += S.line;
      }
      layers.push({ input: tag(width, S.tag), left: left + x, top: Math.round(y) });
      push(chip, left + x + 20, y + (S.tag - chip.height) / 2);
      x += width + 10;
    }
    y += S.line + 2;
  }
  if (thumb) {
    const thumbLeft = col.card.x + col.card.width - col.card.pad - S.thumb;
    layers.push({ input: thumb, left: thumbLeft, top: top + 26 });
    layers.push({ input: svg(S.thumb + 4, S.thumb + 4, `<rect x="1" y="1" width="${S.thumb + 2}" height="${S.thumb + 2}" rx="11" fill="none" stroke="${CRIMSON}" stroke-width="2"/>`), left: thumbLeft - 2, top: top + 24 });
    y = Math.max(y, top + 26 + S.thumb + 12);
  }
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  if (sections.length) {
    const columns = sections.length > 1 ? 2 : 1;
    const columnWidth = Math.floor((inner - SECTION_GAP * (columns - 1)) / columns);
    const groups = await Promise.all(sections.map((section) => sectionItems(section, columnWidth, columns > 1, context, S)));
    const items = groups.flatMap((group, index) => group.map((item, position) => ({ ...item, height: item.height + (position === group.length - 1 && index < groups.length - 1 ? 14 : 0) })));
    const total = items.reduce((sum, item) => sum + item.height, 0);
    const limit = total / columns;
    const heights = Array.from({ length: columns }, () => 0);
    let index = 0;
    y += 10;
    for (const item of items) {
      if (index < columns - 1 && heights[index] > 0 && heights[index] + item.height / 2 > limit) {
        index += 1;
      }
      for (const layer of item.layers) {
        layers.push({ ...layer, left: layer.left + left + index * (columnWidth + SECTION_GAP), top: layer.top + Math.round(y + heights[index]) });
      }
      heights[index] += item.height;
    }
    y += Math.max(...heights);
  }
  if (card.footer) {
    y += 6;
    const footer = await text(escapeMarkup(plain(card.footer, context).toUpperCase()), { size: S.footer, font: FONTS.serifBold, color: THEME.colors.muted, width: inner, spacing: 1.6 });
    push(footer, left, y);
    y += footer.height;
  }
  const height = Math.round(y - top + 26);
  layers.unshift({ input: frame(col.card.width, height), left: col.card.x, top });
  return { height, layers };
}

async function column(card, context, S, col) {
  const top = await heading(card, S, col);
  const body = await panel(card, context, top.height + 6, S, col);
  const height = top.height + 6 + body.height;
  return sharp({ create: { width: col.width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([...top.layers, ...body.layers])
    .raw()
    .toBuffer({ resolveWithObject: true });
}

async function ribbonText(label, box, compact, scale = 1) {
  const maxWidth = Math.round(box.width * 0.62);
  let rendered = null;
  for (let size = Math.round((compact ? 15 : 17) * scale); size >= 8; size -= 1) {
    rendered = await text(escapeMarkup(label), { size, font: FONTS.serifBold, color: "#4a0710" });
    if (rendered.width <= maxWidth) {
      break;
    }
  }
  if (rendered.width > maxWidth) {
    rendered = await text(escapeMarkup(`${label.slice(0, 46)}…`), { size: 8, font: FONTS.serifBold, color: "#4a0710" });
  }
  return sharp(rendered.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

function blendAt(target, width, height, overlay, overlayWidth, overlayHeight, left, top) {
  for (let y = 0; y < overlayHeight; y += 1) {
    const ty = y + top;
    if (ty < 0 || ty >= height) {
      continue;
    }
    for (let x = 0; x < overlayWidth; x += 1) {
      const tx = x + left;
      if (tx < 0 || tx >= width) {
        continue;
      }
      const source = (y * overlayWidth + x) * 4;
      const alpha = overlay[source + 3];
      if (!alpha) {
        continue;
      }
      const destination = (ty * width + tx) * 4;
      const keep = 255 - alpha;
      target[destination] = (overlay[source] * alpha + target[destination] * keep) / 255;
      target[destination + 1] = (overlay[source + 1] * alpha + target[destination + 1] * keep) / 255;
      target[destination + 2] = (overlay[source + 2] * alpha + target[destination + 2] * keep) / 255;
      target[destination + 3] = Math.min(255, alpha + (target[destination + 3] * keep) / 255);
    }
  }
}

function paste(target, targetWidth, source, sourceWidth, sourceHeight, left, top) {
  const row = sourceWidth * 4;
  for (let y = 0; y < sourceHeight; y += 1) {
    source.copy(target, ((top + y) * targetWidth + left) * 4, y * row, (y + 1) * row);
  }
}

function encode(frames, width, height, delay) {
  return sharp(Buffer.concat(frames), { raw: { width, height: height * frames.length, channels: 4, pageHeight: height } })
    .flatten({ background: BACKGROUND })
    .webp({ quality: QUALITY, effort: 2, loop: 0, delay: frames.map(() => delay) })
    .toBuffer();
}

export async function renderPageCard(card, context) {
  const { meta, top } = await loadPage();
  const delay = Math.round(1000 / meta.fps);
  const ribbonLabel = plain(card.kind === "toast" ? card.markdown : card.title ?? card.kicker ?? "Yabujin", context) || "Yabujin";
  if (card.kind === "toast") {
    const label = await ribbonText(`${String(card.icon ?? "").trim()} ${ribbonLabel}`.trim(), meta.ribbon, true);
    const labelLeft = Math.round(meta.ribbon.x + (meta.ribbon.width - label.info.width) / 2);
    const labelTop = Math.round(meta.ribbon.y + meta.ribbon.height * 0.46 - label.info.height / 2);
    const crop = { left: Math.floor(meta.ribbon.x - 6), top: Math.floor(meta.ribbon.y - 4), width: Math.ceil(meta.ribbon.width + 12), height: Math.ceil(meta.ribbon.height + 8) };
    const frames = top.frames.map((frame) => {
      const output = Buffer.alloc(crop.width * crop.height * 4);
      for (let y = 0; y < crop.height; y += 1) {
        const from = ((y + crop.top) * top.width + crop.left) * 4;
        frame.copy(output, y * crop.width * 4, from, from + crop.width * 4);
      }
      blendAt(output, crop.width, crop.height, label.data, label.info.width, label.info.height, labelLeft - crop.left, labelTop - crop.top);
      return output;
    });
    return encode(frames, crop.width, crop.height, delay);
  }
  const header = await headerFrames(top);
  const col = layout(COLUMN);
  const scale = HEADER.scale;
  const ribbon = { x: (meta.ribbon.x - HEADER.left) * scale, y: meta.ribbon.y * scale, width: meta.ribbon.width * scale, height: meta.ribbon.height * scale };
  const label = await ribbonText(ribbonLabel, ribbon, false, scale);
  const labelLeft = Math.round(ribbon.x + (ribbon.width - label.info.width) / 2);
  const labelTop = Math.round(ribbon.y + ribbon.height * 0.46 - label.info.height / 2);
  const width = MARGIN * 2 + header.width + GAP + col.width;
  const target = Math.round(width / DISCORD_RATIO);
  let right = null;
  for (const k of SCALES) {
    right = await column(card, context, sizes(k), col);
    if (right.info.height <= target - MARGIN * 2) {
      break;
    }
  }
  const height = Math.max(target, MARGIN * 2 + Math.max(header.height, right.info.height));
  const headerLeft = MARGIN;
  const headerTop = MARGIN + Math.round((height - MARGIN * 2 - header.height) / 2);
  const columnLeft = MARGIN + header.width + GAP;
  const columnTop = MARGIN + Math.round((height - MARGIN * 2 - right.info.height) / 2);
  const base = Buffer.alloc(width * height * 4);
  paste(base, width, right.data, col.width, right.info.height, columnLeft, columnTop);
  const frames = header.frames.map((frame) => {
    const output = Buffer.from(base);
    paste(output, width, frame, header.width, header.height, headerLeft, headerTop);
    blendAt(output, width, height, label.data, label.info.width, label.info.height, headerLeft + labelLeft, headerTop + labelTop);
    return output;
  });
  return encode(frames, width, height, delay);
}
