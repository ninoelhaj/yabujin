import { rm } from "node:fs/promises";
import path from "node:path";
import { transaction } from "./db.js";

export class NoteBook {
  #db;
  #mediaDir;
  #maxPerUser;
  #maxLength;
  #maxImages;
  #statements;

  constructor({ db, mediaDir, maxPerUser, maxLength, maxImages }) {
    this.#db = db;
    this.#mediaDir = mediaDir;
    this.#maxPerUser = maxPerUser;
    this.#maxLength = maxLength;
    this.#maxImages = maxImages;
    this.#statements = {
      count: db.prepare("SELECT COUNT(*) AS total FROM notes"),
      imageCount: db.prepare("SELECT COUNT(*) AS total FROM note_images"),
      countFor: db.prepare("SELECT COUNT(*) AS total FROM notes WHERE user_id = ?"),
      list: db.prepare("SELECT id, author_id, author_name, text, created_at FROM notes WHERE user_id = ? ORDER BY id"),
      images: db.prepare("SELECT i.note_id, i.file, i.width, i.height FROM note_images i JOIN notes n ON n.id = i.note_id WHERE n.user_id = ? ORDER BY i.note_id, i.position"),
      insert: db.prepare("INSERT INTO notes (user_id, author_id, author_name, text, created_at) VALUES (?, ?, ?, ?, ?)"),
      insertImage: db.prepare("INSERT INTO note_images (note_id, position, file, width, height) VALUES (?, ?, ?, ?, ?)"),
      remove: db.prepare("DELETE FROM notes WHERE id = ?"),
      clear: db.prepare("DELETE FROM notes WHERE user_id = ?"),
      users: db.prepare("SELECT n.user_id AS id, COUNT(DISTINCT n.id) AS count, MAX(n.created_at) AS last, COUNT(i.id) AS images FROM notes n LEFT JOIN note_images i ON i.note_id = n.id GROUP BY n.user_id ORDER BY last DESC"),
    };
  }

  get maxLength() {
    return this.#maxLength;
  }

  get maxImages() {
    return this.#maxImages;
  }

  get mediaDir() {
    return this.#mediaDir;
  }

  get count() {
    return Number(this.#statements.count.get().total);
  }

  get imageCount() {
    return Number(this.#statements.imageCount.get().total);
  }

  async load() {}

  async flush() {}

  imagePath(file) {
    return path.join(this.#mediaDir, path.basename(file));
  }

  list(userId) {
    const images = new Map();
    for (const row of this.#statements.images.all(userId)) {
      const list = images.get(row.note_id) ?? [];
      list.push({ file: row.file, width: row.width, height: row.height });
      images.set(row.note_id, list);
    }
    return this.#statements.list.all(userId).map((row) => ({
      id: row.id,
      author: row.author_id,
      authorName: row.author_name,
      text: row.text,
      at: row.created_at,
      images: images.get(row.id) ?? [],
    }));
  }

  get(userId, index) {
    return this.list(userId)[index - 1] ?? null;
  }

  add(userId, { author, authorName, text, images = [] }) {
    const clean = String(text ?? "").trim();
    if (!clean && images.length === 0) {
      throw new Error("La note est vide : ajoute du texte ou une image.");
    }
    if (clean.length > this.#maxLength) {
      throw new Error(`Note trop longue (${this.#maxLength} caractères max).`);
    }
    if (images.length > this.#maxImages) {
      throw new Error(`${this.#maxImages} images max par note.`);
    }
    if (Number(this.#statements.countFor.get(userId).total) >= this.#maxPerUser) {
      throw new Error(`Carnet plein pour cet utilisateur (${this.#maxPerUser} notes max).`);
    }
    transaction(this.#db, () => {
      const noteId = this.#statements.insert.run(userId, author, authorName ?? null, clean, Date.now()).lastInsertRowid;
      images.forEach((image, position) => {
        this.#statements.insertImage.run(noteId, position, image.file, image.width ?? null, image.height ?? null);
      });
    });
    return Number(this.#statements.countFor.get(userId).total);
  }

  remove(userId, index, { requesterId, isOwner }) {
    const note = this.get(userId, index);
    if (!note) {
      throw new Error(`Pas de note n°${index} sur cet utilisateur.`);
    }
    if (!isOwner && note.author !== requesterId) {
      throw new Error("Tu ne peux supprimer que tes propres notes.");
    }
    this.#statements.remove.run(note.id);
    this.#forget(note.images);
    return note;
  }

  clear(userId) {
    const notes = this.list(userId);
    if (notes.length > 0) {
      this.#statements.clear.run(userId);
      this.#forget(notes.flatMap((note) => note.images));
    }
    return notes.length;
  }

  users() {
    return this.#statements.users.all().map((row) => ({ id: row.id, count: Number(row.count), last: row.last, images: Number(row.images) }));
  }

  discardFiles(images) {
    this.#forget(images);
  }

  #forget(images) {
    for (const image of images) {
      rm(this.imagePath(image.file), { force: true }).catch(() => {});
    }
  }
}
