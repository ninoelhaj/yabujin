import sharp from "sharp";
import { HeadlessPage } from "../laque/browser.js";
import { modelOf } from "../laque/engine.js";
import { segmentsFrom } from "../draw.js";
import { GLYPHS, glyphForCommand } from "../rouge-icons.js";
import { fetchImage, localImage } from "../rouge-card.js";

const WIDTH = 1280;
const HEIGHT = 900;
const MAX_HEIGHT = 5500;
const THUMB_SIDE = 600;
const PAGE_URL = new URL("./page.html", import.meta.url).href;

const page = new HeadlessPage({ width: WIDTH, height: HEIGHT, scale: 1 });
let queue = Promise.resolve();
process.once("exit", () => page.close());

function flatten(parts) {
  return parts.map((part) => part.text ?? part.code ?? (part.mention ? `@${part.mention}` : part.link ?? flatten(part.bold ?? part.italic ?? []))).join("");
}

async function thumb(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  try {
    const image = await sharp(buffer, { limitInputPixels: 100_000_000 }).rotate().resize(THUMB_SIDE, THUMB_SIDE, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${image.toString("base64")}`;
  } catch {
    return null;
  }
}

async function personModel(card, context) {
  const graph = card.person.graph;
  const labels = graph ? { ...graph, nodes: graph.nodes.map(({ icon, ...node }) => node) } : null;
  const person = await modelOf({ ...card, person: { ...card.person, graph: labels } }, context);
  return { ...person, tiles: card.person.tiles ?? [], servers: card.person.servers ?? [], id: card.person.id, bio: card.person.bio, handle: card.person.handle };
}

async function sectionsModel(card, plain) {
  return Promise.all((card.sections ?? []).map(async (section) => ({
    heading: plain(section.heading),
    rows: await Promise.all((section.rows ?? []).map(async (row) => ({
      badge: plain(row.badge),
      text: plain(row.text ?? row.command),
      meta: plain(row.meta ?? row.description),
      command: row.command,
      aside: plain(row.aside),
      gallery: await Promise.all((row.images ?? []).slice(0, 3).map(async (file) => thumb(await localImage(file)))),
    }))),
  })));
}

async function build(card, context) {
  const plain = (value) => flatten(segmentsFrom(value, context));
  const primary = String(card.command ?? "").split(/\s+/)[0];
  const command = card.activity ? primary || card.invoked || "play" : card.invoked || primary || "yabujin";
  const model = {
    command,
    icon: glyphForCommand(command),
    prefix: context.prefix ?? "yabujin ",
    prompt: plain(card.command || command),
    title: plain(card.title),
    subtitle: plain(card.subtitle),
    kicker: plain(card.kicker),
    message: plain(card.markdown),
    tone: card.tone,
    kind: card.kind,
    footer: plain(card.footer),
    artist: plain(card.albumHint?.artist),
    progress: card.progress,
    activity: card.activity,
    fields: (card.fields ?? []).map(([key, value]) => [plain(key), plain(value)]),
    chips: (card.chips ?? []).map((chip) => plain(chip.text ?? chip.label ?? chip)),
    available: card.available,
  };
  if (card.kind === "person" && card.person) {
    model.person = await personModel(card, context);
    return model;
  }
  model.sections = await sectionsModel(card, plain);
  model.media = await thumb(card.media);
  if (!model.media && card.thumbnail) model.media = await thumb(await fetchImage(card.thumbnail).catch(() => null));
  return model;
}

async function capture(model) {
  if (!page.running) {
    await page.start();
    await page.navigate(PAGE_URL);
    await page.evaluate(`window.icons=${JSON.stringify(GLYPHS)};true`);
  }
  const { width, height } = await page.evaluate(`window.draw(${JSON.stringify(model)})`);
  const result = await page.call("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height, scale: Math.min(1, MAX_HEIGHT / height) },
  });
  return sharp(Buffer.from(result.data, "base64")).webp({ quality: 91, smartSubsample: true, effort: 3 }).toBuffer();
}

export function renderVerreCard(card, context) {
  const job = queue.then(async () => {
    const model = await build(card, context);
    try {
      return await capture(model);
    } catch {
      page.close();
      return capture(model);
    }
  });
  queue = job.catch(() => {});
  return job;
}

export function closeVerre() {
  page.close();
}
