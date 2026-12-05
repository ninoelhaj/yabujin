import { FFMPEG_SETUP, LAUNCH_VALUES } from "./env.js";
import { execFile, spawn } from "node:child_process";
import { appendFile, mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { adminCommands } from "./commands/admin.js";
import { nameCommands } from "./commands/names.js";
import { noteCommands } from "./commands/notes.js";
import { playbackCommands } from "./commands/playback.js";
import { ROOT, config } from "./config.js";
import { Resolver } from "./media/resolver.js";
import { TikTokCatalog } from "./media/tiktok-feed.js";
import { chooseEncoder } from "./media/encoders.js";
import { sweepVisuals } from "./media/visual.js";
import { createActions } from "./dashboard/actions.js";
import { Journal } from "./dashboard/journal.js";
import { createPreviews } from "./dashboard/previews.js";
import { createLibrary } from "./dashboard/library.js";
import { createDashboard } from "./dashboard/server.js";
import { createSettings } from "./dashboard/settings.js";
import { FIELDS } from "./dashboard/settings-schema.js";
import { createStateReader } from "./dashboard/state.js";
import { openDatabase } from "./db.js";
import { Fleet } from "./fleet.js";
import { Joiner } from "./joiner.js";
import { listenConsole } from "./ui/console-input.js";
import { NameBook } from "./names.js";
import { NoteBook } from "./notes.js";
import { UsageBook } from "./usage.js";
import { BotProfile } from "./profile.js";
import { createRouter } from "./router.js";
import { AccessControl } from "./security/access.js";
import { SpamGuard } from "./security/guard.js";
import { warmAnimations } from "./ui/animate.js";
import { PROFILE_THEMES, STILL_THEMES } from "./ui/cards.js";
import { closeLaque, laqueAvailable, warmLaque } from "./ui/laque/engine.js";
import { loadPage, pageReady } from "./ui/page-card.js";
import { OwnerConsole } from "./ui/console.js";
import { createWorker } from "./worker.js";

const started = Date.now();
const journal = new Journal();
const screen = new OwnerConsole(process.stdout, { journal });
const EXIT_SETUP = 2;
const EXIT_RETRY = 1;
const EXIT_RESTART = 3;
const CRASH_LOG = path.join(config.dataDir, "crash.log");
const CRASH_LOG_MAX_BYTES = 2 * 1024 * 1024;
const SHUTDOWN_WAIT_MS = 5_000;
const BENIGN_STREAM_ERRORS = new Set(["EPIPE", "ECONNRESET", "ERR_STREAM_DESTROYED", "ERR_STREAM_PREMATURE_CLOSE", "ABORT_ERR"]);

function remember(kind, error) {
  const line = `${new Date().toISOString()} ${kind} ${error?.stack ?? error}\n`;
  mkdir(path.dirname(CRASH_LOG), { recursive: true })
    .then(() => stat(CRASH_LOG).catch(() => null))
    .then((info) => (info && info.size > CRASH_LOG_MAX_BYTES ? rename(CRASH_LOG, `${CRASH_LOG}.1`).catch(() => {}) : null))
    .then(() => appendFile(CRASH_LOG, line))
    .catch(() => {});
}

function rescue(kind, error) {
  if (BENIGN_STREAM_ERRORS.has(error?.code) || error?.name === "AbortError") {
    return;
  }
  remember(kind, error);
  screen.event("error", "système", "erreur rattrapée", String(error?.message ?? error).slice(0, 160), "error");
}

process.on("uncaughtException", (error) => rescue("exception", error));
process.on("unhandledRejection", (error) => rescue("promesse", error));

function run(binary, flag) {
  return new Promise((resolve) => {
    execFile(binary, [flag], { timeout: 15_000, windowsHide: true }, (error, stdout) => resolve(error ? null : String(stdout)));
  });
}

screen.banner("Console owner");
screen.section("Démarrage");

if (!config.token) {
  screen.step("token", "fail", "DISCORD_TOKEN manquant dans .env");
  process.exit(EXIT_SETUP);
}
screen.step("token", "ok", "trouvé dans .env");

void sweepVisuals();
const resolver = new Resolver(config.media);
const [ffmpegVersion, hasYtDlp, videoEncoder] = await Promise.all([
  run(config.media.ffmpegPath, "-version"),
  resolver.init(),
  chooseEncoder({ ffmpegPath: config.media.ffmpegPath, preference: config.media.videoEncoder, preset: config.media.videoPreset }),
]);
for (const folder of FFMPEG_SETUP.stale) {
  screen.step("PATH", "warn", `dossier ffmpeg disparu (mise à jour winget ?) : ${folder}`);
}
if (!ffmpegVersion) {
  screen.step("ffmpeg", "fail", FFMPEG_SETUP.path
    ? `${FFMPEG_SETUP.path} ne répond pas : réinstalle-le (winget install Gyan.FFmpeg)`
    : "introuvable : winget install Gyan.FFmpeg, ou chemin complet dans FFMPEG_PATH (.env)");
  process.exit(EXIT_SETUP);
}
const ffmpegLabel = /ffmpeg version (\S+)/.exec(ffmpegVersion)?.[1] ?? "présent";
screen.step("ffmpeg", "ok", FFMPEG_SETUP.fallback ? `${ffmpegLabel} · trouvé automatiquement (${FFMPEG_SETUP.origin})` : ffmpegLabel);
screen.step("encodeur", videoEncoder.hardware || config.media.videoEncoder === "software" ? "ok" : "warn", videoEncoder.label);
screen.step("extraction", hasYtDlp ? "ok" : "warn", hasYtDlp ? resolver.backend : "yt-dlp introuvable : fichiers locaux seulement");
if (resolver.attempts.length > 0 && !resolver.backend.startsWith("module Python")) {
  const report = path.join(config.dataDir, "diagnostic-python.txt");
  const lines = [
    `date : ${new Date().toISOString()}`,
    `utilisateur : ${process.env.USERNAME ?? "?"}`,
    `APPDATA : ${process.env.APPDATA ?? "?"}`,
    `LOCALAPPDATA : ${process.env.LOCALAPPDATA ?? "?"}`,
    `PYTHON* : ${Object.keys(process.env).filter((key) => key.toUpperCase().startsWith("PYTHON")).map((key) => `${key}=${process.env[key]}`).join(" | ") || "aucune"}`,
    "PATH (python) :",
    ...(process.env.PATH ?? "").split(";").filter((entry) => /python/i.test(entry)).map((entry) => `  ${entry}`),
    "essais :",
    ...resolver.attempts.map((attempt) => `  ${attempt.python}\n    ${attempt.failure}`),
  ];
  await mkdir(path.dirname(report), { recursive: true });
  await writeFile(report, `${lines.join("\n")}\n`);
  screen.info(`détails Python : data/diagnostic-python.txt`);
}

let database;
try {
  database = openDatabase({ file: config.databaseFile, accessFile: config.legacyAccessFile, notesFile: config.legacyNotesFile });
} catch (error) {
  screen.step("données", "fail", `base SQLite inaccessible : ${error.message}`);
  process.exit(EXIT_SETUP);
}
const { db, migrated } = database;
journal.attach(db);
const access = new AccessControl({ ownerIds: config.ownerIds, db });
await access.load();
const notes = new NoteBook({
  db,
  mediaDir: config.noteMediaDir,
  maxPerUser: config.limits.maxNotesPerUser,
  maxLength: config.limits.maxNoteLength,
  maxImages: config.limits.maxNoteImages,
});
const names = new NameBook({ db });
const usage = new UsageBook({ db });
screen.step("données", "ok", `SQLite · ${access.whitelistEntries().length} wl · ${access.blacklistEntries().length} bl · ${notes.count} notes · ${notes.imageCount} images · ${names.peopleCount} profils`);
if (migrated.folded > 0) {
  screen.info(`recherche de pseudos : ${migrated.folded} noms préparés (une seule fois)`);
}
const imported = migrated.whitelist + migrated.blacklist + migrated.notes;
if (imported > 0) {
  screen.info(`anciens fichiers JSON importés : ${migrated.whitelist} wl · ${migrated.blacklist} bl · ${migrated.notes} notes`);
}

const fleet = new Fleet();
const botProfile = new BotProfile({ dir: config.profileDir });
const PROFILE_REFRESH_MS = 30 * 60_000;
const PROFILE_WAIT_MS = 5_000;
const LOGIN_GAP_MS = 2_500;
const guard = new SpamGuard(config.spam);
const tiktok = new TikTokCatalog({ db, sources: config.tiktok.sources, maxSeconds: config.tiktok.maxSeconds, newsSeconds: config.tiktok.newsSeconds, perProfile: config.tiktok.perProfile });
const shared = { config, resolver, tiktok, access, guard, notes, names, usage, screen, fleet, report: (kind, error) => rescue(kind, error) };
const route = createRouter(shared, [...playbackCommands, ...noteCommands, ...nameCommands, ...adminCommands]);

if (config.replyStyle === "image" && config.replyTheme === "laque") {
  const warming = Date.now();
  if (!laqueAvailable()) {
    screen.step("cartes", "warn", "Edge ou Chrome introuvable : cartes rouges fixes à la place du thème laque");
  } else {
    warmLaque({ animated: config.replyAnimation !== "off" })
      .then(() => screen.event("ok", "cartes", "thème laque prêt", `${((Date.now() - warming) / 1000).toFixed(1)} s`))
      .catch((error) => rescue("cartes laque", error));
  }
}

if (config.replyStyle === "image" && !STILL_THEMES.has(config.replyTheme) && config.replyAnimation !== "off") {
  const warming = Date.now();
  const readme = config.replyAnimation === "readme" && pageReady();
  (readme ? loadPage() : warmAnimations(config.replyTheme))
    .then(() => screen.event("ok", "cartes", readme ? "page README prête" : "mille-pattes prêt", `${((Date.now() - warming) / 1000).toFixed(1)} s`))
    .catch((error) => rescue("animation", error));
}

function knownProfiles(client) {
  const pairs = [];
  const covered = new Set();
  for (const guild of client.guilds.cache.values()) {
    for (const member of guild.members.cache.values()) {
      if (member.user) {
        pairs.push([member.user, member]);
        covered.add(member.user.id);
      }
    }
  }
  for (const user of client.users.cache.values()) {
    if (!covered.has(user.id)) {
      pairs.push([user, null]);
    }
  }
  return pairs;
}

function refreshProfile() {
  const primary = fleet.primary?.client;
  if (!primary?.user) {
    return Promise.resolve(botProfile.current);
  }
  return botProfile.refresh(primary).catch((error) => {
    rescue("profil", error);
    return botProfile.current;
  });
}

function wire(worker) {
  const { client } = worker;
  client.on("invalidated", () => {
    screen.event("error", "discord", `session invalidée · compte ${worker.index + 1}`, "redémarrage propre dans 2 s", "error");
    setTimeout(() => void shutdown(EXIT_RETRY), 2_000);
  });
  client.on("messageCreate", (message) => {
    if (!fleet.claim(message.id)) {
      return;
    }
    if (message.author && !message.webhookId) {
      names.record(message.author, message.member ?? null);
    }
    const target = fleet.pick(message) ?? worker;
    route(message, target).catch((error) => rescue("commande", error));
  });
  client.on("userUpdate", (before, after) => {
    if (before && !before.partial) {
      names.record(before);
    }
    names.record(after);
    if (worker.index === 0 && after?.id === client.user?.id && PROFILE_THEMES.has(config.replyTheme)) {
      void refreshProfile();
    }
  });
  client.on("guildMemberUpdate", (before, after) => {
    if (before?.user && !before.partial) {
      names.record(before.user, before);
    }
    if (after?.user) {
      names.record(after.user, after);
    }
  });
  client.on("guildMemberAdd", (member) => member?.user && names.record(member.user, member));
  client.on("voiceStateUpdate", (_before, after) => after?.member?.user && names.record(after.member.user, after.member));
}

function waitReady(client) {
  return new Promise((resolve) => {
    if (client.isReady?.()) {
      resolve();
    } else {
      client.once("ready", () => resolve());
    }
  });
}

let dashboard = null;
let stateReader = null;

function openInBrowser(url) {
  const [command, args] = process.platform === "win32" ? ["explorer.exe", [url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
  } catch {}
}

let closing = false;
async function shutdown(code = 0) {
  if (closing) {
    return;
  }
  closing = true;
  screen.section("Arrêt");
  screen.info("Nettoyage des messages et sauvegarde…");
  try {
    resolver.stop();
    closeLaque();
    await Promise.race([
      Promise.allSettled([dashboard?.stop(), ...fleet.workers.map((worker) => worker.stop()), access.flush(), notes.flush()]),
      new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS)),
    ]);
    stateReader?.stop();
    journal.detach();
    db.close();
  } catch (error) {
    remember("arrêt", error);
  } finally {
    process.exit(code);
  }
}

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
process.on("SIGHUP", () => shutdown());

