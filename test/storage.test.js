import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { crc32, deflateSync } from "node:zlib";
import { MAX_INPUT_PIXELS, storeImage } from "../src/media/images.js";
import { NameBook } from "../src/names.js";
import { NoteBook } from "../src/notes.js";
import { AccessControl, parseUserId } from "../src/security/access.js";
import { MEMBER, OWNER, STRANGER, temporaryDatabase, temporaryFolder } from "./helpers.js";

describe("parseUserId", () => {
  it("lit une mention", () => assert.equal(parseUserId(`<@!${MEMBER}>`), MEMBER));
  it("lit un ID brut", () => assert.equal(parseUserId(MEMBER), MEMBER));
  it("refuse le reste", () => {
    for (const value of ["", "abc", "123", "<@abc>", `${MEMBER}x`]) assert.equal(parseUserId(value), null);
  });
});

describe("AccessControl", () => {
  it("donne le bon rôle à chacun", (t) => {
    const { db } = temporaryDatabase(t);
    const access = new AccessControl({ ownerIds: [OWNER], db });
    assert.equal(access.role(OWNER), "owner");
    assert.equal(access.role(STRANGER), "none");
    assert.equal(access.allow(MEMBER, OWNER), true);
    assert.equal(access.role(MEMBER), "member");
    assert.equal(access.blacklist(MEMBER, { by: OWNER, reason: "test" }), true);
    assert.equal(access.role(MEMBER), "banned");
    assert.equal(access.unblacklist(MEMBER), true);
    assert.equal(access.role(MEMBER), "member");
  });

  it("protège les owners", (t) => {
    const { db } = temporaryDatabase(t);
    const access = new AccessControl({ ownerIds: [OWNER], db });
    assert.equal(access.allow(OWNER, OWNER), false);
    assert.equal(access.blacklist(OWNER, { by: "anti-spam" }), false);
    assert.equal(access.role(OWNER), "owner");
  });

  it("lève un ban temporaire expiré", (t) => {
    const { db } = temporaryDatabase(t);
    const access = new AccessControl({ ownerIds: [], db });
    access.blacklist(STRANGER, { by: "anti-spam", until: Date.now() - 1 });
    assert.equal(access.role(STRANGER), "none");
    assert.deepEqual(access.blacklistEntries(), []);
  });
});

describe("NoteBook", () => {
  function notebook(t) {
    const { db, folder } = temporaryDatabase(t);
    const mediaDir = path.join(folder, "media");
    return { notes: new NoteBook({ db, mediaDir, maxPerUser: 2, maxLength: 20, maxImages: 1 }), mediaDir };
  }

  it("ajoute, numérote et limite les notes", (t) => {
    const { notes } = notebook(t);
    assert.equal(notes.add(STRANGER, { author: MEMBER, authorName: "membre", text: " première " }), 1);
    assert.equal(notes.add(STRANGER, { author: OWNER, text: "deuxième" }), 2);
    assert.throws(() => notes.add(STRANGER, { author: MEMBER, text: "troisième" }), /Carnet plein/);
    assert.throws(() => notes.add(MEMBER, { author: OWNER, text: "x".repeat(21) }), /trop longue/);
    assert.throws(() => notes.add(MEMBER, { author: OWNER, text: "  " }), /vide/);
    assert.throws(() => notes.add(MEMBER, { author: OWNER, text: "a", images: [{ file: "a.webp" }, { file: "b.webp" }] }), /images max/);
    assert.deepEqual(notes.list(STRANGER).map((note) => note.text), ["première", "deuxième"]);
  });

  it("ne laisse un membre supprimer que ses propres notes", (t) => {
    const { notes } = notebook(t);
    notes.add(STRANGER, { author: OWNER, text: "de l'owner" });
    notes.add(STRANGER, { author: MEMBER, text: "du membre" });
    assert.throws(() => notes.remove(STRANGER, 1, { requesterId: MEMBER, isOwner: false }), /propres notes/);
    assert.equal(notes.remove(STRANGER, 2, { requesterId: MEMBER, isOwner: false }).text, "du membre");
    assert.equal(notes.remove(STRANGER, 1, { requesterId: OWNER, isOwner: true }).text, "de l'owner");
    assert.throws(() => notes.remove(STRANGER, 1, { requesterId: OWNER, isOwner: true }), /Pas de note/);
  });

  it("efface les images avec la note", async (t) => {
    const { notes, mediaDir } = notebook(t);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(mediaDir, { recursive: true });
    writeFileSync(path.join(mediaDir, "photo.webp"), "x");
    notes.add(STRANGER, { author: OWNER, text: "", images: [{ file: "photo.webp", width: 1, height: 1 }] });
    assert.equal(notes.imageCount, 1);
    assert.equal(notes.clear(STRANGER), 1);
    assert.equal(notes.imageCount, 0);
    await wait(50);
    assert.equal(existsSync(path.join(mediaDir, "photo.webp")), false);
  });

  it("garde les chemins d'image dans le dossier des notes", (t) => {
    const { notes, mediaDir } = notebook(t);
    assert.equal(notes.imagePath("../../.env"), path.join(mediaDir, ".env"));
  });
});

describe("NameBook", () => {
  const user = (overrides = {}) => ({ id: MEMBER, username: "ancien", globalName: "Ancien Nom", bot: false, ...overrides });

  it("garde l'historique des pseudos sans doublons", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    assert.equal(names.record(user()), true);
    assert.equal(names.record(user()), false);
    assert.equal(names.record(user({ username: "nouveau" })), true);
    const values = names.history(MEMBER).map((entry) => `${entry.kind}:${entry.value}`).sort();
    assert.deepEqual(values, ["display:Ancien Nom", "username:ancien", "username:nouveau"]);
    assert.equal(names.peopleCount, 1);
  });

  it("note les surnoms par serveur et ignore les bots", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(), { guild: { id: "900000000000000009", name: "Serveur" }, nickname: "Surnom" });
    assert.equal(names.history(MEMBER).find((entry) => entry.kind === "nickname").scopeName, "Serveur");
    assert.equal(names.record(user({ id: STRANGER, bot: true })), false);
    assert.equal(names.recordMany([[user({ id: OWNER }), null], [user({ id: STRANGER }), null]]), 2);
    assert.equal(names.clear(MEMBER) > 0, true);
    assert.deepEqual(names.history(MEMBER), []);
  });
});

function pngHeader(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.alloc(64))), chunk("IEND", Buffer.alloc(0))]);
}

describe("images des notes", () => {
  it("refuse une bombe PNG avant de la décoder", async (t) => {
    const folder = temporaryFolder(t);
    const realFetch = globalThis.fetch;
    t.after(() => {
      globalThis.fetch = realFetch;
    });
    globalThis.fetch = async () => new Response(pngHeader(11_000, 11_000), { status: 200, headers: { "content-type": "image/png" } });
    await assert.rejects(storeImage("https://8.8.8.8/bombe.png", folder), /pixel limit/i);
    assert.ok(11_000 * 11_000 > MAX_INPUT_PIXELS && 11_000 * 11_000 < 268_402_689);
  });
});
