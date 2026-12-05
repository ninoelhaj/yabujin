import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { transaction } from "./db.js";
import { foldName } from "./fold.js";

export const VAULT_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_FRAMES = 120;
const STORE_SIDE = 2560;
const MINI_SIDE = 360;
const TEXT_MAX = 2_000;
const CATEGORY_MAX = 24;
const CATEGORIES_MAX = 30;
const IMAGES_PER_DEPOSIT = 10;
const LIST_MAX = 60;
const ACCEPTED = new Set(["jpeg", "png", "webp", "gif", "avif"]);
const CATEGORY_SHAPE = /^[\p{L}\p{N}][\p{L}\p{N} '_-]*$/u;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
const DAY_MS = 86_400_000;

export const LOCK = Object.freeze({ open: 0, holder: 1, owner: 2 });

export class VaultError extends Error {}

function cleanText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/\n{4,}/g, "\n\n\n").trim();
}

function categoryOf(value) {
  const label = cleanText(value).replace(/\s+/g, " ");
  if (!label) throw new VaultError("Donne une catégorie : coffre ajoute <catégorie> …");
  if (label.length > CATEGORY_MAX) throw new VaultError(`Nom de catégorie trop long : ${CATEGORY_MAX} caractères au plus.`);
  if (!CATEGORY_SHAPE.test(label)) throw new VaultError("Catégorie : lettres, chiffres, espaces, tirets et apostrophes seulement.");
  const key = foldName(label);
  if (!key) throw new VaultError("Nom de catégorie illisible.");
  return { key, label };
}

