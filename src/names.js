import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { transaction } from "./db.js";
import { foldName } from "./fold.js";

const REFRESH_MS = 60 * 60_000;
const SEEN_CACHE_MAX = 150_000;
const PENDING_MAX = 50_000;
const RETRY_FIRST_MS = 1_000;
const RETRY_LAST_MS = 60_000;
const SEARCH_ROWS = 400;
const SEARCH_PEOPLE = 12;
const SEARCH_MIN_LENGTH = 2;
const PREFIX_END = String.fromCodePoint(0x10ffff);
const FIELD_GAP = String.fromCharCode(1);
const ENTRY_GAP = String.fromCharCode(2);
const NAME_SOURCES = Object.freeze(["message", "user", "member", "join", "voice", "reaction", "typing", "lookup", "scan"]);
const CACHED_SOURCES = ["scan", "reaction"];

function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function dayOf(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function sourceOf(value) {
  return NAME_SOURCES.includes(value) ? value : "message";
}

function cleanItem(item) {
  if (typeof item?.userId !== "string" || !Array.isArray(item.entries) || !Number.isFinite(item.at)) {
    return null;
  }
  const entries = item.entries
    .filter((entry) => Array.isArray(entry) && entry.length === 4 && typeof entry[3] === "string" && entry[3].trim())
    .map(([kind, scope, scopeName, value]) => [String(kind), String(scope ?? ""), scopeName == null ? null : String(scopeName), value.trim()]);
  return entries.length ? { userId: item.userId, key: String(item.key ?? item.userId), signature: Number(item.signature) || 0, entries, at: item.at, source: sourceOf(item.source) } : null;
}

export class NameBook {
  #db;
  #statements;
  #seen = new Map();
  #pending = [];
  #retryTimer = null;
  #retryDelay = RETRY_FIRST_MS;
  #pendingFile;
  #health = { day: "", written: 0, bySource: {}, lastEventAt: null, lastWriteAt: null, lastScan: null, duplicates: 0, dropped: 0, restored: 0, lastError: null, lastErrorAt: null };

  constructor({ db, pendingFile = null }) {
    this.#db = db;
    this.#pendingFile = pendingFile;
    this.#statements = {
      upsert: db.prepare(`
        INSERT INTO names (user_id, kind, scope, scope_name, value, first_seen, last_seen, folded, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, kind, scope, value) DO UPDATE SET last_seen = CASE
          WHEN excluded.source IN (${CACHED_SOURCES.map((source) => `'${source}'`).join(", ")}) AND EXISTS (SELECT 1 FROM names AS newer WHERE newer.user_id = names.user_id AND newer.kind = names.kind AND newer.scope = names.scope AND newer.value <> names.value AND newer.last_seen > names.last_seen)
          THEN names.last_seen
          ELSE MAX(names.last_seen, excluded.last_seen)
        END, first_seen = MIN(names.first_seen, excluded.first_seen), scope_name = COALESCE(excluded.scope_name, names.scope_name), folded = excluded.folded, source = COALESCE(names.source, excluded.source)
      `),
      history: db.prepare("SELECT kind, scope, scope_name, value, first_seen, last_seen, source FROM names WHERE user_id = ? ORDER BY last_seen DESC"),
      clear: db.prepare("DELETE FROM names WHERE user_id = ?"),
      people: db.prepare("SELECT COUNT(DISTINCT user_id) AS total FROM names"),
      prefix: db.prepare("SELECT user_id, kind, scope_name, value, folded, first_seen, last_seen, source FROM names WHERE folded >= ? AND folded < ? ORDER BY last_seen DESC LIMIT ?"),
      inside: db.prepare("SELECT user_id, kind, scope_name, value, folded, first_seen, last_seen, source FROM names WHERE instr(folded, ?) > 1 ORDER BY last_seen DESC LIMIT ?"),
      recent: db.prepare("SELECT user_id, kind, scope, scope_name, value, first_seen, last_seen, source FROM names ORDER BY first_seen DESC LIMIT ?"),
      count: db.prepare("SELECT COUNT(*) AS total FROM names"),
      byKind: db.prepare("SELECT kind, COUNT(*) AS total FROM names GROUP BY kind"),
      bySource: db.prepare("SELECT source, COUNT(*) AS total FROM names GROUP BY source"),
      namesPerDay: db.prepare("SELECT CAST((first_seen + ?) / 86400000 AS INTEGER) AS day, COUNT(*) AS total FROM names WHERE first_seen >= ? GROUP BY day"),
      peoplePerDay: db.prepare("SELECT CAST((first + ?) / 86400000 AS INTEGER) AS day, COUNT(*) AS total FROM (SELECT MIN(first_seen) AS first FROM names GROUP BY user_id) WHERE first >= ? GROUP BY day"),
    };
    this.#restore();
  }

  get peopleCount() {
    return Number(this.#statements.people.get().total);
  }

  get pendingCount() {
    return this.#pending.length;
  }

  #entries(user, member) {
    const entries = [["username", "", null, user.username], ["display", "", null, user.globalName]];
    if (member?.guild) {
      entries.push(["nickname", member.guild.id, member.guild.name ?? null, member.nickname]);
    }
    return entries
      .filter(([, , , value]) => typeof value === "string" && value.trim())
      .map(([kind, scope, scopeName, value]) => [kind, scope, scopeName, value.trim()]);
  }

  #sighting(user, member, now, source) {
    if (!user?.id || user.bot) {
      return null;
    }
    const entries = this.#entries(user, member);
    if (entries.length === 0) {
      return null;
    }
    const key = `${user.id}|${member?.guild?.id ?? ""}`;
    const signature = fingerprint(entries.map((entry) => entry.join(FIELD_GAP)).join(ENTRY_GAP));
    const previous = this.#seen.get(key);
    const cached = CACHED_SOURCES.includes(source);
    if (previous && previous.signature === signature && now - previous.at < REFRESH_MS && (cached || !previous.cached)) {
      this.#health.duplicates += 1;
      return null;
    }
    return { userId: String(user.id), key, signature, entries, at: now, source: sourceOf(source), cached };
  }

  #store(item) {
    for (const [kind, scope, scopeName, value] of item.entries) {
      this.#statements.upsert.run(item.userId, kind, scope, scopeName, value, item.at, item.at, foldName(value), item.source);
    }
  }

  #remember(item) {
    this.#seen.delete(item.key);
    this.#seen.set(item.key, { signature: item.signature, at: item.at, cached: Boolean(item.cached) });
    if (this.#seen.size > SEEN_CACHE_MAX) {
      this.#seen.delete(this.#seen.keys().next().value);
    }
  }

  #rollDay(now) {
    const today = dayOf(now);
    if (this.#health.day !== today) {
      this.#health.day = today;
      this.#health.written = 0;
      this.#health.bySource = {};
    }
  }

  #count(items) {
    const now = Date.now();
    this.#rollDay(now);
    for (const item of items) {
      this.#health.written += 1;
      this.#health.bySource[item.source] = (this.#health.bySource[item.source] ?? 0) + 1;
    }
    if (items.length) {
      this.#health.lastWriteAt = now;
    }
  }

  #fail(items, error) {
    this.#health.lastError = String(error?.message ?? error).slice(0, 200);
    this.#health.lastErrorAt = Date.now();
    this.#pending.push(...items);
    const overflow = this.#pending.length - PENDING_MAX;
    if (overflow > 0) {
      this.#pending.splice(0, overflow);
      this.#health.dropped += overflow;
    }
    this.#scheduleRetry();
  }

  #scheduleRetry() {
    if (this.#retryTimer || this.#pending.length === 0) {
      return;
    }
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null;
      this.#retryDelay = Math.min(RETRY_LAST_MS, this.#retryDelay * 2);
      if (this.retryPending()) {
        this.#retryDelay = RETRY_FIRST_MS;
      }
    }, this.#retryDelay);
    this.#retryTimer.unref?.();
  }

  #commit(items) {
    if (items.length === 0) {
      return true;
    }
    try {
      transaction(this.#db, () => {
        for (const item of items) {
          this.#store(item);
        }
      });
    } catch (error) {
      this.#fail(items, error);
      return false;
    }
    for (const item of items) {
      this.#remember(item);
    }
    this.#count(items);
    return true;
  }

  retryPending() {
    if (this.#pending.length === 0) {
      return true;
    }
    const waiting = this.#pending;
    this.#pending = [];
    return this.#commit(waiting);
  }

  record(user, member = null, source = "message") {
    const now = Date.now();
    this.#health.lastEventAt = now;
    const item = this.#sighting(user, member, now, source);
    return item ? this.#commit([item]) : false;
  }

  recordMany(pairs, { source = "scan", reason = null } = {}) {
    const now = Date.now();
    this.#health.lastEventAt = now;
    const items = [];
    let seen = 0;
    for (const [user, member] of pairs) {
      seen += 1;
      const item = this.#sighting(user, member, now, source);
      if (item) {
        items.push(item);
      }
    }
    const written = this.#commit(items) ? items.length : 0;
    if (reason) {
      this.noteScan(reason, seen, written);
    }
    return written;
  }

  noteScan(reason, seen, written) {
    this.#health.lastScan = { at: Date.now(), reason, seen, written };
  }

  health() {
    this.#rollDay(Date.now());
    const { day, ...rest } = this.#health;
    return { ...rest, bySource: { ...rest.bySource }, lastScan: rest.lastScan ? { ...rest.lastScan } : null, pending: this.#pending.length };
  }

  #restore() {
    if (!this.#pendingFile || !existsSync(this.#pendingFile)) {
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(this.#pendingFile, "utf8"));
    } catch {
      renameSync(this.#pendingFile, `${this.#pendingFile}.illisible`);
      return;
    }
    rmSync(this.#pendingFile, { force: true });
    const items = (Array.isArray(parsed) ? parsed : []).map(cleanItem).filter(Boolean);
    this.#health.restored = items.length;
    this.#commit(items);
  }

  close() {
    clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    if (this.retryPending()) {
      return 0;
    }
    clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    if (this.#pendingFile) {
      writeFileSync(`${this.#pendingFile}.tmp`, JSON.stringify(this.#pending));
      renameSync(`${this.#pendingFile}.tmp`, this.#pendingFile);
    }
    return this.#pending.length;
  }

  history(userId) {
    return this.#statements.history.all(userId).map((row) => ({
      kind: row.kind,
      scope: row.scope,
      scopeName: row.scope_name,
      value: row.value,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      source: row.source ?? null,
    }));
  }

  search(query) {
    const needle = foldName(query);
    if (needle.length < SEARCH_MIN_LENGTH) {
      return null;
    }
    const people = new Map();
    let capped = false;
    const take = (rows, rank) => {
      capped ||= rows.length >= SEARCH_ROWS;
      for (const row of rows) {
        const exact = row.folded === needle;
        const level = exact ? 0 : rank;
        const person = people.get(row.user_id) ?? { userId: row.user_id, rank: level, lastSeen: 0, matches: [] };
        person.rank = Math.min(person.rank, level);
        person.lastSeen = Math.max(person.lastSeen, row.last_seen);
        person.matches.push({ kind: row.kind, scopeName: row.scope_name, value: row.value, exact, firstSeen: row.first_seen, lastSeen: row.last_seen, source: row.source ?? null });
        people.set(row.user_id, person);
      }
    };
    take(this.#statements.prefix.all(needle, needle + PREFIX_END, SEARCH_ROWS), 1);
    if (people.size < SEARCH_PEOPLE) {
      take(this.#statements.inside.all(needle, SEARCH_ROWS), 2);
    }
    const ranked = [...people.values()].sort((left, right) => left.rank - right.rank || right.lastSeen - left.lastSeen);
    for (const person of ranked) {
      person.matches.sort((left, right) => Number(right.exact) - Number(left.exact) || right.lastSeen - left.lastSeen);
    }
    return { query: needle, total: ranked.length, capped, people: ranked.slice(0, SEARCH_PEOPLE) };
  }

  recent(limit = 40) {
    const size = Math.min(200, Math.max(1, Math.floor(Number(limit) || 40)));
    return this.#statements.recent.all(size).map((row) => ({
      userId: row.user_id,
      kind: row.kind,
      scope: row.scope,
      scopeName: row.scope_name,
      value: row.value,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      source: row.source ?? null,
    }));
  }

  totals() {
    const byKind = Object.fromEntries(this.#statements.byKind.all().map((row) => [row.kind, Number(row.total)]));
    const bySource = Object.fromEntries(this.#statements.bySource.all().map((row) => [row.source ?? "avant", Number(row.total)]));
    return { people: this.peopleCount, names: Number(this.#statements.count.get().total), byKind, bySource };
  }

  daily(days = 14, now = Date.now()) {
    const span = Math.min(90, Math.max(1, Math.floor(days)));
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const offset = -midnight.getTimezoneOffset() * 60_000;
    const first = midnight.getTime() - (span - 1) * 86_400_000;
    const firstDay = Math.floor((first + offset) / 86_400_000);
    const list = Array.from({ length: span }, (_, index) => ({ day: (firstDay + index) * 86_400_000 - offset, names: 0, people: 0 }));
    for (const [statement, field] of [[this.#statements.namesPerDay, "names"], [this.#statements.peoplePerDay, "people"]]) {
      for (const row of statement.all(offset, first)) {
        const slot = list[Number(row.day) - firstDay];
        if (slot) slot[field] = Number(row.total);
      }
    }
    return list;
  }

  clear(userId) {
    this.#seen.clear();
    return Number(this.#statements.clear.run(userId).changes);
  }
}
