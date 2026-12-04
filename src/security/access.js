const SNOWFLAKE = /^\d{15,21}$/;
const MENTION = /^<@!?(\d{15,21})>$/;

export function parseUserId(text) {
  if (!text) {
    return null;
  }
  const mention = MENTION.exec(text);
  if (mention) {
    return mention[1];
  }
  return SNOWFLAKE.test(text) ? text : null;
}

function banEntry(row) {
  return row ? { id: row.user_id, by: row.added_by, reason: row.reason, until: row.until, at: row.added_at } : null;
}

export class AccessControl {
  #owners;
  #statements;

  constructor({ ownerIds, db }) {
    this.#owners = new Set(ownerIds);
    this.#statements = {
      member: db.prepare("SELECT 1 FROM whitelist WHERE user_id = ?"),
      ban: db.prepare("SELECT * FROM blacklist WHERE user_id = ?"),
      unban: db.prepare("DELETE FROM blacklist WHERE user_id = ?"),
      allow: db.prepare("INSERT INTO whitelist (user_id, added_by, added_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET added_by = excluded.added_by, added_at = excluded.added_at"),
      disallow: db.prepare("DELETE FROM whitelist WHERE user_id = ?"),
      blacklist: db.prepare("INSERT INTO blacklist (user_id, added_by, reason, until, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET added_by = excluded.added_by, reason = excluded.reason, until = excluded.until, added_at = excluded.added_at"),
      whitelistAll: db.prepare("SELECT user_id, added_by, added_at FROM whitelist ORDER BY added_at"),
      blacklistAll: db.prepare("SELECT * FROM blacklist WHERE until IS NULL OR until > ? ORDER BY added_at"),
      purge: db.prepare("DELETE FROM blacklist WHERE until IS NOT NULL AND until <= ?"),
    };
  }

  async load() {
    this.#statements.purge.run(Date.now());
  }

  addOwner(id) {
    this.#owners.add(id);
  }

  isOwner(id) {
    return this.#owners.has(id);
  }

  ban(id) {
    const entry = banEntry(this.#statements.ban.get(id));
    if (entry?.until && entry.until <= Date.now()) {
      this.#statements.unban.run(id);
      return null;
    }
    return entry;
  }

  role(id) {
    if (this.#owners.has(id)) {
      return "owner";
    }
    if (this.ban(id)) {
      return "banned";
    }
    return this.#statements.member.get(id) ? "member" : "none";
  }

  allow(id, by) {
    if (this.#owners.has(id)) {
      return false;
    }
    this.#statements.allow.run(id, by ?? null, Date.now());
    return true;
  }

  disallow(id) {
    return Number(this.#statements.disallow.run(id).changes) > 0;
  }

  blacklist(id, { by, reason = null, until = null }) {
    if (this.#owners.has(id)) {
      return false;
    }
    this.#statements.blacklist.run(id, by ?? null, reason, until, Date.now());
    return true;
  }

  unblacklist(id) {
    return Number(this.#statements.unban.run(id).changes) > 0;
  }

  whitelistEntries() {
    return this.#statements.whitelistAll.all().map((row) => ({ id: row.user_id, by: row.added_by, at: row.added_at }));
  }

  blacklistEntries() {
    return this.#statements.blacklistAll.all(Date.now()).map(banEntry);
  }

  async flush() {}
}
