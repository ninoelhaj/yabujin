import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { applyChanges, EnvFileError, formatValue, readEnv, writeEnv } from "../src/dashboard/env-file.js";
import { temporaryFolder } from "./helpers.js";

describe("formatValue", () => {
  it("écrit une valeur simple sans guillemets", () => assert.equal(formatValue("PREFIX", "yabujin"), "PREFIX=yabujin"));
  it("met entre guillemets une valeur avec espaces au bord", () => assert.equal(formatValue("PREFIX", " yo "), "PREFIX=' yo '"));
  it("met entre guillemets une valeur avec #", () => assert.equal(formatValue("PREFIX", "a#b"), "PREFIX='a#b'"));
  it("garde une apostrophe lisible", () => assert.equal(formatValue("PREFIX", "l'ami"), `PREFIX="l'ami"`));
  it("refuse un retour à la ligne", () => assert.throws(() => formatValue("PREFIX", "a\nDISCORD_TOKEN=vol"), EnvFileError));
  it("refuse un nom de variable invalide", () => assert.throws(() => formatValue("bad-key", "x"), EnvFileError));
});

describe("applyChanges", () => {
  const original = "# Yabujin\r\nDISCORD_TOKEN=secret\r\nPREFIX=yabujin\r\nVOLUME=60\r\n";

  it("remplace, ajoute et retire sans toucher au reste", () => {
    const next = applyChanges(original, new Map([["PREFIX", "yb"], ["NEW_KEY", "1"], ["VOLUME", null]]));
    assert.equal(next, "# Yabujin\r\nDISCORD_TOKEN=secret\r\nPREFIX=yb\r\nNEW_KEY=1\r\n");
  });

  it("fusionne les doublons en une seule ligne", () => {
    const next = applyChanges("A=1\nB=2\nA=3\n", new Map([["A", "9"]]));
    assert.equal(next, "A=9\nB=2\n");
  });

  it("refuse de réécrire une valeur sur plusieurs lignes", () => {
    assert.throws(() => applyChanges('A="ligne1\nligne2"\n', new Map([["A", "x"]])), /plusieurs lignes/);
  });

  it("garde les fins de ligne Unix", () => {
    assert.equal(applyChanges("A=1\n", new Map([["B", "2"]])), "A=1\nB=2\n");
  });
});

describe("writeEnv", () => {
  it("écrit, sauvegarde et refuse une version périmée", async (t) => {
    const folder = temporaryFolder(t);
    const file = path.join(folder, ".env");
    const backups = path.join(folder, "backups");
    writeFileSync(file, "DISCORD_TOKEN=secret\nPREFIX=yabujin\n");
    const before = await readEnv(file);
    const after = await writeEnv(file, { expectedVersion: before.version, changes: new Map([["PREFIX", "yb"]]), backupDir: backups });
    assert.equal(after.values.PREFIX, "yb");
    assert.equal(after.values.DISCORD_TOKEN, "secret");
    assert.equal(readdirSync(backups).length, 1);
    assert.equal(readFileSync(path.join(backups, readdirSync(backups)[0]), "utf8"), "DISCORD_TOKEN=secret\nPREFIX=yabujin\n");
    await assert.rejects(writeEnv(file, { expectedVersion: before.version, changes: new Map([["PREFIX", "zz"]]), backupDir: backups }), /a changé/);
    assert.equal(readdirSync(folder).filter((name) => name.endsWith(".tmp")).length, 0);
  });

  it("ne crée pas de sauvegarde si rien ne change", async (t) => {
    const folder = temporaryFolder(t);
    const file = path.join(folder, ".env");
    writeFileSync(file, "PREFIX=yabujin\n");
    await writeEnv(file, { expectedVersion: null, changes: new Map([["PREFIX", "yabujin"]]), backupDir: path.join(folder, "backups") });
    assert.equal(readdirSync(folder).includes("backups"), false);
  });
});
