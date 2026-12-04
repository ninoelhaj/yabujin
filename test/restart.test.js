import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { RESTART, nextRestartWait, planRestart, restartNotice, spanOf } from "../src/restart.js";
import { PROJECT_ROOT, temporaryFolder } from "./helpers.js";

const HELPER = path.join(PROJECT_ROOT, "src", "restart.js");
const CONSOLE_ONLY = /^(chcp|title|mode|powershell)\b/i;

describe("délai de relance", () => {
  it("double à chaque arrêt rapide, jusqu'à 5 min", () => {
    const waits = [];
    let wait = 0;
    for (let crash = 0; crash < 10; crash += 1) {
      wait = nextRestartWait({ uptimeSeconds: 8, previousWait: wait });
      waits.push(wait);
    }
    assert.deepEqual(waits, [3, 6, 12, 24, 48, 96, 192, 300, 300, 300]);
  });

  it("repart à 3 s après une session qui a bien tourné", () => {
    assert.equal(nextRestartWait({ uptimeSeconds: RESTART.stableSeconds, previousWait: 192 }), 3);
    assert.equal(nextRestartWait({ uptimeSeconds: 7_200, previousWait: 300 }), 3);
  });

  it("revient au délai de base si la durée est inconnue ou absurde", () => {
    for (const uptimeSeconds of [Number.NaN, -40, Infinity]) {
      assert.equal(nextRestartWait({ uptimeSeconds, previousWait: 48 }), 3);
    }
    assert.equal(nextRestartWait({ uptimeSeconds: 5, previousWait: Number.NaN }), 3);
  });
});

describe("message de relance", () => {
  it("écrit les durées comme on les dit", () => {
    assert.equal(spanOf(8.4), "8 s");
    assert.equal(spanOf(200), "3 min 20 s");
    assert.equal(spanOf(300), "5 min");
    assert.equal(spanOf(8_040), "2 h 14 min");
    assert.equal(spanOf(7_200), "2 h");
  });

  it("explique l'arrêt, la pause et comment relancer", () => {
    const first = restartNotice({ code: "1", uptimeSeconds: 8_040, wait: 3 });
    assert.match(first, /Arrêt du bot \(code 1\) après 2 h 14 min\./);
    assert.match(first, /Relance dans 3 s\./);
    assert.doesNotMatch(first, /double/);
    assert.match(restartNotice({ code: "1", uptimeSeconds: 6, wait: 12 }), /double à chaque fois \(5 min max\)/);
    assert.doesNotMatch(restartNotice({ code: "1", uptimeSeconds: Number.NaN, wait: 3 }), /après/);
  });

  it("lit les arguments de Yabujin.bat, même vides ou abîmés", () => {
    const now = 1_000_000;
    assert.equal(planRestart(["1", String(now - 5_000), "12"], now).wait, 24);
    assert.equal(planRestart(["1", "", "12"], now).wait, 3);
    assert.equal(planRestart(["1", "pas-un-nombre", "0"], now).wait, 3);
    assert.equal(planRestart([], now).wait, 3);
  });

  it("rend le délai en code de sortie quand Yabujin.bat le lance", () => {
    const result = spawnSync(process.execPath, [HELPER, "1", String(Date.now() - 4_000), "6"], { encoding: "utf8" });
    assert.equal(result.status, 12);
    assert.match(result.stdout, /Relance dans 12 s/);
  });
});

function fakeBot(plan) {
  return `import { existsSync, readFileSync, writeFileSync, writeSync } from "node:fs";
const counter = new URL("../runs.txt", import.meta.url);
const runs = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
writeFileSync(counter, String(runs + 1));
const plan = ${JSON.stringify(plan)};
if (runs >= plan.length) {
  process.kill(process.ppid);
  process.exit(0);
}
writeSync(1, "BOT " + plan[runs] + "\\n");
process.exit(plan[runs]);
`;
}

function runLauncher(t, plan, { withHelper = true } = {}) {
  const folder = temporaryFolder(t, "yabujin-bat-");
  mkdirSync(path.join(folder, "src"));
  mkdirSync(path.join(folder, "node_modules"));
  writeFileSync(path.join(folder, "package.json"), '{"type":"module"}');
  const launcher = readFileSync(path.join(PROJECT_ROOT, "Yabujin.bat"), "utf8").split("\r\n").filter((line) => !CONSOLE_ONLY.test(line));
  writeFileSync(path.join(folder, "Yabujin.bat"), launcher.join("\r\n"));
  writeFileSync(path.join(folder, "src", "index.js"), fakeBot(plan));
  if (withHelper) copyFileSync(HELPER, path.join(folder, "src", "restart.js"));
  return new Promise((resolve, reject) => {
    const child = spawn("cmd.exe", ["/d", "/c", path.join(folder, "Yabujin.bat")], {
      cwd: folder,
      env: { ...process.env, YABUJIN_FENETRE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stdin.end();
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.resume();
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Yabujin.bat tourne encore :\n${output}`));
    }, 30_000);
    child.on("close", () => {
      clearTimeout(timer);
      const counter = path.join(folder, "runs.txt");
      resolve({ output, runs: existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0 });
    });
  });
}

const waitsIn = (output) => [...output.matchAll(/Relance dans (\d+) s/g)].map((match) => Number(match[1]));

describe("Yabujin.bat", { skip: process.platform !== "win32" && "lanceur Windows seulement" }, () => {
  it("est écrit en CRLF, sans caractère hors ASCII", () => {
    const launcher = readFileSync(path.join(PROJECT_ROOT, "Yabujin.bat"), "latin1");
    assert.equal(launcher.split("\n").slice(0, -1).every((line) => line.endsWith("\r")), true);
    assert.equal(/[^\t\n\r\x20-\x7e]/.test(launcher), false);
    assert.match(launcher, /"%SystemRoot%\\System32\\timeout\.exe" \/t %ATTENTE%/);
  });

  it("allonge la pause après chaque arrêt rapide et relance tout de suite sur demande du dashboard", async (t) => {
    const { output, runs } = await runLauncher(t, [1, 1, 1, 3, 1]);
    assert.equal(runs, 6);
    assert.deepEqual(waitsIn(output), [3, 6, 12, 3]);
    assert.match(output, /BOT 3\s+Redemarrage demande depuis le dashboard/);
  });

  it("repart au délai de base une fois le réglage corrigé", async (t) => {
    const { output, runs } = await runLauncher(t, [1, 1, 2, 1]);
    assert.equal(runs, 5);
    assert.deepEqual(waitsIn(output), [3, 6, 3]);
    assert.match(output, /Corrige le probleme/);
  });

  it("continue de relancer même si l'outil de relance est cassé", async (t) => {
    const { runs } = await runLauncher(t, [1, 1], { withHelper: false });
    assert.equal(runs, 3);
  });
});
