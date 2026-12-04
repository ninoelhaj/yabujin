const HOUR = 3_600_000;
const MINUTE = 60_000;
const OWNER_COOLDOWN_MS = 250;
const DUPLICATE_MS = 8_000;

function repeatKey(body) {
  const normalized = String(body ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return normalized.includes(" ") ? normalized : null;
}

export class SpamGuard {
  #settings;
  #history = new Map();
  #repeats = new Map();
  #mutedUntil = new Map();
  #strikes = new Map();
  #global = [];
  #sweeper;

  constructor(settings) {
    this.#settings = settings;
    this.#sweeper = setInterval(() => this.#sweep(), 5 * 60_000);
    this.#sweeper.unref();
  }

  get #memoryMs() {
    const { burstWindowMs, repeatWindowMs = MINUTE } = this.#settings;
    return Math.max(burstWindowMs, repeatWindowMs, MINUTE);
  }

  check(userId, isOwner, body = "") {
    const now = Date.now();
    const history = this.#history.get(userId) ?? [];
    const last = history.at(-1) ?? 0;

    if (isOwner) {
      if (now - last < OWNER_COOLDOWN_MS) {
        return { allowed: false };
      }
      this.#history.set(userId, [now]);
      return { allowed: true };
    }

    const mutedUntil = this.#mutedUntil.get(userId) ?? 0;
    if (mutedUntil > now) {
      return { allowed: false };
    }

    const { cooldownMs, burstLimit, burstWindowMs, minuteLimit = 15, repeatLimit = 3, repeatWindowMs = MINUTE } = this.#settings;
    const recent = history.filter((time) => now - time < this.#memoryMs);
    recent.push(now);
    this.#history.set(userId, recent);

    if (recent.filter((time) => now - time < burstWindowMs).length > burstLimit) {
      return this.#strike(userId, now, "rafale de commandes");
    }
    if (recent.filter((time) => now - time < MINUTE).length > minuteLimit) {
      return this.#strike(userId, now, "trop de commandes en une minute");
    }

    const key = repeatKey(body);
    if (key) {
      const repeats = (this.#repeats.get(userId) ?? []).filter((entry) => now - entry.time < repeatWindowMs);
      const same = repeats.filter((entry) => entry.key === key);
      repeats.push({ key, time: now });
      this.#repeats.set(userId, repeats);
      if (same.length + 1 >= repeatLimit) {
        return this.#strike(userId, now, "même commande répétée");
      }
      if (same.some((entry) => now - entry.time < DUPLICATE_MS)) {
        return { allowed: false, reason: "doublon ignoré" };
      }
    }

    if (now - last < cooldownMs) {
      return { allowed: false };
    }

    while (this.#global.length && now - this.#global[0] > 10_000) {
      this.#global.shift();
    }
    if (this.#global.length >= this.#settings.globalPerTenSeconds) {
      return { allowed: false };
    }
    this.#global.push(now);
    return { allowed: true };
  }

  isMuted(userId) {
    return (this.#mutedUntil.get(userId) ?? 0) > Date.now();
  }

  mutedEntries() {
    const now = Date.now();
    return [...this.#mutedUntil].filter(([, until]) => until > now).map(([id, until]) => ({ id, until }));
  }

  #strike(userId, now, why) {
    this.#history.delete(userId);
    this.#repeats.delete(userId);
    const since = now - this.#memoryMs;
    const strikes = (this.#strikes.get(userId) ?? []).filter((time) => now - time < HOUR);
    strikes.push(now);
    this.#strikes.set(userId, strikes);

    if (strikes.length >= this.#settings.strikesBeforeBan) {
      this.#strikes.delete(userId);
      this.#mutedUntil.delete(userId);
      return { allowed: false, notify: "ban", hours: this.#settings.autoBanHours, why, since };
    }

    const seconds = this.#settings.muteSeconds * 2 ** (strikes.length - 1);
    this.#mutedUntil.set(userId, now + seconds * 1000);
    return { allowed: false, notify: "mute", seconds, why, since };
  }

  reset(userId) {
    this.#history.delete(userId);
    this.#repeats.delete(userId);
    this.#mutedUntil.delete(userId);
    this.#strikes.delete(userId);
  }

  #sweep() {
    const now = Date.now();
    const memory = this.#memoryMs;
    for (const [userId, history] of this.#history) {
      if (now - (history.at(-1) ?? 0) > memory) {
        this.#history.delete(userId);
      }
    }
    for (const [userId, repeats] of this.#repeats) {
      if (now - (repeats.at(-1)?.time ?? 0) > memory) {
        this.#repeats.delete(userId);
      }
    }
    for (const [userId, until] of this.#mutedUntil) {
      if (until <= now) {
        this.#mutedUntil.delete(userId);
      }
    }
    for (const [userId, strikes] of this.#strikes) {
      if (now - (strikes.at(-1) ?? 0) > HOUR) {
        this.#strikes.delete(userId);
      }
    }
  }
}