function wordsPattern(words) {
  const folded = [...new Set(words.map((word) => foldName(String(word))).filter((word) => word.length >= 2))];
  if (!folded.length) return null;
  const escaped = folded.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${escaped.join("|")})(?=$|[^\\p{L}\\p{N}])`, "u");
}

function itemOf(row, label) {
  return {
    number: row.number,
    category: label ?? row.category,
    categoryKey: row.category,
    kind: row.kind,
    text: row.text ?? "",
    width: row.width ?? null,
    height: row.height ?? null,
    bytes: row.bytes ?? 0,
    animated: Boolean(row.animated),
    file: row.file ?? null,
    mini: row.mini ?? null,
    createdAt: row.created_at,
  };
}

export class Vault {
  #db;
  #dir;
  #maxItems;
  #maxBytes;
  #banned;
  #statements;
  #busy = Promise.resolve();

  constructor({ db, dir, maxItems = 500, maxMegabytes = 200, bannedWords = [] }) {
    this.#db = db;
    this.#dir = dir;
    this.#maxItems = maxItems;
    this.#maxBytes = maxMegabytes * 1024 * 1024;
    this.#banned = wordsPattern(bannedWords);
    this.#statements = {
      category: db.prepare("SELECT key, label, locked FROM vault_categories WHERE owner_id = ? AND key = ?"),
      categories: db.prepare(`
        SELECT c.key, c.label, c.locked,
          COUNT(i.id) AS items,
          SUM(CASE WHEN i.kind = 'image' THEN 1 ELSE 0 END) AS images,
          COALESCE(SUM(i.bytes), 0) AS bytes,
          MAX(i.created_at) AS last_at
        FROM vault_categories c LEFT JOIN vault_items i ON i.owner_id = c.owner_id AND i.category = c.key
        WHERE c.owner_id = ? GROUP BY c.key ORDER BY c.label COLLATE NOCASE`),
      countCategories: db.prepare("SELECT COUNT(*) AS total FROM vault_categories WHERE owner_id = ?"),
      createCategory: db.prepare("INSERT INTO vault_categories (owner_id, key, label, locked, created_at) VALUES (?, ?, ?, 0, ?)"),
      setLock: db.prepare("UPDATE vault_categories SET locked = ? WHERE owner_id = ? AND key = ?"),
      dropCategory: db.prepare("DELETE FROM vault_categories WHERE owner_id = ? AND key = ?"),
      usage: db.prepare("SELECT COUNT(*) AS items, COALESCE(SUM(bytes), 0) AS bytes FROM vault_items WHERE owner_id = ?"),
      seedCounter: db.prepare("INSERT INTO vault_counters (owner_id, last) VALUES (?, (SELECT COALESCE(MAX(number), 0) FROM vault_items WHERE owner_id = ?)) ON CONFLICT (owner_id) DO NOTHING"),
      counter: db.prepare("SELECT last FROM vault_counters WHERE owner_id = ?"),
      advanceCounter: db.prepare("UPDATE vault_counters SET last = ? WHERE owner_id = ?"),
      sameImage: db.prepare("SELECT number FROM vault_items WHERE owner_id = ? AND sha256 = ?"),
      insert: db.prepare(`INSERT INTO vault_items (owner_id, number, category, kind, text, folded, file, mini, width, height, bytes, animated, sha256, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      one: db.prepare("SELECT * FROM vault_items WHERE owner_id = ? AND number = ?"),
      remove: db.prepare("DELETE FROM vault_items WHERE owner_id = ? AND number = ?"),
      fileUsers: db.prepare("SELECT COUNT(*) AS total FROM vault_items WHERE owner_id = ? AND file = ?"),
      vaults: db.prepare("SELECT owner_id, COUNT(*) AS items, COALESCE(SUM(bytes), 0) AS bytes, MAX(created_at) AS last_at FROM vault_items GROUP BY owner_id ORDER BY last_at DESC"),
      labels: db.prepare("SELECT key, label FROM vault_categories WHERE owner_id = ?"),
    };
  }

  get limits() {
    return { maxItems: this.#maxItems, maxBytes: this.#maxBytes, textMax: TEXT_MAX, imageBytes: VAULT_IMAGE_BYTES, imagesPerDeposit: IMAGES_PER_DEPOSIT, categoryMax: CATEGORY_MAX, categoriesMax: CATEGORIES_MAX };
  }

  #serial(task) {
    const run = this.#busy.then(task, task);
    this.#busy = run.catch(() => {});
    return run;
  }

  #labels(ownerId) {
    return new Map(this.#statements.labels.all(ownerId).map((row) => [row.key, row.label]));
  }

  #writable(category, actor) {
    if (!category || category.locked === LOCK.open) return;
    if (category.locked === LOCK.owner && actor.isOwner) return;
    throw new VaultError(category.locked === LOCK.owner
      ? `La catégorie « ${category.label} » est verrouillée par un owner : lecture seule.`
      : `La catégorie « ${category.label} » est verrouillée : coffre deverrou ${category.label} pour la modifier.`);
  }

  #checkWords(text, actor) {
    if (!this.#banned || actor.isOwner || !text) return;
    if (this.#banned.test(foldName(text))) throw new VaultError("Refusé : le texte contient un mot interdit dans le coffre.");
  }

  async #prepareImage(input) {
    if (!Buffer.isBuffer(input?.data) || input.data.length === 0) throw new VaultError(`${input?.name ?? "image"} : fichier vide.`);
    if (input.data.length > VAULT_IMAGE_BYTES) throw new VaultError(`${input.name ?? "image"} : trop lourde (10 Mo au plus).`);
    let meta;
    try {
      meta = await sharp(input.data, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
    } catch {
      throw new VaultError(`${input.name ?? "fichier"} : ce n'est pas une image lisible.`);
    }
    if (!ACCEPTED.has(meta.format)) throw new VaultError(`${input.name ?? "image"} : format refusé (PNG, JPEG, WebP, GIF ou AVIF).`);
    if ((meta.width ?? 0) < 8 || (meta.height ?? 0) < 8) throw new VaultError(`${input.name ?? "image"} : image trop petite.`);
    const animated = (meta.pages ?? 1) > 1;
    if (animated && meta.pages > MAX_FRAMES) throw new VaultError(`${input.name ?? "image"} : animation trop longue (${MAX_FRAMES} images au plus).`);
    const sha256 = createHash("sha256").update(input.data).digest("hex");
    const stored = await sharp(input.data, { limitInputPixels: MAX_INPUT_PIXELS, animated })
      .rotate()
      .resize(STORE_SIDE, STORE_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 88, alphaQuality: 95, effort: animated ? 3 : 5 })
      .toBuffer({ resolveWithObject: true });
    const mini = await sharp(stored.data, { animated: false })
      .resize(MINI_SIDE, MINI_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return { sha256, data: stored.data, mini, width: stored.info.width, height: animated ? stored.info.pageHeight ?? stored.info.height : stored.info.height, animated };
  }

  #ensureCategory(ownerId, value, actor) {
    const { key, label } = categoryOf(value);
    const existing = this.#statements.category.get(ownerId, key);
    if (existing) return { key: existing.key, label: existing.label, locked: existing.locked };
    if (!actor.isOwner && Number(this.#statements.countCategories.get(ownerId).total) >= CATEGORIES_MAX) {
      throw new VaultError(`${CATEGORIES_MAX} catégories au plus : range dans une catégorie existante.`);
    }
    this.#checkWords(label, actor);
    this.#statements.createCategory.run(ownerId, key, label, Date.now());
    return { key, label, locked: LOCK.open };
  }

  add(ownerId, { category, text = "", images = [] }, actor = {}) {
    return this.#serial(async () => {
      const who = { isOwner: Boolean(actor.isOwner) };
      const body = cleanText(text);
      if (body.length > TEXT_MAX) throw new VaultError(`Texte trop long : ${TEXT_MAX} caractères au plus.`);
      if (!body && images.length === 0) throw new VaultError("Rien à ranger : écris un texte ou joins une image.");
      if (images.length > IMAGES_PER_DEPOSIT) throw new VaultError(`${IMAGES_PER_DEPOSIT} images au plus à la fois.`);
      this.#checkWords(body, who);
      const target = categoryOf(category);
      this.#writable(this.#statements.category.get(ownerId, target.key), who);
      const prepared = [];
      const skipped = [];
      for (const input of images) {
        try {
          const image = await this.#prepareImage(input);
          const twin = this.#statements.sameImage.get(ownerId, image.sha256) ?? prepared.find((entry) => entry.sha256 === image.sha256);
          if (twin) {
            skipped.push({ name: input.name ?? "image", reason: twin.number ? `déjà dans le coffre au n°${twin.number}` : "envoyée deux fois" });
            continue;
          }
          prepared.push(image);
        } catch (error) {
          if (!(error instanceof VaultError)) throw error;
          skipped.push({ name: input.name ?? "image", reason: error.message.replace(/^[^:]+ : /, "").replace(/\.$/, "") });
        }
      }
      const pieces = prepared.length ? prepared.map((image) => ({ kind: "image", image, text: body })) : body ? [{ kind: "text", text: body }] : [];
      if (!pieces.length) throw new VaultError(skipped.length ? `Rien rangé : ${skipped.map((entry) => `${entry.name} (${entry.reason})`).join(", ")}.` : "Rien à ranger.");
      const usage = this.#statements.usage.get(ownerId);
      const extraBytes = pieces.reduce((total, piece) => total + (piece.image?.data.length ?? Buffer.byteLength(piece.text)), 0);
      if (!who.isOwner && Number(usage.items) + pieces.length > this.#maxItems) throw new VaultError(`Coffre plein : ${this.#maxItems} objets au plus. Supprime-en avec coffre supprime <n°>.`);
      if (!who.isOwner && Number(usage.bytes) + extraBytes > this.#maxBytes) throw new VaultError(`Coffre plein : ${Math.round(this.#maxBytes / 1024 / 1024)} Mo au plus.`);
      const folder = path.join(this.#dir, ownerId);
      await mkdir(folder, { recursive: true });
      const written = [];
      try {
        for (const piece of pieces.filter((entry) => entry.image)) {
          const base = piece.image.sha256.slice(0, 32);
          piece.file = `${base}.webp`;
          piece.mini = `${base}.mini.webp`;
          for (const [name, data] of [[piece.file, piece.image.data], [piece.mini, piece.image.mini]]) {
            const final = path.join(folder, name);
            await writeFile(`${final}.tmp`, data);
            await rename(`${final}.tmp`, final);
            written.push(final);
          }
        }
        const now = Date.now();
        const added = transaction(this.#db, () => {
          const cat = this.#ensureCategory(ownerId, category, who);
          this.#statements.seedCounter.run(ownerId, ownerId);
          let number = Number(this.#statements.counter.get(ownerId).last) + 1;
          this.#statements.advanceCounter.run(number + pieces.length - 1, ownerId);
          return pieces.map((piece) => {
            const image = piece.image;
            this.#statements.insert.run(ownerId, number, cat.key, piece.kind, piece.text || null, foldName(`${cat.label} ${piece.text ?? ""}`), piece.file ?? null, piece.mini ?? null, image?.width ?? null, image?.height ?? null, image?.data.length ?? Buffer.byteLength(piece.text ?? ""), image?.animated ? 1 : 0, image?.sha256 ?? null, now);
            const row = this.#statements.one.get(ownerId, number);
            number += 1;
            return itemOf(row, cat.label);
          });
        });
        return { added, skipped, category: added[0].category };
      } catch (error) {
        for (const file of written) await rm(file, { force: true });
        throw error;
      }
    });
  }

  list(ownerId, { category = null, kind = null, query = "", since = null, limit = 15, offset = 0 } = {}) {
    const where = ["owner_id = ?"];
    const params = [ownerId];
    if (category) {
      where.push("category = ?");
      params.push(categoryOf(category).key);
    }
    if (kind === "image" || kind === "text") {
      where.push("kind = ?");
      params.push(kind);
    }
    if (Number.isFinite(since) && since > 0) {
      where.push("created_at >= ?");
      params.push(since);
    }
    const needle = foldName(String(query ?? "").slice(0, 80));
    if (needle) {
      for (const word of needle.split(/\s+/).filter(Boolean).slice(0, 6)) {
        where.push("instr(folded, ?) > 0");
        params.push(word);
      }
    }
    const clause = where.join(" AND ");
    const total = Number(this.#db.prepare(`SELECT COUNT(*) AS total FROM vault_items WHERE ${clause}`).get(...params).total);
    const size = Math.min(LIST_MAX, Math.max(1, Math.floor(Number(limit) || 15)));
    const skip = Math.max(0, Math.floor(Number(offset) || 0));
    const labels = this.#labels(ownerId);
    const rows = this.#db.prepare(`SELECT * FROM vault_items WHERE ${clause} ORDER BY number DESC LIMIT ? OFFSET ?`).all(...params, size, skip);
    return { total, items: rows.map((row) => itemOf(row, labels.get(row.category))) };
  }

  get(ownerId, number) {
    const row = this.#statements.one.get(ownerId, Math.floor(Number(number)));
    if (!row) return null;
    return itemOf(row, this.#labels(ownerId).get(row.category));
  }

  filePath(ownerId, item, mini = false) {
    const name = mini ? item?.mini : item?.file;
    if (!name || !/^[a-f0-9]{32}(?:\.mini)?\.webp$/.test(name)) return null;
    return path.join(this.#dir, ownerId, name);
  }

  remove(ownerId, number, actor = {}) {
    return this.#serial(async () => {
      const item = this.get(ownerId, number);
      if (!item) throw new VaultError(`Rien au n°${number} dans ce coffre.`);
      this.#writable(this.#statements.category.get(ownerId, item.categoryKey), { isOwner: Boolean(actor.isOwner) });
      this.#statements.remove.run(ownerId, item.number);
      if (item.file && Number(this.#statements.fileUsers.get(ownerId, item.file).total) === 0) {
        await rm(this.filePath(ownerId, item), { force: true });
        await rm(this.filePath(ownerId, item, true), { force: true });
      }
      return item;
    });
  }

  categories(ownerId) {
    return this.#statements.categories.all(ownerId).map((row) => ({
      key: row.key,
      label: row.label,
      locked: row.locked,
      items: Number(row.items),
      images: Number(row.images ?? 0),
      texts: Number(row.items) - Number(row.images ?? 0),
      bytes: Number(row.bytes),
      lastAt: row.last_at ?? null,
    }));
  }

  usage(ownerId) {
    const row = this.#statements.usage.get(ownerId);
    return { items: Number(row.items), bytes: Number(row.bytes), maxItems: this.#maxItems, maxBytes: this.#maxBytes };
  }

  lock(ownerId, category, actor = {}) {
    const { key } = categoryOf(category);
    const current = this.#statements.category.get(ownerId, key);
    if (!current) throw new VaultError("Catégorie introuvable dans ce coffre.");
    const level = actor.isOwner && actor.asOwner ? LOCK.owner : LOCK.holder;
    if (current.locked === LOCK.owner && !actor.isOwner) throw new VaultError("Déjà verrouillée par un owner.");
    this.#statements.setLock.run(level, ownerId, key);
    return { label: current.label, locked: level };
  }

  unlock(ownerId, category, actor = {}) {
    const { key } = categoryOf(category);
    const current = this.#statements.category.get(ownerId, key);
    if (!current) throw new VaultError("Catégorie introuvable dans ce coffre.");
    if (current.locked === LOCK.open) throw new VaultError(`« ${current.label} » n'est pas verrouillée.`);
    if (current.locked === LOCK.owner && !actor.isOwner) throw new VaultError("Verrouillée par un owner : seul un owner peut l'ouvrir.");
    this.#statements.setLock.run(LOCK.open, ownerId, key);
    return { label: current.label };
  }

  dropEmptyCategory(ownerId, category) {
    const { key } = categoryOf(category);
    const found = this.categories(ownerId).find((entry) => entry.key === key);
    if (!found) throw new VaultError("Catégorie introuvable dans ce coffre.");
    if (found.items) throw new VaultError(`« ${found.label} » n'est pas vide (${found.items} objet${found.items > 1 ? "s" : ""}).`);
    this.#statements.dropCategory.run(ownerId, key);
    return found.label;
  }

  vaults() {
    return this.#statements.vaults.all().map((row) => ({ ownerId: row.owner_id, items: Number(row.items), bytes: Number(row.bytes), lastAt: row.last_at }));
  }

  static since(span, now = Date.now()) {
    const days = { "24h": 1, "7j": 7, "30j": 30 }[span];
    return days ? now - days * DAY_MS : null;
  }
}
