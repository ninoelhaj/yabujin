import sharp from "sharp";
import { escapeMarkup } from "./fonts.js";
import { logo, markupFrom, picture, pill, text } from "./draw.js";
import { renderProfileCard } from "./profile-card.js";
import { renderRetroCard } from "./retro-card.js";
import { themeOf } from "./themes.js";
import { renderLaqueCard } from "./laque/engine.js";
import { renderVerreCard } from "./verre-noir/engine.js";
import { renderRougeCard } from "./rouge-card.js";

export const STILL_THEMES = new Set(["retro", "rouge", "laque", "verre-noir"]);
export const PROFILE_THEMES = new Set(["profil", "rouge"]);

const WIDTH = 880;
const PAD = 34;
const RADIUS = 16;
const THUMB = 168;
const AVATAR = 64;
const LOGO = 36;
const TOAST_MIN = 380;
const TERMINAL = Object.freeze({ bar: 40, top: 58, gutter: 44, side: 22, thumb: 132, avatar: 60, size: 17 });


function sparkle(x, y, radius, color, opacity) {
  const inner = radius * 0.22;
  return `<path d="M${x} ${y - radius}L${x + inner} ${y - inner}L${x + radius} ${y}L${x + inner} ${y + inner}L${x} ${y + radius}L${x - inner} ${y + inner}L${x - radius} ${y}L${x - inner} ${y - inner}Z" fill="${color}" fill-opacity="${opacity}"/>`;
}

