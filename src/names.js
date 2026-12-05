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
const NAME_KINDS = Object.freeze(["username", "display", "nickname"]);
const SNOWFLAKE = /^\d{15,21}$/;
const DAY_MS = 86_400_000;
const EXPLORE_PAGE = 50;
const SELECTION_MAX = 50;
const QUERY_MAX = 80;
const ROW_FIELDS = "user_id, kind, scope, scope_name, value, first_seen, last_seen, folded, source";
const SORTS = Object.freeze({ recent: "last_seen DESC", ancien: "last_seen ASC", nouveau: "first_seen DESC", nom: "folded ASC, last_seen DESC" });
const PERIODS = Object.freeze({ "24h": [1, ">="], "7j": [7, ">="], "30j": [30, ">="], "90j+": [90, "<"] });

export class CollectError extends Error {}

class NothingMoved extends Error {}

function plural(count, word) {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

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
  #ignored;
  #trash = null;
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
      dropEntry: db.prepare("DELETE FROM names WHERE rowid = ? AND user_id = ?"),
      trashEntry: db.prepare(`INSERT INTO names_trash (${ROW_FIELDS}) SELECT ${ROW_FIELDS} FROM names WHERE rowid = ? AND user_id = ?`),
      trashUser: db.prepare(`INSERT INTO names_trash (${ROW_FIELDS}) SELECT ${ROW_FIELDS} FROM names WHERE user_id = ?`),
      trashEmpty: db.prepare("DELETE FROM names_trash"),
      trashSave: db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('names_trash', ?)"),
      trashLoad: db.prepare("SELECT value FROM meta WHERE key = 'names_trash'"),
      trashForget: db.prepare("DELETE FROM meta WHERE key = 'names_trash'"),
      restoreAll: db.prepare(`INSERT INTO names (${ROW_FIELDS}) SELECT ${ROW_FIELDS} FROM names_trash WHERE true
        ON CONFLICT (user_id, kind, scope, value) DO UPDATE SET first_seen = MIN(names.first_seen, excluded.first_seen), last_seen = MAX(names.last_seen, excluded.last_seen), source = COALESCE(excluded.source, names.source)`),
      servers: db.prepare("SELECT scope, MAX(scope_name) AS name, COUNT(*) AS total FROM names WHERE kind = 'nickname' AND scope <> '' GROUP BY scope ORDER BY total DESC LIMIT 300"),
      ignoredAll: db.prepare("SELECT user_id, added_at FROM names_ignored ORDER BY added_at DESC"),
      ignore: db.prepare("INSERT INTO names_ignored (user_id, added_at) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING"),
      unignore: db.prepare("DELETE FROM names_ignored WHERE user_id = ?"),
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
    this.#ignored = new Set(this.#statements.ignoredAll.all().map((row) => row.user_id));
    this.#trash = this.#loadTrash();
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
    if (!user?.id || user.bot || this.#ignored.has(String(user.id))) {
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
    if (this.#ignored.has(item.userId)) {
      return;
    }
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
    const saved = this.#commit(waiting);
    if (saved && this.#pendingFile) {
      rmSync(this.#pendingFile, { force: true });
    }
    return saved;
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
    const items = (Array.isArray(parsed) ? parsed : []).map(cleanItem).filter(Boolean);
    this.#health.restored = items.length;
    if (this.#commit(items)) {
      rmSync(this.#pendingFile, { force: true });
    }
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
      try {
        writeFileSync(`${this.#pendingFile}.tmp`, JSON.stringify(this.#pending));
        renameSync(`${this.#pendingFile}.tmp`, this.#pendingFile);
      } catch (error) {
        this.#health.lastError = `attente non gardée : ${String(error?.message ?? error).slice(0, 160)}`;
        this.#health.lastErrorAt = Date.now();
        return -this.#pending.length;
      }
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

  #loadTrash() {
    try {
      const saved = JSON.parse(this.#statements.trashLoad.get()?.value ?? "null");
      return Number.isInteger(saved?.count) && saved.count > 0 ? saved : null;
    } catch {
      return null;
    }
  }

  #moveToTrash(work, describe, ignored = null) {
    let saved;
    try {
      saved = transaction(this.#db, () => {
        this.#statements.trashEmpty.run();
        const count = work();
        if (!count) {
          throw new NothingMoved();
        }
        const trash = { count, label: describe(count), at: Date.now(), ...(ignored ? { ignored } : {}) };
        this.#statements.trashSave.run(JSON.stringify(trash));
        return trash;
      });
    } catch (error) {
      if (error instanceof NothingMoved) {
        return 0;
      }
      throw error;
    }
    this.#trash = saved;
    this.#seen.clear();
    return saved.count;
  }

  #forget(userId, ignored = null) {
    return this.#moveToTrash(() => {
      this.#statements.trashUser.run(userId);
      return Number(this.#statements.clear.run(userId).changes);
    }, (count) => `${plural(count, "nom")} d'une personne`, ignored);
  }

  clear(userId) {
    return this.#forget(String(userId));
  }

  #filter(filters = {}, now = Date.now()) {
    const where = [];
    const params = [];
    const query = String(filters.q ?? "").replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);
    if (SNOWFLAKE.test(query)) {
      where.push("user_id = ?");
      params.push(query);
    } else if (query) {
      const needle = foldName(query);
      if (needle.length < SEARCH_MIN_LENGTH) {
        throw new CollectError("Tape au moins 2 lettres.");
      }
      where.push("(instr(folded, ?) > 0 OR instr(lower(COALESCE(scope_name, '')), ?) > 0)");
      params.push(needle, query.toLowerCase());
    }
    if (NAME_KINDS.includes(filters.kind)) {
      where.push("kind = ?");
      params.push(filters.kind);
    }
    if (filters.source === "avant") {
      where.push("source IS NULL");
    } else if (NAME_SOURCES.includes(filters.source)) {
      where.push("source = ?");
      params.push(filters.source);
    }
    const server = String(filters.server ?? "").trim();
    if (server) {
      if (!SNOWFLAKE.test(server)) {
        throw new CollectError("Serveur inconnu.");
      }
      where.push("scope = ?");
      params.push(server);
    }
    const period = PERIODS[filters.period];
    if (period) {
      where.push(`last_seen ${period[1]} ?`);
      params.push(now - period[0] * DAY_MS);
    }
    return { clause: where.length ? `WHERE ${where.join(" AND ")}` : "", params, active: where.length > 0 };
  }

  explore(filters = {}, { page = 1, sort = "recent", now = Date.now() } = {}) {
    const { clause, params } = this.#filter(filters, now);
    const counted = this.#db.prepare(`SELECT COUNT(*) AS total, COUNT(DISTINCT user_id) AS people FROM names ${clause}`).get(...params);
    const total = Number(counted.total);
    const pages = Math.max(1, Math.ceil(total / EXPLORE_PAGE));
    const current = Math.min(pages, Math.max(1, Math.floor(Number(page) || 1)));
    const order = Object.hasOwn(SORTS, sort) ? SORTS[sort] : SORTS.recent;
    const rows = this.#db.prepare(`SELECT rowid AS id, ${ROW_FIELDS} FROM names ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, EXPLORE_PAGE, (current - 1) * EXPLORE_PAGE);
    return {
      total,
      people: Number(counted.people),
      page: current,
      pages,
      size: EXPLORE_PAGE,
      rows: rows.map((row) => ({ id: Number(row.id), userId: row.user_id, kind: row.kind, scope: row.scope, scopeName: row.scope_name, value: row.value, firstSeen: row.first_seen, lastSeen: row.last_seen, source: row.source ?? null })),
    };
  }

  servers() {
    return this.#statements.servers.all().map((row) => ({ id: row.scope, name: row.name ?? row.scope, total: Number(row.total) }));
  }

  removeEntries(entries) {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length) {
      throw new CollectError("Rien de sélectionné.");
    }
    if (list.length > SELECTION_MAX) {
      throw new CollectError(`${SELECTION_MAX} noms au plus à la fois.`);
    }
    const removed = this.#moveToTrash(() => {
      let count = 0;
      for (const entry of list) {
        const id = Number(entry?.id);
        const userId = String(entry?.userId ?? "");
        if (!Number.isSafeInteger(id) || id < 1 || !SNOWFLAKE.test(userId)) {
          continue;
        }
        if (Number(this.#statements.trashEntry.run(id, userId).changes)) {
          count += Number(this.#statements.dropEntry.run(id, userId).changes);
        }
      }
      return count;
    }, (count) => plural(count, "nom sélectionné"));
    if (!removed) {
      throw new CollectError("Ces noms ont déjà été supprimés.");
    }
    return removed;
  }

  countMatching(filters = {}, now = Date.now()) {
    const { clause, params } = this.#filter(filters, now);
    return Number(this.#db.prepare(`SELECT COUNT(*) AS total FROM names ${clause}`).get(...params).total);
  }

  removeMatching(filters = {}, { expected = null, all = false, now = Date.now() } = {}) {
    const { clause, params, active } = this.#filter(filters, now);
    if (!active && !all) {
      throw new CollectError("Aucun filtre : pour vider toute la collecte, utilise « Tout effacer ».");
    }
    const removed = this.#moveToTrash(() => {
      const total = Number(this.#db.prepare(`SELECT COUNT(*) AS total FROM names ${clause}`).get(...params).total);
      if (!total) {
        throw new CollectError("Plus rien ne correspond à ces filtres.");
      }
      const seen = expected === null || expected === undefined || expected === "" ? Number.NaN : Number(expected);
      if (Number.isFinite(seen) && seen >= 0 && total > seen * 1.1 + 25) {
        throw new CollectError(`Les résultats ont changé (${total} au lieu de ${seen}) : relance la recherche avant de supprimer.`);
      }
      this.#db.prepare(`INSERT INTO names_trash (${ROW_FIELDS}) SELECT ${ROW_FIELDS} FROM names ${clause}`).run(...params);
      return Number(this.#db.prepare(`DELETE FROM names ${clause}`).run(...params).changes);
    }, (count) => (all && !active ? "toute la collecte" : plural(count, "résultat")));
    return removed;
  }

  get trash() {
    return this.#trash ? { count: this.#trash.count, label: this.#trash.label, at: this.#trash.at } : null;
  }

  undo() {
    const trash = this.#trash;
    if (!trash) {
      throw new CollectError("Rien à annuler.");
    }
    transaction(this.#db, () => {
      this.#statements.restoreAll.run();
      this.#statements.trashEmpty.run();
      this.#statements.trashForget.run();
    });
    this.#trash = null;
    if (trash.ignored) {
      this.unignore(trash.ignored);
    }
    this.#seen.clear();
    return trash.count;
  }

  ignored() {
    return this.#statements.ignoredAll.all().map((row) => ({ userId: row.user_id, addedAt: row.added_at }));
  }

  isIgnored(userId) {
    return this.#ignored.has(String(userId));
  }

  ignore(userId) {
    const id = String(userId);
    if (!SNOWFLAKE.test(id)) {
      throw new CollectError("ID Discord invalide : 15 à 21 chiffres.");
    }
    this.#statements.ignore.run(id, Date.now());
    this.#ignored.add(id);
    this.#pending = this.#pending.filter((item) => item.userId !== id);
    return this.#forget(id, id);
  }

  unignore(userId) {
    const id = String(userId);
    const changed = Number(this.#statements.unignore.run(id).changes);
    this.#ignored.delete(id);
    return changed > 0;
  }
}
