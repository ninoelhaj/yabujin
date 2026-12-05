import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlib, gzipSync } from "node:zlib";
import { ActionError } from "./actions.js";
import { EnvFileError } from "./env-file.js";
import { BUCKET_MS } from "./journal.js";
import { SCHEMA } from "./settings.js";
import { SettingError } from "./settings-schema.js";
import { ImageError, MAX_IMAGE_BYTES } from "../images.js";
import { VAULT_IMAGE_BYTES, VaultError } from "../vault.js";
import { ZIP_MAX_BYTES, ZipWriter } from "../zip.js";

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "web");
const COOKIE = "yabujin_panel";
const COOKIE_MAX_AGE = 30 * 86_400;
const MAX_CLIENTS = 8;
const MAX_BODY_BYTES = 4_096;
const MAX_SETTINGS_BYTES = 16_384;
const IMAGE_CACHE = "private, max-age=3600";
const KNOWN_ROUTES = new Set(["/api/stream", "/api/action", "/api/logout", "/api/settings", "/api/preview/nfo", "/api/library", "/api/upload"]);
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;
const SNAPSHOT_MS = 2_000;
const PING_EVERY = 10;
const HISTORY = 300;
const KEY_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};
const FONT_DIR = path.join(WEB_DIR, "..", "..", "..", "assets", "fonts");
const FONTS = ["ClashDisplay-Semibold.ttf", "Satoshi-Regular.ttf", "Satoshi-Medium.ttf", "Satoshi-Bold.ttf", "Satoshi-Black.ttf", "AceRecords-Regular.ttf"];
const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

function same(left, right) {
  return timingSafeEqual(digest(left), digest(right));
}

function loadKey(file) {
  try {
    const stored = readFileSync(file, "utf8").trim();
    if (KEY_PATTERN.test(stored)) return stored;
  } catch {}
  const key = randomBytes(32).toString("base64url");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return key;
}

function cookieOf(request) {
  for (const part of String(request.headers.cookie ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === COOKIE) return part.slice(index + 1).trim();
  }
  return "";
}

async function listFiles(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(path.join(directory, entry.name), relative));
    else if (TYPES[path.extname(entry.name)]) files.push(relative);
  }
  return files;
}

function asset(body, type) {
  const compressible = !/^(?:image\/(?:png|webp)|font\/)/.test(type);
  return {
    body,
    type,
    etag: `"${createHash("sha1").update(body).digest("base64url").slice(0, 20)}"`,
    br: compressible ? brotliCompressSync(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: 10 } }) : null,
    gzip: compressible ? gzipSync(body, { level: 9 }) : null,
  };
}

