import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "extractor.py");
const VENDOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "vendor", "python");

function pythonEnvironment() {
  if (!existsSync(VENDOR)) {
    return process.env;
  }
  return { ...process.env, PYTHONPATH: [VENDOR, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) };
}
const REQUEST_TIMEOUT_MS = 60_000;

export function downloadVideo({ python, binary, target, format, destination, signal }) {
  const entryPoint = python ? ["-B", "-X", "utf8", "-m", "yt_dlp"] : [];
  const args = [
    ...entryPoint, "--ignore-config", "--no-cache-dir", "--no-warnings", "--quiet", "--no-progress",
    "--no-playlist", "--no-part", "--no-mtime", "--socket-timeout", "10", "--retries", "1",
    "--downloader", "native", "-f", format, "-o", destination, "--", target,
  ];
  return new Promise((resolve, reject) => {
    execFile(python ?? binary, args, {
      env: python ? pythonEnvironment() : process.env,
      signal, timeout: REQUEST_TIMEOUT_MS, maxBuffer: 256 * 1024, windowsHide: true,
    }, (error, _stdout, stderr) => {
      if (!error) {
        resolve();
        return;
      }
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const line = String(stderr).split(/\r?\n/).find((entry) => entry.startsWith("ERROR:"));
      const message = error.killed ? "Le téléchargement TikTok a pris trop de temps."
        : line?.replace(/^ERROR:\s*/, "").replace(/https?:\/\/\S+/g, "[URL]").slice(0, 180) ?? "Impossible de télécharger le clip TikTok.";
      reject(new Error(message));
    });
  });
}

function whereAll(name) {
  return new Promise((resolve) => {
    execFile("where", [name], { windowsHide: true, timeout: 10_000 }, (error, stdout) => resolve(error ? [] : String(stdout).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)));
  });
}

export async function pythonCandidates(configured) {
  const found = [configured];
  if (process.platform === "win32") {
    found.push(...(await whereAll("python")));
    const base = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "Programs", "Python");
    try {
      for (const folder of readdirSync(base).sort().reverse()) {
        const executable = path.join(base, folder, "python.exe");
        if (existsSync(executable)) {
          found.push(executable);
        }
      }
    } catch {}
  }
  const seen = new Set();
  return found
    .filter((candidate) => {
      const key = candidate.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort((a, b) => Number(/windowsapps/i.test(a)) - Number(/windowsapps/i.test(b)));
}

export class Extractor {
  #python;
  #process = null;
  #pending = new Map();
  #nextId = 1;
  #buffer = "";
  #version = null;
  #stderr = "";
  #failure = null;

  constructor(python) {
    this.#python = python;
  }

  get version() {
    return this.#version;
  }

  get python() {
    return this.#python;
  }

  get failure() {
    return this.#failure;
  }

  get fullFailure() {
    return this.#stderr.trim() || this.#failure;
  }

  async start() {
    try {
      const reply = await this.#send({ op: "ping" }, 20_000);
      this.#version = reply.version;
      return true;
    } catch (error) {
      const detail = this.#stderr.trim().split(/\r?\n/).filter(Boolean).at(-1);
      this.#failure = (detail || error.message || "démarrage impossible").slice(0, 160);
      this.stop();
      return false;
    }
  }

  extract(request) {
    return this.#send({ op: "extract", ...request }, REQUEST_TIMEOUT_MS).then((reply) => reply.info);
  }

  stop() {
    const child = this.#process;
    this.#process = null;
    this.#failAll(new Error("Extracteur arrêté."));
    child?.kill();
  }

  #spawn() {
    const child = spawn(this.#python, ["-u", "-X", "utf8", SCRIPT], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: pythonEnvironment() });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (this.#process === child) this.#receive(chunk);
    });
    child.stdin.on("error", () => {});
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (this.#process === child) this.#stderr = (this.#stderr + chunk).slice(-2000);
    });
    const disconnect = (error) => {
      if (this.#process === child) {
        this.#process = null;
        this.#failAll(error);
      }
    };
    child.on("error", disconnect);
    child.on("exit", () => disconnect(new Error("Extracteur arrêté.")));
    this.#process = child;
    this.#buffer = "";
  }

  #receive(chunk) {
    this.#buffer += chunk;
    let index = this.#buffer.indexOf("\n");
    while (index !== -1) {
      const line = this.#buffer.slice(0, index);
      this.#buffer = this.#buffer.slice(index + 1);
      index = this.#buffer.indexOf("\n");
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      const waiting = this.#pending.get(message.id);
      if (!waiting) {
        continue;
      }
      this.#pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.ok) {
        waiting.resolve(message);
      } else {
        waiting.reject(Object.assign(new Error(message.error ?? "Extraction impossible."), { unsupported: Boolean(message.unsupported) }));
      }
    }
  }

  #failAll(error) {
    for (const [id, waiting] of this.#pending) {
      clearTimeout(waiting.timer);
      waiting.reject(error);
      this.#pending.delete(id);
    }
  }

  #send(payload, timeoutMs) {
    if (!this.#process) {
      this.#spawn();
    }
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        const stuck = this.#process;
        if (stuck && this.#pending.size === 0) {
          this.#process = null;
          stuck.kill();
        }
        reject(Object.assign(new Error("yt-dlp a mis trop de temps à répondre."), { timeout: true }));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#process.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        this.#process = null;
        reject(error);
      }
    });
  }
}
