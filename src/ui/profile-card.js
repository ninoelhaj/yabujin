import sharp from "sharp";
import { PROFILE_FALLBACK } from "../profile.js";
import { logo, markupFrom, picture, text } from "./draw.js";
import { escapeMarkup } from "./fonts.js";

const WIDTH = 880;
const PAD = 30;
const RADIUS = 16;
const BANNER = 150;
const AVATAR = 104;
const RING = 7;
const USER_AVATAR = 120;
const ART = 132;
const APP_BADGE = 36;
const FACE = 22;
const GAP = 14;
const TOAST_MIN = 380;
const TOAST_AVATAR = 48;
const TOAST_RING = 4;
const OVERLAY = 0.6;
const LOGO_CYAN = "#54cdff";
const STATUS = Object.freeze({ ok: "#23a55a", warn: "#f0b232", error: "#f23f43" });
const HEX = /^#[0-9a-f]{6}$/i;
const CACHE_LIMIT = 24;

const banners = new Map();
const badges = new Map();

function rgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex(channels) {
  return `#${channels.map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, "0")).join("")}`;
}

function shade(hex, amount) {
  return toHex(rgb(hex).map((channel) => channel * (1 - amount)));
}

function lightness(hex) {
  const [red, green, blue] = rgb(hex);
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
}

function paletteOf(profile) {
  const colors = profile?.colors?.length === 2 && profile.colors.every((color) => HEX.test(color)) ? profile.colors : PROFILE_FALLBACK.colors;
  const [start, end] = colors;
  return {
    start,
    end,
    top: shade(start, OVERLAY),
    accent: lightness(end) > 0.35 ? end : lightness(start) > 0.35 ? start : LOGO_CYAN,
  };
}

function remember(cache, key, build) {
  if (!cache.has(key)) {
    if (cache.size >= CACHE_LIMIT) {
      cache.delete(cache.keys().next().value);
    }
    cache.set(key, build().catch(() => null));
  }
  return cache.get(key);
}

function svg(width, height, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);
}

function statusOf(card) {
  return card.tone === "error" ? STATUS.error : card.tone === "warn" ? STATUS.warn : STATUS.ok;
}

function backdrop(width, height, palette, horizontal) {
  const hold = Math.min(80 / (horizontal ? width : height), 0.3).toFixed(3);
  return svg(width, height, `<defs><clipPath id="clip"><rect width="${width}" height="${height}" rx="${RADIUS}"/></clipPath><linearGradient id="bg" x1="0" y1="0" x2="${horizontal ? 1 : 0}" y2="${horizontal ? 0 : 1}"><stop offset="0" stop-color="${palette.start}"/><stop offset="${hold}" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs><g clip-path="url(#clip)"><rect width="100%" height="100%" fill="url(#bg)"/><rect width="100%" height="100%" fill="#000000" fill-opacity="${OVERLAY}"/></g>`);
}

function rim(width, height, palette, horizontal) {
  return svg(width, height, `<defs><linearGradient id="rim" x1="0" y1="0" x2="${horizontal ? 1 : 0}" y2="${horizontal ? 0 : 1}"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${RADIUS - 1}" fill="none" stroke="url(#rim)" stroke-width="2"/><rect x="2.5" y="2.5" width="${width - 5}" height="${height - 5}" rx="${RADIUS - 2.5}" fill="none" stroke="#ffffff" stroke-opacity="0.05"/>`);
}

function bannerImage(profile, width, height, palette, toast) {
  const key = `${profile?.bannerKey ?? "none"}|${width}x${height}|${toast}|${palette.start}${palette.end}`;
  return remember(banners, key, async () => {
    const base = profile?.banner
      ? await sharp(profile.banner).resize(width, height, { fit: "cover", position: sharp.strategy.attention }).ensureAlpha().png().toBuffer()
      : await sharp(svg(width, height, `<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.start}"/><stop offset="1" stop-color="${palette.end}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#b)"/><rect width="100%" height="100%" fill="#000000" fill-opacity="0.35"/>`)).png().toBuffer();
    const fade = toast
      ? `<defs><linearGradient id="m" x1="0" x2="1"><stop offset="0.3" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.62"/></linearGradient></defs><rect width="100%" height="100%" rx="${RADIUS}" fill="url(#m)"/>`
      : `<rect width="${width}" height="${height + RADIUS}" rx="${RADIUS}" fill="#ffffff"/>`;
    const shadow = toast
      ? ""
      : `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="${palette.top}" stop-opacity="0"/><stop offset="1" stop-color="${palette.top}" stop-opacity="0.85"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>`;
    const shaded = shadow ? await sharp(base).composite([{ input: svg(width, height, shadow) }]).png().toBuffer() : base;
    return sharp(shaded).composite([{ input: svg(width, height, fade), blend: "dest-in" }]).png().toBuffer();
  });
}

