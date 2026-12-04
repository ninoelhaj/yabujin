import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { ActionError } from "./actions.js";

export const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wma", ".aiff", ".alac"]);
export const VIDEO_EXTENSIONS = new Set([".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v"]);
const MAX_FILES = 800;
const MAX_DEPTH = 5;
const MAX_NAME = 120;
const UPLOAD_ROOT = "envois";
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function mediaKind(file) {
  const extension = path.extname(String(file)).toLowerCase();
  if (AUDIO_EXTENSIONS.has(extension)) return "music";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  return null;
}

export function cleanFileName(raw) {
  const base = path.basename(String(raw ?? "").replace(/\\/g, "/"));
  const extension = path.extname(base).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(extension) && !VIDEO_EXTENSIONS.has(extension)) return null;
  const stem = base.slice(0, base.length - extension.length)
    .normalize("NFC")
    .replace(/[\u0000-\u001f<>:"/\\|?*\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .slice(0, MAX_NAME)
    .trim();
  if (!stem || RESERVED.test(stem)) return null;
  return `${stem}${extension}`;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function sizeLimit(limit) {
  let size = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      size += chunk.length;
      if (size > limit) {
        callback(new ActionError(`Fichier trop lourd (${Math.round(limit / 1_048_576)} Mo max).`));
        return;
      }
      callback(null, chunk);
    },
  });
}

export function createLibrary({ roots, uploadDir, maxUploadBytes = 512 * 1_048_576 }) {
  const folders = [
    ...roots.filter((root) => root?.dir).map((root) => ({ id: root.id, label: root.label, dir: path.resolve(root.dir) })),
    { id: UPLOAD_ROOT, label: "Envoyés depuis le dashboard", dir: path.resolve(uploadDir) },
  ];
  const byId = new Map(folders.map((folder) => [folder.id, folder]));

  async function walk(folder, directory, depth, found) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_FILES) return;
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(folder, full, depth + 1, found);
        continue;
      }
      const kind = entry.isFile() ? mediaKind(entry.name) : null;
      if (!kind) continue;
      try {
        const info = await stat(full);
        const relative = path.relative(folder.dir, full).split(path.sep).join("/");
        found.push({
          id: `${folder.id}/${relative}`,
          name: entry.name,
          folder: path.dirname(relative) === "." ? "" : path.dirname(relative),
          kind,
          size: info.size,
          modified: Math.round(info.mtimeMs),
        });
      } catch {}
    }
  }

  async function uniqueName(name) {
    const extension = path.extname(name);
    const stem = name.slice(0, name.length - extension.length);
    for (let attempt = 1; attempt < 1_000; attempt += 1) {
      const candidate = attempt === 1 ? name : `${stem} (${attempt})${extension}`;
      try {
        await stat(path.join(byId.get(UPLOAD_ROOT).dir, candidate));
      } catch {
        return candidate;
      }
    }
    throw new ActionError("Trop de fichiers portent ce nom.");
  }

  return {
    maxUploadBytes,
    async list() {
      const result = [];
      for (const folder of folders) {
        const files = [];
        await walk(folder, folder.dir, 0, files);
        files.sort((left, right) => right.modified - left.modified);
        result.push({ id: folder.id, label: folder.label, path: folder.dir, files, removable: folder.id === UPLOAD_ROOT });
      }
      return result;
    },
    async resolve(id) {
      const text = String(id ?? "");
      const slash = text.indexOf("/");
      const folder = slash > 0 ? byId.get(text.slice(0, slash)) : null;
      const relative = slash > 0 ? text.slice(slash + 1) : "";
      if (!folder || !relative || /[\\:\u0000]/.test(relative)) throw new ActionError("Fichier introuvable.");
      const target = path.resolve(folder.dir, ...relative.split("/"));
      if (!inside(folder.dir, target) || !mediaKind(target)) throw new ActionError("Fichier refusé.");
      try {
        if (!(await stat(target)).isFile()) throw new Error("pas un fichier");
      } catch {
        throw new ActionError("Fichier introuvable, la liste a peut-être changé.");
      }
      return { file: target, kind: mediaKind(target), folder: folder.id, name: path.basename(target) };
    },
    async save(rawName, body, declaredSize = NaN) {
      const name = cleanFileName(rawName);
      if (!name) throw new ActionError("Formats acceptés : mp3, wav, flac, m4a, aac, ogg, opus, mp4, mkv, webm, mov.");
      if (declaredSize > maxUploadBytes) throw new ActionError(`Fichier trop lourd (${Math.round(maxUploadBytes / 1_048_576)} Mo max).`);
      const directory = byId.get(UPLOAD_ROOT).dir;
      await mkdir(directory, { recursive: true });
      const finalName = await uniqueName(name);
      const partial = path.join(directory, `.${finalName}.${process.pid}.part`);
      try {
        await pipeline(body, sizeLimit(maxUploadBytes), createWriteStream(partial, { flags: "wx" }));
        if ((await stat(partial)).size === 0) throw new ActionError("Fichier vide.");
        await rename(partial, path.join(directory, finalName));
      } catch (error) {
        await rm(partial, { force: true }).catch(() => {});
        throw error;
      }
      return { id: `${UPLOAD_ROOT}/${finalName}`, name: finalName, kind: mediaKind(finalName) };
    },
    async remove(id) {
      const { file, folder, name } = await this.resolve(id);
      if (folder !== UPLOAD_ROOT) throw new ActionError("Seuls les fichiers envoyés depuis le dashboard peuvent être supprimés ici.");
      try {
        await rm(file, { force: true });
      } catch (error) {
        if (error?.code === "EBUSY" || error?.code === "EPERM") throw new ActionError("Fichier en cours d'utilisation : arrête sa lecture puis réessaie.");
        throw error;
      }
      return name;
    },
  };
}
