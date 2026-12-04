import { EnvFileError, readEnv, writeEnv } from "./env-file.js";
import { CATEGORIES, FIELDS, FIELD_BY_KEY, SettingError, normalizeValue, readValue } from "./settings-schema.js";

const PUBLIC_KEYS = ["key", "category", "label", "help", "type", "default", "defaultLabel", "required", "min", "max", "unit", "slider", "display", "options", "emptyLabel", "placeholder", "patternHelp", "image", "warnOff"];

function publicField(field) {
  const copy = {};
  for (const name of PUBLIC_KEYS) {
    if (field[name] !== undefined) copy[name] = field[name];
  }
  return copy;
}

export const SCHEMA = Object.freeze({ categories: CATEGORIES, fields: FIELDS.map(publicField) });

export function createSettings({ envFile, backupDir, startupEnv }) {
  let queue = Promise.resolve();

  async function state() {
    const file = await readEnv(envFile);
    const known = new Set(FIELDS.map((field) => field.key));
    return {
      version: file.version,
      exists: file.exists,
      values: Object.fromEntries(FIELDS.map((field) => {
        const raw = file.values[field.key];
        const reading = readValue(field, raw);
        if (field.type !== "secret" && field.type !== "secret-list") {
          reading.raw = raw ?? "";
          reading.running = readValue(field, startupEnv[field.key]).value;
        }
        reading.pending = (raw ?? "") !== (startupEnv[field.key] ?? "");
        return [field.key, reading];
      })),
      others: Object.keys(file.values).filter((key) => !known.has(key)).sort(),
    };
  }

  function prepare(changes) {
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new SettingError("Modifications illisibles.");
    const entries = Object.entries(changes);
    if (!entries.length) throw new SettingError("Aucune modification à enregistrer.");
    if (entries.length > FIELDS.length) throw new SettingError("Trop de modifications d'un coup.");
    const prepared = new Map();
    for (const [key, input] of entries) {
      const field = Object.hasOwn(changes, key) ? FIELD_BY_KEY.get(key) : null;
      if (!field) throw new SettingError(`Réglage inconnu : ${String(key).slice(0, 40)}.`);
      prepared.set(key, normalizeValue(field, input));
    }
    return prepared;
  }

  return {
    read: state,
    async write({ version, changes }) {
      const prepared = prepare(changes);
      const task = queue.then(async () => {
        await writeEnv(envFile, { expectedVersion: typeof version === "string" ? version : null, changes: prepared, backupDir });
        return { changed: [...prepared.keys()], state: await state() };
      });
      queue = task.catch(() => {});
      return task;
    },
  };
}

export { EnvFileError, SettingError };
