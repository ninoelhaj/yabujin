import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { PROJECT_ROOT, temporaryFolder } from "./helpers.js";

const ENV_MODULE = pathToFileURL(path.join(PROJECT_ROOT, "src", "env.js")).href;
const PROBE = "const m = await import(process.argv[1]); console.log(JSON.stringify({ setup: m.FFMPEG_SETUP, launch: m.LAUNCH_VALUES, ffmpeg: process.env.FFMPEG_PATH, head: process.env.PATH.split(';')[0] }));";
const windowsOnly = { skip: process.platform !== "win32" && "chemins Windows" };

function fakeExecutable(folder, ...parts) {
  const directory = path.join(folder, ...parts);
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "ffmpeg.exe");
  writeFileSync(file, "");
  return file;
}

function locate(folder, env) {
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", PROBE, ENV_MODULE], {
    env: {
      SystemRoot: process.env.SystemRoot,
      LOCALAPPDATA: path.join(folder, "local"),
      USERPROFILE: path.join(folder, "home"),
      ProgramFiles: path.join(folder, "programs"),
      ProgramData: path.join(folder, "data"),
      ...env,
    },
    encoding: "utf8",
  });
  return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

describe("recherche de ffmpeg au démarrage", windowsOnly, () => {
  it("respecte un FFMPEG_PATH valide", (t) => {
    const folder = temporaryFolder(t);
    const file = fakeExecutable(folder, "perso");
    const { setup } = locate(folder, { PATH: path.join(folder, "vide"), FFMPEG_PATH: file });
    assert.equal(setup.path, file);
    assert.equal(setup.origin, "FFMPEG_PATH");
    assert.equal(setup.fallback, false);
  });

  it("trouve ffmpeg dans le PATH", (t) => {
    const folder = temporaryFolder(t);
    const file = fakeExecutable(folder, "outils");
    const { setup, ffmpeg } = locate(folder, { PATH: path.join(folder, "outils"), FFMPEG_PATH: "ffmpeg" });
    assert.equal(setup.origin, "PATH");
    assert.equal(ffmpeg, file);
  });

  it("retrouve ffmpeg après une mise à jour winget et signale l'ancien dossier", (t) => {
    const folder = temporaryFolder(t);
    const stale = path.join(folder, "local", "Microsoft", "WinGet", "Packages", "yt-dlp.FFmpeg_Source", "ffmpeg-ancien", "bin");
    const file = fakeExecutable(folder, "local", "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe", "ffmpeg-9.1-full_build", "bin");
    const result = locate(folder, { PATH: [path.join(folder, "vide"), stale].join(";"), FFMPEG_PATH: "ffmpeg" });
    assert.equal(result.setup.path, file);
    assert.equal(result.setup.fallback, true);
    assert.equal(result.setup.origin, "WinGet Gyan.FFmpeg");
    assert.deepEqual(result.setup.stale, [stale]);
    assert.equal(result.ffmpeg, file);
    assert.equal(result.head, path.dirname(file));
    assert.equal(result.launch.FFMPEG_PATH, "ffmpeg");
  });

  it("remplace un FFMPEG_PATH devenu faux", (t) => {
    const folder = temporaryFolder(t);
    const file = fakeExecutable(folder, "home", "scoop", "apps", "ffmpeg", "current", "bin");
    const { setup, launch } = locate(folder, { PATH: path.join(folder, "vide"), FFMPEG_PATH: path.join(folder, "disparu", "ffmpeg.exe") });
    assert.equal(setup.path, file);
    assert.equal(setup.origin, "Scoop");
    assert.equal(launch.FFMPEG_PATH, path.join(folder, "disparu", "ffmpeg.exe"));
  });

  it("dit clairement quand ffmpeg est introuvable", { skip: existsSync("C:\\ffmpeg\\bin\\ffmpeg.exe") && "C:\\ffmpeg existe sur ce PC" }, (t) => {
    const folder = temporaryFolder(t);
    const { setup } = locate(folder, { PATH: path.join(folder, "vide"), FFMPEG_PATH: "ffmpeg" });
    assert.equal(setup.path, null);
  });
});
