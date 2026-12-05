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
CREATE TABLE IF NOT EXISTS names (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  scope_name TEXT,
  value TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  folded TEXT NOT NULL DEFAULT '',
  source TEXT,
  PRIMARY KEY (user_id, kind, scope, value)
);
CREATE INDEX IF NOT EXISTS names_by_user ON names (user_id, last_seen);
CREATE TABLE IF NOT EXISTS names_trash (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  scope_name TEXT,
  value TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  folded TEXT NOT NULL DEFAULT '',
  source TEXT
);
CREATE TABLE IF NOT EXISTS names_ignored (
  user_id TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vault_categories (
  owner_id TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, key)
);
CREATE TABLE IF NOT EXISTS vault_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT,
  folded TEXT NOT NULL DEFAULT '',
  file TEXT,
  mini TEXT,
  width INTEGER,
  height INTEGER,
  bytes INTEGER NOT NULL DEFAULT 0,
  animated INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  expires_at INTEGER
);
CREATE TABLE IF NOT EXISTS vault_quotas (
  owner_id TEXT PRIMARY KEY,
  megabytes INTEGER NOT NULL,
  set_by TEXT,
  set_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vault_counters (
  owner_id TEXT PRIMARY KEY,
  last INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS vault_by_number ON vault_items (owner_id, number);
CREATE INDEX IF NOT EXISTS vault_by_category ON vault_items (owner_id, category, number);
CREATE INDEX IF NOT EXISTS vault_by_hash ON vault_items (owner_id, sha256);
CREATE TABLE IF NOT EXISTS usage (
  user_id TEXT NOT NULL,
  command TEXT NOT NULL,
  uses INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, command)
);
`;

function migrateJson(db, { accessFile }) {
  const done = db.prepare("SELECT value FROM meta WHERE key = 'json_migrated'").get();
  if (done) {
    return { whitelist: 0, blacklist: 0 };
  }
  const counts = { whitelist: 0, blacklist: 0 };
  const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
  const access = read(accessFile);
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
    db.prepare("INSERT INTO meta (key, value) VALUES ('json_migrated', ?)").run(String(Date.now()));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw new Error(`Migration des fichiers JSON impossible : ${error.message}`);
  }
  for (const file of [accessFile]) {
    if (existsSync(file)) {
      renameSync(file, `${file}.migre`);
    }
  }
  return counts;
}

const FOLD_BATCH = 5_000;

function migrateVault(db) {
  const columns = db.prepare("PRAGMA table_info(vault_items)").all().map((column) => column.name);
  if (!columns.includes("deleted_at")) {
    db.exec("ALTER TABLE vault_items ADD COLUMN deleted_at INTEGER");
  }
  if (!columns.includes("expires_at")) {
    db.exec("ALTER TABLE vault_items ADD COLUMN expires_at INTEGER");
  }
  db.exec("CREATE INDEX IF NOT EXISTS vault_by_state ON vault_items (deleted_at, expires_at)");
}

function migrateNames(db) {
  const columns = db.prepare("PRAGMA table_info(names)").all().map((column) => column.name);
  if (!columns.includes("folded")) {
    db.exec("ALTER TABLE names ADD COLUMN folded TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.includes("source")) {
    db.exec("ALTER TABLE names ADD COLUMN source TEXT");
  }
  db.exec("CREATE INDEX IF NOT EXISTS names_by_folded ON names (folded)");
  db.exec("CREATE INDEX IF NOT EXISTS names_by_first ON names (first_seen)");
  db.exec("CREATE INDEX IF NOT EXISTS names_by_last ON names (last_seen)");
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

function dropNotes(db) {
  const present = db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('notes', 'note_images')").get().count;
  if (Number(present) === 0) {
    return false;
  }
  db.exec("DROP TABLE IF EXISTS note_images");
  db.exec("DROP TABLE IF EXISTS notes");
  return true;
}

export function openDatabase({ file, accessFile }) {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 3000");
  db.exec(SCHEMA);
  migrateVault(db);
  const migrated = { ...migrateJson(db, { accessFile }), folded: migrateNames(db), notesDropped: dropNotes(db) };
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
