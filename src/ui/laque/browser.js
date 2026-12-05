import { spawn } from "node:child_process";
import { get } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  path.join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
];
const START_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 30_000;
const POLL_MS = 100;

export function browserPath() {
  const custom = process.env.YABUJIN_BROWSER;
  if (custom && existsSync(custom)) {
    return custom;
  }
  return CANDIDATES.find((candidate) => existsSync(candidate)) ?? null;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readJson(url) {
  return new Promise((resolve, reject) => {
    const request = get(url, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    request.setTimeout(START_TIMEOUT_MS, () => request.destroy(new Error("le navigateur ne répond pas")));
    request.on("error", reject);
  });
}

export class HeadlessPage {
  #width;
  #height;
  #scale;
  #child = null;
  #socket = null;
  #profile = null;
  #next = 0;
  #waiting = new Map();
  #starting = null;

  constructor({ width, height, scale = 1 }) {
    this.#width = width;
    this.#height = height;
    this.#scale = scale;
  }

  get running() {
    return Boolean(this.#socket);
  }

  async #portFile() {
    const file = path.join(this.#profile, "DevToolsActivePort");
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (this.#child?.exitCode !== null && this.#child?.exitCode !== undefined) {
        throw new Error("le navigateur s'est fermé au démarrage");
      }
      if (existsSync(file)) {
        const [port] = readFileSync(file, "utf8").split(/\r?\n/);
        if (/^\d+$/.test(port)) {
          return Number(port);
        }
      }
      await pause(POLL_MS);
    }
    throw new Error("le navigateur ne répond pas");
  }

  async #open() {
    const executable = browserPath();
    if (!executable) {
      throw new Error("Edge ou Chrome introuvable");
    }
    this.#profile = mkdtempSync(path.join(tmpdir(), "yabujin-cartes-"));
    this.#child = spawn(executable, [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-default-apps",
      "--allow-file-access-from-files",
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      `--user-data-dir=${this.#profile}`,
      `--window-size=${this.#width},${this.#height}`,
      "about:blank",
    ], { stdio: "ignore", windowsHide: true });
    this.#child.once("exit", () => this.#drop());
    const port = await this.#portFile();
    const targets = await readJson(`http://127.0.0.1:${port}/json/list`);
    const page = targets.find((target) => target.type === "page");
    if (!page) {
      throw new Error("aucun onglet dans le navigateur");
    }
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(new Error("connexion au navigateur impossible"));
    });
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      const pending = message.id ? this.#waiting.get(message.id) : null;
      if (!pending) {
        return;
      }
      this.#waiting.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) {
        pending.reject(new Error(message.error.message));
      } else {
        pending.resolve(message.result);
      }
    };
    socket.onclose = () => this.#drop();
    this.#socket = socket;
    await this.call("Page.enable");
    await this.call("Emulation.setDeviceMetricsOverride", { width: this.#width, height: this.#height, deviceScaleFactor: this.#scale, mobile: false });
    await this.call("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  }

  #drop() {
    for (const pending of this.#waiting.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("navigateur fermé"));
    }
    this.#waiting.clear();
    this.#socket = null;
  }

  async start() {
    if (this.#socket) {
      return;
    }
    this.#starting ??= this.#open().catch((error) => {
      this.close();
      throw error;
    }).finally(() => {
      this.#starting = null;
    });
    await this.#starting;
  }

  call(method, params = {}) {
    if (!this.#socket) {
      return Promise.reject(new Error("navigateur pas démarré"));
    }
    return new Promise((resolve, reject) => {
      this.#next += 1;
      const id = this.#next;
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error(`le navigateur ne répond plus (${method})`));
        this.close();
      }, CALL_TIMEOUT_MS);
      this.#waiting.set(id, { resolve, reject, timer });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "erreur dans la page");
    }
    return result.result?.value;
  }

  async navigate(url) {
    await this.call("Page.navigate", { url });
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await this.evaluate("document.readyState === 'complete' && window.laqueReady === true").catch(() => false)) {
        return;
      }
      await pause(POLL_MS);
    }
    throw new Error("la page des cartes ne se charge pas");
  }

  async screenshot({ x = 0, y = 0, width, height, format = "png" }) {
    const options = format === "jpeg" ? { format: "jpeg", quality: 92 } : { format: "png" };
    const result = await this.call("Page.captureScreenshot", { ...options, fromSurface: true, optimizeForSpeed: true, clip: { x, y, width, height, scale: 1 } });
    return Buffer.from(result.data, "base64");
  }

  close() {
    try {
      this.#socket?.close();
    } catch {}
    this.#drop();
    const child = this.#child;
    const profile = this.#profile;
    this.#child = null;
    this.#profile = null;
    if (child && child.exitCode === null) {
      child.kill();
    }
    if (profile) {
      setTimeout(() => {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {}
      }, 1_500).unref?.();
    }
  }
}
