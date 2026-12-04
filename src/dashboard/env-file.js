import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";

const KEEP_BACKUPS = 10;
const KEY = /^[A-Z][A-Z0-9_]*$/;

export class EnvFileError extends Error {}

function assignment(key) {
  return new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);
}

export function formatValue(key, value) {
  if (!KEY.test(key)) throw new EnvFileError(`Nom de variable invalide : ${key}.`);
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new EnvFileError(`${key} : caractères de contrôle refusés.`);
  const candidates = [value, `'${value}'`, `"${value}"`];
  for (const candidate of candidates) {
    if (candidate === value && (/[#'"`\\]/.test(value) || value !== value.trim())) continue;
    if (candidate.startsWith("'") && value.includes("'")) continue;
    if (candidate.startsWith('"') && /["\\]/.test(value)) continue;
    if (parseEnv(`${key}=${candidate}`)[key] === value) return `${key}=${candidate}`;
  }
  throw new EnvFileError(`${key} : valeur impossible à écrire telle quelle dans .env.`);
}

export function versionOf(text) {
  return createHash("sha256").update(text).digest("base64url").slice(0, 24);
}

export function applyChanges(text, changes) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.split(/\r?\n/) : [];
  if (lines.length && lines.at(-1) === "") lines.pop();
  const before = parseEnv(text);
  for (const [key, value] of changes) {
    if (String(before[key] ?? "").includes("\n")) throw new EnvFileError(`${key} tient sur plusieurs lignes dans .env : modifie-le à la main.`);
    const matcher = assignment(key);
    const indexes = lines.flatMap((line, index) => (matcher.test(line) ? [index] : []));
    const line = value === null ? null : formatValue(key, value);
    if (line === null) {
      for (const index of indexes.reverse()) lines.splice(index, 1);
    } else if (indexes.length) {
      lines[indexes[0]] = line;
      for (const index of indexes.slice(1).reverse()) lines.splice(index, 1);
    } else {
      lines.push(line);
    }
  }
  const next = lines.length ? `${lines.join(newline)}${newline}` : "";
  const after = parseEnv(next);
  for (const [key, value] of changes) {
    if ((after[key] ?? null) !== value) throw new EnvFileError(`Le .env a une forme inhabituelle autour de ${key} : modifie-le à la main.`);
  }
  for (const [key, value] of Object.entries(before)) {
    if (!changes.has(key) && after[key] !== value) throw new EnvFileError(`Écrire ces réglages changerait aussi ${key} : modifie le .env à la main.`);
  }
  return next;
}

export async function readEnv(file) {
  const text = existsSync(file) ? await readFile(file, "utf8") : "";
  const clean = text.replace(/^\uFEFF/, "");
  return { text: clean, version: versionOf(clean), values: parseEnv(clean), exists: existsSync(file) };
}

async function backup(file, text, folder) {
  if (!text) return;
  await mkdir(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await writeFile(path.join(folder, `env-${stamp}.bak`), text, { mode: 0o600 });
  const copies = (await readdir(folder)).filter((name) => /^env-.+\.bak$/.test(name)).sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - KEEP_BACKUPS))) {
    await rm(path.join(folder, old), { force: true });
  }
}

export async function writeEnv(file, { expectedVersion, changes, backupDir }) {
  const current = await readEnv(file);
  if (expectedVersion && current.version !== expectedVersion) {
    throw new EnvFileError("Le .env a changé depuis l'ouverture de la page : recharge les réglages.");
  }
  const next = applyChanges(current.text, changes);
  if (next === current.text) return current;
  await backup(file, current.text, backupDir);
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, next, { mode: 0o600 });
  try {
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return readEnv(file);
}
