import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ROOT } from "../config.js";

const ASSET_DIR = path.join(ROOT, "assets", "centipede");
const ORIGINAL_SCALE = 1.575;
const RINGS = 30;
const RING_SPACING = 15.2;
const BASE_SPEED = 405;
const LEG_CYCLE = 0.22;
const LEG_WAVE = 0.0277;
const LEG_SWING = [-26, 22];
const GUN_SIZE = { width: 900, height: 557 };
const GUN_MUZZLE = [893, 152];
const GUN_PORT = [520, 96];
const GUN_GRIP_RING = 5;
const SHINE_PERIOD = 4.2;
const SPARKLES = [[316, 419, 80, 0.0833, 0.1262, 0.2024], [343, 158, 98, 0.2143, 0.2571, 0.3333], [858, 150, 116, 0.3452, 0.3881, 0.4643], [499, 98, 80, 0.4762, 0.519, 0.5952], [238, 173, 98, 0.6071, 0.65, 0.7262], [452, 302, 116, 0.7381, 0.781, 0.8571]];
const FLAMES = [
  ["2.1,-4.5 8.5,-11.7 3.5,-3.5 4.0,-2.9 25.2,-10.4 4.8,-1.4 4.9,-0.9 66.7,2.8 4.9,0.9 4.8,1.4 26.8,13.7 4.0,2.9 3.5,3.5 7.5,11.7 2.1,4.5", "-0.7,-3.9 1.4,-19.3 0.7,-3.9 0.7,3.9 -1.2,19.3 -0.7,3.9 3.9,-0.7 42.0,0.5 3.9,0.7"],
  ["2.1,-4.5 10.3,-14.1 3.5,-3.5 4.0,-2.9 28.0,-10.9 4.8,-1.4 4.9,-0.9 65.1,5.1 4.9,0.9 4.8,1.4 26.2,14.0 4.0,2.9 3.5,3.5 10.2,14.6 2.1,4.5", "-0.7,-3.9 -1.3,-17.1 0.7,-3.9 0.7,3.9 -0.5,17.2 -0.7,3.9 3.9,-0.7 39.0,-1.5 3.9,0.7"],
  ["2.1,-4.5 8.5,-13.7 3.5,-3.5 4.0,-2.9 26.2,-12.1 4.8,-1.4 4.9,-0.9 70.9,3.0 4.9,0.9 4.8,1.4 23.2,13.9 4.0,2.9 3.5,3.5 9.8,13.7 2.1,4.5", "-0.7,-3.9 -0.5,-20.5 0.7,-3.9 0.7,3.9 0.9,17.5 -0.7,3.9 3.9,-0.7 38.0,-3.1 3.9,0.7"],
];
const SPARKS = [[-17.9, 15.2, "#ff3a2a", 1.3], [-4.4, 14.2, "#ff6a3a", 1.8], [-0.6, -21.3, "#ff3a2a", 1.5], [-16.4, -5.1, "#ffd27a", 1.6], [-16.7, -16.6, "#ff6a3a", 1.3], [-18.3, -9, "#ffd27a", 1.1], [-12.4, -20.2, "#ff6a3a", 1.1]];

