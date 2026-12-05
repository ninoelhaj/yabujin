import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/db.js";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function temporaryFolder(t, prefix = "yabujin-test-") {
  const folder = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return folder;
}

export function temporaryDatabase(t) {
  const folder = mkdtempSync(path.join(tmpdir(), "yabujin-db-"));
  const { db } = openDatabase({
    file: path.join(folder, "test.db"),
    accessFile: path.join(folder, "absent-access.json"),
  });
  t.after(() => {
    db.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  return { db, folder };
}

export const OWNER = "100000000000000001";
export const MEMBER = "200000000000000002";
export const STRANGER = "300000000000000003";
