export const BUCKET_MS = 10 * 60_000;
export const ACTIVITY_KINDS = ["command", "play", "warn", "error"];

const MAX_ENTRIES = 600;
const KEEP_MS = 7 * 86_400_000;
const PRUNE_EVERY_MS = 60 * 60_000;

export function kindOf(icon, tone) {
  if (tone === "error" || icon === "error" || icon === "ban") return "error";
  if (icon === "command") return "command";
  if (icon === "music" || icon === "video") return "play";
  if (tone === "warn" || icon === "warn" || icon === "lock") return "warn";
  if (icon === "voice" || icon === "leave") return "voice";
  return "info";
}

function text(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export class Journal {
  #entries = [];
  #listeners = new Set();
  #sequence = 0;
  #buckets = new Map();
  #revision = 0;
  #queries = null;
  #pending = [];
  #pruneTimer = null;
  #now;

  constructor({ now = Date.now } = {}) {
    this.#now = now;
  }

  get revision() {
    return this.#revision;
  }

  attach(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS dashboard_activity (
      bucket INTEGER NOT NULL,
      kind TEXT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (bucket, kind)
    )`);
    this.#queries = {
      bump: db.prepare(`INSERT INTO dashboard_activity (bucket, kind, count) VALUES (?, ?, 1)
        ON CONFLICT (bucket, kind) DO UPDATE SET count = count + 1`),
      load: db.prepare("SELECT bucket, kind, count FROM dashboard_activity WHERE bucket >= ?"),
      prune: db.prepare("DELETE FROM dashboard_activity WHERE bucket < ?"),
    };
    const oldest = this.#oldestBucket();
    this.#queries.prune.run(oldest);
    const early = this.#buckets;
    this.#buckets = new Map();
    for (const row of this.#queries.load.all(oldest)) {
      this.#add(Number(row.bucket), row.kind, Number(row.count));
    }
    for (const [bucket, counts] of early) {
      for (const [kind, count] of Object.entries(counts)) {
        this.#add(bucket, kind, count);
      }
    }
    for (const [bucket, kind] of this.#pending.splice(0)) {
      this.#persist(bucket, kind);
    }
    this.#pruneTimer = setInterval(() => this.#prune(), PRUNE_EVERY_MS);
    this.#pruneTimer.unref();
    this.#revision += 1;
  }

  detach() {
    clearInterval(this.#pruneTimer);
    this.#pruneTimer = null;
    this.#queries = null;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  record({ icon = "info", who = "", action = "", detail = "", tone = "normal" }) {
    const at = this.#now();
    const kind = kindOf(icon, tone);
    const entry = {
      id: ++this.#sequence,
      at,
      kind,
      icon: text(icon, 16),
      who: text(who, 60),
      action: text(action, 160),
      detail: text(detail, 240),
    };
    this.#entries.push(entry);
    if (this.#entries.length > MAX_ENTRIES) this.#entries.splice(0, this.#entries.length - MAX_ENTRIES);
    if (ACTIVITY_KINDS.includes(kind)) {
      const bucket = Math.floor(at / BUCKET_MS) * BUCKET_MS;
      this.#add(bucket, kind, 1);
      if (this.#queries) this.#persist(bucket, kind);
      else this.#pending.push([bucket, kind]);
      this.#revision += 1;
    }
    for (const listener of this.#listeners) {
      try {
        listener(entry);
      } catch {}
    }
    return entry;
  }

  recent(limit = MAX_ENTRIES) {
    return this.#entries.slice(-limit);
  }

  activity() {
    const now = this.#now();
    const last = Math.floor(now / BUCKET_MS) * BUCKET_MS;
    const start = last - KEEP_MS + BUCKET_MS;
    const size = KEEP_MS / BUCKET_MS;
    const series = Object.fromEntries(ACTIVITY_KINDS.map((kind) => [kind, new Array(size).fill(0)]));
    for (const [bucket, counts] of this.#buckets) {
      const index = (bucket - start) / BUCKET_MS;
      if (!Number.isInteger(index) || index < 0 || index >= size) continue;
      for (const kind of ACTIVITY_KINDS) series[kind][index] = counts[kind] ?? 0;
    }
    return { start, bucketMs: BUCKET_MS, now, series };
  }

  #oldestBucket() {
    return Math.floor((this.#now() - KEEP_MS) / BUCKET_MS) * BUCKET_MS;
  }

  #add(bucket, kind, count) {
    if (!ACTIVITY_KINDS.includes(kind)) return;
    const counts = this.#buckets.get(bucket) ?? {};
    counts[kind] = (counts[kind] ?? 0) + count;
    this.#buckets.set(bucket, counts);
  }

  #persist(bucket, kind) {
    try {
      this.#queries.bump.run(bucket, kind);
    } catch {}
  }

  #prune() {
    const oldest = this.#oldestBucket();
    for (const bucket of this.#buckets.keys()) {
      if (bucket < oldest) this.#buckets.delete(bucket);
    }
    try {
      this.#queries?.prune.run(oldest);
    } catch {}
  }
}