const DEFS = `
<radialGradient id="tergite" cx=".55" cy=".3" r=".8"><stop offset="0" stop-color="#b8321e"/><stop offset=".35" stop-color="#6e140c"/><stop offset=".75" stop-color="#2a0504"/><stop offset="1" stop-color="#0c0101"/></radialGradient>
<radialGradient id="tete" cx=".6" cy=".32" r=".85"><stop offset="0" stop-color="#f06a38"/><stop offset=".45" stop-color="#a82812"/><stop offset="1" stop-color="#2e0703"/></radialGradient>
<linearGradient id="brillant" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="tir-traceuse" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff5a1a" stop-opacity="0"/><stop offset=".7" stop-color="#ffb347"/><stop offset="1" stop-color="#fff6d8"/></linearGradient>
<radialGradient id="tir-flamme" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="62"><stop offset="0" stop-color="#ffffff"/><stop offset=".16" stop-color="#fff1c2"/><stop offset=".42" stop-color="#ffaa3c"/><stop offset=".72" stop-color="#ff4416"/><stop offset="1" stop-color="#ff1a1a" stop-opacity="0"/></radialGradient>
<radialGradient id="tir-halo"><stop offset="0" stop-color="#ff9a3a" stop-opacity=".7"/><stop offset="1" stop-color="#ff3a1a" stop-opacity="0"/></radialGradient>
<radialGradient id="tir-impact"><stop offset="0" stop-color="#fff4d0"/><stop offset=".3" stop-color="#ffb040" stop-opacity=".9"/><stop offset=".65" stop-color="#ff3a1a" stop-opacity=".5"/><stop offset="1" stop-color="#b3122b" stop-opacity="0"/></radialGradient>
<linearGradient id="tir-douille" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#d9a33a"/><stop offset="1" stop-color="#7a4e10"/></linearGradient>
<radialGradient id="tir-trou"><stop offset="0" stop-color="#050202"/><stop offset=".45" stop-color="#1a0805"/><stop offset=".62" stop-color="#ff7a2a" stop-opacity=".9"/><stop offset="1" stop-color="#ff3a1a" stop-opacity="0"/></radialGradient>
<radialGradient id="tir-trou-froid"><stop offset="0" stop-color="#050202"/><stop offset=".5" stop-color="#140806" stop-opacity=".9"/><stop offset=".75" stop-color="#3a2a20" stop-opacity=".5"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<linearGradient id="p0-reflet" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff3c0" stop-opacity="0"/><stop offset=".5" stop-color="#fffaf0" stop-opacity=".95"/><stop offset="1" stop-color="#fff3c0" stop-opacity="0"/></linearGradient>
<radialGradient id="p0-lueur"><stop offset="0" stop-color="#fff2b8" stop-opacity=".8"/><stop offset="1" stop-color="#ffc83c" stop-opacity="0"/></radialGradient>
<radialGradient id="p0-eclat"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#fff4c4"/><stop offset="1" stop-color="#ffd257" stop-opacity=".2"/></radialGradient>
<filter id="p0-recul" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope="0.85"/><feFuncG type="linear" slope="0.85"/><feFuncB type="linear" slope="0.85"/></feComponentTransfer></filter>`;

