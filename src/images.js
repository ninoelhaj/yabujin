import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MIN_SIDE = 16;
const KEEP_OLD = 5;
const PREVIEW_SIDE = 480;
const RENAME_TRIES = 6;
const RENAME_WAIT_MS = 250;
const ACCEPTED = new Set(["jpeg", "png", "webp", "gif", "avif", "heif", "tiff"]);

export const IMAGE_SLOTS = Object.freeze([
  { id: "emblem", label: "Logo Yabujin", usage: "Cartes laque et rouge, dashboard, lecteur Coran", file: "assets/pp/yabujin-sang-net.png", format: "png", maxSide: 1024, alpha: true },
  { id: "emoji", label: "Emoji du statut", usage: "À envoyer comme emoji emojiyabujin sur un de tes serveurs", file: "assets/pp/emoji-yabujin.png", format: "png", square: 128, alpha: true },
  { id: "logo", label: "Logo des autres thèmes", usage: "Cartes des thèmes retro, givre, néon, polaris…", file: "assets/logo.png", format: "png", maxSide: 1024, alpha: true },
  { id: "banniere", label: "Bannière", usage: "Dashboard et en-têtes des réglages", file: "assets/pp/banniere.png", format: "png", maxSide: 2048 },
  { id: "prunier", label: "Décor prunier", usage: "Dashboard, cartes laque et graphe des relations", file: "src/dashboard/web/decor/prunier.webp", format: "webp", maxSide: 2400 },
  { id: "grues", label: "Décor grues", usage: "Dashboard, en-têtes et cartes d'erreur", file: "src/dashboard/web/decor/grues.webp", format: "webp", maxSide: 2400 },
  { id: "epines", label: "Épines", usage: "Bas de la carte lecture du thème rouge (fond transparent)", file: "assets/pp/epines.png", format: "png", maxSide: 1600, alpha: true },
  { id: "pochette", label: "Pochette de secours", usage: "Lecteur caméra quand un titre n'a pas d'image", file: "assets/pp/pochette.png", format: "png", maxSide: 1500 },
  { id: "miniature", label: "Miniature Go Live", usage: "Aperçu du Go Live quand un titre n'a pas d'image", file: "assets/pp/miniature.jpg", format: "jpeg", keepSize: true },
  { id: "scene", label: "Fond du lecteur", usage: "Lecteur caméra sans visualiseur", file: "assets/pp/scene.png", format: "png", keepSize: true },
]);

export class ImageError extends Error {}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function stampOf(time) {
  return new Date(time).toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
}

function extensionOf(slot) {
  return path.extname(slot.file);
}

async function describe(file) {
  try {
    const [info, buffer] = await Promise.all([stat(file), readFile(file)]);
    const meta = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    return { exists: true, bytes: info.size, updatedAt: info.mtimeMs, width: meta.width ?? null, height: meta.height ?? null, alpha: Boolean(meta.hasAlpha) };
  } catch {
    return { exists: false, bytes: 0, updatedAt: null, width: null, height: null, alpha: false };
  }
}

function encoder(pipeline, format) {
  if (format === "jpeg") return pipeline.flatten({ background: "#000000" }).jpeg({ quality: 90, mozjpeg: true });
  if (format === "webp") return pipeline.webp({ quality: 90, alphaQuality: 100, effort: 5 });
  return pipeline.png({ compressionLevel: 9, effort: 8 });
}

async function replaceFile(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      sharp.cache(false);
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= RENAME_TRIES || !["EPERM", "EBUSY", "EACCES"].includes(error?.code)) {
        throw new ImageError("Fichier utilisé en ce moment (une lecture s'en sert peut-être) : réessaie dans un instant.");
      }
      await wait(RENAME_WAIT_MS * attempt);
    } finally {
      sharp.cache(true);
    }
  }
}

export class ImageStore {
  #root;
  #oldDir;
  #onChange;
  #busy = Promise.resolve();

  constructor({ root, oldDir, onChange = () => {} }) {
    this.#root = root;
    this.#oldDir = oldDir;
    this.#onChange = onChange;
  }

  slot(id) {
    const slot = IMAGE_SLOTS.find((entry) => entry.id === id);
    if (!slot) throw new ImageError("Image inconnue.");
    return slot;
  }

  #path(slot) {
    return path.join(this.#root, ...slot.file.split("/"));
  }

  async #olds(slot) {
    const names = await readdir(this.#oldDir).catch(() => []);
    const pattern = new RegExp(`^${slot.id}-\\d{8}-\\d{6}(?:-\\d+)?${extensionOf(slot).replace(".", "\\.")}$`);
    const order = (name) => {
      const [, stamp, index] = /-(\d{8}-\d{6})(?:-(\d+))?\.\w+$/.exec(name);
      return { stamp, index: Number(index ?? 1) };
    };
    return names
      .filter((name) => pattern.test(name))
      .sort((left, right) => {
        const a = order(left);
        const b = order(right);
        return a.stamp === b.stamp ? b.index - a.index : a.stamp < b.stamp ? 1 : -1;
      });
  }

