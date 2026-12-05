import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { transaction } from "./db.js";
import { foldName } from "./fold.js";

export const VAULT_IMAGE_BYTES = 10 * 1024 * 1024;
export const TRASH_DAYS = 30;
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
const UNSAFE_PATH = /[\\/:*?"<>|\u0000-\u001f]/g;
const WINDOWS_DEVICES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const MEGABYTE = 1024 * 1024;
const GIGABYTE = 1024 * MEGABYTE;
const QUOTA_MAX_MB = 1024 * 1024;
const NEARLY_FULL = 0.9;
const LIFETIME_MIN_MS = 5 * MINUTE_MS;
const LIFETIME_MAX_MS = 365 * DAY_MS;
const SWEEP_EVERY_MS = 15 * MINUTE_MS;
const SWEEP_BATCH = 500;
const LIVE = "deleted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)";

export const LOCK = Object.freeze({ open: 0, holder: 1, owner: 2 });

export class VaultError extends Error {}

export class VaultFullError extends VaultError {
  constructor(message, { used, limit }) {
    super(message);
    this.used = used;
    this.limit = limit;
  }
}

function decimal(value) {
  return (Math.round(value * 10) / 10).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

export function sizeLabel(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 * GIGABYTE) return `${decimal(value / (1024 * GIGABYTE))} To`;
  if (value >= GIGABYTE) return `${decimal(value / GIGABYTE)} Go`;
  if (value >= MEGABYTE) return `${decimal(value / MEGABYTE)} Mo`;
  if (value === 0) return "0 Mo";
  return `${Math.max(1, Math.round(value / 1024))} Ko`;
}

export function parseSize(text) {
  const raw = String(text ?? "").trim().toLowerCase().replace(/\s+/g, "").replace(",", ".");
  if (["défaut", "defaut", "normal", "reset", "base"].includes(raw)) return null;
  const match = /^(\d+(?:\.\d+)?)(go|gb|g|to|tb|t|mo|mb|m)?$/.exec(raw);
  if (!match) throw new VaultError("Taille illisible : écris par exemple 2go, 500mo ou défaut.");
  const amount = Number(match[1]);
  const unit = match[2] ?? "go";
  const megabytes = Math.round(unit.startsWith("t") ? amount * 1024 * 1024 : unit.startsWith("g") ? amount * 1024 : amount);
  if (megabytes < 10 || megabytes > QUOTA_MAX_MB) throw new VaultError("Taille hors limites : entre 10 Mo et 1 To.");
  return megabytes;
}

export function parseLifetime(token) {
  const match = /^(\d{1,4})(min|mn|h|j|d)$/i.exec(String(token ?? "").trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const milliseconds = amount * (unit === "h" ? HOUR_MS : unit === "j" || unit === "d" ? DAY_MS : MINUTE_MS);
  if (milliseconds < LIFETIME_MIN_MS || milliseconds > LIFETIME_MAX_MS) throw new VaultError("Durée hors limites : entre 5 min et 365 jours.");
  return milliseconds;
}

export function lifetimeLabel(milliseconds) {
  if (milliseconds % DAY_MS === 0) {
    const days = milliseconds / DAY_MS;
    return `${days} jour${days > 1 ? "s" : ""}`;
  }
  if (milliseconds % HOUR_MS === 0) return `${milliseconds / HOUR_MS} h`;
  return `${Math.round(milliseconds / MINUTE_MS)} min`;
}

function cleanText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/\n{4,}/g, "\n\n\n").trim();
}

function categoryOf(value) {
  const label = cleanText(value).replace(/\s+/g, " ");
  if (!label) throw new VaultError("Donne une catégorie : coffre <catégorie> <texte>");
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
    deletedAt: row.deleted_at ?? null,
    purgeAt: row.deleted_at ? row.deleted_at + TRASH_DAYS * DAY_MS : null,
    expiresAt: row.expires_at ?? null,
  };
}

function folderName(label) {
  const clean = String(label ?? "").replace(UNSAFE_PATH, "_").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 40);
  if (!clean) return "Sans catégorie";
  return WINDOWS_DEVICES.test(clean) ? `${clean}_` : clean;
}