async function logoLayers(size, left, top, glow, { backdrop = null, ring = false } = {}) {
  const halo = Math.round(size * (ring ? 2.3 : 1.9));
  const center = halo / 2;
  const disc = backdrop ? `<circle cx="${center}" cy="${center}" r="${size * 0.66}" fill="${backdrop}"/>` : "";
  const frost = ring
    ? `<circle cx="${center}" cy="${center}" r="${size * 0.74}" fill="none" stroke="url(#ring)" stroke-width="1.6"/>${sparkle(center + size * 0.52, center - size * 0.52, size * 0.2, "#ffffff", 0.9)}${sparkle(center - size * 0.6, center + size * 0.42, size * 0.12, "#dff6ff", 0.7)}`
    : "";
  return [
    { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${halo}" height="${halo}"><defs><radialGradient id="h"><stop offset="0" stop-color="${glow}" stop-opacity="0.38"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient><linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.85"/><stop offset="0.5" stop-color="${glow}" stop-opacity="0.25"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.7"/></linearGradient></defs><circle cx="${center}" cy="${center}" r="${center}" fill="url(#h)"/>${disc}${frost}</svg>`), left: Math.round(left - (halo - size) / 2), top: Math.round(top - (halo - size) / 2) },
    { input: await logo(Math.round(size * (backdrop ? 0.82 : 1))), left: left + (backdrop ? Math.round(size * 0.09) : 0), top: top + (backdrop ? Math.round(size * 0.09) : 0) },
  ];
}

function crystal(width, height, theme) {
  const cut = Math.round(height * 0.32);
  const [from, to] = theme.effects?.crystal ?? [theme.colors.badge, theme.colors.badge];
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><path d="M${cut} 0.5H${width - cut}L${width - 0.5} ${height / 2}L${width - cut} ${height - 0.5}H${cut}L0.5 ${height / 2}Z" fill="url(#c)"/><path d="M${cut} 0.5H${width - cut}L${width - 0.5} ${height / 2}" fill="none" stroke="#ffffff" stroke-opacity="0.7"/></svg>`);
}

function divider(width, theme) {
  const middle = width / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="14"><defs><linearGradient id="d" x1="0" x2="1"><stop offset="0" stop-color="${theme.colors.accent}" stop-opacity="0"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="${theme.colors.accent}" stop-opacity="0"/></linearGradient></defs><rect y="6.5" width="${width}" height="1" fill="url(#d)"/>${sparkle(middle, 7, 7, "#ffffff", 0.95)}${sparkle(middle - 22, 7, 3, theme.colors.accent, 0.8)}${sparkle(middle + 22, 7, 3, theme.colors.accent, 0.8)}</svg>`);
}

function progressBar(width, ratio, theme) {
  const { colors } = theme;
  const filled = Math.max(8, Math.round(width * ratio));
  if (!theme.effects?.glowProgress) {
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="8"><rect width="${width}" height="8" rx="4" fill="${colors.track}" fill-opacity="${colors.trackOpacity}"/><rect width="${filled}" height="8" rx="4" fill="${colors.fill}"/></svg>`);
  }
  const height = 24;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width + 12}" height="${height}"><defs><linearGradient id="f" x1="0" x2="1"><stop offset="0" stop-color="${colors.fill}" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff"/></linearGradient><radialGradient id="g"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.35" stop-color="${colors.fill}" stop-opacity="0.45"/><stop offset="1" stop-color="${colors.fill}" stop-opacity="0"/></radialGradient></defs><rect y="8" width="${width}" height="8" rx="4" fill="${colors.track}" fill-opacity="${colors.trackOpacity}"/><rect y="8" width="${filled}" height="8" rx="4" fill="url(#f)"/><circle cx="${filled}" cy="12" r="12" fill="url(#g)"/>${sparkle(filled, 12, 6, "#ffffff", 1)}</svg>`);
}

async function finish(theme, width, height, tone, layers, compact = false) {
  const { colors } = theme;
  const rim = theme.effects?.rim
    ? `<defs><linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="0.25" stop-color="${colors.accent}" stop-opacity="0.18"/><stop offset="0.7" stop-color="${colors.accent}" stop-opacity="0.06"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.4"/></linearGradient></defs><rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="${RADIUS}" fill="none" stroke="url(#rim)" stroke-width="1.5"/>`
    : `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${RADIUS}" fill="none" stroke="${colors.border}" stroke-opacity="${colors.borderOpacity}"/>`;
  const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><clipPath id="clip"><rect width="${width}" height="${height}" rx="${RADIUS}"/></clipPath></defs>
<g clip-path="url(#clip)">${theme.background(width, height, tone, compact)}</g>
${rim}
</svg>`;
  return sharp(Buffer.from(frame)).composite(layers).webp({ quality: 92, smartSubsample: true, alphaQuality: 100 }).toBuffer();
}

function toneOf(card, theme) {
  const { colors } = theme;
  return card.tone === "error" ? colors.error : card.tone === "warn" ? colors.warn : colors.accent;
}

async function toastCard(card, context, theme) {
  const { colors, fonts } = theme;
  const tone = toneOf(card, theme);
  const terminal = theme.layout === "terminal";
  const icon = terminal ? `<span foreground="${colors.prompt ?? tone}">❯</span> ${escapeMarkup(card.icon ?? "✦")}` : escapeMarkup(card.icon ?? "✦");
  const logoSize = 30;
  const maxText = WIDTH - PAD * 2 - logoSize - 70;
  const [glyph, body] = await Promise.all([
    text(icon, { size: terminal ? 20 : 24, font: fonts.body, color: tone }),
    text(markupFrom(card.markdown, context, theme), { size: terminal ? 18 : 21, font: fonts.body, color: colors.text, width: maxText }),
  ]);
  const textLeft = PAD + logoSize + 18 + glyph.width + 14;
  const width = Math.max(TOAST_MIN, Math.min(WIDTH, textLeft + body.width + PAD));
  const height = Math.max(72, body.height + 36);
  return finish(theme, width, height, tone, [
    ...(await logoLayers(logoSize, PAD - 4, Math.round((height - logoSize) / 2), tone, { backdrop: theme.logoBackdrop, ring: theme.effects?.logoRing })),
    { input: glyph.data, left: PAD + logoSize + 14, top: Math.round((height - glyph.height) / 2) },
    { input: body.data, left: textLeft, top: Math.round((height - body.height) / 2) },
  ], true);
}

async function cardLayout(card, context, theme) {
  const { colors, fonts } = theme;
  const tone = toneOf(card, theme);
  const markup = (value) => markupFrom(value, context, theme);
  const [thumbnail, avatar] = await Promise.all([
    picture(card.thumbnail, THUMB, false),
    picture(card.avatarUser ? context.avatarOf(card.avatarUser) : null, AVATAR, true),
  ]);
  const left = PAD + 8;
  const fullWidth = WIDTH - left - PAD;
  const headerWidth = fullWidth - (thumbnail ? THUMB + 24 : 0) - (avatar ? AVATAR + 18 : 0);
  const headerLeft = left + (avatar ? AVATAR + 18 : 0);
  const [kicker, title, subtitle] = await Promise.all([
    card.kicker ? text(escapeMarkup(card.kicker.toUpperCase()), { size: 14, font: fonts.kicker, color: colors.kicker, spacing: 2.4 }) : null,
    card.title ? text(markup(card.title), { size: 31, font: fonts.title, color: colors.title, width: headerWidth, gradient: theme.effects?.titleGradient }) : null,
    card.subtitle ? text(markup(card.subtitle), { size: 17, font: fonts.body, color: colors.muted, width: headerWidth }) : null,
  ]);
  const layers = [];
  let y = PAD;
  if (avatar) {
    const ring = theme.effects?.rim
      ? `<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.5" stop-color="${colors.accent}" stop-opacity="0.5"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.9"/></linearGradient></defs><circle cx="${AVATAR / 2 + 4}" cy="${AVATAR / 2 + 4}" r="${AVATAR / 2 + 3}" fill="none" stroke="url(#a)" stroke-width="2.2"/>${sparkle(AVATAR + 1, 9, 5, "#ffffff", 0.95)}`
      : `<circle cx="${AVATAR / 2 + 4}" cy="${AVATAR / 2 + 4}" r="${AVATAR / 2 + 3}" fill="none" stroke="${colors.accent}" stroke-width="2" stroke-opacity="0.8"/>`;
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${AVATAR + 8}" height="${AVATAR + 8}">${ring}</svg>`), left: left - 4, top: y - 4 });
    layers.push({ input: avatar, left, top: y });
  }
  for (const part of [kicker, title, subtitle]) {
    if (part) {
      layers.push({ input: part.data, left: headerLeft, top: y });
      y += part.height + (part === kicker ? 8 : 6);
    }
  }
  if (avatar) {
    y = Math.max(y, PAD + AVATAR);
  }
  if (thumbnail) {
    layers.push({ input: thumbnail, left: WIDTH - PAD - THUMB, top: PAD });
  }
  const widthAt = (top) => (thumbnail && top < PAD + THUMB ? fullWidth - THUMB - 24 : fullWidth);
  const hasBody = Boolean(card.progress || card.sections?.some((section) => section.rows?.length) || card.chips?.length);
  if (theme.effects?.divider && hasBody) {
    y += 16;
    layers.push({ input: divider(widthAt(y), theme), left, top: y });
    y += 6;
  }

  if (card.progress) {
    y += 22;
    const ratio = Math.max(0, Math.min(1, card.progress.ratio ?? 0));
    const barWidth = widthAt(y);
    layers.push({ input: progressBar(barWidth, ratio, theme), left, top: theme.effects?.glowProgress ? y - 8 : y });
    const [start, end] = await Promise.all([
      text(escapeMarkup(card.progress.left ?? ""), { size: 15, font: fonts.body, color: colors.muted }),
      text(escapeMarkup(card.progress.right ?? ""), { size: 15, font: fonts.body, color: colors.muted }),
    ]);
    y += 16;
    layers.push({ input: start.data, left, top: y }, { input: end.data, left: left + barWidth - end.width, top: y });
    y += Math.max(start.height, end.height);
  }

  for (const section of card.sections ?? []) {
    if (!section.rows?.length && !section.heading) {
      continue;
    }
    y += 22;
    const width = widthAt(y);
    if (section.heading) {
      const icon = theme.effects?.headingIcon ? `${theme.effects.headingIcon}  ` : "";
      const heading = await text(escapeMarkup(`${icon}${section.heading.toUpperCase()}`), { size: 14, font: fonts.kicker, color: tone === colors.accent ? colors.heading : tone, spacing: 2 });
      layers.push({ input: heading.data, left, top: y });
      y += heading.height + 10;
    }
    const badges = await Promise.all((section.rows ?? []).map((row) => (row.badge ? text(escapeMarkup(row.badge), { size: 16, font: fonts.strong, color: colors.badgeText }) : null)));
    const badgeColumn = Math.max(0, ...badges.filter(Boolean).map((badge) => badge.width));
    const rows = await Promise.all((section.rows ?? []).map(async (row, index) => {
      if (row.command !== undefined) {
        const commandWidth = Math.round(width * 0.48);
        const [command, description] = await Promise.all([
          text(escapeMarkup(row.command), { size: 18, font: fonts.strong, color: colors.command, width: commandWidth - 12 }),
          text(markup(row.description), { size: 18, font: fonts.body, color: colors.muted, width: width - commandWidth }),
        ]);
        return { height: Math.max(command.height, description.height), parts: [[command, 0], [description, commandWidth]] };
      }
      const offset = badgeColumn > 0 ? badgeColumn + 30 : 0;
      const [body, meta] = await Promise.all([
        text(markup(row.text), { size: 19, font: fonts.body, color: colors.text, width: width - offset }),
        row.meta ? text(markup(row.meta), { size: 15, font: fonts.body, color: colors.muted, width: width - offset }) : null,
      ]);
      return { height: Math.max(badges[index] ? badges[index].height + 8 : 0, body.height + (meta ? meta.height + 4 : 0)), badge: badges[index], body, meta, offset };
    }));
    for (const row of rows) {
      if (row.parts) {
        for (const [part, dx] of row.parts) {
          layers.push({ input: part.data, left: left + dx, top: y });
        }
      } else {
        if (row.badge) {
          const pillHeight = row.badge.height + 6;
          const shape = theme.effects?.crystal ? crystal(badgeColumn + 22, pillHeight, theme) : pill(badgeColumn + 18, pillHeight, colors.badge);
          layers.push({ input: shape, left: theme.effects?.crystal ? left - 2 : left, top: y + 1 });
          layers.push({ input: row.badge.data, left: left + 9 + Math.round((badgeColumn - row.badge.width) / 2), top: y + 4 });
        }
        layers.push({ input: row.body.data, left: left + row.offset, top: y });
        if (row.meta) {
          layers.push({ input: row.meta.data, left: left + row.offset, top: y + row.body.height + 4 });
        }
      }
      y += row.height + 12;
    }
    y -= 12;
  }

  const reserved = LOGO + 22;
  if (card.chips?.length) {
    y += 22;
    const chips = await Promise.all(card.chips.filter(Boolean).map((chip) => text(escapeMarkup(chip), { size: 15, font: fonts.body, color: colors.chip })));
    let x = 0;
    for (const chip of chips) {
      const pillWidth = chip.width + 24;
      if (x > 0 && x + pillWidth > fullWidth - reserved) {
        x = 0;
        y += 38;
      }
      layers.push({ input: pill(pillWidth, 30, colors.chip, 0.08, colors.chip), left: left + x, top: y });
      layers.push({ input: chip.data, left: left + x + 12, top: y + Math.round((30 - chip.height) / 2) });
      x += pillWidth + 10;
    }
    y += 30;
  }
  if (card.footer) {
    y += 20;
    const footer = await text(markup(card.footer), { size: 15, font: fonts.body, color: colors.muted, width: fullWidth - reserved });
    layers.push({ input: footer.data, left, top: y });
    y += footer.height;
  }
  const height = Math.max(y + PAD + (card.footer || card.chips?.length ? 0 : LOGO / 2), thumbnail ? PAD * 2 + THUMB + LOGO + 6 : 0, PAD * 2 + LOGO);
  layers.push(...(await logoLayers(LOGO, WIDTH - PAD - LOGO + 6, height - PAD - LOGO + 10, colors.accent, { backdrop: theme.logoBackdrop, ring: theme.effects?.logoRing })));
  return finish(theme, WIDTH, height, tone, layers);
}

