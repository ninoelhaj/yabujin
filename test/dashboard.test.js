import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createActions } from "../src/dashboard/actions.js";
import { Journal } from "../src/dashboard/journal.js";
import { createPreviews } from "../src/dashboard/previews.js";
import { createDashboard } from "../src/dashboard/server.js";
import { PROJECT_ROOT, MEMBER } from "./helpers.js";

const PORT = 47_000 + Math.floor(Math.random() * 2_000);
const HOST = `127.0.0.1:${PORT}`;

function call({ method = "GET", route = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port: PORT, method, path: route, headers: { host: HOST, ...headers } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    outgoing.on("error", reject);
    if (body !== null) outgoing.write(body);
    outgoing.end();
  });
}

describe("dashboard HTTP", () => {
  let panel;
  let key;
  let cookie;
  const allowed = [];
  const folder = mkdtempSync(path.join(tmpdir(), "yabujin-dashboard-"));

  before(async () => {
    const access = {
      role: () => "none",
      allow: (id) => allowed.push(id),
      disallow: () => false,
      blacklist: () => true,
      unblacklist: () => false,
    };
    panel = createDashboard({
      port: PORT,
      keyFile: path.join(folder, "dashboard.key"),
      logoFile: path.join(PROJECT_ROOT, "assets", "logo.png"),
      state: { snapshot: () => ({ now: Date.now(), accounts: [] }) },
      journal: new Journal(),
      actions: createActions({ fleet: { workers: [] }, access, guard: { isMuted: () => false, reset() {} }, screen: { event() {} }, maxVolume: 200 }),
      previews: createPreviews({ assetsDir: path.join(PROJECT_ROOT, "assets"), context: () => null }),
      onError: () => {},
    });
    await panel.start();
    key = readFileSync(path.join(folder, "dashboard.key"), "utf8").trim();
  });

  after(async () => {
    await panel?.stop();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("refuse un autre nom d'hôte (rebinding DNS)", async () => {
    const response = await call({ headers: { host: `evil.example:${PORT}` } });
    assert.equal(response.status, 421);
  });

  it("montre la page verrouillée sans clé, avec les en-têtes de sécurité", async () => {
    const response = await call({});
    assert.equal(response.status, 200);
    assert.match(response.headers["content-security-policy"], /default-src 'none'/);
    assert.equal(response.headers["x-frame-options"], "DENY");
    assert.equal(response.headers["referrer-policy"], "no-referrer");
    assert.equal(response.headers["set-cookie"], undefined);
  });

  it("refuse une mauvaise clé", async () => {
    const response = await call({ route: "/?k=mauvaise-cle" });
    assert.equal(response.status, 200);
    assert.equal(response.headers["set-cookie"], undefined);
  });

  it("ouvre la session avec la bonne clé et un cookie strict", async () => {
    const response = await call({ route: `/?k=${key}` });
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, "/");
    const [header] = response.headers["set-cookie"];
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    cookie = header.split(";")[0];
  });

  it("protège l'API sans session", async () => {
    assert.equal((await call({ route: "/api/stream" })).status, 401);
    assert.equal((await call({ method: "POST", route: "/api/action", headers: { "x-yabujin": "1", "content-type": "application/json" }, body: "{}" })).status, 401);
  });

  it("refuse une action sans l'en-tête anti-CSRF", async () => {
    const response = await call({ method: "POST", route: "/api/action", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name: "access.allow", payload: { id: MEMBER } }) });
    assert.equal(response.status, 403);
    assert.deepEqual(allowed, []);
  });

  it("refuse une action venant d'un autre site", async () => {
    const response = await call({ method: "POST", route: "/api/action", headers: { cookie, "x-yabujin": "1", "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ name: "access.allow", payload: { id: MEMBER } }) });
    assert.equal(response.status, 403);
    assert.deepEqual(allowed, []);
  });

  it("refuse un corps trop lourd", async () => {
    const response = await call({ method: "POST", route: "/api/action", headers: { cookie, "x-yabujin": "1", "content-type": "application/json" }, body: JSON.stringify({ name: "x", payload: { blob: "a".repeat(10_000) } }) });
    assert.equal(response.status, 413);
  });

  it("refuse une action inconnue ou un ID invalide", async () => {
    const headers = { cookie, "x-yabujin": "1", "content-type": "application/json", origin: `http://${HOST}` };
    assert.equal((await call({ method: "POST", route: "/api/action", headers, body: JSON.stringify({ name: "constructor" }) })).status, 400);
    assert.equal((await call({ method: "POST", route: "/api/action", headers, body: JSON.stringify({ name: "access.allow", payload: { id: "123" } }) })).status, 400);
  });

  it("accepte une action valide de la page", async () => {
    const headers = { cookie, "x-yabujin": "1", "content-type": "application/json", origin: `http://${HOST}`, "sec-fetch-site": "same-origin" };
    const response = await call({ method: "POST", route: "/api/action", headers, body: JSON.stringify({ name: "access.allow", payload: { id: MEMBER } }) });
    assert.equal(response.status, 200);
    assert.deepEqual(allowed, [MEMBER]);
  });

  it("répond 404 aux noms d'images piégés", async () => {
    for (const name of ["constructor", "toString", "__proto__", "title-..", "title-constructor"]) {
      assert.equal((await call({ route: `/api/media/${name}`, headers: { cookie } })).status, 404, name);
    }
  });

  it("ferme la session à la déconnexion", async () => {
    const response = await call({ method: "POST", route: "/api/logout", headers: { cookie, "x-yabujin": "1" } });
    assert.equal(response.status, 200);
    assert.match(response.headers["set-cookie"][0], /Max-Age=0/);
  });
});