if (config.tokens.length > 1) {
  screen.step("comptes", "ok", `${config.tokens.length} comptes synchronisés`);
}
for (const [index, token] of config.tokens.entries()) {
  const worker = createWorker({ index, token, shared, encoder: videoEncoder, profile: botProfile, rescue });
  fleet.add(worker);
  wire(worker);
  try {
    if (index > 0) {
      await new Promise((resolve) => setTimeout(resolve, LOGIN_GAP_MS));
    }
    await worker.login();
    await waitReady(worker.client);
    access.addOwner(worker.client.user.id);
    const groups = worker.client.channels.cache.filter((channel) => channel.type === "GROUP_DM").size;
    screen.step(config.tokens.length > 1 ? `compte ${index + 1}` : "connexion", "ok", `${worker.client.user.tag} · ${worker.client.guilds.cache.size} serveurs · ${groups} groupes`);
    const status = await worker.startPresence();
    if (status?.changed) {
      screen.step("statut", "ok", `${worker.client.user.username} : ${status.saved ?? "inconnu"} → ${config.presence.status} (sinon la présence reste cachée)`);
    } else if (status?.failed) {
      screen.step("statut", "warn", `${worker.client.user.username} : statut non modifié, la présence peut rester cachée`);
    }
  } catch (error) {
    const invalid = error?.code === "TOKEN_INVALID" || /invalid token|401|unauthorized/i.test(String(error?.message));
    const label = config.tokens.length > 1 ? `compte ${index + 1}` : "connexion";
    if (index === 0) {
      screen.step(label, "fail", invalid ? "token refusé par Discord : vérifie DISCORD_TOKEN" : `connexion impossible : ${error.message}`);
      process.exit(invalid ? EXIT_SETUP : EXIT_RETRY);
    }
    screen.step(label, "warn", invalid ? "token refusé par Discord : vérifie EXTRA_TOKENS" : `connexion impossible : ${error.message}`);
    fleet.workers.splice(fleet.workers.indexOf(worker), 1);
    void worker.stop().catch((stopError) => rescue("connexion", stopError));
  }
}

