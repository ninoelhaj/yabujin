import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NameBook } from "../src/names.js";
import { AccessControl, parseUserId } from "../src/security/access.js";
import { MEMBER, OWNER, STRANGER, temporaryDatabase } from "./helpers.js";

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
