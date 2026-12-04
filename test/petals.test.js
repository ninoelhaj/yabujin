import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

const FRAME_MS = 16;

function recorder() {
  const frame = { petals: [], motes: [] };
  let origin = [0, 0];
  return {
    frame,
    fillStyle: "",
    strokeStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    lineWidth: 1,
    globalAlpha: 1,
    setTransform() {},
    clearRect() {
      frame.petals = [];
      frame.motes = [];
    },
    save() {},
    restore() {
      origin = [0, 0];
    },
    translate(x, y) {
      origin = [x, y];
      frame.petals.push(origin);
    },
    rotate() {},
    scale() {},
    beginPath() {},
    moveTo() {},
    quadraticCurveTo() {},
    stroke() {},
    arc(x, y) {
      frame.motes.push([x, y]);
    },
    fill() {},
  };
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

describe("décor pétales du dashboard", () => {
  let startPetals;

  beforeEach(async () => {
    ({ startPetals } = await import("../src/dashboard/web/lib/petals.js"));
  });

  afterEach(removePage);

  it("fait tomber des pétales et monter une poussière dorée, en quantité mesurée", () => {
    const page = installPage();
    const stop = startPetals(page.host);
    assert.equal(page.host.children[0], page.canvas);
    assert.equal(page.canvas.className, "petals");
    assert.equal(page.canvas.attributes["aria-hidden"], "true");

    const start = performance.now();
    page.run(start);
    const first = page.context.frame;
    const firstPetals = first.petals.map(([x, y]) => [x, y]);
    const firstMotes = first.motes.map(([x, y]) => [x, y]);
    assert.ok(firstPetals.length >= 10 && firstPetals.length <= 40, `pétales : ${firstPetals.length}`);
    assert.ok(firstMotes.length >= 30 && firstMotes.length <= 90, `poussière : ${firstMotes.length}`);

    for (let now = start + FRAME_MS; now <= start + 2_000; now += FRAME_MS) page.run(now);
    const later = page.context.frame;
    const fell = later.petals.filter(([, y], index) => y > firstPetals[index][1]).length;
    const rose = later.motes.filter(([, y], index) => y < firstMotes[index][1]).length;
    assert.ok(fell > later.petals.length / 2, "les pétales doivent descendre");
    assert.ok(rose > later.motes.length / 2, "la poussière doit monter");

    stop();
    assert.equal(page.canvas.removed, true);
    assert.equal(page.pending.size, 0);
  });

  it("reste immobile quand le système demande moins d'animations", () => {
    const page = installPage({ reducedMotion: true });
    startPetals(page.host);
    page.run(performance.now() + 60_000);
    assert.ok(page.context.frame.petals.length > 0, "les pétales restent affichés");
    assert.equal(page.pending.size, 0, "plus aucune frame demandée");
  });
});