  async #keepOld(slot) {
    const current = this.#path(slot);
    const info = await stat(current).catch(() => null);
    if (!info) return null;
    await mkdir(this.#oldDir, { recursive: true });
    let name = `${slot.id}-${stampOf(Date.now())}${extensionOf(slot)}`;
    const taken = new Set(await this.#olds(slot));
    for (let index = 2; taken.has(name); index += 1) {
      name = `${slot.id}-${stampOf(Date.now())}-${index}${extensionOf(slot)}`;
    }
    await copyFile(current, path.join(this.#oldDir, name));
    const olds = await this.#olds(slot);
    for (const old of olds.slice(KEEP_OLD)) {
      await rm(path.join(this.#oldDir, old), { force: true });
    }
    return name;
  }

  #serial(task) {
    const run = this.#busy.then(task, task);
    this.#busy = run.catch(() => {});
    return run;
  }

  async list() {
    return Promise.all(IMAGE_SLOTS.map(async (slot) => ({
      id: slot.id,
      label: slot.label,
      usage: slot.usage,
      format: slot.format,
      alpha: Boolean(slot.alpha),
      square: slot.square ?? null,
      keepSize: Boolean(slot.keepSize),
      ...(await describe(this.#path(slot))),
      olds: (await this.#olds(slot)).length,
    })));
  }

  async prepare(slot, buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new ImageError("Fichier vide.");
    if (buffer.length > MAX_IMAGE_BYTES) throw new ImageError(`Image trop lourde : ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} Mo au plus.`);
    let meta;
    try {
      meta = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
    } catch {
      throw new ImageError("Ce fichier n'est pas une image lisible (PNG, JPEG, WebP, GIF ou AVIF).");
    }
    if (!ACCEPTED.has(meta.format)) throw new ImageError("Format refusé : PNG, JPEG, WebP, GIF ou AVIF.");
    if ((meta.width ?? 0) < MIN_SIDE || (meta.height ?? 0) < MIN_SIDE) throw new ImageError("Image trop petite.");
    const warnings = [];
    if (slot.alpha && !meta.hasAlpha) warnings.push("pas de transparence : le fond de l'image sera visible");
    if ((meta.pages ?? 1) > 1) warnings.push("image animée : seule la première image est gardée");
    let pipeline = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, animated: false }).rotate();
    if (slot.square) {
      pipeline = pipeline.resize(slot.square, slot.square, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } });
    } else if (slot.keepSize) {
      const current = await describe(this.#path(slot));
      if (current.width && current.height) {
        pipeline = pipeline.resize(current.width, current.height, { fit: "cover", position: "attention" });
        if (Math.abs(meta.width / meta.height - current.width / current.height) > 0.05) warnings.push(`recadrée en ${current.width} × ${current.height} comme l'ancienne`);
      } else {
        pipeline = pipeline.resize(1920, 1920, { fit: "inside", withoutEnlargement: true });
      }
    } else {
      pipeline = pipeline.resize(slot.maxSide, slot.maxSide, { fit: "inside", withoutEnlargement: true });
    }
    const output = await encoder(pipeline, slot.format).toBuffer({ resolveWithObject: true });
    return { data: output.data, width: output.info.width, height: output.info.height, warnings };
  }

  save(id, buffer) {
    return this.#serial(async () => {
      const slot = this.slot(id);
      const ready = await this.prepare(slot, buffer);
      const target = this.#path(slot);
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = `${target}.${process.pid}.envoi`;
      await writeFile(temporary, ready.data);
      try {
        await this.#keepOld(slot);
        await replaceFile(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
      await this.#onChange(slot);
      return { slot: slot.id, label: slot.label, width: ready.width, height: ready.height, bytes: ready.data.length, warnings: ready.warnings };
    });
  }

  restore(id) {
    return this.#serial(async () => {
      const slot = this.slot(id);
      const [latest] = await this.#olds(slot);
      if (!latest) throw new ImageError("Aucune ancienne version gardée pour cette image.");
      await this.#keepOld(slot);
      const target = this.#path(slot);
      const temporary = `${target}.${process.pid}.retour`;
      await copyFile(path.join(this.#oldDir, latest), temporary);
      try {
        await replaceFile(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
      await rm(path.join(this.#oldDir, latest), { force: true });
      await this.#onChange(slot);
      return { slot: slot.id, label: slot.label };
    });
  }

  async preview(id) {
    const slot = this.slot(id);
    const buffer = await readFile(this.#path(slot)).catch(() => null);
    if (!buffer) throw new ImageError("Image absente.");
    return sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, animated: false })
      .resize(PREVIEW_SIDE, PREVIEW_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90 })
      .toBuffer();
  }
}
