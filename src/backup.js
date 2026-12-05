import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import * as sqlite from "node:sqlite";

const KEEP_DAYS = 7;
const CHECK_EVERY_MS = 60 * 60_000;
const DAILY_FILE = /^yabujin-(\d{4}-\d{2}-\d{2})\.db$/;

function stampOf(time) {
  const date = new Date(time);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function checkCopy(file) {
  const copy = new sqlite.DatabaseSync(file);
  try {
    copy.exec("PRAGMA journal_mode = DELETE");
    const row = copy.prepare("PRAGMA quick_check").get();
    return Object.values(row ?? {})[0] === "ok";
  } finally {
    copy.close();
  }
}

export class DailyBackup {
  #db;
  #dir;
  #keep;
  #timer = null;
  #running = null;
  #last = null;
  #error = null;
  #count = 0;
  #onError;

  constructor({ db, dir, keep = KEEP_DAYS, onError = () => {} }) {
    this.#db = db;
    this.#dir = dir;
    this.#keep = keep;
    this.#onError = onError;
  }

  async #list() {
    const names = await readdir(this.#dir).catch(() => []);
    return names.filter((name) => DAILY_FILE.test(name)).sort().reverse();
  }

  async #describe(name) {
    const info = await stat(path.join(this.#dir, name));
    return { file: name, at: info.mtimeMs, size: info.size };
  }

  async #copy(target) {
    const temporary = `${target}.tmp`;
    await rm(temporary, { force: true });
    try {
      if (typeof sqlite.backup === "function") {
        await sqlite.backup(this.#db, temporary);
      } else {
        this.#db.exec(`VACUUM INTO '${temporary.replaceAll("'", "''")}'`);
      }
      if (!checkCopy(temporary)) {
        throw new Error("copie abîmée (contrôle SQLite raté)");
      }
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async #prune() {
    const files = await this.#list();
    for (const name of files.slice(this.#keep)) {
      await rm(path.join(this.#dir, name), { force: true });
    }
    this.#count = Math.min(files.length, this.#keep);
  }

  run(now = Date.now()) {
    this.#running ??= (async () => {
      await mkdir(this.#dir, { recursive: true });
      const name = `yabujin-${stampOf(now)}.db`;
      await this.#copy(path.join(this.#dir, name));
      await this.#prune();
      this.#last = await this.#describe(name);
      this.#error = null;
      return this.#last;
    })()
      .catch((error) => {
        this.#error = { at: Date.now(), message: String(error?.message ?? error).slice(0, 200) };
        this.#onError(error);
        return null;
      })
      .finally(() => {
        this.#running = null;
      });
    return this.#running;
  }

  async runIfDue(now = Date.now()) {
    const files = await this.#list();
    this.#count = files.length;
    if (files[0] && !this.#last) {
      this.#last = await this.#describe(files[0]).catch(() => null);
    }
    if (files.includes(`yabujin-${stampOf(now)}.db`)) {
      return null;
    }
    return this.run(now);
  }

  start() {
    void this.runIfDue();
    this.#timer ??= setInterval(() => void this.runIfDue(), CHECK_EVERY_MS);
    this.#timer.unref?.();
  }

  stop() {
    clearInterval(this.#timer);
    this.#timer = null;
  }

  status() {
    return { last: this.#last ? { ...this.#last } : null, kept: this.#count, keep: this.#keep, error: this.#error ? { ...this.#error } : null, dir: path.basename(this.#dir) };
  }
}
