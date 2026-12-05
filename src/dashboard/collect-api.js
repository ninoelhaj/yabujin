import { nameLabel } from "../fold.js";
import { CollectError } from "../names.js";
import { createdAt } from "../person.js";
import { ActionError } from "./actions.js";

const SNOWFLAKE = /^\d{15,21}$/;
const STATS_TTL_MS = 60_000;
const RECENT_DEFAULT = 40;
const RECENT_MAX = 120;

function webAvatar(user) {
  try {
    const url = user?.displayAvatarURL?.({ format: "png", size: 64, dynamic: false });
    return typeof url === "string" && /^https:\/\/[^\s]+$/i.test(url) ? url : null;
  } catch {
    return null;
  }
}

function entryOf(row) {
  return {
    kind: row.kind,
    value: row.value,
    label: nameLabel(row.value, 48),
    scopeName: row.scopeName ? nameLabel(row.scopeName, 48) : null,
    source: row.source ?? null,
    firstSeen: row.firstSeen,
    lastSeen: row.lastSeen,
  };
}

export function createCollectApi({ names, fleet }) {
  let stats = null;
  let statsAt = 0;

  function cachedUser(id) {
    for (const worker of fleet?.workers ?? []) {
      const user = worker.client?.users?.cache?.get?.(id);
      if (user) return user;
    }
    return null;
  }

  function profile(id, history = null) {
    const user = cachedUser(id);
    const rows = history ?? names.history(id);
    const latest = (kind) => rows.find((entry) => entry.kind === kind)?.value ?? null;
    const name = user?.globalName ?? latest("display") ?? user?.username ?? latest("username");
    const handle = user?.username ?? latest("username");
    return { id, name: name ? nameLabel(name, 40) : null, handle: handle ? nameLabel(handle, 40) : null, avatar: webAvatar(user) };
  }

  function idOf(value) {
    const id = String(value ?? "").trim();
    if (!SNOWFLAKE.test(id)) throw new ActionError("ID Discord invalide : 15 à 21 chiffres.");
    return id;
  }

  function filtersOf(params) {
    return { q: params.get("q") ?? "", kind: params.get("kind") ?? "", source: params.get("source") ?? "", server: params.get("server") ?? "", period: params.get("period") ?? "" };
  }

  return {
    explore(params) {
      let found;
      try {
        found = names.explore(filtersOf(params), { page: params.get("page"), sort: params.get("sort") ?? "recent" });
      } catch (error) {
        if (error instanceof CollectError) throw new ActionError(error.message);
        throw error;
      }
      const known = new Map();
      return {
        ...found,
        rows: found.rows.map((row) => {
          if (!known.has(row.userId)) known.set(row.userId, { ...profile(row.userId), ignored: names.isIgnored(row.userId) });
          return { ...entryOf(row), id: row.id, userId: row.userId, server: row.scope || null, person: known.get(row.userId) };
        }),
        trash: names.trash,
      };
    },
    manage() {
      return {
        servers: names.servers().map((server) => ({ ...server, name: nameLabel(server.name, 48) })),
        ignored: names.ignored().map((entry) => ({ ...profile(entry.userId), addedAt: entry.addedAt })),
        trash: names.trash,
      };
    },
    person(params) {
      const id = idOf(params.get("id"));
      const history = names.history(id);
      if (!history.length && !cachedUser(id) && !names.isIgnored(id)) throw new ActionError("Aucun nom relevé pour cet ID.");
      const firstSeen = history.reduce((least, entry) => Math.min(least, entry.firstSeen), Infinity);
      const lastSeen = history.reduce((most, entry) => Math.max(most, entry.lastSeen), 0);
      return {
        ...profile(id, history),
        ignored: names.isIgnored(id),
        createdAt: createdAt(id),
        firstSeen: Number.isFinite(firstSeen) ? firstSeen : null,
        lastSeen: lastSeen || null,
        history: history.map(entryOf),
      };
    },
    recent(params) {
      const limit = Math.min(RECENT_MAX, Math.max(1, Number(params.get("limit")) || RECENT_DEFAULT));
      const known = new Map();
      return {
        rows: names.recent(limit).map((row) => {
          if (!known.has(row.userId)) known.set(row.userId, profile(row.userId));
          return { ...entryOf(row), person: known.get(row.userId) };
        }),
      };
    },
    stats() {
      const now = Date.now();
      if (!stats || now - statsAt > STATS_TTL_MS) {
        stats = { totals: names.totals(), daily: names.daily(14, now) };
        statsAt = now;
      }
      return stats;
    },
  };
}
