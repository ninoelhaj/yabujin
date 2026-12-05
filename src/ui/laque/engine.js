import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { segmentsFrom } from "../draw.js";
import { artistOf, coverOf, fetchImage, localImage, toastLabelOf } from "../rouge-card.js";
import { GLYPHS, glyphForCommand, glyphForWord } from "../rouge-icons.js";
import { browserPath, HeadlessPage } from "./browser.js";

const PAGE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "page.html")).href;
const WIDTH = 1200;
const HEIGHT = 764;
const SCALE = 1.25;
const FRAMES = 36;
const LOOP_MS = 4_000;
const STILL_FRAME = 11;
const MAX_BYTES = 8 * 1024 * 1024;
const QUALITIES = Object.freeze([80, 66]);
const COVER_SIZE = 900;
const AVATAR_SIZE = 256;
const THUMB_SIZE = 128;

const page = new HeadlessPage({ width: WIDTH, height: HEIGHT, scale: SCALE });
let loaded = false;
let overlayFrames = null;
let chain = Promise.resolve();

process.once("exit", () => page.close());

function exclusive(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

function plain(value) {
  return String(value ?? "").replace(/\*\*|__|`|\*/g, "").replace(/\\([\\*_~`|<>#[\]()])/g, "$1").trim();
}

function flat(segments) {
  return segments.map((segment) => {
    if (segment.text !== undefined) {
      return segment.text;
    }
    if (segment.mention !== undefined) {
      return `@${segment.mention}`;
    }
    if (segment.code !== undefined) {
      return segment.code;
    }
    if (segment.link !== undefined) {
      return segment.link;
    }
    return flat(segment.bold ?? segment.italic ?? []);
  }).join("");
}

function label(kicker) {
  return String(kicker ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

function cut(value, max) {
  const chars = [...String(value ?? "")];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
}

function fieldOf(card, name) {
  return (card.fields ?? []).find(([key]) => key === name)?.[1] ?? null;
}

function percentOf(value) {
  const match = /^\s*(\d{1,3})\s*%\s*$/.exec(String(value ?? ""));
  return match ? Math.min(1, Number(match[1]) / 100) : null;
}

async function dataUrl(buffer, size, { square = false } = {}) {
  if (!buffer) {
    return null;
  }
  try {
    const pipeline = sharp(buffer, { limitInputPixels: 100_000_000 }).rotate().resize(size, size, { fit: square ? "cover" : "inside", withoutEnlargement: !square });
    const { hasAlpha } = await sharp(buffer).metadata();
    const encoded = hasAlpha ? await pipeline.png().toBuffer() : await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    return `data:image/${hasAlpha ? "png" : "jpeg"};base64,${encoded.toString("base64")}`;
  } catch {
    return null;
  }
}

async function remote(url, size, options) {
  return url ? dataUrl(await fetchImage(url), size, options) : null;
}

function commandParts(prefix, command) {
  const bare = prefix && command.startsWith(prefix) ? command.slice(prefix.length) : command;
  const [name, ...rest] = bare.split(" ");
  return { name, args: rest.join(" "), icon: glyphForCommand(bare) };
}

async function listenModel(card, context) {
  const cover = await coverOf(card).catch(() => ({ image: null }));
  const live = String(card.activity ?? "").toLowerCase().includes("go live");
  const mode = String(card.subtitle ?? "").split(" · ")[0].trim();
  const duration = fieldOf(card, "Durée");
  const by = fieldOf(card, "Par");
  const source = fieldOf(card, "Source");
  const artist = artistOf(card.albumHint);
  const avatar = card.footerUser ? await remote(context.avatarOf?.(card.footerUser), AVATAR_SIZE, { square: true }) : null;
  return {
    layout: "listen",
    kicker: [label(card.kicker) || "En écoute", mode, live ? "go live" : "vocal"].filter(Boolean).join(" · "),
    title: cut(plain(card.title), 110),
    titleSize: [...plain(card.title)].length <= 22 ? 60 : 52,
    lead: artist ? [{ text: artist }] : card.subtitle ? segmentsFrom(card.subtitle, context) : null,
    art: await dataUrl(cover.image, COVER_SIZE),
    progress: card.progress ?? (duration ? { left: "0:00", right: duration, ratio: 0 } : null),
    pending: fieldOf(card, "File"),
    stats: [
      source ? { label: "Source", value: plain(source.split(" · ")[1] ?? source), note: plain(source.split(" · ")[0]), iconName: "disc" } : null,
      fieldOf(card, "Volume") ? { label: "Volume", value: plain(fieldOf(card, "Volume")), note: "dans le vocal", iconName: "volume" } : null,
      { label: "File", value: plain(fieldOf(card, "File") ?? "vide"), note: duration ? `durée ${duration}` : "", iconName: "playlist" },
      by ? { label: "Demandé par", value: plain(by), note: live ? "Go Live" : "en vocal", iconName: "user", face: avatar, faceLetter: plain(by).slice(0, 1).toUpperCase() } : { label: "Mode", value: live ? "Go Live" : "Vocal", note: mode, iconName: live ? "video" : "headphones" },
    ].filter(Boolean).slice(0, 4),
  };
}

async function queueModel(card, context) {
  const section = (card.sections ?? []).find((item) => item.rows?.length) ?? { rows: [] };
  const cover = await coverOf(card).catch(() => ({ image: null }));
  const rows = await Promise.all(section.rows.map(async (row) => {
    const by = plain(row.by ?? "").replace(/^demandé par\s*/i, "");
    return {
      rank: row.badge ? `#${Number(row.badge) || row.badge}` : "",
      title: segmentsFrom(row.text ?? "", context),
      thumb: await remote(row.thumbnail, THUMB_SIZE, { square: true }),
      by: by || null,
      avatar: row.user ? await remote(context.avatarOf?.(row.user), THUMB_SIZE, { square: true }) : null,
      time: row.aside ? plain(row.aside) : null,
    };
  }));
  const live = String(card.activity ?? "").toLowerCase().includes("go live");
  return {
    layout: "queue",
    kicker: [label(card.kicker) || "File", live ? "go live" : "en écoute", fieldOf(card, "Volume") ? `volume ${plain(fieldOf(card, "Volume"))}` : null].filter(Boolean).join(" · "),
    title: cut(plain(card.title), 90),
    titleSize: 48,
    lead: artistOf(card.albumHint) ? [{ text: artistOf(card.albumHint) }] : fieldOf(card, "Par") ? [{ text: `demandé par ${plain(fieldOf(card, "Par"))}` }] : null,
    art: await dataUrl(cover.image, COVER_SIZE),
    progress: card.progress ?? null,
    pending: card.footer ? plain(card.footer) : null,
    heading: section.heading ? plain(section.heading) : "À suivre",
    rows,
  };
}

function helpModel(card, context) {
  const prefix = context.prefix ?? "";
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);
  return {
    layout: "help",
    kicker: `Préfixe ${prefix.trim() || "aucun"} · ${total} commandes`,
    title: label(card.kicker) || "Commandes",
    lead: card.sources ? [{ text: String(card.sources) }] : null,
    sections: sections.map((section) => ({
      heading: plain(section.heading ?? "Commandes"),
      icon: glyphForWord(section.heading, "terminal"),
      rows: section.rows.map((row) => ({ ...commandParts(prefix, String(row.command ?? "")), sub: row.description ? plain(row.description) : "" })),
    })),
  };
}

async function personModel(card, context) {
  const person = card.person;
  const SHORT = { Compte: "compte", "Suivi depuis": "suivi", "Noms portés": "noms", "Serveurs en commun": "serveurs", "Même pseudo": "même pseudo", Commandes: "commandes", "Sons demandés": "sons", "Sur ce serveur": "ici" };
  const facts = (person.tiles ?? [])
    .filter((tile) => Object.hasOwn(SHORT, tile.label))
    .slice(0, 6)
    .map((tile) => ({ value: plain(tile.value), label: SHORT[tile.label] }));
  const chips = (person.chips ?? []).map((chip) => plain(chip.label)).filter((text) => !/^(owner|whitelist|blacklist)/i.test(text));
  const avatar = await remote(person.avatar, 512, { square: true });
  const graph = person.graph
    ? {
      counts: person.graph.counts,
      links: person.graph.links,
      nodes: await Promise.all(person.graph.nodes.map(async (node) => ({
        id: node.id,
        kind: node.kind,
        label: cut(plain(node.label), 22),
        sub: node.sub ? cut(plain(node.sub), 26) : null,
        icon: node.kind === "self" ? avatar : node.icon ? await remote(node.icon, 96, { square: true }) : null,
      }))),
    }
    : null;
  const search = person.search
    ? {
      query: cut(plain(person.search.query), 30),
      total: person.search.total,
      rows: await Promise.all(person.search.rows.map(async (row) => ({
        chosen: row.chosen,
        rank: row.rank,
        name: cut(plain(row.name), 40),
        match: cut(plain(row.match), 60),
        seen: plain(row.seen),
        avatar: await remote(context.avatarOf?.(row.userId), THUMB_SIZE, { square: true }),
      }))),
    }
    : null;
  return {
    layout: "person",
    kicker: ["Fiche", ...chips.slice(0, 2)].join(" · "),
    name: cut(plain(person.name), 26),
    tag: person.tag ? cut(plain(person.tag), 12) : null,
    handle: [person.handle ? plain(person.handle) : null, person.bio ? cut(plain(person.bio).replace(/\s+/g, " "), 90) : null].filter(Boolean).join(" · ") || null,
    avatar,
    badges: (await Promise.all((person.badges ?? []).slice(0, 6).map((badge) => remote(badge.icon, 48, { square: true })))).filter(Boolean),
    facts,
    graph,
    search,
    accounts: (person.accounts ?? []).slice(0, 4).map((account) => ({ type: plain(account.type), name: cut(plain(account.name), 24) })),
    timeline: (person.timeline ?? []).map((entry) => ({ value: entry.current ? [{ bold: [{ text: plain(entry.value) }] }] : [{ text: plain(entry.value) }], label: plain(entry.label), detail: plain(entry.detail) })),
    hiddenNames: person.hiddenNames ?? 0,
    activity: (person.activity ?? []).slice(0, 5).map((item) => ({ command: plain(item.command), uses: Number(item.uses) || 0 })),
  };
}

function entryHeading(card, rows) {
  if (rows.length > 0 && rows.every((row) => row.user)) {
    return "Membres";
  }
  const kicker = label(card.kicker);
  return { Prevnames: "Noms" }[kicker] ?? (kicker || "Entrées");
}

async function genericModel(card, context) {
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  const fields = card.fields ?? [];
  const source = sections.flatMap((section) => section.rows);
  const grouped = sections.length > 1;
  const rows = [];
  for (const section of sections) {
    if (grouped && section.heading) {
      rows.push({ group: plain(section.heading) });
    }
    for (const [index, row] of section.rows.entries()) {
      rows.push({
        rank: row.badge ? (/^\d+$/.test(row.badge) ? `#${Number(row.badge)}` : plain(row.badge).toLocaleUpperCase("fr-FR")) : `#${index + 1}`,
        text: segmentsFrom(row.text ?? "", context),
        sub: row.meta ? segmentsFrom(row.meta, context) : null,
        user: Boolean(row.user),
        avatar: row.user ? await remote(context.avatarOf?.(row.user), THUMB_SIZE, { square: true }) : null,
        aside: row.aside ? plain(row.aside) : null,
        gallery: (await Promise.all((row.images ?? []).slice(0, 3).map(async (file) => dataUrl(await localImage(file), THUMB_SIZE, { square: true })))).filter(Boolean),
      });
    }
  }
  const caption = card.subtitle ?? card.footer ?? null;
  const tiles = source.length ? [] : fields.slice(0, 6).map(([name, value]) => ({ label: plain(name), value: cut(plain(value), 18), ratio: percentOf(value), icon: glyphForWord(name, "info") }));
  return {
    layout: "generic",
    kicker: label(card.kicker) || "Yabujin",
    title: cut(flat(segmentsFrom(card.title ?? label(card.kicker), context)), 60) || "Yabujin",
    lead: caption ? segmentsFrom(caption, context) : null,
    facts: source.length ? fields.slice(0, 4).map(([name, value]) => ({ label: plain(name), value: cut(plain(value), 14) })) : [],
    crest: card.avatarUser ? await remote(context.avatarOf?.(card.avatarUser), AVATAR_SIZE, { square: true }) : null,
    decor: card.tone === "error" ? "grues.webp" : "prunier.webp",
    icon: glyphForWord(label(card.kicker), "info"),
    heading: sections.length === 1 && sections[0].heading ? plain(sections[0].heading) : entryHeading(card, source),
    tone: card.tone ?? null,
    rows,
    tiles,
    footnote: caption !== card.footer && card.footer ? segmentsFrom(card.footer, context) : null,
    empty: "Rien à afficher",
  };
}

async function toastModel(card, context) {
  const { word, glyph } = toastLabelOf(card.icon);
  const command = card.command ? `${context.prefix ?? ""}${String(card.command).replace(/<@!?(\d+)>/g, (_, id) => `@${context.nameOf?.(id) ?? "user"}`)}`.trim() : null;
  return {
    layout: "toast",
    word,
    icon: glyph,
    tone: card.tone ?? null,
    body: segmentsFrom(card.markdown ?? "", context),
    cover: await remote(card.thumbnail, 256, { square: true }),
    prompt: command ? cut(command, 40) : null,
  };
}

function isCommandSheet(card) {
  const sections = (card.sections ?? []).filter((section) => section.rows?.length);
  return sections.length > 0 && sections.every((section) => section.rows.every((row) => row.command !== undefined));
}

export function modelOf(card, context) {
  if (card.kind === "toast") {
    return toastModel(card, context);
  }
  if (card.kind === "person" && card.person) {
    return personModel(card, context);
  }
  if (isCommandSheet(card)) {
    return helpModel(card, context);
  }
  if (card.progress && (card.sections ?? []).some((section) => section.rows?.length)) {
    return queueModel(card, context);
  }
  if (card.thumbnail || card.activity) {
    return listenModel(card, context);
  }
  return genericModel(card, context);
}

async function ensurePage() {
  if (!page.running) {
    loaded = false;
    overlayFrames = null;
    await page.start();
  }
  if (!loaded) {
    await page.navigate(PAGE);
    await page.evaluate(`window.setIcons(${JSON.stringify(GLYPHS)})`);
    loaded = true;
  }
}

async function petalFrames() {
  if (overlayFrames) {
    return overlayFrames;
  }
  await page.evaluate("window.overlay(true)");
  const frames = [];
  try {
    for (let index = 0; index < FRAMES; index += 1) {
      await page.evaluate(`window.renderPetals(${index / FRAMES})`);
      frames.push(await page.screenshot({ width: WIDTH, height: HEIGHT }));
    }
  } finally {
    await page.evaluate("window.overlay(false)");
  }
  overlayFrames = frames;
  return frames;
}

function over(target, layer) {
  for (let offset = 0; offset < target.length; offset += 4) {
    const alpha = layer[offset + 3];
    if (alpha === 0 || target[offset + 3] === 0) {
      continue;
    }
    const keep = 255 - alpha;
    target[offset] = (layer[offset] * alpha + target[offset] * keep) / 255;
    target[offset + 1] = (layer[offset + 1] * alpha + target[offset + 1] * keep) / 255;
    target[offset + 2] = (layer[offset + 2] * alpha + target[offset + 2] * keep) / 255;
  }
}

async function overlayRaw(frame, width, height) {
  const meta = await sharp(frame).metadata();
  return sharp(frame).extract({ left: 0, top: 0, width: Math.min(width, meta.width), height: Math.min(height, meta.height) })
    .resize(width, height, { fit: "contain", position: "left top", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .ensureAlpha().raw().toBuffer();
}

async function regionFrames(region, count) {
  if (!region || region.width < 4 || region.height < 4) {
    return null;
  }
  const frames = [];
  for (let index = 0; index < count; index += 1) {
    await page.evaluate(`window.renderSky(${index / count})`);
    const shot = await page.screenshot({ ...region, format: "jpeg" });
    const { data, info } = await sharp(shot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    frames.push({ data, width: info.width, height: info.height });
  }
  await page.evaluate("window.renderSky(0)");
  return frames;
}

function paste(target, width, height, patch, left, top) {
  const rows = Math.min(patch.height, height - top);
  const columns = Math.min(patch.width, width - left);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const into = ((top + row) * width + left + column) * 4;
      if (target[into + 3] !== 255) {
        continue;
      }
      const from = (row * patch.width + column) * 4;
      target[into] = patch.data[from];
      target[into + 1] = patch.data[from + 1];
      target[into + 2] = patch.data[from + 2];
    }
  }
}

async function animate(base, width, height, moving = null) {
  const frames = await petalFrames();
  const size = width * height * 4;
  const stacked = Buffer.allocUnsafe(size * frames.length);
  for (const [index, frame] of frames.entries()) {
    const target = stacked.subarray(index * size, (index + 1) * size);
    base.copy(target);
    if (moving) {
      paste(target, width, height, moving.frames[index % moving.frames.length], moving.left, moving.top);
    }
    over(target, await overlayRaw(frame, width, height));
  }
  for (const quality of QUALITIES) {
    const encoded = await sharp(stacked, { raw: { width, height: height * frames.length, channels: 4, pageHeight: height } })
      .webp({ quality, alphaQuality: 90, effort: 2, smartSubsample: true, loop: 0, delay: frames.map(() => Math.round(LOOP_MS / frames.length)) })
      .toBuffer();
    if (encoded.length <= MAX_BYTES) {
      return encoded;
    }
  }
  return null;
}

async function still(base, width, height) {
  const frames = await petalFrames();
  const target = Buffer.from(base);
  over(target, await overlayRaw(frames[STILL_FRAME % frames.length], width, height));
  return sharp(target, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}

export function laqueAvailable() {
  return browserPath() !== null;
}

async function capture(model, animated) {
  await ensurePage();
  const box = await page.evaluate(`window.draw(${JSON.stringify(model)})`);
  const shot = await page.screenshot({ width: box.width, height: box.height });
  const region = animated && box.region ? box.region : null;
  const frames = region ? await regionFrames(region, FRAMES) : null;
  return { shot, moving: frames ? { frames, left: Math.round(region.x * SCALE), top: Math.round(region.y * SCALE) } : null };
}

export function renderLaqueCard(card, context, { animated = true } = {}) {
  return exclusive(async () => {
    const model = await modelOf(card, context);
    let captured;
    try {
      captured = await capture(model, animated);
    } catch {
      closeLaque();
      captured = await capture(model, animated);
    }
    const { data, info } = await sharp(captured.shot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (animated) {
      const moving = await animate(data, info.width, info.height, captured.moving);
      if (moving) {
        return moving;
      }
    }
    return still(data, info.width, info.height);
  });
}

export function warmLaque({ animated = true } = {}) {
  return exclusive(async () => {
    await ensurePage();
    if (animated) {
      await petalFrames();
    }
  });
}

export function reloadLaque() {
  loaded = false;
}

export function closeLaque() {
  page.close();
  loaded = false;
  overlayFrames = null;
}
