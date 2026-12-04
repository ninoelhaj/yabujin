import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { foldName } from "./fold.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS whitelist (
  user_id TEXT PRIMARY KEY,
  added_by TEXT,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS blacklist (
  user_id TEXT PRIMARY KEY,
  added_by TEXT,
  reason TEXT,
  until INTEGER,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT,
  text TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_by_user ON notes (user_id, id);
CREATE TABLE IF NOT EXISTS note_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id INTEGER NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file TEXT NOT NULL,
  width INTEGER,
  height INTEGER
);
CREATE INDEX IF NOT EXISTS images_by_note ON note_images (note_id, position);
CREATE TABLE IF NOT EXISTS names (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  scope_name TEXT,
  value TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  folded TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, kind, scope, value)
);
CREATE INDEX IF NOT EXISTS names_by_user ON names (user_id, last_seen);
CREATE TABLE IF NOT EXISTS usage (
  user_id TEXT NOT NULL,
  command TEXT NOT NULL,
  uses INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, command)
);
`;

function migrateJson(db, { accessFile, notesFile }) {
  const done = db.prepare("SELECT value FROM meta WHERE key = 'json_migrated'").get();
  if (done) {
    return { whitelist: 0, blacklist: 0, notes: 0 };
  }
  const counts = { whitelist: 0, blacklist: 0, notes: 0 };
  const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
  const access = read(accessFile);
  const notes = read(notesFile);
  db.exec("BEGIN");
  try {
    const allow = db.prepare("INSERT OR IGNORE INTO whitelist (user_id, added_by, added_at) VALUES (?, ?, ?)");
    for (const entry of access?.whitelist ?? []) {
      counts.whitelist += Number(allow.run(String(entry.id), entry.by ?? null, entry.at ?? Date.now()).changes);
    }
    const ban = db.prepare("INSERT OR IGNORE INTO blacklist (user_id, added_by, reason, until, added_at) VALUES (?, ?, ?, ?, ?)");
    for (const entry of access?.blacklist ?? []) {
      counts.blacklist += Number(ban.run(String(entry.id), entry.by ?? null, entry.reason ?? null, entry.until ?? null, entry.at ?? Date.now()).changes);
    }
    const note = db.prepare("INSERT INTO notes (user_id, author_id, author_name, text, created_at) VALUES (?, ?, ?, ?, ?)");
    for (const [userId, list] of Object.entries(notes?.users ?? {})) {
      for (const entry of Array.isArray(list) ? list : []) {
        note.run(String(userId), String(entry.author ?? "?"), entry.authorName ?? null, String(entry.text ?? ""), entry.at ?? Date.now());
        counts.notes += 1;
      }
    }
    db.prepare("INSERT INTO meta (key, value) VALUES ('json_migrated', ?)").run(String(Date.now()));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw new Error(`Migration des fichiers JSON impossible : ${error.message}`);
  }
  for (const file of [accessFile, notesFile]) {
    if (existsSync(file)) {
      renameSync(file, `${file}.migre`);
    }
  }
  return counts;
}

const FOLD_BATCH = 5_000;

function migrateNames(db) {
  const columns = db.prepare("PRAGMA table_info(names)").all().map((column) => column.name);
  if (!columns.includes("folded")) {
    db.exec("ALTER TABLE names ADD COLUMN folded TEXT NOT NULL DEFAULT ''");
  }
  db.exec("CREATE INDEX IF NOT EXISTS names_by_folded ON names (folded)");
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'names_folded'").get()) {
    return 0;
  }
  const pending = db.prepare("SELECT rowid, value FROM names WHERE rowid > ? ORDER BY rowid LIMIT ?");
  const update = db.prepare("UPDATE names SET folded = ? WHERE rowid = ?");
  let folded = 0;
  let cursor = 0;
  for (let rows = pending.all(cursor, FOLD_BATCH); rows.length > 0; rows = pending.all(cursor, FOLD_BATCH)) {
    transaction(db, () => {
      for (const row of rows) {
        update.run(foldName(row.value), row.rowid);
      }
    });
    folded += rows.length;
    cursor = rows.at(-1).rowid;
  }
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('names_folded', ?)").run(String(Date.now()));
  return folded;
}

export function openDatabase({ file, accessFile, notesFile }) {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 3000");
  db.exec(SCHEMA);
  const migrated = { ...migrateJson(db, { accessFile, notesFile }), folded: migrateNames(db) };
  return { db, migrated };
}

export function transaction(db, work) {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
