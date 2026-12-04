import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  path.join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
];

async function waitJson(url, tries = 80) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return await response.json();
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`le navigateur ne répond pas sur ${url}`);
}

export async function openBrowser({ width, height, port = 9335 }) {
  const executable = CANDIDATES.find((candidate) => existsSync(candidate));
  if (!executable) {
    throw new Error("Edge ou Chrome introuvable");
  }
  const profile = mkdtempSync(path.join(tmpdir(), "yabujin-page-"));
  const child = spawn(executable, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  const targets = await waitJson(`http://127.0.0.1:${port}/json/list`);
  const page = targets.find((target) => target.type === "page");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let next = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message));
      } else {
        resolve(message.result);
      }
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    next += 1;
    waiting.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  return {
    async load(url) {
      await send("Page.navigate", { url });
      await send("Runtime.evaluate", { expression: "new Promise((resolve) => { if (document.readyState === 'complete') resolve(); else addEventListener('load', () => resolve()); })", awaitPromise: true });
    },
    async seek(seconds) {
      await send("Runtime.evaluate", {
        expression: `(() => { const svg = document.querySelector('svg'); svg.pauseAnimations(); svg.setCurrentTime(${seconds}); return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); })()`,
        awaitPromise: true,
      });
    },
    async shot(clip, scale = 1) {
      const result = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale }, fromSurface: true });
      return Buffer.from(result.data, "base64");
    },
    async close() {
      try {
        await send("Browser.close");
      } catch {}
      socket.close();
      child.kill();
      setTimeout(() => {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {}
      }, 1500);
    },
  };
}