if (PROFILE_THEMES.has(config.replyTheme)) {
  const profile = await Promise.race([refreshProfile(), new Promise((resolve) => setTimeout(() => resolve(null), PROFILE_WAIT_MS))]);
  const current = profile ?? botProfile.current;
  screen.step("profil", current.banner ? "ok" : "warn", `${current.banner ? "bannière" : "sans bannière"} · thème ${current.colors.join(" → ")}`);
  setInterval(refreshProfile, PROFILE_REFRESH_MS).unref();
}
let recorded = 0;
try {
  for (const worker of fleet.workers) {
    recorded += names.recordMany(knownProfiles(worker.client));
  }
} catch (error) {
  rescue("prevnames", error);
}
screen.step("prevnames", "ok", `${recorded} profils relevés · ${names.peopleCount} suivis`);
if (config.presence.enabled) {
  screen.step("présence", "ok", config.presence.appId ? "écoute en cours avec pochette et bouton" : "écoute en cours (PRESENCE_APP_ID pour les pochettes)");
}
screen.step("prêt", "ok", `préfixe « ${config.commandPrefix.trim()} » · ${((Date.now() - started) / 1000).toFixed(1)} s`);

const launchedByWindow = process.env.YABUJIN_FENETRE === "1";
if (config.dashboard.enabled) {
  stateReader = createStateReader({
    config, fleet, access, guard, notes, names, started,
    databaseFile: config.databaseFile,
    versions: { ffmpeg: ffmpegLabel, extractor: hasYtDlp ? resolver.backend : null, encoder: videoEncoder.label, hardware: Boolean(videoEncoder.hardware) },
  });
  const library = createLibrary({
    roots: [{ id: "musique", label: "Dossier Musique", dir: config.dashboard.musicDir }],
    uploadDir: config.dashboard.uploadDir,
  });
  const panel = createDashboard({
    library,
    port: config.dashboard.port,
    keyFile: config.dashboard.keyFile,
    logoFile: config.dashboard.logoFile,
    state: stateReader,
    journal,
    actions: createActions({
      fleet, access, guard, screen, maxVolume: config.limits.maxVolume,
      resolver, library, limits: config.limits, ownerIds: config.ownerIds, allowedGuildIds: config.allowedGuildIds, privateCalls: config.allowPrivateCalls,
      restart: launchedByWindow ? () => setTimeout(() => void shutdown(EXIT_RESTART), 400) : null,
    }),
    settings: createSettings({
      envFile: path.join(ROOT, ".env"),
      backupDir: path.join(config.dataDir, "env-backups"),
      startupEnv: Object.fromEntries(FIELDS.map((field) => [field.key, Object.hasOwn(LAUNCH_VALUES, field.key) ? LAUNCH_VALUES[field.key] : process.env[field.key]])),
    }),
    previews: createPreviews({
      assetsDir: path.join(ROOT, "assets"),
      context: () => {
        const primary = fleet.primary;
        return primary ? { ...primary.cardContext, selfId: () => primary.client.user?.id ?? null } : null;
      },
    }),
    canRestart: launchedByWindow,
    onError: (error) => rescue("dashboard", error),
  });
  try {
    await panel.start();
    dashboard = panel;
    screen.step("dashboard", "ok", `http://127.0.0.1:${config.dashboard.port} · lien avec clé ci-dessous (tape « dashboard » pour l'ouvrir)`);
    screen.privately(panel.url);
    if (config.dashboard.open) openInBrowser(panel.url);
  } catch (error) {
    stateReader.stop();
    stateReader = null;
    screen.step("dashboard", "warn", error?.code === "EADDRINUSE" ? `port ${config.dashboard.port} déjà pris : change DASHBOARD_PORT ou ferme l'autre Yabujin` : `indisponible : ${error?.message ?? error}`);
  }
}