const LEG = (side) => {
  const y = side === "g" ? 1 : -1;
  return `<path d="M0,0 L-3,${9 * y}" stroke="#5a1209" stroke-width="3.2" stroke-linecap="round" fill="none"/><path d="M-3,${9 * y} L-6.5,${19 * y}" stroke="#e8ac40" stroke-width="2.3" stroke-linecap="round" fill="none"/><path d="M-3.4,${9.5 * y} L-6.2,${17.5 * y}" stroke="#fff3c8" stroke-opacity=".55" stroke-width=".7" stroke-linecap="round" fill="none"/><path d="M-6.5,${19 * y} L-17,${29 * y}" stroke="#b8741e" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M-17,${29 * y} L-21,${30.5 * y}" stroke="#6a3a08" stroke-width=".9" stroke-linecap="round" fill="none"/><circle cx="-3" cy="${9 * y}" r="1.35" fill="#3a0a05"/><circle cx="-6.5" cy="${19 * y}" r="1.05" fill="#7a4810"/>`;
};
const LEG_LEFT = LEG("g");
const LEG_RIGHT = LEG("d");
const BODY = `<ellipse cx="-1.5" cy="-13.2" rx="6.5" ry="2.8" fill="#2a0605" stroke="#0a0101" stroke-width=".6"/><ellipse cx="-1.5" cy="13.2" rx="6.5" ry="2.8" fill="#2a0605" stroke="#0a0101" stroke-width=".6"/><path d="M-10,-12.5 Q-12,0 -10,12.5 L7,14 Q12,0 7,-14 Z" fill="url(#tergite)" stroke="#080101" stroke-width=".9"/><path d="M-9.4,-11.4 Q-11.4,0 -9.4,11.4" stroke="#030000" stroke-width="2.8" fill="none" opacity=".9"/><path d="M5.8,-12.2 Q10.2,0 5.8,12.2" stroke="#ff8a62" stroke-opacity=".38" stroke-width="1.1" fill="none"/><path d="M-8.5,0 L7.5,0" stroke="#000" stroke-opacity=".4" stroke-width=".9"/><path d="M-8,-5.6 Q-1,-6.6 6.4,-6" stroke="#000" stroke-opacity=".28" stroke-width=".6" fill="none"/><path d="M-8,5.6 Q-1,6.6 6.4,6" stroke="#000" stroke-opacity=".28" stroke-width=".6" fill="none"/><path d="M-6.5,-10 Q0,-12.2 5.5,-10.4 Q0,-7.4 -6.5,-10 Z" fill="url(#brillant)"/><ellipse cx="1.4" cy="-8.6" rx="2.4" ry=".85" fill="#fff" opacity=".6"/><ellipse cx="0" cy="7.4" rx="3.5" ry="1" fill="#ff6a48" opacity=".18"/>`;
const HEAD = (wiggle) => `<g transform="rotate(${wiggle.toFixed(2)})"><path d="M8,-6 C20,-14 34,-24 52,-22" stroke="#e8ac40" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-dasharray="3.4 .9"/><path d="M8,6 C20,14 34,24 52,22" stroke="#e8ac40" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-dasharray="3.4 .9"/></g><path d="M7,-8 C15,-10 21,-5 18,2" stroke="#1a0302" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M7,8 C15,10 21,5 18,-2" stroke="#1a0302" stroke-width="3.4" fill="none" stroke-linecap="round"/><path d="M8,-7.5 C14,-9 19,-5.5 17.5,0" stroke="#c8501e" stroke-opacity=".5" stroke-width="1" fill="none"/><ellipse rx="10.5" ry="12" fill="url(#tete)" stroke="#120202" stroke-width=".9"/><path d="M-6,-8 Q2,-12 8,-6" stroke="#ff9a6a" stroke-opacity=".4" stroke-width="1" fill="none"/><circle cx="5.5" cy="-6.2" r="1.7" fill="#050000"/><circle cx="5.5" cy="6.2" r="1.7" fill="#050000"/><circle cx="6" cy="-6.7" r=".55" fill="#fff" opacity=".85"/><circle cx="6" cy="5.7" r=".55" fill="#fff" opacity=".85"/><ellipse cx="2.5" cy="-4.2" rx="4.2" ry="2.1" fill="#fff" opacity=".32"/>`;
const TAIL = (wiggle) => `<g transform="rotate(${wiggle.toFixed(2)})"><path d="M-5,-8 C-22,-16 -40,-19 -60,-13" stroke="#e8ac40" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-dasharray="5 1"/><path d="M-5,8 C-22,16 -40,19 -60,13" stroke="#e8ac40" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-dasharray="5 1"/></g><ellipse rx="7" ry="9.5" fill="url(#tergite)" stroke="#080101" stroke-width=".9"/><path d="M-4,-6 Q1,-8 4,-5" stroke="#ff8a62" stroke-opacity=".35" stroke-width=".9" fill="none"/><ellipse cx="1" cy="-3.4" rx="3" ry="1.4" fill="#fff" opacity=".4"/>`;
const STAR = '<path d="M0,-1 C.07,-.07 .07,-.07 1,0 C.07,.07 .07,.07 0,1 C-.07,.07 -.07,.07 -1,0 C-.07,-.07 -.07,-.07 0,-1Z" fill="url(#p0-eclat)"/><path d="M0,-1 C.07,-.07 .07,-.07 1,0 C.07,.07 .07,.07 0,1 C-.07,.07 -.07,.07 -1,0 C-.07,-.07 -.07,-.07 0,-1Z" fill="url(#p0-eclat)" transform="rotate(45) scale(.55)"/><circle r=".5" fill="url(#p0-lueur)"/><circle r=".16" fill="#fffbe8"/>';

