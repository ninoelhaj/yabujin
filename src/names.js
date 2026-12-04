import { transaction } from "./db.js";
import { foldName } from "./fold.js";

const REFRESH_MS = 60 * 60_000;
const SEEN_CACHE_MAX = 20_000;
const SEARCH_ROWS = 400;
const SEARCH_PEOPLE = 12;
const SEARCH_MIN_LENGTH = 2;
const PREFIX_END = String.fromCodePoint(0x10ffff);

export class NameBook {
  #db;
  #statements;
  #seen = new Map();

  constructor({ db }) {
    this.#db = db;
    this.#statements = {
      upsert: db.prepare(`
        INSERT INTO names (user_id, kind, scope, scope_name, value, first_seen, last_seen, folded)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, kind, scope, value) DO UPDATE SET last_seen = excluded.last_seen, scope_name = COALESCE(excluded.scope_name, names.scope_name), folded = excluded.folded
      `),
      history: db.prepare("SELECT kind, scope, scope_name, value, first_seen, last_seen FROM names WHERE user_id = ? ORDER BY last_seen DESC"),
      clear: db.prepare("DELETE FROM names WHERE user_id = ?"),
      people: db.prepare("SELECT COUNT(DISTINCT user_id) AS total FROM names"),
      prefix: db.prepare("SELECT user_id, kind, scope_name, value, folded, first_seen, last_seen FROM names WHERE folded >= ? AND folded < ? ORDER BY last_seen DESC LIMIT ?"),
      inside: db.prepare("SELECT user_id, kind, scope_name, value, folded, first_seen, last_seen FROM names WHERE instr(folded, ?) > 1 ORDER BY last_seen DESC LIMIT ?"),
    };
  }

  get peopleCount() {
    return Number(this.#statements.people.get().total);
  }

  #entries(user, member) {
    const entries = [["username", "", null, user.username], ["display", "", null, user.globalName]];
    if (member?.guild) {
      entries.push(["nickname", member.guild.id, member.guild.name ?? null, member.nickname]);
    }
    return entries.filter(([, , , value]) => typeof value === "string" && value.trim());
  }

  #write(user, member, now) {
    if (!user?.id || user.bot) {
      return false;
    }
    const entries = this.#entries(user, member);
    const key = `${user.id}|${member?.guild?.id ?? ""}`;
    const signature = entries.map((entry) => entry.join("\u0001")).join("\u0002");
    const previous = this.#seen.get(key);
    if (previous && previous.signature === signature && now - previous.at < REFRESH_MS) {
      return false;
    }
    for (const [kind, scope, scopeName, value] of entries) {
      const trimmed = value.trim();
      this.#statements.upsert.run(user.id, kind, scope, scopeName, trimmed, now, now, foldName(trimmed));
    }
    this.#seen.delete(key);
    this.#seen.set(key, { signature, at: now });
    if (this.#seen.size > SEEN_CACHE_MAX) {
      this.#seen.delete(this.#seen.keys().next().value);
    }
    return true;
  }

  record(user, member = null) {
    try {
      return this.#write(user, member, Date.now());
    } catch {
      return false;
    }
  }

  recordMany(pairs) {
    const now = Date.now();
    let written = 0;
    transaction(this.#db, () => {
      for (const [user, member] of pairs) {
        if (this.#write(user, member, now)) {
          written += 1;
        }
      }
    });
    return written;
  }

  history(userId) {
    return this.#statements.history.all(userId).map((row) => ({
      kind: row.kind,
      scope: row.scope,
      scopeName: row.scope_name,
      value: row.value,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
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
        person.matches.push({ kind: row.kind, scopeName: row.scope_name, value: row.value, exact, firstSeen: row.first_seen, lastSeen: row.last_seen });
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

  clear(userId) {
    this.#seen.clear();
    return Number(this.#statements.clear.run(userId).changes);
  }
}
