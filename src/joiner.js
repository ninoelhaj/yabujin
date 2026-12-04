const CODE = /^[A-Za-z0-9-]{2,32}$/;
const LINK = /(?:discord(?:app)?\.com\/invite|discord\.gg)\/([A-Za-z0-9-]{2,32})/i;
const DAY_MS = 86_400_000;

export function inviteCode(text) {
  const value = String(text ?? "").trim();
  const code = LINK.exec(value)?.[1] ?? value;
  return CODE.test(code) ? code : null;
}

function isCaptcha(error) {
  return /captcha/i.test(`${error?.message} ${error?.code} ${JSON.stringify(error?.captcha ?? "")}`);
}

function isRateLimit(error) {
  return error?.status === 429 || error?.httpStatus === 429 || /rate ?limit/i.test(String(error?.message));
}

export function pickAccounts(fleet, selection) {
  const words = selection.flatMap((part) => String(part).split(/[,\s]+/)).filter(Boolean).map((word) => word.toLowerCase());
  if (words.length === 0 || words.some((word) => word === "tous" || word === "all")) {
    return { workers: [...fleet.workers], unknown: [] };
  }
  const workers = [];
  const unknown = [];
  for (const word of words) {
    const worker = fleet.workers.find((candidate) => String(candidate.index + 1) === word);
    if (!worker) {
      unknown.push(word);
    } else if (!workers.includes(worker)) {
      workers.push(worker);
    }
  }
  return { workers, unknown };
}

export class Joiner {
  #fleet;
  #db;
  #gapMs;
  #dailyLimit;
  #sleep;
  #busy = false;

  constructor({ fleet, db, gapMs, dailyLimit, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
    this.#fleet = fleet;
    this.#db = db;
    this.#gapMs = gapMs;
    this.#dailyLimit = dailyLimit;
    this.#sleep = sleep;
  }

  #key(userId) {
    return `joins:${userId}:${Math.floor(Date.now() / DAY_MS)}`;
  }

  #joinsToday(userId) {
    const row = this.#db.prepare("SELECT value FROM meta WHERE key = ?").get(this.#key(userId));
    return Number(row?.value ?? 0);
  }

  #count(userId) {
    this.#db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(this.#key(userId), String(this.#joinsToday(userId) + 1));
  }

  get busy() {
    return this.#busy;
  }

  async #joinOne(worker, code) {
    const client = worker.client;
    if (!client.user) {
      return { text: "pas connecté" };
    }
    let invite;
    try {
      invite = await client.fetchInvite(code);
    } catch (error) {
      if (isRateLimit(error)) {
        return { stop: true, text: "Discord ralentit les requêtes : réessaie plus tard" };
      }
      return { stop: true, text: "invitation invalide ou expirée" };
    }
    const place = invite.guild?.name ?? invite.channel?.name ?? "le groupe";
    if ((invite.guild?.id && client.guilds.cache.has(invite.guild.id)) || client.channels.cache.has(invite.channelId)) {
      return { text: `déjà sur ${place}` };
    }
    if (this.#joinsToday(client.user.id) >= this.#dailyLimit) {
      return { text: `limite du jour atteinte (${this.#dailyLimit} serveurs) : réessaie demain` };
    }
    try {
      await client.acceptInvite(code);
      this.#count(client.user.id);
      return { ok: true, text: `a rejoint ${place}` };
    } catch (error) {
      if (isCaptcha(error)) {
        return { stop: true, text: "Discord demande un captcha : rejoins à la main dans l'appli Discord, je n'insiste pas" };
      }
      if (isRateLimit(error)) {
        return { stop: true, text: "Discord ralentit les requêtes : réessaie plus tard" };
      }
      return { text: `refusé : ${String(error?.message ?? error).slice(0, 120)}` };
    }
  }

  async join(text, selection, report) {
    if (this.#busy) {
      report("warn", "une invitation est déjà en cours, attends qu'elle finisse");
      return [];
    }
    const code = inviteCode(text);
    if (!code) {
      report("error", "lien d'invitation invalide (exemple : discord.gg/abc123)");
      return [];
    }
    const { workers, unknown } = pickAccounts(this.#fleet, selection);
    if (unknown.length) {
      report("warn", `comptes inconnus ignorés : ${unknown.join(", ")} (tape « comptes » pour la liste)`);
    }
    if (workers.length === 0) {
      report("error", "aucun compte choisi");
      return [];
    }
    this.#busy = true;
    const results = [];
    try {
      for (const [position, worker] of workers.entries()) {
        if (position > 0) {
          report("info", `pause de ${Math.round(this.#gapMs / 1000)} s avant le compte ${worker.index + 1}`);
          await this.#sleep(this.#gapMs);
        }
        const result = await this.#joinOne(worker, code);
        results.push({ worker, ...result });
        report(result.ok ? "ok" : result.stop ? "error" : "warn", `compte ${worker.index + 1} (${worker.client.user?.username ?? "?"}) : ${result.text}`);
        if (result.stop) {
          if (position < workers.length - 1) {
            report("warn", "arrêt : les comptes suivants ne tentent pas");
          }
          break;
        }
      }
    } finally {
      this.#busy = false;
    }
    return results;
  }
}