function avatarBadge(profile, size, ring, ringColor, status) {
  const key = `${profile?.avatarKey ?? "logo"}|${size}|${ring}|${ringColor}|${status}`;
  return remember(badges, key, async () => {
    const total = size + ring * 2;
    const circle = svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/>`);
    const disc = profile?.avatar
      ? await sharp(profile.avatar).resize(size, size, { fit: "cover" }).ensureAlpha().composite([{ input: circle, blend: "dest-in" }]).png().toBuffer()
      : await sharp(svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#000000"/>`)).composite([{ input: await logo(Math.round(size * 0.8)), gravity: "center" }]).png().toBuffer();
    const center = ring + size * 0.854;
    const dot = size * 0.12;
    return sharp(svg(total, total, `<circle cx="${total / 2}" cy="${total / 2}" r="${total / 2}" fill="${ringColor}"/>`))
      .composite([
        { input: disc, left: ring, top: ring },
        { input: svg(total, total, `<circle cx="${center}" cy="${center}" r="${dot + Math.max(3, size * 0.055)}" fill="${ringColor}"/><circle cx="${center}" cy="${center}" r="${dot}" fill="${status}"/>`) },
      ])
      .png()
      .toBuffer();
  });
}

async function framed(url, size, round, ringColor) {
  const image = await picture(url, size, round, 16);
  if (!image) {
    return null;
  }
  const total = size + RING * 2;
  const shape = round
    ? `<circle cx="${total / 2}" cy="${total / 2}" r="${total / 2}" fill="${ringColor}"/>`
    : `<rect width="${total}" height="${total}" rx="${16 + RING}" fill="${ringColor}"/>`;
  return { data: await sharp(svg(total, total, shape)).composite([{ input: image, left: RING, top: RING }]).png().toBuffer(), size: total };
}

