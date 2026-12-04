const TOP_COMMANDS = 5;
const REQUEST_COMMANDS = Object.freeze(["play", "video", "tiktoklive", "quran", "tiktok"]);

export class UsageBook {
  #statements;

  constructor({ db }) {
    this.#statements = {
      bump: db.prepare(`
        INSERT INTO usage (user_id, command, uses, first_at, last_at) VALUES (?, ?, 1, ?, ?)
        ON CONFLICT (user_id, command) DO UPDATE SET uses = usage.uses + 1, last_at = excluded.last_at
      `),
      of: db.prepare("SELECT command, uses, first_at, last_at FROM usage WHERE user_id = ? ORDER BY uses DESC, last_at DESC"),
      rank: db.prepare("SELECT COUNT(*) + 1 AS place FROM (SELECT SUM(uses) AS total FROM usage GROUP BY user_id) WHERE total > ?"),
      clear: db.prepare("DELETE FROM usage WHERE user_id = ?"),
    };
  }

  record(userId, command) {
    try {
      const now = Date.now();
      this.#statements.bump.run(userId, command, now, now);
      return true;
    } catch {
      return false;
    }
  }

  of(userId) {
    const rows = this.#statements.of.all(userId);
    const total = rows.reduce((sum, row) => sum + Number(row.uses), 0);
    const requests = rows.filter((row) => REQUEST_COMMANDS.includes(row.command)).reduce((sum, row) => sum + Number(row.uses), 0);
    return {
      total,
      requests,
      favorite: rows[0] ? { command: rows[0].command, uses: Number(rows[0].uses) } : null,
      top: rows.slice(0, TOP_COMMANDS).map((row) => ({ command: row.command, uses: Number(row.uses) })),
      firstAt: rows.length ? Math.min(...rows.map((row) => Number(row.first_at))) : null,
      lastAt: rows.length ? Math.max(...rows.map((row) => Number(row.last_at))) : null,
      rank: total > 0 ? Number(this.#statements.rank.get(total).place) : null,
    };
  }

  clear(userId) {
    return Number(this.#statements.clear.run(userId).changes);
  }
}
