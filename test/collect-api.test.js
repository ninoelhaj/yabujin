import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";
import { DailyBackup } from "../src/backup.js";
import { ImageStore } from "../src/images.js";
import { createAccounts } from "../src/dashboard/accounts.js";
import { createCollection } from "../src/collect.js";
import { createActions } from "../src/dashboard/actions.js";
import { createCollectApi } from "../src/dashboard/collect-api.js";
import { Journal } from "../src/dashboard/journal.js";
import { createDashboard } from "../src/dashboard/server.js";
import { openDatabase } from "../src/db.js";
import { NameBook } from "../src/names.js";
import { MEMBER, OWNER, PROJECT_ROOT, STRANGER } from "./helpers.js";

const PORT = 49_000 + Math.floor(Math.random() * 2_000);
const HOST = `127.0.0.1:${PORT}`;

function call({ method = "GET", route = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port: PORT, method, path: route, headers: { host: HOST, ...headers } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: response.statusCode, headers: response.headers, json });
      });
    });
    outgoing.on("error", reject);
    if (body !== null) outgoing.write(body);
    outgoing.end();
  });
}

describe("API du panneau : collecte, comptes et images", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "yabujin-collecte-api-"));
  const { db } = openDatabase({ file: path.join(folder, "test.db"), accessFile: path.join(folder, "absent.json") });
  const names = new NameBook({ db });
  const collection = createCollection({ names });
  const backups = new DailyBackup({ db, dir: path.join(folder, "sauvegardes") });
  const images = new ImageStore({ root: path.join(folder, "racine"), oldDir: path.join(folder, "anciennes") });
  const secret = `${"S".repeat(26)}.SSSSSS.${"S".repeat(30)}`;
  const fleet = { workers: [{ index: 0, label: "compte 1", client: { user: { id: OWNER, username: "patron", globalName: "Patron", displayAvatarURL: () => null }, isReady: () => true, guilds: { cache: new Map() } } }] };
  const accounts = createAccounts({ fleet, envFile: path.join(folder, ".env"), backupDir: path.join(folder, "env-backups"), connect: async () => null, disconnect: async () => {}, fetchImpl: async () => new Response("{}", { status: 401 }) });
  accounts.register(fleet.workers[0], secret);
  let panel;
  let cookie;

  const action = (name, payload = {}) => call({
    method: "POST",
    route: "/api/action",
    headers: { cookie, "content-type": "application/json", "x-yabujin": "1" },
    body: JSON.stringify({ name, payload }),
  });
  const get = (route) => call({ route, headers: { cookie } });

  before(async () => {
    names.record({ id: MEMBER, username: "kurosaki", globalName: "Kuro" }, { guild: { id: "900000000000000009", name: "Dojo" }, nickname: "kuro sensei" }, "voice");
    names.record({ id: OWNER, username: "patron" }, null, "message");
    panel = createDashboard({
      port: PORT,
      keyFile: path.join(folder, "dashboard.key"),
      logoFile: path.join(PROJECT_ROOT, "assets", "logo.png"),
      state: { snapshot: () => ({ now: Date.now(), accounts: [] }) },
      journal: new Journal(),
      collect: createCollectApi({ names, fleet: { workers: [] } }),
      images,
      accounts,
      actions: createActions({ fleet: { workers: [] }, access: {}, guard: {}, screen: { event() {} }, maxVolume: 200, collect: { names, collection, backups }, images, accounts }),
      onError: () => {},
    });
    await panel.start();
    const key = readFileSync(path.join(folder, "dashboard.key"), "utf8").trim();
    const opened = await call({ route: `/?k=${encodeURIComponent(key)}` });
    cookie = opened.headers["set-cookie"][0].split(";")[0];
  });

  after(async () => {
    collection.stop();
    await panel?.stop();
    db.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("reste fermée sans session", async () => {
    const response = await call({ route: "/api/collect/stats" });
    assert.equal(response.status, 401);
  });

  it("fouille tous les noms : texte sans accent, serveur, ID, type, source et période", async () => {
    const response = await get(`/api/collect/explore?q=${encodeURIComponent("KÛRO")}`);
    assert.equal(response.status, 200);
    assert.equal(response.json.total, 3);
    assert.equal(response.json.people, 1);
    const nickname = response.json.rows.find((row) => row.kind === "nickname");
    assert.equal(nickname.person.name, "Kuro");
    assert.equal(nickname.scopeName, "Dojo");
    assert.equal(nickname.server, "900000000000000009");
    assert.equal(nickname.source, "voice");
    assert.ok(Number.isInteger(nickname.id));
    assert.equal((await get(`/api/collect/explore?q=dojo`)).json.total, 1);
    assert.equal((await get(`/api/collect/explore?q=${OWNER}`)).json.rows[0].value, "patron");
    assert.equal((await get("/api/collect/explore?kind=display")).json.total, 1);
    assert.equal((await get("/api/collect/explore?source=message")).json.total, 1);
    assert.equal((await get("/api/collect/explore?server=900000000000000009")).json.total, 1);
    assert.equal((await get("/api/collect/explore?period=90j%2B")).json.total, 0);
    assert.equal((await get("/api/collect/explore")).json.total, 4);
    const short = await get("/api/collect/explore?q=k");
    assert.equal(short.status, 400);
    assert.match(short.json.error, /2 lettres/);
    assert.equal((await get("/api/collect/explore?server=abc")).status, 400);
  });

  it("donne les serveurs pour le filtre et rien d'ignoré au départ", async () => {
    const response = await get("/api/collect/manage");
    assert.deepEqual(response.json.servers, [{ id: "900000000000000009", name: "Dojo", total: 1 }]);
    assert.deepEqual(response.json.ignored, []);
    assert.equal(response.json.trash, null);
  });

  it("donne l'historique complet d'une personne", async () => {
    const response = await get(`/api/collect/person?id=${MEMBER}`);
    assert.equal(response.status, 200);
    assert.equal(response.json.history.length, 3);
    assert.ok(response.json.createdAt > 1_420_070_400_000);
    assert.ok(response.json.firstSeen <= response.json.lastSeen);
    assert.equal((await get("/api/collect/person?id=abc")).status, 400);
    assert.equal((await get(`/api/collect/person?id=${STRANGER}`)).status, 400);
  });

  it("liste les derniers relevés et les statistiques", async () => {
    const recent = await get("/api/collect/recent?limit=2");
    assert.equal(recent.json.rows.length, 2);
    assert.ok(recent.json.rows[0].person.id);
    const stats = await get("/api/collect/stats");
    assert.equal(stats.json.totals.people, 2);
    assert.equal(stats.json.daily.length, 14);
  });

  it("n'accepte que la lecture sur ces routes", async () => {
    const response = await call({ method: "POST", route: "/api/collect/stats", headers: { cookie, "x-yabujin": "1" } });
    assert.equal(response.status, 405);
  });

  it("lance un scan et une sauvegarde depuis le panneau", async () => {
    const scan = await action("collect.scan");
    assert.equal(scan.status, 200);
    assert.match(scan.json.message, /^Scan fini en \d+,\d s/);
    const saved = await action("collect.backup");
    assert.equal(saved.status, 200);
    assert.match(saved.json.message, /yabujin-\d{4}-\d{2}-\d{2}\.db/);
    assert.equal(existsSync(path.join(folder, "sauvegardes")), true);
  });

  it("oublie les noms d'une personne, une seule fois", async () => {
    const forgot = await action("collect.forget", { id: OWNER });
    assert.equal(forgot.status, 200);
    assert.equal(forgot.json.message, "1 nom oublié.");
    assert.equal((await action("collect.forget", { id: OWNER })).status, 400);
    assert.equal((await action("collect.forget", { id: "nope" })).status, 400);
  });

  it("supprime une sélection puis l'annule", async () => {
    const before = (await get(`/api/collect/explore?q=${MEMBER}`)).json.rows;
    const picked = before.filter((row) => row.kind !== "username").map((row) => ({ id: row.id, userId: row.userId }));
    const removed = await action("collect.removeEntries", { entries: picked });
    assert.equal(removed.json.message, "2 noms supprimés.");
    assert.equal((await get(`/api/collect/explore?q=${MEMBER}`)).json.total, 1);
    assert.equal((await action("collect.removeEntries", { entries: picked })).status, 400);
    assert.equal((await action("collect.removeEntries", { entries: [{ id: picked[0].id, userId: STRANGER }] })).status, 400);
    assert.equal((await get("/api/collect/manage")).json.trash.count, 2);
    const undone = await action("collect.undo");
    assert.equal(undone.json.message, "2 noms remis.");
    const after = (await get(`/api/collect/explore?q=${MEMBER}`)).json.rows;
    assert.deepEqual(after.map((row) => [row.kind, row.value, row.source, row.firstSeen]).sort(), before.map((row) => [row.kind, row.value, row.source, row.firstSeen]).sort());
    assert.equal((await action("collect.undo")).status, 400);
  });

  it("supprime tous les résultats d'un filtre, jamais tout sans le demander", async () => {
    const refused = await action("collect.removeMatching", { filters: {} });
    assert.equal(refused.status, 400);
    assert.match(refused.json.error, /Tout effacer/);
    for (let index = 0; index < 30; index += 1) names.record({ id: STRANGER, username: "essai" + index }, null, "typing");
    const stale = await action("collect.removeMatching", { filters: { source: "typing" }, expected: 0 });
    assert.equal(stale.status, 400);
    assert.match(stale.json.error, /résultats ont changé \(30 au lieu de 0\)/);
    assert.equal((await action("collect.removeMatching", { filters: { source: "typing" }, expected: 30 })).json.message, "30 noms supprimés.");
    const done = await action("collect.removeMatching", { filters: { kind: "nickname" }, expected: 1 });
    assert.equal(done.json.message, "1 nom supprimé.");
    assert.equal((await get("/api/collect/explore?kind=nickname")).json.total, 0);
    assert.equal((await action("collect.undo")).status, 200);
    const everything = await action("collect.removeMatching", { filters: {}, all: true, expected: 3 });
    assert.equal(everything.json.message, "3 noms supprimés.");
    assert.equal((await get("/api/collect/explore")).json.total, 0);
    assert.equal((await action("collect.undo")).json.message, "3 noms remis.");
  });

  it("ne relève plus une personne ignorée, jusqu'à ce qu'on la relâche", async () => {
    const ignored = await action("collect.ignore", { id: MEMBER });
    assert.equal(ignored.json.message, "Plus jamais relevé · 3 noms oubliés.");
    names.record({ id: MEMBER, username: "kurosaki2" }, null, "message");
    assert.equal((await get(`/api/collect/explore?q=${MEMBER}`)).json.total, 0);
    const manage = await get("/api/collect/manage");
    assert.deepEqual(manage.json.ignored.map((person) => person.id), [MEMBER]);
    const person = await get(`/api/collect/person?id=${MEMBER}`);
    assert.equal(person.json.ignored, true);
    assert.equal((await action("collect.unignore", { id: MEMBER })).json.message, "Ses noms seront de nouveau relevés.");
    assert.equal((await action("collect.unignore", { id: MEMBER })).status, 400);
    names.record({ id: MEMBER, username: "kurosaki3" }, null, "message");
    assert.equal((await get(`/api/collect/explore?q=${MEMBER}`)).json.total, 1);
  });

  it("liste les comptes sans jamais renvoyer un token", async () => {
    const response = await get("/api/accounts");
    assert.equal(response.status, 200);
    assert.equal(response.json.accounts[0].tail, `…${secret.slice(-4)}`);
    assert.equal(JSON.stringify(response.json).includes(secret), false);
    assert.equal((await call({ route: "/api/accounts" })).status, 401);
    assert.equal((await call({ method: "POST", route: "/api/accounts", headers: { cookie, "x-yabujin": "1" } })).status, 405);
  });

  it("teste un token refusé par Discord sans l'écrire nulle part", async () => {
    const response = await action("accounts.check", { token: `${"Z".repeat(26)}.ZZZZZZ.${"Z".repeat(30)}` });
    assert.equal(response.status, 400);
    assert.match(response.json.error, /refusé par Discord/);
    assert.equal(existsSync(path.join(folder, ".env")), false);
  });

  it("reçoit une image du panneau seulement avec l'en-tête du panneau", async () => {
    const body = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 200, g: 20, b: 20, alpha: 1 } } }).png().toBuffer();
    const headers = { cookie, "content-type": "application/octet-stream" };
    assert.equal((await call({ method: "POST", route: "/api/images/emoji", headers, body })).status, 403);
    const sent = await call({ method: "POST", route: "/api/images/emoji", headers: { ...headers, "x-yabujin": "1" }, body });
    assert.equal(sent.status, 200);
    assert.match(sent.json.message, /^Emoji du statut remplacée : 128 × 128/);
    const listed = await get("/api/images");
    assert.equal(listed.json.slots.find((slot) => slot.id === "emoji").exists, true);
    const preview = await call({ route: "/api/images/emoji/apercu", headers: { cookie } });
    assert.equal(preview.status, 200);
    assert.equal(preview.headers["content-type"], "image/webp");
    assert.equal((await call({ route: "/api/images/inconnue/apercu", headers: { cookie } })).status, 404);
    assert.equal((await action("images.restore", { id: "emoji" })).status, 400);
  });
});
