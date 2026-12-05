import { execFile } from "node:child_process";

const CLI_TIMEOUT_MS = 8_000;
const API_TIMEOUT_MS = 8_000;
const API_URL = "https://am.i.mullvad.net/json";
const WAIT_STEP_MS = 5_000;
const REMIND_EVERY_MS = 60_000;
const WATCH_EVERY_MS = 30_000;

export function readStatus(output) {
  const lines = String(output ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const head = lines[0] ?? "";
  const state = /^connected/i.test(head) ? "connected" : /^connecting|^reconnecting/i.test(head) ? "connecting" : /^disconnect/i.test(head) ? "disconnected" : /^blocked|^error/i.test(head) ? "blocked" : "unknown";
  const relay = lines.find((line) => /^relay:/i.test(line))?.replace(/^relay:\s*/i, "") ?? /connected to (\S+)/i.exec(head)?.[1] ?? null;
  const place = state === "connected" ? lines.find((line) => /^visible location:/i.test(line))?.replace(/^visible location:\s*/i, "").split(/\.\s+ipv/i)[0].trim() ?? /\bin (.+)$/i.exec(head)?.[1] ?? null : null;
  return { state, relay: state === "connected" ? relay : null, place };
}

function runCli(args) {
  return new Promise((resolve) => {
    execFile("mullvad", args, { timeout: CLI_TIMEOUT_MS, windowsHide: true }, (error, stdout) => resolve(error ? null : String(stdout)));
  });
}

async function askApi(fetchImpl) {
  try {
    const response = await fetchImpl(API_URL, { signal: AbortSignal.timeout(API_TIMEOUT_MS), headers: { accept: "application/json" } });
    if (!response.ok) return null;
    const data = await response.json();
    return { state: data?.mullvad_exit_ip ? "connected" : "disconnected", relay: data?.mullvad_exit_ip_hostname ?? null, place: data?.mullvad_exit_ip ? data?.country ?? null : null };
  } catch {
    return null;
  }
}

export async function mullvadStatus({ cli = runCli, fetchImpl = (...args) => globalThis.fetch(...args) } = {}) {
  const output = await cli(["status"]);
  if (output !== null) return { ...readStatus(output), via: "cli" };
  const api = await askApi(fetchImpl);
  return api ? { ...api, via: "api" } : { state: "unknown", relay: null, place: null, via: "none" };
}

export async function lockdownOn({ cli = runCli } = {}) {
  const output = await cli(["lockdown-mode", "get"]);
  if (output === null) return null;
  return /:\s*on\b/i.test(output);
}

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function waitForMullvad({ check = mullvadStatus, onWaiting = () => {}, onRemind = () => {}, stepMs = WAIT_STEP_MS, remindMs = REMIND_EVERY_MS, sleep = pause } = {}) {
  let status = await check();
  if (status.state === "connected") return status;
  onWaiting(status);
  let waited = 0;
  let reminded = 0;
  while (status.state !== "connected") {
    await sleep(stepMs);
    waited += stepMs;
    status = await check();
    if (status.state !== "connected" && waited - reminded >= remindMs) {
      reminded = waited;
      onRemind(status, waited);
    }
  }
  return status;
}

export function watchMullvad({ check = mullvadStatus, onLost = () => {}, onBack = () => {}, everyMs = WATCH_EVERY_MS } = {}) {
  let connected = true;
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const status = await check();
      if (status.state === "unknown") return;
      const now = status.state === "connected";
      if (connected && !now) onLost(status);
      if (!connected && now) onBack(status);
      connected = now;
    } finally {
      running = false;
    }
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
