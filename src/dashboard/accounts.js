import { ActionError } from "./actions.js";
import { readEnv, writeEnv } from "./env-file.js";
import { TOKEN_PATTERN } from "./settings-schema.js";

const API = "https://discord.com/api/v9";
const CDN = "https://cdn.discordapp.com";
const MAX_EXTRA = 8;
const CHECK_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;
const SYNC_GAP_MS = 45_000;
const SYNC_JITTER_MS = 15_000;
const FIELD_GAP_MS = 4_000;

const SYNC_FIELDS = Object.freeze({ avatar: "photo de profil", banner: "bannière", name: "nom affiché", bio: "bio", pronouns: "pronoms" });

export function tokenTail(token) {
  return `…${String(token ?? "").slice(-4)}`;
}

function cleanToken(value) {
  return String(value ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

function extrasOf(values) {
  return String(values.EXTRA_TOKENS ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
}

function avatarOf(user, size = 64) {
  try {
    const url = user?.displayAvatarURL?.({ format: "png", size, dynamic: false });
    return typeof url === "string" && url.startsWith("https://") ? url : null;
  } catch {
    return null;
  }
}

function captchaOf(error) {
  return Boolean(error?.captcha) || /captcha/i.test(String(error?.message ?? ""));
}

export function createAccounts({
  fleet,
  envFile,
  backupDir,
  connect,
  disconnect,
  fetchImpl = (...args) => globalThis.fetch(...args),
  userAgent = () => null,
  log = () => {},
  gapMs = SYNC_GAP_MS,
  jitterMs = SYNC_JITTER_MS,
  fieldGapMs = FIELD_GAP_MS,
}) {
  const tokens = new Map();
  let job = null;
  let busy = false;

  function headers(token) {
    const agent = userAgent();
    return { authorization: token, accept: "application/json", ...(agent ? { "user-agent": agent } : {}) };
  }

  function workerAt(index) {
    const number = Number(index);
    const worker = Number.isInteger(number) ? fleet.workers.find((entry) => entry.index === number) : null;
    if (!worker) throw new ActionError("Compte introuvable.");
    return worker;
  }

  async function exclusive(work) {
    if (busy) throw new ActionError("Une autre opération sur les comptes est en cours : attends qu'elle finisse.");
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  }

  async function check(raw) {
    const token = cleanToken(raw);
    if (!TOKEN_PATTERN.test(token)) throw new ActionError("Ce n'est pas un token Discord : trois morceaux séparés par des points.");
    if ([...tokens.values()].includes(token)) throw new ActionError("Ce token est déjà branché.");
    let response;
    try {
      response = await fetchImpl(`${API}/users/@me`, { headers: headers(token), signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    } catch {
      throw new ActionError("Discord ne répond pas : réessaie dans un instant.");
    }
    if (response.status === 401 || response.status === 403) throw new ActionError("Token refusé par Discord : il est faux ou a expiré.");
    if (response.status === 429) throw new ActionError("Discord limite les essais : attends une minute.");
    if (!response.ok) throw new ActionError(`Discord a répondu ${response.status} : réessaie plus tard.`);
    const me = await response.json().catch(() => null);
    if (!me?.id) throw new ActionError("Réponse illisible de Discord.");
    if (me.bot) throw new ActionError("C'est le token d'un bot : il faut celui d'un compte.");
    const already = fleet.workers.find((worker) => worker.client.user?.id === me.id);
    if (already) throw new ActionError(`Ce compte est déjà branché (${already.label}).`);
    return { token, user: { id: String(me.id), username: me.username ?? null, name: me.global_name ?? me.username ?? null, nitro: Number(me.premium_type ?? 0) > 0 } };
  }

  async function download(url) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`image refusée (${response.status})`);
    const declared = Number(response.headers?.get?.("content-length") ?? 0);
    if (declared > MAX_DOWNLOAD_BYTES) throw new Error("image trop lourde");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_DOWNLOAD_BYTES) throw new Error("image trop lourde");
    return buffer;
  }

  async function modelOf(worker, fields) {
    const user = worker.client.user;
    if (!user) throw new ActionError(`${worker.label} n'est pas connecté.`);
    const profile = fields.some((field) => field === "banner" || field === "bio" || field === "pronouns")
      ? await Promise.resolve().then(() => user.getProfile?.()).catch(() => null)
      : null;
    const model = { label: worker.label };
    if (fields.includes("avatar")) {
      const animated = String(user.avatar ?? "").startsWith("a_");
      model.avatar = user.avatar ? { still: await download(`${CDN}/avatars/${user.id}/${user.avatar}.png?size=1024`), moving: animated ? await download(`${CDN}/avatars/${user.id}/${user.avatar}.gif?size=1024`) : null } : { still: null, moving: null };
    }
    if (fields.includes("banner")) {
      const hash = profile?.user_profile?.banner ?? profile?.user?.banner ?? user.banner ?? null;
      model.banner = hash ? await download(`${CDN}/banners/${user.id}/${hash}.${String(hash).startsWith("a_") ? "gif" : "png"}?size=1024`) : null;
    }
    if (fields.includes("name")) model.name = user.globalName ?? "";
    if (fields.includes("bio")) model.bio = String(profile?.user_profile?.bio ?? profile?.user?.bio ?? "");
    if (fields.includes("pronouns")) model.pronouns = String(profile?.user_profile?.pronouns ?? "");
    return model;
  }

  function pause(milliseconds) {
    return new Promise((resolve) => {
      const started = Date.now();
      const step = () => {
        if (job?.cancelled || Date.now() - started >= milliseconds) return resolve();
        setTimeout(step, Math.min(250, milliseconds)).unref?.();
      };
      step();
    });
  }

  async function apply(worker, model, fields, step) {
    const user = worker.client.user;
    const nitro = Number(user?.premiumType ?? 0) > 0;
    const actions = {
      avatar: () => user.setAvatar(nitro && model.avatar.moving ? model.avatar.moving : model.avatar.still),
      banner: () => (nitro ? user.setBanner(model.banner) : Promise.reject(Object.assign(new Error("Nitro demandé"), { skipped: true }))),
      name: () => user.setGlobalName(model.name),
      bio: () => user.setAboutMe(model.bio),
      pronouns: () => user.setPronouns(model.pronouns),
    };
    for (const [position, field] of fields.entries()) {
      if (job.cancelled) return;
      if (position > 0) await pause(fieldGapMs);
      try {
        await actions[field]();
        step.done.push(field);
      } catch (error) {
        if (captchaOf(error)) {
          job.cancelled = true;
          job.stopReason = `Discord demande un captcha pour ${worker.label} : connecte-toi une fois dans l'appli avec ce compte, puis relance la synchro.`;
          step.failed.push({ field, error: "captcha" });
          return;
        }
        step.failed.push({ field, error: error?.skipped ? String(error.message) : String(error?.message ?? error).slice(0, 140) });
      }
    }
  }

  async function runSync(model, targets, fields) {
    for (const [position, worker] of targets.entries()) {
      const step = job.steps[position];
      if (job.cancelled) break;
      if (position > 0) {
        const delay = gapMs + Math.floor(Math.random() * jitterMs);
        job.nextAt = Date.now() + delay;
        await pause(delay);
        job.nextAt = null;
        if (job.cancelled) break;
      }
      if (!fleet.workers.includes(worker) || !worker.client.user) {
        step.state = "absent";
        continue;
      }
      step.state = "en cours";
      await apply(worker, model, fields, step);
      step.state = step.failed.length ? (step.done.length ? "en partie" : "raté") : "fait";
      log("synchro du profil", `${worker.label} · ${step.done.map((field) => SYNC_FIELDS[field]).join(", ") || "rien"}`);
    }
    for (const step of job.steps) {
      if (step.state === "attente") step.state = "annulé";
    }
    job.running = false;
    job.finishedAt = Date.now();
  }

  return {
    fields: SYNC_FIELDS,
    register(worker, token) {
      tokens.set(worker, token);
    },
    forget(worker) {
      tokens.delete(worker);
    },
    list() {
      return fleet.workers.map((worker) => {
        const user = worker.client.user;
        return {
          index: worker.index,
          label: worker.label,
          main: worker.index === 0,
          id: user?.id ?? null,
          name: user?.globalName ?? user?.username ?? worker.label,
          handle: user?.username ?? null,
          avatar: avatarOf(user),
          online: Boolean(worker.client.isReady?.()),
          nitro: Number(user?.premiumType ?? 0) > 0,
          guilds: worker.client.guilds?.cache?.size ?? 0,
          tail: tokens.has(worker) ? tokenTail(tokens.get(worker)) : null,
        };
      });
    },
    async check(raw) {
      const { user } = await check(raw);
      return user;
    },
    add(raw) {
      return exclusive(async () => {
        const { token, user } = await check(raw);
        const current = await readEnv(envFile);
        const extras = extrasOf(current.values);
        if (extras.length >= MAX_EXTRA) throw new ActionError(`${MAX_EXTRA} comptes en plus au maximum.`);
        await writeEnv(envFile, { changes: new Map([["EXTRA_TOKENS", [...extras, token].join(",")]]), backupDir });
        try {
          const worker = await connect(token);
          tokens.set(worker, token);
          log("compte ajouté", `${worker.label} · ${user.username ?? user.id}`);
          return { worker, user };
        } catch (error) {
          const after = await readEnv(envFile);
          const kept = extrasOf(after.values).filter((entry) => entry !== token);
          await writeEnv(envFile, { changes: new Map([["EXTRA_TOKENS", kept.length ? kept.join(",") : null]]), backupDir });
          throw new ActionError(`Connexion impossible, token retiré du .env : ${String(error?.message ?? error).slice(0, 120)}`);
        }
      });
    },
    remove(index) {
      return exclusive(async () => {
        const worker = workerAt(index);
        if (worker.index === 0) throw new ActionError("Le compte principal ne se retire pas d'ici : change DISCORD_TOKEN dans les réglages.");
        if (job?.running) throw new ActionError("Une synchro du profil est en cours : arrête-la d'abord.");
        const token = tokens.get(worker);
        if (token) {
          const current = await readEnv(envFile);
          const extras = extrasOf(current.values);
          if (extras.includes(token)) {
            const kept = extras.filter((entry) => entry !== token);
            await writeEnv(envFile, { changes: new Map([["EXTRA_TOKENS", kept.length ? kept.join(",") : null]]), backupDir });
          }
        }
        tokens.delete(worker);
        await disconnect(worker);
        log("compte retiré", worker.label);
        return worker.label;
      });
    },
    async sync({ from, to = "all", fields }) {
      if (job?.running) throw new ActionError("Une synchro est déjà en cours.");
      const chosen = [...new Set(Array.isArray(fields) ? fields : [])].filter((field) => Object.hasOwn(SYNC_FIELDS, field));
      if (!chosen.length) throw new ActionError("Choisis au moins une chose à copier.");
      const source = workerAt(from);
      const wanted = to === "all" ? null : new Set((Array.isArray(to) ? to : [to]).map(Number));
      const targets = fleet.workers.filter((worker) => worker !== source && worker.client.user && (!wanted || wanted.has(worker.index)));
      if (!targets.length) throw new ActionError("Aucun autre compte connecté à mettre à jour.");
      let model;
      try {
        model = await modelOf(source, chosen);
      } catch (error) {
        if (error instanceof ActionError) throw error;
        throw new ActionError(`Profil du modèle illisible : ${String(error?.message ?? error).slice(0, 120)}`);
      }
      job = {
        running: true,
        cancelled: false,
        stopReason: null,
        from: source.label,
        fields: chosen,
        startedAt: Date.now(),
        finishedAt: null,
        nextAt: null,
        steps: targets.map((worker) => ({ label: worker.label, state: "attente", done: [], failed: [] })),
      };
      log("synchro du profil lancée", `${source.label} → ${targets.length} compte${targets.length > 1 ? "s" : ""} · ${chosen.map((field) => SYNC_FIELDS[field]).join(", ")}`);
      void runSync(model, targets, chosen).catch((error) => {
        job.running = false;
        job.finishedAt = Date.now();
        job.stopReason = String(error?.message ?? error).slice(0, 140);
      });
      const minutes = Math.ceil(((targets.length - 1) * (gapMs + jitterMs / 2)) / 60_000);
      return { targets: targets.length, minutes };
    },
    stopSync() {
      if (!job?.running) throw new ActionError("Aucune synchro en cours.");
      job.cancelled = true;
      job.stopReason ??= "arrêtée depuis le panneau";
      return true;
    },
    syncState() {
      if (!job) return null;
      const { cancelled, ...rest } = job;
      return { ...rest, cancelled, steps: job.steps.map((step) => ({ ...step, done: [...step.done], failed: step.failed.map((entry) => ({ ...entry })) })) };
    },
  };
}