async function loadAssets(logoFile) {
  const assets = new Map();
  for (const file of await listFiles(WEB_DIR)) {
    assets.set(`/assets/${file}`, asset(await readFile(path.join(WEB_DIR, file)), TYPES[path.extname(file)]));
  }
  for (const font of FONTS) {
    try {
      assets.set(`/assets/fonts/${font}`, asset(await readFile(path.join(FONT_DIR, font)), "font/ttf"));
    } catch {}
  }
  try {
    const { default: sharp } = await import("sharp");
    const logo = await sharp(logoFile).resize(128, 128, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    assets.set("/assets/logo.png", asset(logo, "image/png"));
  } catch {
    try {
      assets.set("/assets/logo.png", asset(await readFile(logoFile), "image/png"));
    } catch {}
  }
  return assets;
}

function event(name, data) {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function createDashboard({ port, keyFile, logoFile, state, actions, journal, settings = null, previews = null, library = null, collect = null, images = null, accounts = null, vault = null, canRestart = false, onError = () => {} }) {
  const key = loadKey(keyFile);
  const session = createHmac("sha256", key).update("yabujin-dashboard-session").digest("base64url");
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const clients = new Set();
  let assets = new Map();
  let server = null;
  let loop = null;
  let ticks = 0;
  let sentActivity = "";
  let unsubscribe = null;

  function headers(extra = {}) {
    return { ...SECURITY_HEADERS, ...extra };
  }

  function reply(response, status, body, type = "application/json; charset=utf-8", extra = {}) {
    const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    response.writeHead(status, headers({ "content-type": type, "cache-control": "no-store", ...extra }));
    response.end(payload);
  }

  function serveAsset(request, response, name) {
    const file = assets.get(name);
    if (!file) return reply(response, 404, { ok: false, error: "Introuvable." });
    if (request.headers["if-none-match"] === file.etag) {
      response.writeHead(304, headers({ etag: file.etag, "cache-control": "no-cache" }));
      return response.end();
    }
    const accepted = String(request.headers["accept-encoding"] ?? "");
    const encoding = file.br && /\bbr\b/.test(accepted) ? "br" : file.gzip && /\bgzip\b/.test(accepted) ? "gzip" : null;
    const body = encoding ? file[encoding] : file.body;
    response.writeHead(200, headers({
      "content-type": file.type,
      "content-length": body.length,
      "cache-control": "no-cache",
      etag: file.etag,
      vary: "accept-encoding",
      ...(encoding ? { "content-encoding": encoding } : {}),
    }));
    response.end(request.method === "HEAD" ? undefined : body);
  }

  function authorized(request) {
    const value = cookieOf(request);
    return Boolean(value) && same(value, session);
  }

  function broadcast(text) {
    for (const client of clients) {
      if (client.writableLength > MAX_BUFFERED_BYTES) {
        client.destroy();
        clients.delete(client);
        continue;
      }
      client.write(text);
    }
  }

  function snapshotEvent() {
    try {
      return event("snapshot", state.snapshot());
    } catch (error) {
      onError(error);
      return "";
    }
  }

  function activityEvent(force = false) {
    const stamp = `${journal.revision}:${Math.floor(Date.now() / BUCKET_MS)}`;
    if (!force && stamp === sentActivity) return "";
    sentActivity = stamp;
    return event("activity", journal.activity());
  }

  function pulse() {
    ticks += 1;
    const text = snapshotEvent() + activityEvent() + (ticks % PING_EVERY === 0 ? ": ping\n\n" : "");
    if (text) broadcast(text);
  }

  function startLoop() {
    if (loop) return;
    loop = setInterval(pulse, SNAPSHOT_MS);
    loop.unref();
  }

  function stopLoopIfIdle() {
    if (clients.size || !loop) return;
    clearInterval(loop);
    loop = null;
  }

  function openStream(request, response) {
    if (clients.size >= MAX_CLIENTS) return reply(response, 503, { ok: false, error: "Trop d'onglets ouverts." });
    request.socket.setTimeout(0);
    request.socket.setNoDelay(true);
    response.writeHead(200, headers({
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    }));
    response.write("retry: 3000\n\n");
    response.write(snapshotEvent() + event("history", journal.recent(HISTORY)) + event("activity", journal.activity()));
    clients.add(response);
    startLoop();
    const close = () => {
      clients.delete(response);
      stopLoopIfIdle();
    };
    request.once("close", close);
    response.once("error", close);
  }

  function readBody(request, limit = MAX_BODY_BYTES) {
    return readBytes(request, limit).then((buffer) => buffer.toString("utf8"));
  }

  function readBytes(request, limit) {
    return new Promise((resolve, reject) => {
      const declared = Number(request.headers["content-length"]);
      if (declared > limit) {
        reject(Object.assign(new Error("Requête trop lourde."), { status: 413 }));
        return;
      }
      const chunks = [];
      let size = 0;
      let refused = false;
      request.on("data", (chunk) => {
        if (refused) return;
        size += chunk.length;
        if (size > limit) {
          refused = true;
          chunks.length = 0;
          reject(Object.assign(new Error("Requête trop lourde."), { status: 413 }));
          return;
        }
        chunks.push(chunk);
      });
      request.once("end", () => {
        if (!refused) resolve(Buffer.concat(chunks, size));
      });
      request.once("error", reject);
    });
  }

  function sameOrigin(request) {
    const host = request.headers.host;
    const origin = request.headers.origin;
    const site = request.headers["sec-fetch-site"];
    return request.headers["x-yabujin"] === "1" && (!origin || origin === `http://${host}`) && (!site || site === "same-origin");
  }

  function refuseBody(request, response, status, error) {
    response.once("finish", () => request.destroy());
    reply(response, status, { ok: false, error }, undefined, { connection: "close" });
  }

  async function listLibrary(response) {
    try {
      reply(response, 200, { ok: true, folders: await library.list(), maxUploadBytes: library.maxUploadBytes });
    } catch (error) {
      onError(error);
      reply(response, 500, { ok: false, error: "Bibliothèque illisible, détail dans la console." });
    }
  }

  async function receiveUpload(request, response) {
    if (!sameOrigin(request)) return refuseBody(request, response, 403, "Requête refusée.");
    if (!/^application\/octet-stream\b/i.test(String(request.headers["content-type"] ?? ""))) {
      return refuseBody(request, response, 415, "Fichier attendu.");
    }
    let name;
    try {
      name = decodeURIComponent(String(request.headers["x-file-name"] ?? ""));
    } catch {
      return refuseBody(request, response, 400, "Nom de fichier illisible.");
    }
    try {
      const saved = await library.save(name, request, Number(request.headers["content-length"]));
      reply(response, 200, { ok: true, file: saved, message: `${saved.name} ajouté à la bibliothèque.` });
    } catch (error) {
      if (error instanceof ActionError) return refuseBody(request, response, 400, error.message);
      onError(error);
      refuseBody(request, response, 500, "Envoi interrompu.");
    }
  }

  async function readJson(request, response, limit) {
    if (!sameOrigin(request)) {
      reply(response, 403, { ok: false, error: "Requête refusée." });
      return null;
    }
    if (!/^application\/json\b/i.test(String(request.headers["content-type"] ?? ""))) {
      reply(response, 415, { ok: false, error: "JSON attendu." });
      return null;
    }
    try {
      const input = JSON.parse(await readBody(request, limit));
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("forme");
      return input;
    } catch (error) {
      if (error.status === 413) {
        response.once("finish", () => request.destroy());
        reply(response, 413, { ok: false, error: error.message }, undefined, { connection: "close" });
        return null;
      }
      reply(response, 400, { ok: false, error: "JSON invalide." });
      return null;
    }
  }

  async function runAction(request, response) {
    const input = await readJson(request, response, MAX_BODY_BYTES);
    if (!input) return;
    try {
      const message = await actions.run(input?.name, input?.payload);
      reply(response, 200, { ok: true, message });
      if (clients.size) broadcast(snapshotEvent());
    } catch (error) {
      if (error instanceof ActionError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Erreur interne, détail dans la console." });
    }
  }

  function readCollect(response, name, params) {
    try {
      reply(response, 200, { ok: true, ...collect[name](params) });
    } catch (error) {
      if (error instanceof ActionError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Base illisible, détail dans la console." });
    }
  }

  async function listImages(response) {
    try {
      reply(response, 200, { ok: true, slots: await images.list(), maxBytes: MAX_IMAGE_BYTES });
    } catch (error) {
      onError(error);
      reply(response, 500, { ok: false, error: "Images illisibles, détail dans la console." });
    }
  }

  async function imagePreview(request, response, id) {
    try {
      const body = await images.preview(id);
      response.writeHead(200, headers({ "content-type": "image/webp", "content-length": body.length, "cache-control": "no-store" }));
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      if (error instanceof ImageError) return reply(response, 404, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Aperçu indisponible." });
    }
  }

  async function receiveImage(request, response, id) {
    if (!sameOrigin(request)) return refuseBody(request, response, 403, "Requête refusée.");
    if (!/^application\/octet-stream\b/i.test(String(request.headers["content-type"] ?? ""))) {
      return refuseBody(request, response, 415, "Fichier attendu.");
    }
    let buffer;
    try {
      buffer = await readBytes(request, MAX_IMAGE_BYTES);
    } catch (error) {
      return refuseBody(request, response, error.status ?? 400, error.status === 413 ? `Image trop lourde : ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} Mo au plus.` : "Envoi interrompu.");
    }
    try {
      const saved = await images.save(id, buffer);
      const note = saved.warnings.length ? ` (${saved.warnings.join(", ")})` : "";
      reply(response, 200, { ok: true, saved, message: `${saved.label} remplacée : ${saved.width} × ${saved.height}${note}.` });
    } catch (error) {
      if (error instanceof ImageError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Enregistrement impossible, détail dans la console." });
    }
  }

  function readVault(response, name, params) {
    try {
      reply(response, 200, { ok: true, ...vault[name](params) });
    } catch (error) {
      if (error instanceof VaultError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Coffre illisible, détail dans la console." });
    }
  }

  async function serveVaultFile(request, response, ownerId, number, mini) {
    const body = await vault.file(ownerId, Number(number), mini).catch((error) => {
      onError(error);
      return null;
    });
    if (!body) return reply(response, 404, { ok: false, error: "Image introuvable." });
    response.writeHead(200, headers({ "content-type": "image/webp", "content-length": body.length, "cache-control": "private, max-age=86400" }));
    response.end(request.method === "HEAD" ? undefined : body);
  }

  async function exportVault(request, response, ownerId, params) {
    let plan;
    try {
      plan = vault.exportPlan(ownerId, params.get("category"));
    } catch (error) {
      if (error instanceof VaultError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      return reply(response, 500, { ok: false, error: "Export impossible, détail dans la console." });
    }
    if (!plan.items.length) return reply(response, 404, { ok: false, error: "Rien à exporter." });
    if (plan.bytes > ZIP_MAX_BYTES * 0.95) return reply(response, 413, { ok: false, error: "Coffre trop gros pour une seule archive : exporte une catégorie à la fois." });
    response.writeHead(200, headers({ "content-type": "application/zip", "content-disposition": `attachment; filename="${plan.fileName}"`, "cache-control": "no-store" }));
    if (request.method === "HEAD") return response.end();
    const write = (chunk) => new Promise((resolve, reject) => {
      if (response.destroyed || response.writableEnded) return reject(new Error("téléchargement interrompu"));
      if (response.write(chunk)) return resolve();
      const done = () => {
        response.off("close", fail);
        resolve();
      };
      const fail = () => {
        response.off("drain", done);
        reject(new Error("téléchargement interrompu"));
      };
      response.once("drain", done);
      response.once("close", fail);
    });
    const writer = new ZipWriter(write);
    try {
      for await (const entry of plan.entries()) {
        await writer.add(entry.name, entry.data, entry);
      }
      await writer.finish();
      response.end();
    } catch (error) {
      if (!/interrompu/.test(String(error?.message))) onError(error);
      response.destroy();
    }
  }

  async function receiveVaultImage(request, response, params) {
    if (!sameOrigin(request)) return refuseBody(request, response, 403, "Requête refusée.");
    if (!/^application\/octet-stream\b/i.test(String(request.headers["content-type"] ?? ""))) {
      return refuseBody(request, response, 415, "Fichier attendu.");
    }
    let caption = "";
    let name = "image";
    try {
      caption = decodeURIComponent(String(request.headers["x-caption"] ?? ""));
      name = decodeURIComponent(String(request.headers["x-file-name"] ?? "image")).slice(0, 60) || "image";
    } catch {
      return refuseBody(request, response, 400, "En-têtes illisibles.");
    }
    let buffer;
    try {
      buffer = await readBytes(request, VAULT_IMAGE_BYTES);
    } catch (error) {
      return refuseBody(request, response, error.status ?? 400, error.status === 413 ? "Image trop lourde : 10 Mo au plus." : "Envoi interrompu.");
    }
    try {
      const result = await vault.upload(buffer, { category: params.get("category"), caption, name, lifetime: Number(params.get("lifetime")) || null });
      if (!result.added.length) return reply(response, 400, { ok: false, error: result.skipped.map((entry) => entry.reason).join(", ") || "Rien rangé." });
      reply(response, 200, { ok: true, added: result.added.map(({ file, mini, ...item }) => item), message: `${name} rangée dans « ${result.category} » (n°${result.added[0].number}).` });
    } catch (error) {
      if (error instanceof VaultError) return reply(response, 400, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Rangement impossible, détail dans la console." });
    }
  }

  async function settingsState() {
    return { ok: true, schema: SCHEMA, canRestart, ...await settings.read() };
  }

  async function saveSettings(request, response) {
    const input = await readJson(request, response, MAX_SETTINGS_BYTES);
    if (!input) return;
    try {
      const { changed, state: saved } = await settings.write({ version: input.version, changes: input.changes });
      reply(response, 200, { ok: true, schema: SCHEMA, canRestart, ...saved, changed, message: `${changed.length} réglage${changed.length > 1 ? "s" : ""} enregistré${changed.length > 1 ? "s" : ""} dans .env.` });
    } catch (error) {
      if (error instanceof SettingError) return reply(response, 400, { ok: false, error: error.message });
      if (error instanceof EnvFileError) return reply(response, 409, { ok: false, error: error.message });
      onError(error);
      reply(response, 500, { ok: false, error: "Écriture du .env impossible, détail dans la console." });
    }
  }

  async function serveImage(request, response, task) {
    if (!task) return reply(response, 404, { ok: false, error: "Image inconnue." });
    try {
      const body = await task;
      response.writeHead(200, headers({ "content-type": "image/webp", "content-length": body.length, "cache-control": IMAGE_CACHE }));
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      onError(error);
      if (!response.headersSent) reply(response, 500, { ok: false, error: "Aperçu indisponible." });
    }
  }

  async function handle(request, response) {
    if (!hosts.has(String(request.headers.host ?? "").toLowerCase())) {
      return reply(response, 421, "Hôte refusé.", "text/plain; charset=utf-8");
    }
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
    const route = url.pathname;
    const reading = request.method === "GET" || request.method === "HEAD";
    if (route.startsWith("/assets/") && reading) return serveAsset(request, response, route);
    if (route === "/favicon.ico" && reading) return serveAsset(request, response, "/assets/logo.png");
    if (route === "/" && reading) {
      const offered = url.searchParams.get("k");
      if (offered !== null) {
        if (!same(offered, key)) return serveAsset(request, response, "/assets/locked.html");
        return reply(response, 303, "", "text/plain; charset=utf-8", {
          location: "/",
          "set-cookie": `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`,
        });
      }
      return serveAsset(request, response, authorized(request) ? "/assets/index.html" : "/assets/locked.html");
    }
    if (!route.startsWith("/api/")) return reply(response, 404, { ok: false, error: "Introuvable." });
    if (!authorized(request)) return reply(response, 401, { ok: false, error: "Session absente : rouvre le lien de la console." });
    if (route === "/api/stream" && request.method === "GET") return openStream(request, response);
    if (route === "/api/settings" && settings) {
      if (request.method === "GET") return reply(response, 200, await settingsState());
      if (request.method === "POST") return saveSettings(request, response);
    }
    if (previews && reading) {
      const media = /^\/api\/media\/([\w-]{1,40})$/.exec(route);
      if (media) return serveImage(request, response, previews.media(media[1]));
      const theme = /^\/api\/preview\/theme\/([\w-]{1,40})$/.exec(route);
      if (theme) return serveImage(request, response, previews.theme(theme[1]));
      if (route === "/api/preview/nfo") {
        try {
          return reply(response, 200, { ok: true, text: await previews.nfo() });
        } catch (error) {
          onError(error);
          return reply(response, 500, { ok: false, error: "Aperçu indisponible." });
        }
      }
    }
    const collectRoute = /^\/api\/collect\/(explore|manage|person|recent|stats)$/.exec(route);
    if (collect && collectRoute) {
      if (!reading) return reply(response, 405, { ok: false, error: "Méthode refusée." });
      return readCollect(response, collectRoute[1], url.searchParams);
    }
    if (vault && route.startsWith("/api/vault/")) {
      const listing = /^\/api\/vault\/(vaults|items)$/.exec(route);
      if (listing && reading) return readVault(response, listing[1], url.searchParams);
      const picture = /^\/api\/vault\/file\/(\d{15,21})\/(\d{1,7})(\/mini)?$/.exec(route);
      if (picture && reading) return serveVaultFile(request, response, picture[1], picture[2], Boolean(picture[3]));
      if (route === "/api/vault/upload" && request.method === "POST") return receiveVaultImage(request, response, url.searchParams);
      const exporting = /^\/api\/vault\/export\/(\d{15,21})$/.exec(route);
      if (exporting && reading) return exportVault(request, response, exporting[1], url.searchParams);
      return reply(response, listing || picture || exporting || route === "/api/vault/upload" ? 405 : 404, { ok: false, error: listing || picture || exporting ? "Méthode refusée." : "Introuvable." });
    }
    if (accounts && route === "/api/accounts") {
      if (!reading) return reply(response, 405, { ok: false, error: "Méthode refusée." });
      return reply(response, 200, { ok: true, accounts: accounts.list(), sync: accounts.syncState(), fields: accounts.fields });
    }
    if (images) {
      if (route === "/api/images" && reading) return listImages(response);
      const imageRoute = /^\/api\/images\/([a-z]{2,20})(\/apercu)?$/.exec(route);
      if (imageRoute && imageRoute[2] && reading) return imagePreview(request, response, imageRoute[1]);
      if (imageRoute && !imageRoute[2] && request.method === "POST") return receiveImage(request, response, imageRoute[1]);
      if (imageRoute || route === "/api/images") return reply(response, 405, { ok: false, error: "Méthode refusée." });
    }
    if (library && route === "/api/library" && request.method === "GET") return listLibrary(response);
    if (library && route === "/api/upload" && request.method === "POST") return receiveUpload(request, response);
    if (route === "/api/action" && request.method === "POST") return runAction(request, response);
    if (route === "/api/logout" && request.method === "POST" && request.headers["x-yabujin"] === "1") {
      return reply(response, 200, { ok: true }, undefined, { "set-cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
    }
    if (!KNOWN_ROUTES.has(route)) return reply(response, 404, { ok: false, error: "Introuvable." });
    return reply(response, 405, { ok: false, error: "Méthode refusée." });
  }

  return {
    get url() {
      return `http://127.0.0.1:${port}/?k=${key}`;
    },
    async start() {
      assets = await loadAssets(logoFile);
      server = createServer({ requestTimeout: 300_000, headersTimeout: 10_000, maxHeaderSize: 16_384 }, (request, response) => {
        handle(request, response).catch((error) => {
          onError(error);
          if (!response.headersSent) reply(response, 500, { ok: false, error: "Erreur interne." });
          else response.destroy();
        });
      });
      server.maxConnections = 64;
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen({ port, host: "127.0.0.1" }, () => {
          server.off("error", reject);
          server.on("error", onError);
          resolve();
        });
      });
      unsubscribe = journal.subscribe((entry) => {
        if (clients.size) broadcast(event("entry", entry));
      });
      return this.url;
    },
    async reloadAssets() {
      if (server) assets = await loadAssets(logoFile);
    },
    async stop() {
      unsubscribe?.();
      clearInterval(loop);
      loop = null;
      for (const client of clients) client.end();
      clients.clear();
      if (!server) return;
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      server = null;
    },
  };
}
