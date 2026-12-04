const PETALS_PER_MEGAPIXEL = 14;
const MAX_PETALS = 40;
const MOTES_PER_MEGAPIXEL = 34;
const MAX_MOTES = 90;
const MAX_RATIO = 1.5;
const PETAL_COLORS = ["#e10613", "#ff1f2c", "#b0000e", "#ff4d5e"];
const GOLD = "#e2b866";

function between(low, high) {
  return low + Math.random() * (high - low);
}

function petal(width, height, anywhere) {
  const depth = Math.random();
  return {
    x: between(-20, width + 20),
    y: anywhere ? Math.random() * height : between(-60, -12),
    size: 4 + depth * 7,
    fall: 16 + depth * 34,
    drift: between(10, 28),
    sway: between(0.5, 1.2),
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI * 2,
    spin: between(-1.4, 1.4),
    tilt: Math.random() * Math.PI * 2,
    flutter: between(1.2, 2.6),
    color: PETAL_COLORS[Math.floor(Math.random() * PETAL_COLORS.length)],
    alpha: 0.35 + depth * 0.45,
  };
}

function mote(width, height, anywhere) {
  const depth = Math.random();
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : height + 8,
    radius: 0.5 + depth * 1.4,
    rise: 4 + depth * 12,
    phase: Math.random() * Math.PI * 2,
    twinkle: between(0.6, 1.8),
    alpha: 0.2 + depth * 0.5,
  };
}

function drawPetal(context, entry) {
  const squash = 0.35 + Math.abs(Math.cos(entry.tilt)) * 0.65;
  context.save();
  context.translate(entry.x, entry.y);
  context.rotate(entry.angle);
  context.scale(1, squash);
  context.globalAlpha = entry.alpha;
  context.fillStyle = entry.color;
  context.beginPath();
  context.moveTo(0, -entry.size);
  context.quadraticCurveTo(entry.size * 0.95, -entry.size * 0.2, 0, entry.size);
  context.quadraticCurveTo(-entry.size * 0.95, -entry.size * 0.2, 0, -entry.size);
  context.fill();
  context.strokeStyle = GOLD;
  context.globalAlpha = entry.alpha * 0.55;
  context.lineWidth = 0.6;
  context.stroke();
  context.restore();
}

export function startPetals(host = document.body) {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  canvas.className = "petals";
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  const context = canvas.getContext("2d");
  if (!context) return () => canvas.remove();

  let width = 0;
  let height = 0;
  let petals = [];
  let motes = [];
  let last = performance.now();
  let frame = 0;

  function resize() {
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const megapixels = (width * height) / 1_000_000;
    const wantedPetals = Math.min(MAX_PETALS, Math.round(megapixels * PETALS_PER_MEGAPIXEL));
    const wantedMotes = Math.min(MAX_MOTES, Math.round(megapixels * MOTES_PER_MEGAPIXEL));
    petals = petals.slice(0, wantedPetals);
    motes = motes.slice(0, wantedMotes);
    while (petals.length < wantedPetals) petals.push(petal(width, height, true));
    while (motes.length < wantedMotes) motes.push(mote(width, height, true));
  }

  function draw(now) {
    const seconds = Math.min(0.05, (now - last) / 1000);
    last = now;
    const moving = !calm?.matches;
    context.clearRect(0, 0, width, height);
    context.fillStyle = GOLD;
    context.shadowColor = "rgba(226, 184, 102, 0.9)";
    context.shadowBlur = 6;
    for (const entry of motes) {
      if (moving) {
        entry.phase += seconds * entry.twinkle;
        entry.y -= entry.rise * seconds;
        entry.x += Math.sin(entry.phase * 0.7) * 4 * seconds;
        if (entry.y < -8) Object.assign(entry, mote(width, height, false));
      }
      context.globalAlpha = entry.alpha * (0.55 + 0.45 * Math.sin(entry.phase));
      context.beginPath();
      context.arc(entry.x, entry.y, entry.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.shadowBlur = 0;
    for (const entry of petals) {
      if (moving) {
        entry.phase += seconds * entry.sway;
        entry.tilt += seconds * entry.flutter;
        entry.angle += seconds * entry.spin;
        entry.y += entry.fall * seconds;
        entry.x += (Math.sin(entry.phase) * entry.drift + 8) * seconds;
        if (entry.y > height + 20 || entry.x > width + 40) Object.assign(entry, petal(width, height, false));
      }
      drawPetal(context, entry);
    }
    context.globalAlpha = 1;
    frame = moving ? requestAnimationFrame(draw) : 0;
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
