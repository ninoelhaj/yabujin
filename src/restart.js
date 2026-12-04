import path from "node:path";
import { fileURLToPath } from "node:url";

export const RESTART = Object.freeze({ firstSeconds: 3, maxSeconds: 300, stableSeconds: 120 });

export function nextRestartWait({ uptimeSeconds, previousWait }) {
  const quick = uptimeSeconds >= 0 && uptimeSeconds < RESTART.stableSeconds;
  if (!quick || !(previousWait >= RESTART.firstSeconds)) return RESTART.firstSeconds;
  return Math.min(RESTART.maxSeconds, previousWait * 2);
}

export function spanOf(seconds) {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  if (total < 3_600) {
    const rest = total % 60;
    return rest ? `${Math.floor(total / 60)} min ${rest} s` : `${total / 60} min`;
  }
  const minutes = Math.floor((total % 3_600) / 60);
  return minutes ? `${Math.floor(total / 3_600)} h ${minutes} min` : `${Math.floor(total / 3_600)} h`;
}

export function restartNotice({ code, uptimeSeconds, wait }) {
  const lasted = uptimeSeconds >= 0 ? ` après ${spanOf(uptimeSeconds)}` : "";
  const lines = [`Arrêt du bot (code ${code})${lasted}.`];
  if (wait > RESTART.firstSeconds) {
    lines.push(`Arrêts rapides en série : la pause double à chaque fois (${spanOf(RESTART.maxSeconds)} max).`);
  }
  lines.push(`Relance dans ${spanOf(wait)}. Appuie sur une touche pour relancer tout de suite,`, "ou ferme la fenêtre pour arrêter le bot.");
  return lines.map((line) => `  ${line}`).join("\n");
}

export function planRestart([code = "?", startedAt = "", previousWait = ""], now = Date.now()) {
  const start = Number(startedAt);
  const uptimeSeconds = start > 0 ? (now - start) / 1000 : Number.NaN;
  const wait = nextRestartWait({ uptimeSeconds, previousWait: Number(previousWait) });
  return { wait, notice: restartNotice({ code, uptimeSeconds, wait }) };
}

function launchedDirectly() {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
  const self = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
}

if (launchedDirectly()) {
  const { wait, notice } = planRestart(process.argv.slice(2));
  process.stdout.write(`\n${notice}\n`);
  process.exitCode = wait;
}
