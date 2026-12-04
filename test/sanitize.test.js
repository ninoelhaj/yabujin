import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { privateTargetError, sanitizeQuery } from "../src/security/sanitize.js";
import { PROJECT_ROOT } from "./helpers.js";

const member = { isOwner: false, maxLength: 300 };
const owner = { isOwner: true, maxLength: 300 };

describe("sanitizeQuery", () => {
  it("refuse une requête vide", () => assert.ok(sanitizeQuery("   ", member).error));

  it("refuse une requête trop longue", () => assert.match(sanitizeQuery("a".repeat(301), member).error, /trop longue/));

  it("remplace les caractères de contrôle", () => {
    const result = sanitizeQuery("jul\u0000\u001bbande\u007f", member);
    assert.deepEqual(result, { kind: "search", value: "jul  bande", trusted: false });
  });

  it("marque la recherche d'un owner comme fiable", () => {
    assert.equal(sanitizeQuery("ninho", owner).trusted, true);
  });

  it("garde un lien public", () => {
    assert.deepEqual(sanitizeQuery("https://www.youtube.com/watch?v=dQw4w9WgXcQ", member), { kind: "url", value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", trusted: false });
  });

  it("refuse un lien avec identifiants", () => {
    assert.equal(sanitizeQuery("https://user:pass@example.com/a.mp3", owner).error, "Lien refusé.");
  });

  for (const link of ["http://127.0.0.1/a.mp3", "http://localhost:8080/", "http://192.168.1.1/", "http://[::1]/", "http://2130706433/", "http://0x7f000001/", "http://nas.local/son.mp3"]) {
    it(`refuse ${link} pour un membre`, () => assert.equal(sanitizeQuery(link, member).error, "Adresse réseau locale refusée."));
  }

  it("laisse un owner viser son réseau local", () => {
    assert.deepEqual(sanitizeQuery("http://192.168.1.1/radio.mp3", owner), { kind: "url", value: "http://192.168.1.1/radio.mp3", trusted: true });
  });

  it("transforme les raccourcis Twitch et Kick", () => {
    assert.equal(sanitizeQuery("ttv: Gotaga", member).value, "https://www.twitch.tv/gotaga");
    assert.equal(sanitizeQuery("kick:Jynxzi", member).value, "https://kick.com/jynxzi");
    assert.equal(sanitizeQuery("twitch.tv/kameto", member).value, "https://twitch.tv/kameto");
  });

  it("n'ouvre jamais un fichier local pour un membre", () => {
    const file = path.join(PROJECT_ROOT, "package.json");
    assert.equal(sanitizeQuery(file, member).kind, "search");
  });

  it("ouvre un fichier local pour un owner", () => {
    const file = path.join(PROJECT_ROOT, "package.json");
    assert.deepEqual(sanitizeQuery(file, owner), { kind: "file", value: file, trusted: true });
  });

  it("accepte un chemin copié avec ses guillemets", () => {
    const file = path.join(PROJECT_ROOT, "package.json");
    assert.deepEqual(sanitizeQuery(`"${file}"`, owner), { kind: "file", value: file, trusted: true });
    assert.equal(sanitizeQuery(`"${file}"`, member).kind, "search");
  });

  it("ignore un dossier même pour un owner", () => {
    assert.equal(sanitizeQuery(PROJECT_ROOT, owner).kind, "search");
  });
});

describe("privateTargetError", () => {
  it("ne vérifie pas les owners", async () => {
    assert.equal(await privateTargetError({ kind: "url", value: "http://192.168.1.1/" }, { isOwner: true }), null);
  });
  it("ne vérifie pas les recherches", async () => {
    assert.equal(await privateTargetError({ kind: "search", value: "localhost" }, { isOwner: false }), null);
  });
  it("refuse une IP privée pour un membre", async () => {
    assert.equal(await privateTargetError({ kind: "url", value: "http://10.0.0.5/live" }, { isOwner: false }), "Adresse réseau locale refusée.");
  });
});
