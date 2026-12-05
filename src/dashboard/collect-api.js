import { nameLabel } from "../fold.js";
import { createdAt } from "../person.js";
import { ActionError } from "./actions.js";

const SNOWFLAKE = /^\d{15,21}$/;
const STATS_TTL_MS = 60_000;
const MAX_QUERY = 80;
const MATCHES_SHOWN = 4;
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

  return {
    search(params) {
      const query = String(params.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
      if (SNOWFLAKE.test(query)) {
        const history = names.history(query);
        return { query, total: history.length ? 1 : 0, capped: false, people: history.length ? [{ ...profile(query, history), lastSeen: history[0].lastSeen, matches: history.slice(0, MATCHES_SHOWN).map(entryOf) }] : [] };
      }
      const found = names.search(query);
      if (!found) throw new ActionError("Tape au moins 2 lettres.");
      return {
        query,
        total: found.total,
        capped: found.capped,
        people: found.people.map((person) => ({ ...profile(person.userId), lastSeen: person.lastSeen, matches: person.matches.slice(0, MATCHES_SHOWN).map(entryOf) })),
      };
    },
    person(params) {
      const id = idOf(params.get("id"));
      const history = names.history(id);
      if (!history.length && !cachedUser(id)) throw new ActionError("Aucun nom relevé pour cet ID.");
      const firstSeen = history.reduce((least, entry) => Math.min(least, entry.firstSeen), Infinity);
      const lastSeen = history.reduce((most, entry) => Math.max(most, entry.lastSeen), 0);
      return {
        ...profile(id, history),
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