function liveTheme(theme, palette) {
  return { ...theme, colors: { ...theme.colors, mention: palette.accent, accent: palette.accent } };
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function snowEffect(width, height) {
  const random = seeded(width * 13 + height * 7);
  const reach = Math.min(height, BANNER + 90);
  const fade = (y) => Math.max(0, 1 - y / reach);
  const dots = Array.from({ length: Math.round((width * reach) / 2200) }, () => {
    const y = random() * reach;
    return `<circle cx="${(random() * width).toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.6 + random() * 1.5).toFixed(2)}" fill="#ffffff" fill-opacity="${((0.2 + random() * 0.55) * fade(y)).toFixed(3)}"/>`;
  });
  const flakes = Array.from({ length: 7 }, () => {
    const x = random() * width;
    const y = random() * reach * 0.8;
    const radius = 3 + random() * 4;
    const arms = [0, 60, 120].map((angle) => {
      const radians = ((angle + random() * 20) * Math.PI) / 180;
      const dx = Math.cos(radians) * radius;
      const dy = Math.sin(radians) * radius;
      return `M${(x - dx).toFixed(1)} ${(y - dy).toFixed(1)}L${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`;
    });
    return `<path d="${arms.join("")}" stroke="#ffffff" stroke-opacity="${(0.55 * fade(y)).toFixed(3)}" stroke-width="1.1" stroke-linecap="round"/>`;
  });
  return svg(width, height, `<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.4"/></filter></defs><g filter="url(#glow)">${dots.slice(0, 12).join("")}</g>${dots.join("")}${flakes.join("")}`);
}

function appBadge(size) {
  return remember(badges, `app|${size}`, async () => sharp(svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#000000"/>`))
    .composite([{ input: await logo(Math.round(size * 0.78)), gravity: "center" }])
    .png()
    .toBuffer());
}

async function artwork(url) {
  const art = await picture(url, ART, false, 12);
  if (!art) {
    return null;
  }
  const center = ART - APP_BADGE / 2 + 6;
  return sharp(art)
    .composite([{ input: svg(ART, ART, `<circle cx="${center}" cy="${center}" r="${APP_BADGE / 2 + 4}" fill="#ffffff"/>`), blend: "dest-out" }])
    .png()
    .toBuffer();
}

function panel(width, height) {
  return svg(width, height, `<rect width="${width}" height="${height}" rx="14" fill="#ffffff" fill-opacity="0.075"/><rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="13.5" fill="none" stroke="#ffffff" stroke-opacity="0.06"/>`);
}

async function rowsOf(section, width, stacked, context, theme, scale) {
  const { colors, fonts } = theme;
  const size = (pixels) => Math.round(pixels * scale);
  const markup = (value) => markupFrom(value, context, theme);
  const badges = await Promise.all((section.rows ?? []).map((row) => (row.badge ? text(escapeMarkup(row.badge), { size: size(15), font: fonts.strong, color: colors.badgeText }) : null)));
  const badgeColumn = Math.max(0, ...badges.filter(Boolean).map((badge) => badge.width));
  return Promise.all((section.rows ?? []).map(async (row, index) => {
    if (row.command !== undefined) {
      if (stacked) {
        const [command, description] = await Promise.all([
          text(escapeMarkup(row.command), { size: size(16), font: fonts.strong, color: colors.command, width }),
          text(markup(row.description), { size: size(15), font: fonts.body, color: colors.muted, width }),
        ]);
        return { height: command.height + 2 + description.height, parts: [[command, 0, 0], [description, 0, command.height + 2]] };
      }
      const commandWidth = Math.round(width * 0.47);
      const [command, description] = await Promise.all([
        text(escapeMarkup(row.command), { size: size(17), font: fonts.strong, color: colors.command, width: commandWidth - 12 }),
        text(markup(row.description), { size: size(17), font: fonts.body, color: colors.muted, width: width - commandWidth }),
      ]);
      return { height: Math.max(command.height, description.height), parts: [[command, 0, 0], [description, commandWidth, 0]] };
    }
    const offset = badgeColumn > 0 ? badgeColumn + 32 : 0;
    const [body, meta] = await Promise.all([
      text(markup(row.text), { size: size(18), font: fonts.body, color: colors.text, width: width - offset }),
      row.meta ? text(markup(row.meta), { size: size(15), font: fonts.body, color: colors.muted, width: width - offset }) : null,
    ]);
    const parts = [[body, offset, 0]];
    if (meta) {
      parts.push([meta, offset, body.height + 3]);
    }
    const badge = badges[index];
    const shapes = [];
    if (badge) {
      const pillWidth = badgeColumn + 18;
      const pillHeight = badge.height + 4;
      shapes.push([svg(pillWidth, pillHeight, `<rect width="${pillWidth}" height="${pillHeight}" rx="8" fill="#ffffff" fill-opacity="0.16"/>`), 0, 1]);
      parts.push([badge, 9 + Math.round((badgeColumn - badge.width) / 2), 3]);
    }
    return { height: Math.max(badge ? badge.height + 6 : 0, body.height + (meta ? meta.height + 3 : 0)), parts, shapes };
  }));
}

export async function sectionBlock(section, width, stacked, context, theme, scale = 1) {
  const { colors, fonts } = theme;
  const layers = [];
  const inner = width - 40;
  let y = 16;
  if (section.heading) {
    const heading = await text(escapeMarkup(section.heading), { size: Math.round(16 * scale), font: fonts.strong, color: colors.heading });
    layers.push({ input: heading.data, left: 20, top: y });
    y += heading.height + 10;
  }
  for (const row of await rowsOf(section, inner, stacked, context, theme, scale)) {
    for (const [shape, dx, dy] of row.shapes ?? []) {
      layers.push({ input: shape, left: 20 + dx, top: y + dy });
    }
    for (const [part, dx, dy] of row.parts) {
      layers.push({ input: part.data, left: 20 + dx, top: y + dy });
    }
    y += row.height + (stacked ? 10 : 12);
  }
  const height = y + 4;
  return { height, layers: [{ input: panel(width, height), left: 0, top: 0 }, ...layers] };
}

async function activityBlock(card, width, context, theme) {
  const { colors, fonts } = theme;
  const markup = (value) => markupFrom(value, context, theme);
  const [art, badge, heading] = await Promise.all([
    card.thumbnail ? artwork(card.thumbnail) : null,
    appBadge(APP_BADGE),
    card.activity ? text(escapeMarkup(card.activity), { size: 15, font: fonts.strong, color: colors.soft }) : null,
  ]);
  const layers = [];
  let top = 18;
  if (heading) {
    layers.push({ input: heading.data, left: 20, top });
    top += heading.height + 12;
  }
  const columnLeft = 20 + (art ? ART + 20 : 0);
  const columnWidth = width - columnLeft - 20;
  const [title, subtitle, times] = await Promise.all([
    card.title ? text(markup(card.title), { size: 23, font: fonts.heavy, color: colors.title, width: columnWidth }) : null,
    card.subtitle ? text(markup(card.subtitle), { size: 16, font: fonts.body, color: colors.soft, width: columnWidth }) : null,
    card.progress
      ? Promise.all([
        text(escapeMarkup(card.progress.left ?? ""), { size: 14, font: fonts.body, color: colors.soft }),
        text(escapeMarkup(card.progress.right ?? ""), { size: 14, font: fonts.body, color: colors.soft }),
      ])
      : null,
  ]);
  let y = top;
  if (title) {
    layers.push({ input: title.data, left: columnLeft, top: y });
    y += title.height + 3;
  }
  if (subtitle) {
    layers.push({ input: subtitle.data, left: columnLeft, top: y });
    y += subtitle.height;
  }
  if (times) {
    const [start, end] = times;
    const block = 6 + 8 + Math.max(start.height, end.height);
    const barTop = art ? Math.max(y + 14, top + ART - block) : y + 14;
    const ratio = Math.max(0, Math.min(1, card.progress.ratio ?? 0));
    const filled = Math.max(6, Math.round(columnWidth * ratio));
    layers.push({ input: svg(columnWidth, 6, `<rect width="${columnWidth}" height="6" rx="3" fill="#ffffff" fill-opacity="0.2"/><rect width="${filled}" height="6" rx="3" fill="#ffffff"/>`), left: columnLeft, top: barTop });
    layers.push({ input: start.data, left: columnLeft, top: barTop + 14 }, { input: end.data, left: columnLeft + columnWidth - end.width, top: barTop + 14 });
    y = barTop + block;
  }
  const chips = !times && card.chips?.length
    ? await Promise.all(card.chips.filter(Boolean).map((chip) => text(escapeMarkup(chip), { size: 14, font: fonts.strong, color: colors.chip })))
    : [];
  if (chips.length) {
    const chipTop = art ? Math.max(y + 14, top + ART - 30) : y + 14;
    let x = 0;
    for (const chip of chips) {
      const chipWidth = chip.width + 22;
      if (x > 0 && x + chipWidth > columnWidth) {
        break;
      }
      layers.push({ input: svg(chipWidth, 30, `<rect width="${chipWidth}" height="30" rx="8" fill="#ffffff" fill-opacity="0.16"/>`), left: columnLeft + x, top: chipTop });
      layers.push({ input: chip.data, left: columnLeft + x + 11, top: chipTop + Math.round((30 - chip.height) / 2) });
      x += chipWidth + 8;
    }
    y = chipTop + 30;
  }
  if (art) {
    layers.push({ input: art, left: 20, top }, { input: badge, left: 20 + ART - APP_BADGE + 6, top: top + ART - APP_BADGE + 6 });
  }
  const height = Math.max(y, art ? top + ART + 6 : 0) + 20;
  return { height, chips: chips.length > 0, layers: [{ input: panel(width, height), left: 0, top: 0 }, ...layers] };
}

function place(layers, block, left, top) {
  for (const layer of block.layers) {
    layers.push({ ...layer, left: layer.left + left, top: layer.top + top });
  }
}

async function profileLayout(card, context, theme, palette, profile) {
  const { colors, fonts } = theme;
  const markup = (value) => markupFrom(value, context, theme);
  const status = statusOf(card);
  const contentWidth = WIDTH - PAD * 2;
  const activity = Boolean(card.thumbnail || card.activity);
  const asideUrl = !activity && card.avatarUser ? context.avatarOf(card.avatarUser) : null;
  const [banner, avatar, aside, name, handle] = await Promise.all([
    bannerImage(profile, WIDTH, BANNER, palette, false),
    avatarBadge(profile, AVATAR, RING, palette.top, status),
    asideUrl ? framed(asideUrl, USER_AVATAR, true, palette.top) : null,
    text(escapeMarkup(profile.name), { size: 30, font: fonts.heavy, color: colors.title }),
    text(escapeMarkup(profile.handle), { size: 19, font: fonts.body, color: colors.soft }),
  ]);
  const layers = [];
  if (banner) {
    layers.push({ input: banner, left: 0, top: 0 });
  }
  const effectIndex = layers.length;
  const avatarBox = AVATAR + RING * 2;
  const avatarTop = BANNER - Math.round(avatarBox / 2);
  layers.push({ input: avatar, left: PAD - RING, top: avatarTop });
  let asideBottom = 0;
  if (aside) {
    const asideTop = BANNER - Math.round(aside.size / 2);
    layers.push({ input: aside.data, left: WIDTH - PAD - aside.size + RING, top: asideTop });
    asideBottom = asideTop + aside.size;
  }
  const nameLeft = PAD - RING + avatarBox + 14;
  const nameTop = BANNER + 8;
  layers.push({ input: name.data, left: nameLeft, top: nameTop });
  layers.push({ input: handle.data, left: nameLeft, top: nameTop + name.height + 2 });
  let y = Math.max(avatarTop + avatarBox, nameTop + name.height + 2 + handle.height, asideBottom);

  if (card.kicker) {
    y += 18;
    const tab = await text(escapeMarkup(card.kicker), { size: 17, font: fonts.kicker, color: colors.kicker });
    layers.push({ input: tab.data, left: PAD + 4, top: y });
    y += tab.height + 9;
    layers.push({ input: svg(contentWidth, 3, `<rect y="2" width="${contentWidth}" height="1" fill="#ffffff" fill-opacity="0.12"/><rect width="${tab.width + 8}" height="3" rx="1.5" fill="#ffffff"/>`), left: PAD, top: y });
    y += 3;
  }

  let chipsShown = false;
  if (activity) {
    y += 18;
    const block = await activityBlock(card, contentWidth, context, theme);
    place(layers, block, PAD, y);
    y += block.height;
    chipsShown = block.chips;
  } else {
    const [title, subtitle] = await Promise.all([
      card.title ? text(markup(card.title), { size: 27, font: fonts.heavy, color: colors.title, width: contentWidth }) : null,
      card.subtitle ? text(markup(card.subtitle), { size: 17, font: fonts.body, color: colors.soft, width: contentWidth }) : null,
    ]);
    if (title || subtitle) {
      y += 18;
    }
    if (title) {
      layers.push({ input: title.data, left: PAD, top: y });
      y += title.height + 4;
    }
    if (subtitle) {
      layers.push({ input: subtitle.data, left: PAD, top: y });
      y += subtitle.height;
    }
  }

  const sections = (card.sections ?? []).filter((section) => section.rows?.length || section.heading);
  if (sections.length) {
    y += 18;
    const columns = sections.length >= 2 ? 2 : 1;
    const columnWidth = columns === 2 ? Math.floor((contentWidth - GAP) / 2) : contentWidth;
    const blocks = await Promise.all(sections.map((section) => sectionBlock(section, columnWidth, columns === 2, context, theme)));
    const heights = Array.from({ length: columns }, () => 0);
    for (const block of blocks) {
      const column = heights.indexOf(Math.min(...heights));
      place(layers, block, PAD + column * (columnWidth + GAP), y + heights[column]);
      heights[column] += block.height + GAP;
    }
    y += Math.max(...heights) - GAP;
  }

  if (card.chips?.length && !chipsShown) {
    y += 18;
    const chips = await Promise.all(card.chips.filter(Boolean).map((chip) => text(escapeMarkup(chip), { size: 16, font: fonts.strong, color: colors.chip })));
    let x = 0;
    for (const chip of chips) {
      const buttonWidth = chip.width + 36;
      if (x > 0 && x + buttonWidth > contentWidth) {
        x = 0;
        y += 50;
      }
      layers.push({ input: svg(buttonWidth, 40, `<rect width="${buttonWidth}" height="40" rx="10" fill="#ffffff" fill-opacity="0.2"/>`), left: PAD + x, top: y });
      layers.push({ input: chip.data, left: PAD + x + 18, top: y + Math.round((40 - chip.height) / 2) });
      x += buttonWidth + 10;
    }
    y += 40;
  }

  if (card.footer) {
    y += 16;
    const [footer, face] = await Promise.all([
      text(markup(card.footer), { size: 15, font: fonts.body, color: colors.muted, width: contentWidth - 30 }),
      card.footerUser ? picture(context.avatarOf(card.footerUser), FACE, true) : null,
    ]);
    if (face) {
      layers.push({ input: face, left: PAD, top: y + Math.round((footer.height - FACE) / 2) });
    }
    layers.push({ input: footer.data, left: PAD + (face ? FACE + 8 : 0), top: y });
    y += Math.max(footer.height, face ? FACE : 0);
  }

  const height = Math.round(y + PAD);
  if (theme.effects?.snow) {
    layers.splice(effectIndex, 0, { input: snowEffect(WIDTH, height), left: 0, top: 0 });
  }
  return sharp(backdrop(WIDTH, height, palette, false))
    .composite([...layers, { input: rim(WIDTH, height, palette, false) }])
    .webp({ quality: 92, smartSubsample: true, alphaQuality: 100 })
    .toBuffer();
}

async function profileToast(card, context, theme, palette, profile) {
  const { colors, fonts } = theme;
  const status = statusOf(card);
  const avatarBox = TOAST_AVATAR + TOAST_RING * 2;
  const maxText = WIDTH - PAD * 2 - avatarBox - 70;
  const [glyph, body, avatar] = await Promise.all([
    text(escapeMarkup(card.icon ?? "✦"), { size: 22, font: fonts.body, color: status === STATUS.ok ? palette.accent : status }),
    text(markupFrom(card.markdown, context, theme), { size: 20, font: fonts.body, color: colors.text, width: maxText }),
    avatarBadge(profile, TOAST_AVATAR, TOAST_RING, palette.top, status),
  ]);
  const glyphLeft = PAD - TOAST_RING + avatarBox + 14;
  const textLeft = glyphLeft + glyph.width + 12;
  const width = Math.max(TOAST_MIN, Math.min(WIDTH, textLeft + body.width + PAD));
  const height = Math.max(76, body.height + 36);
  const banner = await bannerImage(profile, width, height, palette, true);
  const layers = [
    ...(banner ? [{ input: banner, left: 0, top: 0 }] : []),
    { input: avatar, left: PAD - TOAST_RING - 6, top: Math.round((height - avatarBox) / 2) },
    { input: glyph.data, left: glyphLeft - 6, top: Math.round((height - glyph.height) / 2) },
    { input: body.data, left: textLeft - 6, top: Math.round((height - body.height) / 2) },
    { input: rim(width, height, palette, true) },
  ];
  return sharp(backdrop(width, height, palette, true)).composite(layers).webp({ quality: 92, smartSubsample: true, alphaQuality: 100 }).toBuffer();
}

export function renderProfileCard(card, context, theme) {
  const profile = context.profile?.() ?? PROFILE_FALLBACK;
  const palette = paletteOf(profile);
  const live = liveTheme(theme, palette);
  return card.kind === "toast" ? profileToast(card, context, live, palette, profile) : profileLayout(card, context, live, palette, profile);
}