const joiner = new Joiner({ fleet, db, gapMs: config.join.gapSeconds * 1000, dailyLimit: config.join.dailyLimit });
const tell = (kind, text) => {
  if (kind === "info") {
    screen.info(text);
  } else {
    screen.event(kind, "invitation", text, "", kind === "ok" ? "normal" : kind);
  }
};
const consoleCommands = {
  aide() {
    screen.info("dashboard · ouvre le panneau web dans ton navigateur");
    screen.info("comptes · liste des comptes avec leur numéro");
    screen.info("presence · ce que chaque compte affiche sur Discord (pochette, boutons)");
    screen.info("join <lien> [numéros|tous] · ex. join discord.gg/abc123 1 3 (sans numéro : tous)");
  },
  comptes() {
    for (const worker of fleet.workers) {
      const where = worker.player.channelId ? `en vocal · ${worker.client.channels.cache.get(worker.player.channelId)?.name ?? "appel"}` : "libre";
      screen.info(`${worker.index + 1} · ${worker.client.user?.username ?? "?"} · ${worker.client.guilds.cache.size} serveurs · ${where}`);
    }
  },
  presence() {
    if (!config.presence.enabled) {
      screen.info("présence désactivée (PRESENCE=false dans .env)");
      return;
    }
    for (const worker of fleet.workers) {
      screen.info(`${worker.index + 1} · ${worker.client.user?.username ?? "?"} · ${worker.presence.describe()}`);
    }
  },
  dashboard() {
    if (!dashboard) {
      screen.info(config.dashboard.enabled ? "dashboard indisponible : regarde l'étape « dashboard » au démarrage" : "dashboard coupé (DASHBOARD=false dans .env)");
      return;
    }
    screen.privately(dashboard.url);
    openInBrowser(dashboard.url);
  },
  async join(args) {
    if (args.length === 0) {
      screen.info("join <lien> [numéros|tous] · ex. join discord.gg/abc123 1 3");
      return;
    }
    await joiner.join(args[0], args.slice(1), tell);
  },
};
consoleCommands.rejoindre = consoleCommands.join;
consoleCommands["présence"] = consoleCommands.presence;
if (listenConsole({ screen, commands: consoleCommands })) {
  screen.step("console", "ok", "tape « aide » ici : dashboard, comptes, presence, join <lien> [numéros|tous]");
}
screen.section("Activité");
