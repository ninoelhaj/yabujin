const FLAKES_PER_MEGAPIXEL = 42;
const MAX_FLAKES = 140;
const MAX_RATIO = 1.5;
const BOLT_MIN_MS = 9_000;
const BOLT_MAX_MS = 22_000;
const BOLT_LIFE_MS = 620;
const FLASH_PEAK = 0.075;

function between(low, high) {
  return low + Math.random() * (high - low);
}

function flake(width, height, anywhere) {
  const depth = Math.random();
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -10,
    radius: 0.6 + depth * 2.1,
    fall: 14 + depth * 46,
    sway: between(0.4, 1.4),
    phase: Math.random() * Math.PI * 2,
    alpha: 0.25 + depth * 0.55,
  };
}

function branch(points, x, y, length, angle, depth) {
  let cx = x;
  let cy = y;
  const path = [[cx, cy]];
  const steps = Math.max(4, Math.round(length / 26));
  for (let step = 0; step < steps; step += 1) {
    const turn = angle + between(-0.55, 0.55);
    const reach = length / steps;
    cx += Math.sin(turn) * reach;
    cy += Math.cos(turn) * reach;
    path.push([cx, cy]);
    if (depth < 2 && Math.random() < 0.16) {
      branch(points, cx, cy, length * between(0.25, 0.45), angle + (Math.random() < 0.5 ? -1 : 1) * between(0.4, 0.9), depth + 1);
    }
  }
  points.push({ path, width: depth === 0 ? 2.4 : 1.2 / depth });
}

function bolt(width, height, born) {
  const points = [];
  branch(points, between(width * 0.12, width * 0.88), -10, height * between(0.45, 0.8), between(-0.25, 0.25), 0);
  return { points, born };
}

function flashLevel(age) {
  const t = age / BOLT_LIFE_MS;
  if (t >= 1) return 0;
  const first = Math.max(0, 1 - Math.abs(t - 0.06) / 0.06);
  const second = Math.max(0, 1 - Math.abs(t - 0.3) / 0.1) * 0.7;
  return Math.max(first, second) * (1 - t * 0.4);
}

export function startWeather(host = document.body) {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  canvas.className = "weather";
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  const context = canvas.getContext("2d");
  if (!context) return () => canvas.remove();

  let width = 0;
  let height = 0;
  let flakes = [];
  let storm = null;
  let nextBolt = performance.now() + between(3_000, 7_000);
  let last = performance.now();
  let frame = 0;

  function resize() {
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const wanted = Math.min(MAX_FLAKES, Math.round((width * height) / 1_000_000 * FLAKES_PER_MEGAPIXEL));
    flakes = flakes.slice(0, wanted);
    while (flakes.length < wanted) flakes.push(flake(width, height, true));
  }

  function drawBolt(now) {
    const age = Math.max(0, now - storm.born);
    if (age >= BOLT_LIFE_MS) {
      storm = null;
      return;
    }
    const level = flashLevel(age);
    if (level <= 0) return;
    context.fillStyle = `rgba(150, 205, 255, ${(FLASH_PEAK * level).toFixed(3)})`;
    context.fillRect(0, 0, width, height);
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.shadowColor = "rgba(120, 190, 255, 0.95)";
    context.shadowBlur = 18;
    for (const { path, width: thickness } of storm.points) {
      context.strokeStyle = `rgba(225, 240, 255, ${(0.9 * level).toFixed(3)})`;
      context.lineWidth = thickness;
      context.beginPath();
      path.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.stroke();
    }
    context.restore();
  }

  function draw(now) {
    const seconds = Math.min(0.05, (now - last) / 1000);
    last = now;
    context.clearRect(0, 0, width, height);
    if (!calm?.matches && !storm && now >= nextBolt) {
      storm = bolt(width, height, now);
      nextBolt = now + between(BOLT_MIN_MS, BOLT_MAX_MS);
    }
    if (storm) drawBolt(now);
    context.fillStyle = "#e6f2ff";
    for (const entry of flakes) {
      if (!calm?.matches) {
        entry.phase += seconds * entry.sway;
        entry.y += entry.fall * seconds;
        entry.x += Math.sin(entry.phase) * 12 * seconds;
        if (entry.y > height + 10 || entry.x < -20 || entry.x > width + 20) Object.assign(entry, flake(width, height, false));
      }
      context.globalAlpha = entry.alpha;
      context.beginPath();
      context.arc(entry.x, entry.y, entry.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    frame = calm?.matches ? 0 : requestAnimationFrame(draw);
  }

  function restart() {
    cancelAnimationFrame(frame);
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }

  resize();
  restart();
  window.addEventListener("resize", resize);
  calm?.addEventListener?.("change", restart);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) restart();
  });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    canvas.remove();
  };
}