function dayAndTime(time) {
  return new Date(time).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export class Vault {
  #db;
  #dir;
  #maxItems;
  #maxBytes;
  #banned;
  #statements;
  #busy = Promise.resolve();
  #sweeper = null;
  #onError;

  constructor({ db, dir, maxItems = 10_000, maxMegabytes = 1024, bannedWords = [], onError = () => {} }) {
    this.#db = db;
    this.#dir = dir;
    this.#maxItems = maxItems;
    this.#maxBytes = maxMegabytes * MEGABYTE;
    this.#banned = wordsPattern(bannedWords);
    this.#onError = onError;
    this.#statements = {
      category: db.prepare("SELECT key, label, locked FROM vault_categories WHERE owner_id = ? AND key = ?"),
      categories: db.prepare(`
        SELECT c.key, c.label, c.locked,
          COUNT(i.id) AS items,
          SUM(CASE WHEN i.kind = 'image' THEN 1 ELSE 0 END) AS images,
          COALESCE(SUM(i.bytes), 0) AS bytes,
          MAX(i.created_at) AS last_at
        FROM vault_categories c LEFT JOIN vault_items i ON i.owner_id = c.owner_id AND i.category = c.key AND i.deleted_at IS NULL AND (i.expires_at IS NULL OR i.expires_at > ?)
        WHERE c.owner_id = ? GROUP BY c.key ORDER BY c.label COLLATE NOCASE`),
      countCategories: db.prepare("SELECT COUNT(*) AS total FROM vault_categories WHERE owner_id = ?"),
      createCategory: db.prepare("INSERT INTO vault_categories (owner_id, key, label, locked, created_at) VALUES (?, ?, ?, 0, ?)"),
      setLock: db.prepare("UPDATE vault_categories SET locked = ? WHERE owner_id = ? AND key = ?"),
      dropCategory: db.prepare("DELETE FROM vault_categories WHERE owner_id = ? AND key = ?"),
      usage: db.prepare(`SELECT COUNT(*) AS items, COALESCE(SUM(bytes), 0) AS bytes FROM vault_items WHERE owner_id = ? AND ${LIVE}`),
      trashUsage: db.prepare("SELECT COUNT(*) AS items, COALESCE(SUM(bytes), 0) AS bytes FROM vault_items WHERE owner_id = ? AND deleted_at IS NOT NULL"),
      seedCounter: db.prepare("INSERT INTO vault_counters (owner_id, last) VALUES (?, (SELECT COALESCE(MAX(number), 0) FROM vault_items WHERE owner_id = ?)) ON CONFLICT (owner_id) DO NOTHING"),
      counter: db.prepare("SELECT last FROM vault_counters WHERE owner_id = ?"),
      advanceCounter: db.prepare("UPDATE vault_counters SET last = ? WHERE owner_id = ?"),
      sameImage: db.prepare(`SELECT number FROM vault_items WHERE owner_id = ? AND sha256 = ? AND ${LIVE}`),
      insert: db.prepare(`INSERT INTO vault_items (owner_id, number, category, kind, text, folded, file, mini, width, height, bytes, animated, sha256, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      one: db.prepare(`SELECT * FROM vault_items WHERE owner_id = ? AND number = ? AND ${LIVE}`),
      trashed: db.prepare("SELECT * FROM vault_items WHERE owner_id = ? AND number = ? AND deleted_at IS NOT NULL"),
      anyOne: db.prepare("SELECT * FROM vault_items WHERE owner_id = ? AND number = ?"),
      throwAway: db.prepare("UPDATE vault_items SET deleted_at = ? WHERE owner_id = ? AND number = ? AND deleted_at IS NULL"),
      bringBack: db.prepare("UPDATE vault_items SET deleted_at = NULL WHERE owner_id = ? AND number = ? AND deleted_at IS NOT NULL"),
      purgeRow: db.prepare("DELETE FROM vault_items WHERE id = ?"),
      fileUsers: db.prepare("SELECT COUNT(*) AS total FROM vault_items WHERE owner_id = ? AND file = ?"),
      trashPage: db.prepare("SELECT * FROM vault_items WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ? OFFSET ?"),
      trashOldest: db.prepare("SELECT * FROM vault_items WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at ASC"),
      trashedIn: db.prepare("SELECT COUNT(*) AS total FROM vault_items WHERE owner_id = ? AND category = ? AND deleted_at IS NOT NULL"),
      stale: db.prepare("SELECT * FROM vault_items WHERE (deleted_at IS NOT NULL AND deleted_at < ?) OR (expires_at IS NOT NULL AND expires_at <= ?) LIMIT ?"),
      vaults: db.prepare(`SELECT owner_id, COUNT(*) AS items, COALESCE(SUM(bytes), 0) AS bytes, MAX(created_at) AS last_at FROM vault_items WHERE ${LIVE} GROUP BY owner_id ORDER BY last_at DESC`),
      labels: db.prepare("SELECT key, label FROM vault_categories WHERE owner_id = ?"),
      quota: db.prepare("SELECT megabytes FROM vault_quotas WHERE owner_id = ?"),
      setQuota: db.prepare("INSERT INTO vault_quotas (owner_id, megabytes, set_by, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id) DO UPDATE SET megabytes = excluded.megabytes, set_by = excluded.set_by, set_at = excluded.set_at"),
      dropQuota: db.prepare("DELETE FROM vault_quotas WHERE owner_id = ?"),
      quotas: db.prepare("SELECT owner_id, megabytes, set_by, set_at FROM vault_quotas"),
    };
  }

  limitOf(ownerId) {
    const custom = this.#statements.quota.get(ownerId);
    return custom ? Number(custom.megabytes) * MEGABYTE : this.#maxBytes;
  }

  setQuota(ownerId, megabytes, by = null) {
    if (megabytes === null) {
      this.#statements.dropQuota.run(ownerId);
      return this.usage(ownerId);
    }
    const value = Math.floor(Number(megabytes));
    if (!Number.isFinite(value) || value < 10 || value > QUOTA_MAX_MB) throw new VaultError("Taille hors limites : entre 10 Mo et 1 To.");
    this.#statements.setQuota.run(ownerId, value, by, Date.now());
    return this.usage(ownerId);
  }

  quotas() {
    return new Map(this.#statements.quotas.all().map((row) => [row.owner_id, { megabytes: Number(row.megabytes), by: row.set_by ?? null, at: row.set_at }]));
  }

  get limits() {
    return { maxItems: this.#maxItems, maxBytes: this.#maxBytes, textMax: TEXT_MAX, imageBytes: VAULT_IMAGE_BYTES, imagesPerDeposit: IMAGES_PER_DEPOSIT, categoryMax: CATEGORY_MAX, categoriesMax: CATEGORIES_MAX, trashDays: TRASH_DAYS };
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

  async #purge(rows) {
    let bytes = 0;
    for (const row of rows) {
      this.#statements.purgeRow.run(row.id);
      bytes += Number(row.bytes) || 0;
      if (row.file && Number(this.#statements.fileUsers.get(row.owner_id, row.file).total) === 0) {
        for (const file of [this.filePath(row.owner_id, row), this.filePath(row.owner_id, row, true)]) {
          if (file) await rm(file, { force: true });
        }
      }
    }
    return { count: rows.length, bytes };
  }

  async #makeRoom(ownerId, needed, limit) {
    const trash = this.#statements.trashUsage.get(ownerId);
    let surplus = needed + Number(trash.bytes) - limit;
    if (surplus <= 0) return;
    const victims = [];
    for (const row of this.#statements.trashOldest.all(ownerId)) {
      if (surplus <= 0) break;
      victims.push(row);
      surplus -= Number(row.bytes) || 0;
    }
    await this.#purge(victims);
  }

  add(ownerId, { category, text = "", images = [], lifetime = null }, actor = {}) {
    return this.#serial(async () => {
      const who = { isOwner: Boolean(actor.isOwner) };
      const body = cleanText(text);
      if (body.length > TEXT_MAX) throw new VaultError(`Texte trop long : ${TEXT_MAX} caractères au plus.`);
      if (!body && images.length === 0) throw new VaultError("Rien à ranger : écris un texte ou joins une image.");
      if (images.length > IMAGES_PER_DEPOSIT) throw new VaultError(`${IMAGES_PER_DEPOSIT} images au plus à la fois.`);
      if (lifetime !== null && (!Number.isFinite(lifetime) || lifetime < LIFETIME_MIN_MS || lifetime > LIFETIME_MAX_MS)) throw new VaultError("Durée hors limites : entre 5 min et 365 jours.");
      this.#checkWords(body, who);
      const target = categoryOf(category);
      this.#writable(this.#statements.category.get(ownerId, target.key), who);
      const prepared = [];
      const skipped = [];
      for (const input of images) {
        try {
          const image = await this.#prepareImage(input);
          const twin = this.#statements.sameImage.get(ownerId, image.sha256, Date.now()) ?? prepared.find((entry) => entry.sha256 === image.sha256);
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
      const usage = this.#statements.usage.get(ownerId, Date.now());
      const extraBytes = pieces.reduce((total, piece) => total + (piece.image?.data.length ?? Buffer.byteLength(piece.text)), 0);
      const limit = this.limitOf(ownerId);
      if (!who.isOwner && Number(usage.items) + pieces.length > this.#maxItems) throw new VaultError(`Coffre plein : ${this.#maxItems.toLocaleString("fr-FR")} objets au plus. Supprime-en avec coffre supprime <n°>.`);
      if (!who.isOwner && Number(usage.bytes) + extraBytes > limit) {
        throw new VaultFullError(`Coffre plein : ${sizeLabel(Number(usage.bytes))} utilisés sur ${sizeLabel(limit)}, et cet envoi pèse ${sizeLabel(extraBytes)}.`, { used: Number(usage.bytes), limit });
      }
      if (!who.isOwner) await this.#makeRoom(ownerId, Number(usage.bytes) + extraBytes, limit);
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
        const expiresAt = lifetime === null ? null : now + lifetime;
        const added = transaction(this.#db, () => {
          const cat = this.#ensureCategory(ownerId, category, who);
          this.#statements.seedCounter.run(ownerId, ownerId);
          let number = Number(this.#statements.counter.get(ownerId).last) + 1;
          this.#statements.advanceCounter.run(number + pieces.length - 1, ownerId);
          return pieces.map((piece) => {
            const image = piece.image;
            this.#statements.insert.run(ownerId, number, cat.key, piece.kind, piece.text || null, foldName(`${cat.label} ${piece.text ?? ""}`), piece.file ?? null, piece.mini ?? null, image?.width ?? null, image?.height ?? null, image?.data.length ?? Buffer.byteLength(piece.text ?? ""), image?.animated ? 1 : 0, image?.sha256 ?? null, now, expiresAt);
            const row = this.#statements.one.get(ownerId, number, now);
            number += 1;
            return itemOf(row, cat.label);
          });
        });
        return { added, skipped, category: added[0].category, expiresAt };
      } catch (error) {
        const kept = new Set(pieces.filter((piece) => piece.file && Number(this.#statements.fileUsers.get(ownerId, piece.file).total) > 0).flatMap((piece) => [path.join(folder, piece.file), path.join(folder, piece.mini)]));
        for (const file of written) if (!kept.has(file)) await rm(file, { force: true });
        throw error;
      }
    });
  }

  list(ownerId, { category = null, kind = null, query = "", since = null, limit = 15, offset = 0 } = {}) {
    const where = ["owner_id = ?", LIVE];
    const params = [ownerId, Date.now()];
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
    const row = this.#statements.one.get(ownerId, Math.floor(Number(number)), Date.now());
    if (!row) return null;
    return itemOf(row, this.#labels(ownerId).get(row.category));
  }

  peek(ownerId, number) {
    const row = this.#statements.anyOne.get(ownerId, Math.floor(Number(number)));
    if (!row || (row.expires_at && row.expires_at <= Date.now())) return null;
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
      this.#statements.throwAway.run(Date.now(), ownerId, item.number);
      return item;
    });
  }

  trash(ownerId, { limit = 15, offset = 0 } = {}) {
    const size = Math.min(LIST_MAX, Math.max(1, Math.floor(Number(limit) || 15)));
    const skip = Math.max(0, Math.floor(Number(offset) || 0));
    const totals = this.#statements.trashUsage.get(ownerId);
    const labels = this.#labels(ownerId);
    return {
      total: Number(totals.items),
      bytes: Number(totals.bytes),
      items: this.#statements.trashPage.all(ownerId, size, skip).map((row) => itemOf(row, labels.get(row.category))),
    };
  }

  restore(ownerId, number, actor = {}) {
    return this.#serial(async () => {
      const who = { isOwner: Boolean(actor.isOwner) };
      const row = this.#statements.trashed.get(ownerId, Math.floor(Number(number)));
      if (!row) throw new VaultError(`Rien au n°${number} dans la corbeille.`);
      const now = Date.now();
      if (row.expires_at && row.expires_at <= now) {
        await this.#purge([row]);
        throw new VaultError(`Le n°${number} était éphémère et a expiré : il est effacé.`);
      }
      let category = this.#statements.category.get(ownerId, row.category);
      if (!category) {
        this.#statements.createCategory.run(ownerId, row.category, row.category, now);
        category = this.#statements.category.get(ownerId, row.category);
      }
      this.#writable(category, who);
      if (row.sha256) {
        const twin = this.#statements.sameImage.get(ownerId, row.sha256, now);
        if (twin) throw new VaultError(`Cette image est déjà dans ton coffre au n°${twin.number}.`);
      }
      const usage = this.#statements.usage.get(ownerId, now);
      const limit = this.limitOf(ownerId);
      if (!who.isOwner && Number(usage.bytes) + Number(row.bytes) > limit) {
        throw new VaultFullError(`Pas assez de place pour le remettre : ${sizeLabel(Number(usage.bytes))} utilisés sur ${sizeLabel(limit)}, il pèse ${sizeLabel(row.bytes)}.`, { used: Number(usage.bytes), limit });
      }
      if (!who.isOwner && Number(usage.items) + 1 > this.#maxItems) throw new VaultError(`Coffre plein : ${this.#maxItems.toLocaleString("fr-FR")} objets au plus.`);
      this.#statements.bringBack.run(ownerId, row.number);
      return this.get(ownerId, row.number);
    });
  }

  emptyTrash(ownerId) {
    return this.#serial(() => this.#purge(this.#statements.trashOldest.all(ownerId)));
  }

  sweep(now = Date.now()) {
    return this.#serial(async () => {
      let count = 0;
      for (;;) {
        const rows = this.#statements.stale.all(now - TRASH_DAYS * DAY_MS, now, SWEEP_BATCH);
        if (!rows.length) return count;
        count += (await this.#purge(rows)).count;
        if (rows.length < SWEEP_BATCH) return count;
      }
    });
  }

  startSweeper(everyMs = SWEEP_EVERY_MS) {
    this.stopSweeper();
    const run = () => this.sweep().catch((error) => this.#onError(error));
    void run();
    this.#sweeper = setInterval(run, everyMs);
    this.#sweeper.unref?.();
  }

  stopSweeper() {
    clearInterval(this.#sweeper);
    this.#sweeper = null;
  }

  categories(ownerId) {
    return this.#statements.categories.all(Date.now(), ownerId).map((row) => ({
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
    const row = this.#statements.usage.get(ownerId, Date.now());
    const trash = this.#statements.trashUsage.get(ownerId);
    const custom = this.#statements.quota.get(ownerId);
    const maxBytes = custom ? Number(custom.megabytes) * MEGABYTE : this.#maxBytes;
    const bytes = Number(row.bytes);
    return { items: Number(row.items), bytes, maxItems: this.#maxItems, maxBytes, custom: Boolean(custom), nearlyFull: bytes >= maxBytes * NEARLY_FULL, trashItems: Number(trash.items), trashBytes: Number(trash.bytes) };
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
    const trashed = Number(this.#statements.trashedIn.get(ownerId, key).total);
    if (trashed) throw new VaultError(`« ${found.label} » a encore ${trashed} objet${trashed > 1 ? "s" : ""} dans la corbeille : restaure-les ou vide la corbeille d'abord.`);
    this.#statements.dropCategory.run(ownerId, key);
    return found.label;
  }

  vaults() {
    return this.#statements.vaults.all(Date.now()).map((row) => ({ ownerId: row.owner_id, items: Number(row.items), bytes: Number(row.bytes), lastAt: row.last_at }));
  }

  exportItems(ownerId, { category = null } = {}) {
    const where = ["owner_id = ?", LIVE];
    const params = [ownerId, Date.now()];
    if (category) {
      where.push("category = ?");
      params.push(categoryOf(category).key);
    }
    const labels = this.#labels(ownerId);
    return this.#db.prepare(`SELECT * FROM vault_items WHERE ${where.join(" AND ")} ORDER BY number`).all(...params).map((row) => itemOf(row, labels.get(row.category)));
  }

  async *exportEntries(ownerId, items) {
    const lines = [`Coffre exporté le ${dayAndTime(Date.now())} · ${items.length} objet${items.length > 1 ? "s" : ""}`, ""];
    for (const item of items) {
      const base = `${folderName(item.category)}/${String(item.number).padStart(4, "0")}`;
      const kept = item.expiresAt ? ` · s'efface le ${dayAndTime(item.expiresAt)}` : "";
      if (item.kind === "image") {
        const file = this.filePath(ownerId, item);
        const data = file ? await readFile(file).catch(() => null) : null;
        if (!data) {
          lines.push(`n°${item.number} · ${item.category} · ${dayAndTime(item.createdAt)} · image absente du disque`);
          continue;
        }
        lines.push(`n°${item.number} · ${item.category} · ${dayAndTime(item.createdAt)} · ${base}.webp${item.text ? ` · ${item.text.replace(/\s+/g, " ")}` : ""}${kept}`);
        yield { name: `${base}.webp`, data, compress: false, time: item.createdAt };
      } else {
        lines.push(`n°${item.number} · ${item.category} · ${dayAndTime(item.createdAt)} · ${base}.txt${kept}`);
        yield { name: `${base}.txt`, data: Buffer.from(item.text, "utf8"), compress: true, time: item.createdAt };
      }
    }
    yield { name: "sommaire.txt", data: Buffer.from(`${lines.join("\r\n")}\r\n`, "utf8"), compress: true, time: Date.now() };
  }

  static since(span, now = Date.now()) {
    const days = { "24h": 1, "7j": 7, "30j": 30 }[span];
    return days ? now - days * DAY_MS : null;
  }
}
