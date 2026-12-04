import { existsSync, readdirSync, statSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS = process.platform === "win32";
const FFMPEG_EXECUTABLE = WINDOWS ? "ffmpeg.exe" : "ffmpeg";

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {}

process.env.DEBUG_LEVEL ||= "ERROR";
process.env.UV_THREADPOOL_SIZE ||= String(Math.max(4, Math.min(32, availableParallelism())));

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function folders(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

function pathEntries() {
  return (process.env.PATH ?? "").split(path.delimiter).map((entry) => entry.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
}

function onPath(name) {
  const file = WINDOWS && !path.extname(name) ? `${name}.exe` : name;
  for (const directory of pathEntries()) {
    const candidate = path.join(directory, file);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function newestFirst(files) {
  return files
    .map((file) => ({ file, at: statSync(file).mtimeMs }))
    .sort((left, right) => right.at - left.at)
    .map(({ file }) => file);
}

function packagedBuilds(root) {
  const found = [];
  for (const name of folders(root).filter((folder) => /ffmpeg/i.test(folder))) {
    const base = path.join(root, name);
    for (const build of ["", ...folders(base)]) {
      for (const candidate of [path.join(base, build, "bin", FFMPEG_EXECUTABLE), path.join(base, build, FFMPEG_EXECUTABLE)]) {
        if (isFile(candidate)) found.push(candidate);
      }
    }
  }
  return newestFirst(found);
}

function installedCandidates() {
  if (!WINDOWS) {
    return ["/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/snap/bin/ffmpeg"];
  }
  const local = process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local");
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  return [
    path.join(ROOT, "vendor", "ffmpeg", "bin", FFMPEG_EXECUTABLE),
    path.join(ROOT, "vendor", "ffmpeg", FFMPEG_EXECUTABLE),
    path.join(local, "Microsoft", "WinGet", "Links", FFMPEG_EXECUTABLE),
    ...packagedBuilds(path.join(local, "Microsoft", "WinGet", "Packages")),
    ...packagedBuilds(path.join(programFiles, "WinGet", "Packages")),
    path.join(homedir(), "scoop", "apps", "ffmpeg", "current", "bin", FFMPEG_EXECUTABLE),
    path.join(process.env.ProgramData || "C:\\ProgramData", "chocolatey", "bin", FFMPEG_EXECUTABLE),
    path.join(programFiles, "ffmpeg", "bin", FFMPEG_EXECUTABLE),
    path.join(path.parse(ROOT).root, "ffmpeg", "bin", FFMPEG_EXECUTABLE),
  ];
}

function originOf(file) {
  const packageFolder = /[\\/]WinGet[\\/]Packages[\\/]([^\\/]+)/i.exec(file)?.[1];
  if (packageFolder) return `WinGet ${packageFolder.split("_")[0]}`;
  if (/[\\/]WinGet[\\/]Links[\\/]/i.test(file)) return "WinGet";
  if (file.startsWith(path.join(ROOT, "vendor"))) return "vendor/ffmpeg";
  if (/[\\/]scoop[\\/]/i.test(file)) return "Scoop";
  if (/chocolatey/i.test(file)) return "Chocolatey";
  return path.dirname(file);
}

function stalePathEntries() {
  return pathEntries().filter((entry) => /ffmpeg/i.test(entry) && !existsSync(entry));
}

function locateFfmpeg() {
  const configured = (process.env.FFMPEG_PATH ?? "").trim() || "ffmpeg";
  const explicit = path.isAbsolute(configured) || /[\\/]/.test(configured);
  const stale = stalePathEntries();
  const direct = explicit ? (isFile(configured) ? path.resolve(configured) : null) : onPath(configured);
  if (direct) {
    process.env.FFMPEG_PATH = direct;
    return { configured, path: direct, origin: explicit ? "FFMPEG_PATH" : "PATH", fallback: false, stale };
  }
  const found = installedCandidates().find(isFile) ?? null;
  if (!found) {
    return { configured, path: null, origin: null, fallback: false, stale };
  }
  process.env.FFMPEG_PATH = found;
  process.env.PATH = [path.dirname(found), process.env.PATH].filter(Boolean).join(path.delimiter);
  return { configured, path: found, origin: originOf(found), fallback: true, stale };
}

export const LAUNCH_VALUES = Object.freeze({ FFMPEG_PATH: process.env.FFMPEG_PATH });
export const FFMPEG_SETUP = Object.freeze(locateFfmpeg());