let gunImages = null;

function gunData() {
  gunImages ??= {
    gun: `data:image/png;base64,${readFileSync(path.join(ASSET_DIR, "draco.png")).toString("base64")}`,
    gold: `data:image/png;base64,${readFileSync(path.join(ASSET_DIR, "draco-or.png")).toString("base64")}`,
  };
  return gunImages;
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function lerp(from, to, amount) {
  return from + (to - from) * amount;
}

function keyframes(time, stops) {
  if (time <= stops[0][0]) {
    return stops[0][1];
  }
  for (let index = 1; index < stops.length; index += 1) {
    const [end, value] = stops[index];
    const [start, previous] = stops[index - 1];
    if (time <= end) {
      return end === start ? value : lerp(previous, value, (time - start) / (end - start));
    }
  }
  return stops.at(-1)[1];
}

function triangle(phase) {
  const fraction = phase - Math.floor(phase);
  return fraction < 0.5 ? lerp(LEG_SWING[0], LEG_SWING[1], fraction * 2) : lerp(LEG_SWING[1], LEG_SWING[0], (fraction - 0.5) * 2);
}

function buildPath(width, { baseY, amplitude, wavelength, scale }) {
  const body = RING_SPACING * scale * (RINGS - 1);
  const from = -body - 120 * scale;
  const to = width + body + 120 * scale;
  const points = [];
  let length = 0;
  let previous = null;
  for (let x = from; x <= to; x += 2) {
    const y = baseY + amplitude * Math.sin((2 * Math.PI * x) / wavelength + 0.6) + amplitude * 0.35 * Math.sin((2 * Math.PI * x) / (wavelength * 0.47) + 1.9);
    if (previous) {
      length += Math.hypot(x - previous[0], y - previous[1]);
    }
    points.push([x, y, length]);
    previous = [x, y];
  }
  const at = (distance) => {
    const clamped = Math.max(0, Math.min(length, distance));
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle][2] < clamped) {
        low = middle;
      } else {
        high = middle;
      }
    }
    const [x1, y1, d1] = points[low];
    const [x2, y2, d2] = points[high];
    const amount = d2 === d1 ? 0 : (clamped - d1) / (d2 - d1);
    return { x: lerp(x1, x2, amount), y: lerp(y1, y2, amount), angle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI };
  };
  const startOf = (x) => points.find((point) => point[0] >= x)?.[2] ?? 0;
  return { at, length, startOf, body };
}

function matrix(x, y, angle, scale) {
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians) * scale;
  const sin = Math.sin(radians) * scale;
  return (px, py) => [x + px * cos - py * sin, y + px * sin + py * cos];
}

