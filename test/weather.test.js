import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

const FRAME_MS = 16;

function recorder() {
  const frame = { strokes: 0, flashes: [], flakes: [] };
  const context = {
    frame,
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    setTransform() {},
    clearRect() {
      frame.strokes = 0;
      frame.flashes = [];
      frame.flakes = [];
    },
    fillRect() {
      const alpha = Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(this.fillStyle)?.[1] ?? 0);
      frame.flashes.push(alpha);
    },
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      frame.strokes += 1;
    },
    arc(x, y) {
      frame.flakes.push([x, y]);
    },
    fill() {},
  };
  return context;
}

function installPage({ reducedMotion = false } = {}) {
  const context = recorder();
  const canvas = { className: "", attributes: {}, removed: false, setAttribute(name, value) { this.attributes[name] = value; }, getContext: () => context, remove() { this.removed = true; } };
  const pending = new Map();
  let nextId = 1;
  const page = {
    canvas,
    context,
    pending,
    host: { children: [], prepend(node) { this.children.unshift(node); } },
    run(now) {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(now);
    },
  };
  globalThis.window = {
    innerWidth: 1600,
    innerHeight: 900,
    devicePixelRatio: 2,
    matchMedia: () => ({ matches: reducedMotion, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    hidden: false,
    body: page.host,
    createElement: () => canvas,
    addEventListener() {},
  };
  globalThis.requestAnimationFrame = (callback) => {
    const id = nextId++;
    pending.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => pending.delete(id);
  return page;
}

function removePage() {
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
}

describe("décor météo du dashboard", () => {
  let startWeather;

  beforeEach(async () => {
    ({ startWeather } = await import("../src/dashboard/web/lib/weather.js"));
  });

  afterEach(removePage);

  it("fait tomber la neige et lance des éclairs brefs et espacés", () => {
    const page = installPage();
    const stop = startWeather(page.host);
    assert.equal(page.host.children[0], page.canvas);
    assert.equal(page.canvas.className, "weather");
    assert.equal(page.canvas.attributes["aria-hidden"], "true");

    const start = performance.now();
    const firstFlakes = [];
    let previousFlakes = null;
    let moved = false;
    const bolts = [];
    let current = null;
    let brightest = 0;
    for (let now = start; now <= start + 60_000; now += FRAME_MS) {
      page.run(now);
      const { strokes, flashes, flakes } = page.context.frame;
      if (!firstFlakes.length) firstFlakes.push(...flakes);
      if (previousFlakes && flakes.some(([x, y], index) => x !== previousFlakes[index]?.[0] || y !== previousFlakes[index]?.[1])) moved = true;
      previousFlakes = flakes;
      brightest = Math.max(brightest, ...flashes);
      if (strokes > 0) {
        const last = bolts.at(-1);
        if (!current && last && now - last.from < 700) current = bolts.pop();
        current ??= { from: now, to: now };
        current.to = now;
      } else if (current) {
        bolts.push(current);
        current = null;
      }
    }

    assert.ok(firstFlakes.length >= 40 && firstFlakes.length <= 140, `flocons : ${firstFlakes.length}`);
    assert.ok(moved, "la neige doit bouger");
    assert.ok(bolts.length >= 2 && bolts.length <= 8, `éclairs en 60 s : ${bolts.length}`);
    for (const bolt of bolts) assert.ok(bolt.to - bolt.from <= 640, `éclair trop long : ${bolt.to - bolt.from} ms`);
    for (let index = 1; index < bolts.length; index += 1) assert.ok(bolts[index].from - bolts[index - 1].from >= 9_000);
    assert.ok(brightest > 0 && brightest <= 0.08, `flash : ${brightest}`);

    stop();
    assert.equal(page.canvas.removed, true);
    assert.equal(page.pending.size, 0);
  });

  it("reste immobile et sans éclair quand le système demande moins d'animations", () => {
    const page = installPage({ reducedMotion: true });
    startWeather(page.host);
    page.run(performance.now() + 60_000);
    const { flakes, strokes, flashes } = page.context.frame;
    assert.ok(flakes.length > 0, "la neige reste affichée");
    assert.equal(strokes, 0);
    assert.deepEqual(flashes, []);
    assert.equal(page.pending.size, 0, "plus aucune frame demandée");
  });
});