function terminalLines(card, context, theme) {
  const { colors } = theme;
  const markup = (value) => markupFrom(value, context, theme);
  const span = (color, value) => `<span foreground="${color}">${value}</span>`;
  const lines = [{ markup: `${span(colors.prompt, "❯")} ${span(colors.command, "yabujin")} ${markup(card.command ?? (card.kicker ?? "").toLowerCase())}` }];
  if (card.title) {
    lines.push({ markup: `${span(colors.kicker, "▍")}<b>${markup(card.title)}</b>`, size: 22, color: colors.title });
  }
  if (card.subtitle) {
    lines.push({ markup: span(colors.muted, `// ${markup(card.subtitle)}`) });
  }
  if (card.progress) {
    const cells = 28;
    const filled = Math.round(Math.max(0, Math.min(1, card.progress.ratio ?? 0)) * cells);
    lines.push({ markup: `${span(colors.fill, "█".repeat(filled))}${span(colors.track, "░".repeat(cells - filled))}  ${span(colors.text, escapeMarkup(`${card.progress.left} / ${card.progress.right}`))}` });
  }
  for (const section of card.sections ?? []) {
    if (!section.rows?.length) {
      continue;
    }
    lines.push({ markup: "" });
    if (section.heading) {
      lines.push({ markup: span(colors.heading, escapeMarkup(`── ${section.heading.toUpperCase()} ${"─".repeat(Math.max(4, 40 - section.heading.length))}`)) });
    }
    const widest = Math.max(0, ...section.rows.filter((row) => row.command !== undefined).map((row) => row.command.length));
    for (const row of section.rows) {
      if (row.command !== undefined) {
        lines.push({ markup: `${span(colors.command, escapeMarkup(row.command.padEnd(widest + 2)))}${span(colors.muted, `# ${markup(row.description)}`)}` });
      } else {
        lines.push({ markup: `${row.badge ? `${span(colors.badge, escapeMarkup(row.badge))}  ` : ""}${markup(row.text)}` });
        if (row.meta) {
          lines.push({ markup: span(colors.muted, `${row.badge ? "    " : ""}↳ ${markup(row.meta)}`) });
        }
      }
    }
  }
  if (card.chips?.length) {
    lines.push({ markup: "" }, { markup: card.chips.filter(Boolean).map((chip) => span(colors.chip, escapeMarkup(`[${chip}]`))).join(" ") });
  }
  if (card.footer) {
    lines.push({ markup: span(colors.muted, `// ${markup(card.footer)}`) });
  }
  lines.push({ markup: `${span(colors.prompt, "❯")} ${span(colors.accent, "▍")}` });
  return lines;
}

async function terminalLayout(card, context, theme) {
  const { colors, fonts } = theme;
  const tone = toneOf(card, theme);
  const [thumbnail, avatar] = await Promise.all([
    picture(card.thumbnail, TERMINAL.thumb, false, 10),
    picture(card.avatarUser ? context.avatarOf(card.avatarUser) : null, TERMINAL.avatar, true),
  ]);
  const side = thumbnail ? TERMINAL.thumb : avatar ? TERMINAL.avatar : 0;
  const contentLeft = TERMINAL.side + TERMINAL.gutter;
  const fullWidth = WIDTH - contentLeft - TERMINAL.side;
  const lines = terminalLines(card, context, theme);
  const rendered = await Promise.all(lines.map((line, index) => {
    const top = TERMINAL.top + index * 26;
    const width = side && top < TERMINAL.top + side + 10 ? fullWidth - side - 20 : fullWidth;
    return line.markup ? text(line.markup, { size: line.size ?? TERMINAL.size, font: line.size ? fonts.strong : fonts.body, color: line.color ?? colors.text, width }) : null;
  }));
  const layers = [];
  const [titleText, numbers] = await Promise.all([
    text(escapeMarkup(`yabujin — ${(card.kicker ?? "").replace(/^\S+\s/, "").toLowerCase() || "frost"}`), { size: 14, font: fonts.body, color: colors.muted }),
    Promise.all(lines.map((_, index) => text(String(index + 1), { size: 14, font: fonts.body, color: colors.gutter, width: TERMINAL.gutter - 14, align: "right" }))),
  ]);
  layers.push(...(await logoLayers(22, 84, 9, colors.accent)), { input: titleText.data, left: 114, top: Math.round((TERMINAL.bar - titleText.height) / 2) });
  let y = TERMINAL.top;
  rendered.forEach((line, index) => {
    layers.push({ input: numbers[index].data, left: TERMINAL.side + (TERMINAL.gutter - 14 - numbers[index].width), top: y + 3 });
    if (line) {
      layers.push({ input: line.data, left: contentLeft, top: y });
      y += Math.max(line.height, 20) + 6;
    } else {
      y += 24;
    }
  });
  if (thumbnail || avatar) {
    layers.push({ input: thumbnail ?? avatar, left: WIDTH - TERMINAL.side - side, top: TERMINAL.top });
  }
  const height = Math.max(y + 18, TERMINAL.top + side + 22);
  return finish(theme, WIDTH, height, tone, layers);
}

export async function renderCard(card, context) {
  if (context.theme === "verre-noir") return renderVerreCard(card, context);
  if (context.theme === "laque") {
    try {
      return await renderLaqueCard(card, context, { animated: context.animate !== false });
    } catch (error) {
      context.onRenderError?.(error);
      return renderRougeCard(card, context);
    }
  }
  if (context.theme === "rouge" || (card.kind === "person" && card.person)) {
    return renderRougeCard(card, context);
  }
  if (context.theme === "retro") {
    return renderRetroCard(card, context);
  }
  const theme = themeOf(context.theme);
  if (theme.layout === "profile") {
    return renderProfileCard(card, context, theme);
  }
  if (card.kind === "toast") {
    return toastCard(card, context, theme);
  }
  return theme.layout === "terminal" ? terminalLayout(card, context, theme) : cardLayout(card, context, theme);
}