export function centipedeScene(width, height, options = {}) {
  const scale = options.scale ?? 0.75;
  const fps = options.fps ?? 12;
  const local = scale;
  const spacing = RING_SPACING * local;
  const speed = BASE_SPEED * local;
  const route = buildPath(width, {
    baseY: options.baseY ?? height * 0.42,
    amplitude: options.amplitude ?? 14 * local,
    wavelength: options.wavelength ?? 460,
    scale: local,
  });
  const startDistance = route.startOf(-40 * local) + 0;
  const stopDistance = route.startOf(width * (options.stopAt ?? 0.5));
  const endDistance = route.startOf(width + 40 * local) + route.body + 30 * local;
  const shots = options.shots ?? 3;
  const walkIn = (stopDistance - startDistance) / speed;
  const pause = 0.5 + shots * 0.42 + 0.35;
  const walkOut = (endDistance - stopDistance) / speed;
  const duration = walkIn + pause + walkOut;
  const stopTime = walkIn;
  const resumeTime = walkIn + pause;
  const headAt = (time) => (time <= stopTime ? startDistance + time * speed : time <= resumeTime ? stopDistance : stopDistance + (time - resumeTime) * speed);
  const walkClock = (time) => (time <= stopTime ? time : time <= resumeTime ? stopTime : time - pause);
  const gunScale = (spacing * 10.5) / GUN_SIZE.width;
  const random = seeded(Math.round(width * 3 + height * 7 + scale * 100));
  const shotList = Array.from({ length: shots }, (_, index) => ({
    time: stopTime + 0.35 + index * 0.42,
    spread: (random() - 0.5) * 6,
    reach: (options.reach ?? Math.min(300, width * 0.32)) * (0.85 + random() * 0.3),
    flame: FLAMES[index % FLAMES.length],
    drift: (random() - 0.5) * 6,
    radius: (5 + random() * 1.8) * local * 1.2,
  }));
  const frameCount = Math.max(1, Math.round(duration * fps));
  return { width, height, fps, duration, frameCount, frame: (index) => frameSvg((index / frameCount) * duration) };

  function gunPose(time) {
    const anchor = route.at(headAt(time) - spacing * GUN_GRIP_RING);
    const ahead = route.at(headAt(time) - spacing * 1);
    const behind = route.at(headAt(time) - spacing * 7);
    let angle = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI;
    let back = 0;
    for (const shot of shotList) {
      const since = time - shot.time;
      if (since >= 0 && since < 0.09) {
        angle += keyframes(since, [[0, 0], [0.012, -3.4], [0.04, 1.2], [0.09, 0]]);
        back = keyframes(since, [[0, 0], [0.012, 4 * local], [0.09, 0]]);
      }
    }
    const radians = (angle * Math.PI) / 180;
    const x = anchor.x - Math.cos(radians) * back;
    const y = anchor.y - Math.sin(radians) * back;
    const toWorld = (px, py) => matrix(x, y, angle, gunScale)(px - GUN_SIZE.width / 2, py - GUN_SIZE.height * 0.42);
    return { x, y, angle, toWorld };
  }

  function centipedeSvg(time) {
    const head = headAt(time);
    const walked = walkClock(time);
    const parts = [];
    for (let ring = RINGS - 1; ring >= 0; ring -= 1) {
      const point = route.at(head - ring * spacing);
      const place = `translate(${point.x.toFixed(2)},${point.y.toFixed(2)}) rotate(${point.angle.toFixed(2)}) scale(${local.toFixed(4)})`;
      if (ring === 0) {
        parts.push(`<g transform="${place}">${HEAD(keyframes(time % 1.3, [[0, -5], [0.65, 5], [1.3, -5]]))}</g>`);
      } else if (ring === RINGS - 1) {
        parts.push(`<g transform="${place}">${TAIL(keyframes(time % 1.7, [[0, -3], [0.85, 3], [1.7, -3]]))}</g>`);
      } else {
        const leg = ring % 8;
        const wave = (leg % 4) * LEG_WAVE + (leg >= 4 ? LEG_CYCLE / 2 : 0);
        const left = triangle((walked + wave) / LEG_CYCLE);
        const right = triangle((walked + wave + LEG_CYCLE / 2) / LEG_CYCLE);
        parts.push(`<g transform="${place}"><g transform="translate(0,11)"><g transform="rotate(${left.toFixed(1)})">${LEG_LEFT}</g></g><g transform="translate(0,-11)"><g transform="rotate(${right.toFixed(1)})">${LEG_RIGHT}</g></g>${BODY}</g>`);
      }
    }
    return parts.join("");
  }

  function gunSvg(time, withShine) {
    const { gun, gold } = gunData();
    const pose = gunPose(time);
    const shine = time % SHINE_PERIOD;
    const glow = keyframes(shine / SHINE_PERIOD, [[0, 0.04], [0.0476, 0.04], [0.2143, 0.32], [0.5238, 0.1], [1, 0.04]]);
    const sweep = keyframes(shine / SHINE_PERIOD, [[0, -420], [0.3571, 1150], [1, 1150]]);
    const stars = SPARKLES.map(([x, y, size, start, peak, end]) => {
      const amount = keyframes(shine / SHINE_PERIOD, [[0, 0], [start, 0], [peak, size], [end, 0], [1, 0]]);
      return amount > 0.5 ? `<g transform="translate(${x},${y}) scale(${amount.toFixed(1)}) rotate(${((shine / SHINE_PERIOD) * 90).toFixed(1)})">${STAR}</g>` : "";
    }).join("");
    const layers = withShine
      ? `<g mask="url(#gun-gold)" style="mix-blend-mode:screen"><rect width="900" height="557" fill="#ffd257" opacity="${glow.toFixed(3)}"/><g transform="translate(${sweep.toFixed(1)},0)"><rect x="-160" y="-200" width="190" height="957" fill="url(#p0-reflet)" transform="skewX(-22)"/><rect x="60" y="-200" width="60" height="957" fill="url(#p0-reflet)" opacity=".6" transform="skewX(-22)"/></g></g><g style="mix-blend-mode:screen">${stars}</g>`
      : "";
    return {
      pose,
      defs: withShine ? `<mask id="gun-gold" maskUnits="userSpaceOnUse" x="0" y="0" width="900" height="557"><image width="900" height="557" href="${gold}"/></mask>` : "",
      body: `<g transform="translate(${pose.x.toFixed(2)},${pose.y.toFixed(2)}) rotate(${pose.angle.toFixed(2)}) scale(${gunScale.toFixed(4)}) translate(${-GUN_SIZE.width / 2},${(-GUN_SIZE.height * 0.42).toFixed(1)})"><image width="900" height="557" href="${gun}" filter="url(#p0-recul)"/>${layers}</g>`,
    };
  }

  function effectsSvg(time) {
    const under = [];
    const over = [];
    for (const shot of shotList) {
      const since = time - shot.time;
      if (since < 0) {
        continue;
      }
      const pose = gunPose(shot.time);
      const [mx, my] = pose.toWorld(...GUN_MUZZLE);
      const direction = pose.angle + shot.spread;
      const radians = (direction * Math.PI) / 180;
      const ix = mx + Math.cos(radians) * shot.reach;
      const iy = my + Math.sin(radians) * shot.reach;
      const travel = shot.reach / 2150;
      const flashScale = local * 0.72;
      if (since < 0.07) {
        const opacity = keyframes(since, [[0, 1], [0.03, 0.75], [0.07, 0]]);
        over.push(`<g transform="translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${direction.toFixed(1)}) scale(${flashScale.toFixed(3)})" opacity="${opacity.toFixed(2)}"><circle r="34" fill="url(#tir-halo)"/><polygon points="${shot.flame[0]}" fill="url(#tir-flamme)"/><polygon points="${shot.flame[1]}" fill="url(#tir-flamme)"/><ellipse rx="8" ry="4.5" fill="#fff8e6"/></g>`);
      }
      if (since < travel) {
        const along = (since / travel) * Math.max(0, shot.reach - 40 * local);
        over.push(`<g transform="translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${direction.toFixed(1)}) scale(${local.toFixed(3)})"><rect x="${(along / local).toFixed(1)}" y="-1.6" width="40" height="3.2" rx="1.6" fill="url(#tir-traceuse)"/></g>`);
      }
      const hit = since - travel;
      if (hit >= 0) {
        const holeOpacity = keyframes(hit, [[0, 1], [2.2, 0.9], [3.2, 0]]);
        if (holeOpacity > 0.01) {
          const hot = keyframes(hit, [[0, 1], [0.5, 0]]);
          under.push(`<g transform="translate(${ix.toFixed(1)},${iy.toFixed(1)})" opacity="${holeOpacity.toFixed(2)}"><circle r="${(shot.radius * 1.27).toFixed(2)}" fill="url(#tir-trou-froid)"/>${hot > 0.01 ? `<circle r="${shot.radius.toFixed(2)}" fill="url(#tir-trou)" opacity="${hot.toFixed(2)}"/>` : ""}<circle r="${(shot.radius * 0.37).toFixed(2)}" fill="#020101"/></g>`);
        }
        if (hit < 0.27) {
          const grow = keyframes(hit, [[0, 0.01], [0.02, 0.6], [0.23, 1.15], [0.27, 1.15]]) * local;
          const fade = keyframes(hit, [[0, 1], [0.12, 0.85], [0.27, 0]]);
          const lines = SPARKS.map(([x2, y2, color, stroke]) => `<line x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"/>`).join("");
          over.push(`<g transform="translate(${ix.toFixed(1)},${iy.toFixed(1)}) rotate(${(direction + 180).toFixed(1)}) scale(${grow.toFixed(3)})" opacity="${fade.toFixed(2)}"><circle r="15" fill="url(#tir-impact)"/>${lines}</g>`);
        }
      }
      if (since < 0.7) {
        const [px, py] = pose.toWorld(...GUN_PORT);
        const rise = keyframes(since, [[0, 0], [0.07, -14.7], [0.14, -23.6], [0.21, -26.6], [0.28, -23.8], [0.35, -15.1], [0.42, -0.5], [0.49, 19.9], [0.6, 46.1], [0.7, 46.1]]) * local;
        const drift = since * shot.drift * 4 * local - since * 5 * local;
        const spin = keyframes(since, [[0, 0], [0.6, -696], [0.7, -696]]);
        const opacity = keyframes(since, [[0, 1], [0.6, 1], [0.7, 0]]);
        over.push(`<g transform="translate(${(px + drift).toFixed(1)},${(py + rise).toFixed(1)}) rotate(${spin.toFixed(0)}) scale(${local.toFixed(3)})" opacity="${opacity.toFixed(2)}"><rect x="-4" y="-1.6" width="8" height="3.2" rx="1" fill="url(#tir-douille)"/></g>`);
      }
    }
    return { under: under.join(""), over: over.join("") };
  }

  function frameSvg(time) {
    const centipede = centipedeSvg(time);
    const gun = gunSvg(time, true);
    const shadowGun = gunSvg(time, false);
    const effects = effectsSvg(time);
    const blur = 7 * (local / ORIGINAL_SCALE) * 1.6;
    const offset = [10 * (local / ORIGINAL_SCALE) * 1.6, 16 * (local / ORIGINAL_SCALE) * 1.6];
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${DEFS}${gun.defs}<filter id="ombre" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur in="SourceAlpha" stdDeviation="${blur.toFixed(2)}"/><feComponentTransfer><feFuncA type="linear" slope=".5"/></feComponentTransfer></filter></defs>${effects.under}<g filter="url(#ombre)" transform="translate(${offset[0].toFixed(1)},${offset[1].toFixed(1)})">${centipede}${shadowGun.body}</g>${centipede}${gun.body}${effects.over}</svg>`;
  }
}

const cache = new Map();

export function centipedeFrames(width, height, options = {}) {
  const key = JSON.stringify([width, height, options]);
  if (!cache.has(key)) {
    const scene = centipedeScene(width, height, options);
    const job = (async () => {
      const frames = [];
      for (let index = 0; index < scene.frameCount; index += 1) {
        frames.push(await sharp(Buffer.from(scene.frame(index)), { density: 72 }).ensureAlpha().raw().toBuffer());
      }
      return { width, height, frames, delay: Math.round(1000 / scene.fps), duration: scene.duration };
    })();
    job.catch(() => cache.delete(key));
    cache.set(key, job);
  }
  return cache.get(key);
}
