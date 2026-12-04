import { FONTS } from "./fonts.js";

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function snowflake(x, y, radius, color, opacity) {
  const arms = [];
  for (let angle = 0; angle < 360; angle += 60) {
    const radians = (angle * Math.PI) / 180;
    const tip = [Math.cos(radians) * radius, Math.sin(radians) * radius];
    const knot = [tip[0] * 0.58, tip[1] * 0.58];
    const branch = radius * 0.28;
    const left = radians + Math.PI / 4;
    const right = radians - Math.PI / 4;
    arms.push(
      `M0 0L${tip[0].toFixed(1)} ${tip[1].toFixed(1)}`,
      `M${knot[0].toFixed(1)} ${knot[1].toFixed(1)}l${(Math.cos(left) * branch).toFixed(1)} ${(Math.sin(left) * branch).toFixed(1)}`,
      `M${knot[0].toFixed(1)} ${knot[1].toFixed(1)}l${(Math.cos(right) * branch).toFixed(1)} ${(Math.sin(right) * branch).toFixed(1)}`,
    );
  }
  return `<path transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" d="${arms.join("")}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="1.3" stroke-linecap="round"/>`;
}

function snowfall(width, height, color, base, count) {
  const random = seeded(width * 31 + height * 17);
  return Array.from({ length: count }, () => snowflake(width * (0.45 + random() * 0.55), height * random(), 8 + random() * 22, color, (base * (0.5 + random())).toFixed(3))).join("");
}

function stars(width, height, color, count) {
  const random = seeded(width + height * 7);
  return Array.from({ length: count }, () => `<circle cx="${(random() * width).toFixed(1)}" cy="${(random() * height).toFixed(1)}" r="${(0.5 + random() * 1.2).toFixed(2)}" fill="${color}" fill-opacity="${(0.15 + random() * 0.5).toFixed(2)}"/>`).join("");
}

function grow(random, x, y, angle, length, depth, segments) {
  if (depth === 0 || length < 2.5) {
    return;
  }
  const endX = x + Math.cos(angle) * length;
  const endY = y + Math.sin(angle) * length;
  segments.push([x, y, endX, endY, depth]);
  const spread = 0.5 + random() * 0.4;
  grow(random, endX, endY, angle + (random() - 0.5) * 0.35, length * 0.8, depth - 1, segments);
  if (random() < 0.72) {
    grow(random, endX, endY, angle + spread, length * 0.52, depth - 1, segments);
  }
  if (random() < 0.72) {
    grow(random, endX, endY, angle - spread, length * 0.52, depth - 1, segments);
  }
}

function dendrites(width, height, { tone, compact }) {
  const random = seeded(width * 7 + height * 13);
  const segments = [];
  const scale = compact ? 0.45 : Math.min(1.25, Math.max(0.7, Math.min(width, height) / 300));
  const seeds = compact
    ? [[width, 0, 1.9, 2.5, 3, 1, 4], [width, height, 3.8, 4.4, 3, 1, 4]]
    : [[width, 0, 1.75, 2.95, 5, 1, 6], [0, height, 5.0, 5.9, 3, 0.38, 4]];
  for (const [x, y, from, to, count, size, depth] of seeds) {
    for (let index = 0; index < count; index += 1) {
      const angle = from + ((to - from) * (index + random() * 0.6)) / count;
      grow(random, x, y, angle, (24 + random() * 26) * scale * size, depth, segments);
    }
  }
  const byDepth = new Map();
  for (const [x1, y1, x2, y2, depth] of segments) {
    const path = byDepth.get(depth) ?? [];
    path.push(`M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`);
    byDepth.set(depth, path);
  }
  const paths = (color, opacityBase) => [...byDepth.entries()]
    .map(([depth, path]) => `<path d="${path.join("")}" fill="none" stroke="${color}" stroke-opacity="${(opacityBase + depth * 0.055).toFixed(3)}" stroke-width="${(0.45 + depth * 0.32).toFixed(2)}" stroke-linecap="round"/>`)
    .join("");
  return `<g filter="url(#frostGlow)">${paths(tone, 0.06)}</g>${paths("#eafaff", 0.05)}`;
}

function bokeh(width, height, tone, count) {
  const random = seeded(width * 5 + height * 3);
  return Array.from({ length: count }, () => `<circle cx="${(random() * width).toFixed(1)}" cy="${(random() * height).toFixed(1)}" r="${(16 + random() * 40).toFixed(1)}" fill="${random() < 0.5 ? tone : "#ffffff"}" fill-opacity="${(0.035 + random() * 0.07).toFixed(3)}"/>`).join("");
}

function frostBackground(width, height, tone, compact) {
  return `
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0c2131"/><stop offset="0.55" stop-color="#081521"/><stop offset="1" stop-color="#04090f"/></linearGradient>
<radialGradient id="frost" cx="0%" cy="0%" r="90%"><stop offset="0" stop-color="${tone}" stop-opacity="0.24"/><stop offset="1" stop-color="${tone}" stop-opacity="0"/></radialGradient>
<radialGradient id="corner" cx="100%" cy="0%" r="55%"><stop offset="0" stop-color="#e8fbff" stop-opacity="0.14"/><stop offset="1" stop-color="#e8fbff" stop-opacity="0"/></radialGradient>
<linearGradient id="shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.055"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
<linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="${tone}"/><stop offset="1" stop-color="${tone}" stop-opacity="0.35"/></linearGradient>
<filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter>
<filter id="frostGlow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="barGlow" x="-200%" y="-10%" width="500%" height="120%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
<rect width="100%" height="100%" fill="url(#frost)"/>
<rect width="100%" height="100%" fill="url(#corner)"/>
<g filter="url(#soft)">${bokeh(width, height, tone, compact ? 3 : 7)}</g>
<rect x="${width * 0.38}" y="${-height}" width="${Math.max(90, width * 0.16)}" height="${height * 3}" fill="url(#shine)" transform="rotate(28 ${width / 2} ${height / 2})"/>
${stars(width, height, "#f2fdff", Math.round((width * height) / (compact ? 2600 : 4200)))}
${dendrites(width, height, { tone, compact })}
<rect x="0" y="0" width="4" height="${height}" fill="url(#bar)" filter="url(#barGlow)"/>
<rect x="0" y="0" width="4" height="${height}" fill="url(#bar)"/>`;
}

function accentBar(height, from, to, width = 6) {
  return `<defs><linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#bar)"/>`;
}

const FROST_TEXT = Object.freeze({
  text: "#d8eef7",
  muted: "#7d9aab",
  title: "#f4fcff",
  kicker: "#8fe3ff",
  heading: "#8fe3ff",
  mention: "#9be9ff",
  code: "#bdf3ff",
  badge: "#8fe3ff",
  badgeText: "#04202c",
  chip: "#8fe3ff",
  track: "#ffffff",
  trackOpacity: 0.12,
  fill: "#8fe3ff",
  command: "#f4fcff",
  border: "#bfefff",
  borderOpacity: 0.12,
});

export const THEMES = Object.freeze({
  profil: {
    label: "Profil Discord",
    layout: "profile",
    fonts: { title: FONTS.heavy, heavy: FONTS.heavy, kicker: FONTS.bold, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      base: "#000000",
      text: "#f2f3f5",
      soft: "#d4d7dc",
      muted: "#aeb4bb",
      title: "#ffffff",
      kicker: "#ffffff",
      heading: "#f2f3f5",
      mention: "#55c8f5",
      code: "#dbdee1",
      badge: "#ffffff",
      badgeText: "#ffffff",
      chip: "#ffffff",
      command: "#ffffff",
      track: "#ffffff",
      trackOpacity: 0.2,
      fill: "#ffffff",
      accent: "#55c8f5",
      error: "#f23f43",
      warn: "#f0b232",
      border: "#ffffff",
      borderOpacity: 0.08,
    },
    effects: { snow: true },
    background: () => "",
  },

  givre: {
    label: "Givre",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      ...FROST_TEXT,
      base: "#081521",
      text: "#dff3fb",
      muted: "#86a5b6",
      kicker: "#a8ecff",
      heading: "#a8ecff",
      mention: "#b5efff",
      badgeText: "#052433",
      chip: "#bfefff",
      fill: "#8fe3ff",
      accent: "#8fe3ff",
      accentEnd: "#ffffff",
      error: "#ff6b81",
      warn: "#ffd27a",
    },
    effects: {
      titleGradient: ["#ffffff", "#7fd8ff"],
      crystal: ["#f4fdff", "#8fe3ff"],
      glowProgress: true,
      divider: true,
      headingIcon: "❄",
      logoRing: true,
      rim: true,
    },
    background: (width, height, tone, compact) => frostBackground(width, height, tone, compact),
  },

  "givre-simple": {
    label: "Givre simple",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: { ...FROST_TEXT, base: "#08131c", accent: "#8fe3ff", accentEnd: "#ffffff", error: "#ff6b81", warn: "#ffd27a" },
    background: (width, height, tone) => `
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1c29"/><stop offset="1" stop-color="#050c13"/></linearGradient>
<radialGradient id="frost" cx="0%" cy="0%" r="85%"><stop offset="0" stop-color="${tone}" stop-opacity="0.26"/><stop offset="1" stop-color="${tone}" stop-opacity="0"/></radialGradient>
<radialGradient id="glow" cx="100%" cy="100%" r="65%"><stop offset="0" stop-color="#e3f8ff" stop-opacity="0.09"/><stop offset="1" stop-color="#e3f8ff" stop-opacity="0"/></radialGradient>
<linearGradient id="edge" x1="0" x2="1"><stop offset="0" stop-color="#bfefff" stop-opacity="0"/><stop offset="0.5" stop-color="#bfefff" stop-opacity="0.55"/><stop offset="1" stop-color="#bfefff" stop-opacity="0"/></linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
<rect width="100%" height="100%" fill="url(#frost)"/>
<rect width="100%" height="100%" fill="url(#glow)"/>
${snowfall(width, height, "#cfefff", 0.08, Math.max(4, Math.round(height / 70)))}
<rect x="40" y="0" width="${width - 80}" height="1.5" fill="url(#edge)"/>
${accentBar(height, tone, "#ffffff")}`,
  },

  terminal: {
    label: "Terminal givre",
    layout: "terminal",
    fonts: { title: FONTS.monoBold, kicker: FONTS.mono, body: FONTS.mono, strong: FONTS.monoBold, mono: FONTS.mono },
    colors: {
      base: "#0a1017",
      bar: "#0f1923",
      text: "#d6f6ff",
      muted: "#5a7486",
      title: "#e9fbff",
      kicker: "#6ee7ff",
      heading: "#b8a9ff",
      mention: "#8df0c6",
      code: "#ffd27a",
      badge: "#b8a9ff",
      badgeText: "#0a1017",
      chip: "#8df0c6",
      track: "#2a3d4b",
      trackOpacity: 1,
      fill: "#6ee7ff",
      command: "#6ee7ff",
      accent: "#6ee7ff",
      accentEnd: "#b8a9ff",
      error: "#ff6b81",
      warn: "#ffd27a",
      gutter: "#2f4554",
      prompt: "#8df0c6",
      border: "#24384a",
      borderOpacity: 1,
    },
    background: (width, height, tone, compact) => `
<rect width="100%" height="100%" fill="#0a1017"/>
${compact ? `<rect width="4" height="100%" fill="${tone}"/>` : `<rect width="100%" height="40" fill="#0f1923"/>
<rect y="40" width="100%" height="1" fill="#1d2e3c"/>
<circle cx="22" cy="20" r="6" fill="#6ee7ff" fill-opacity="0.85"/>
<circle cx="42" cy="20" r="6" fill="#b8a9ff" fill-opacity="0.85"/>
<circle cx="62" cy="20" r="6" fill="#e9fbff" fill-opacity="0.55"/>`}
${snowfall(width, height, "#6ee7ff", 0.035, Math.max(3, Math.round(height / 110)))}`,
  },

  neon: {
    label: "Néon (terminal)",
    layout: "terminal",
    fonts: { title: FONTS.monoBold, kicker: FONTS.mono, body: FONTS.mono, strong: FONTS.monoBold, mono: FONTS.mono },
    colors: {
      base: "#000000",
      text: "#e8faff",
      muted: "#4f6470",
      title: "#ffffff",
      kicker: "#00f0ff",
      heading: "#ff3df5",
      mention: "#00f0ff",
      code: "#ffe600",
      badge: "#ff3df5",
      badgeText: "#000000",
      chip: "#00f0ff",
      track: "#1b2a33",
      trackOpacity: 1,
      fill: "#00f0ff",
      command: "#00f0ff",
      accent: "#00f0ff",
      accentEnd: "#ff3df5",
      error: "#ff3d71",
      warn: "#ffe600",
      gutter: "#26343c",
      prompt: "#ff3df5",
      border: "#00f0ff",
      borderOpacity: 0.35,
    },
    background: (width, height, tone, compact) => {
      const scan = [];
      for (let y = 0; y < height; y += 4) {
        scan.push(`<rect y="${y}" width="${width}" height="1" fill="#00f0ff" fill-opacity="0.025"/>`);
      }
      return `<rect width="100%" height="100%" fill="#000000"/>${scan.join("")}
<defs><radialGradient id="glow" cx="100%" cy="0%" r="70%"><stop offset="0" stop-color="#ff3df5" stop-opacity="0.16"/><stop offset="1" stop-color="#ff3df5" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#glow)"/>
${compact ? `<rect width="4" height="100%" fill="${tone}"/>` : `<rect width="100%" height="40" fill="#05090c"/>
<rect y="40" width="100%" height="1" fill="#00f0ff" fill-opacity="0.45"/>
<circle cx="22" cy="20" r="6" fill="#00f0ff"/>
<circle cx="42" cy="20" r="6" fill="#ff3df5"/>
<circle cx="62" cy="20" r="6" fill="#ffe600"/>`}`;
    },
  },

  polaris: {
    label: "Polaris",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      ...FROST_TEXT,
      base: "#060b1a",
      kicker: "#ffd98a",
      heading: "#a9d8ff",
      mention: "#ffd98a",
      code: "#ffd98a",
      badge: "#ffd98a",
      badgeText: "#141022",
      chip: "#a9d8ff",
      fill: "#ffd98a",
      accent: "#a9d8ff",
      accentEnd: "#ffd98a",
      error: "#ff6b81",
      warn: "#ffd98a",
    },
    background: (width, height, tone, compact) => {
      const random = seeded(width * 3 + height);
      const points = compact ? [] : Array.from({ length: 6 }, (_, index) => [width * (0.64 + index * 0.055 + random() * 0.02), 18 + random() * Math.min(96, height - 36)]);
      const path = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
      const nodes = points.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="#e6f3ff" fill-opacity="0.8"/>`).join("");
      const starX = compact ? width - 26 : width - 120;
      const starY = compact ? height / 2 : 34;
      const starSize = compact ? 0.45 : 1;
      if (compact) {
        return `
<defs><radialGradient id="star" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff3cf" stop-opacity="0.9"/><stop offset="0.25" stop-color="#ffd98a" stop-opacity="0.35"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="#0a1124"/>
${stars(width, height, "#ffffff", Math.round(width * height / 5000))}
<circle cx="${starX}" cy="${starY}" r="${46 * starSize}" fill="url(#star)"/>
${accentBar(height, tone, "#ffd98a")}`;
      }
      return `
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1430"/><stop offset="1" stop-color="#05070f"/></linearGradient>
<radialGradient id="star" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff3cf" stop-opacity="0.9"/><stop offset="0.25" stop-color="#ffd98a" stop-opacity="0.35"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
${stars(width, height, "#ffffff", Math.round(width * height / 5000))}
<path d="${path}" fill="none" stroke="#a9d8ff" stroke-opacity="0.22" stroke-width="1"/>${nodes}
<circle cx="${width - 120}" cy="34" r="46" fill="url(#star)"/>
<path d="M${width - 120} 14L${width - 116} 30L${width - 100} 34L${width - 116} 38L${width - 120} 54L${width - 124} 38L${width - 140} 34L${width - 124} 30Z" fill="#fff3cf" fill-opacity="0.9"/>
${accentBar(height, tone, "#ffd98a")}`;
    },
  },

  aurore: {
    label: "Aurore boréale",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      ...FROST_TEXT,
      base: "#040a12",
      kicker: "#59ffc2",
      heading: "#59ffc2",
      mention: "#7fe7ff",
      badge: "#59ffc2",
      badgeText: "#03140e",
      chip: "#59ffc2",
      fill: "#59ffc2",
      accent: "#59ffc2",
      accentEnd: "#8f6bff",
      error: "#ff6b81",
      warn: "#ffd27a",
    },
    background: (width, height, tone) => `
<defs><filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="34"/></filter></defs>
<rect width="100%" height="100%" fill="#040a12"/>
${stars(width, height, "#e6fbff", Math.round(width * height / 9000))}
<ellipse cx="${width * 0.22}" cy="0" rx="${width * 0.34}" ry="95" fill="${tone}" fill-opacity="0.34" filter="url(#blur)"/>
<ellipse cx="${width * 0.58}" cy="18" rx="${width * 0.28}" ry="70" fill="#00c8ff" fill-opacity="0.26" filter="url(#blur)"/>
<ellipse cx="${width * 0.9}" cy="-10" rx="${width * 0.24}" ry="85" fill="#8f6bff" fill-opacity="0.3" filter="url(#blur)"/>
<ellipse cx="${width * 0.75}" cy="${height}" rx="${width * 0.3}" ry="60" fill="#00c8ff" fill-opacity="0.08" filter="url(#blur)"/>
${accentBar(height, tone, "#8f6bff")}`,
  },

  blizzard: {
    label: "Blizzard (clair)",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      base: "#f3f9fc",
      text: "#163847",
      muted: "#5f7c8b",
      title: "#0a2331",
      kicker: "#1395c6",
      heading: "#1395c6",
      mention: "#0b7fae",
      code: "#0a6a90",
      badge: "#1aa7d9",
      badgeText: "#ffffff",
      chip: "#1395c6",
      track: "#0a2331",
      trackOpacity: 0.1,
      fill: "#1aa7d9",
      command: "#0a2331",
      accent: "#1aa7d9",
      accentEnd: "#8fe3ff",
      error: "#e0405e",
      warn: "#c98a00",
      border: "#0a2331",
      borderOpacity: 0.1,
    },
    logoBackdrop: "#0a2331",
    background: (width, height, tone) => `
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8fcfe"/><stop offset="1" stop-color="#e1f0f7"/></linearGradient>
<radialGradient id="frost" cx="0%" cy="0%" r="75%"><stop offset="0" stop-color="#bfeaff" stop-opacity="0.55"/><stop offset="1" stop-color="#bfeaff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
<rect width="100%" height="100%" fill="url(#frost)"/>
${snowfall(width, height, "#5aa9c9", 0.14, Math.max(4, Math.round(height / 70)))}
${accentBar(height, tone, "#8fe3ff")}`,
  },

  minuit: {
    label: "Minuit néon",
    layout: "card",
    fonts: { title: FONTS.displayLight, kicker: FONTS.mono, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      ...FROST_TEXT,
      base: "#04070b",
      kicker: "#00e5ff",
      heading: "#00e5ff",
      mention: "#00e5ff",
      badge: "#00e5ff",
      badgeText: "#001218",
      chip: "#00e5ff",
      fill: "#00e5ff",
      accent: "#00e5ff",
      accentEnd: "#00e5ff",
      error: "#ff3d71",
      warn: "#ffd166",
      border: "#00e5ff",
      borderOpacity: 0.18,
    },
    background: (width, height, tone) => {
      const lines = [];
      for (let x = 28; x < width; x += 28) {
        lines.push(`<rect x="${x}" width="1" height="${height}" fill="${tone}" fill-opacity="0.035"/>`);
      }
      for (let y = 28; y < height; y += 28) {
        lines.push(`<rect y="${y}" width="${width}" height="1" fill="${tone}" fill-opacity="0.035"/>`);
      }
      const corner = 22;
      const bracket = (x, y, dx, dy) => `<path d="M${x} ${y + dy * corner}V${y}H${x + dx * corner}" fill="none" stroke="${tone}" stroke-width="2" stroke-opacity="0.9"/>`;
      return `<rect width="100%" height="100%" fill="#04070b"/>${lines.join("")}
${bracket(10, 10, 1, 1)}${bracket(width - 10, 10, -1, 1)}${bracket(10, height - 10, 1, -1)}${bracket(width - 10, height - 10, -1, -1)}`;
    },
  },

  cristal: {
    label: "Cristal",
    layout: "card",
    fonts: { title: FONTS.display, kicker: FONTS.display, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      ...FROST_TEXT,
      base: "#0a1022",
      muted: "#b4c8d8",
      kicker: "#a6f0ff",
      heading: "#c9b8ff",
      mention: "#a6f0ff",
      badge: "#ffffff",
      badgeText: "#1a1f45",
      chip: "#e6f8ff",
      fill: "#a6f0ff",
      accent: "#a6f0ff",
      accentEnd: "#b49cff",
      error: "#ff7a93",
      warn: "#ffe08a",
      border: "#ffffff",
      borderOpacity: 0.22,
    },
    background: (width, height) => `
<defs><filter id="blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="55"/></filter></defs>
<rect width="100%" height="100%" fill="#0a1022"/>
<circle cx="${width * 0.12}" cy="${height * 0.15}" r="170" fill="#3fdcff" fill-opacity="0.55" filter="url(#blur)"/>
<circle cx="${width * 0.72}" cy="${height * 0.95}" r="210" fill="#7b5cff" fill-opacity="0.5" filter="url(#blur)"/>
<circle cx="${width * 0.98}" cy="0" r="150" fill="#2f80ff" fill-opacity="0.5" filter="url(#blur)"/>
<rect x="12" y="12" width="${width - 24}" height="${height - 24}" rx="16" fill="#ffffff" fill-opacity="0.07" stroke="#ffffff" stroke-opacity="0.22"/>`,
  },

  sang: {
    label: "Sang & or (ancien)",
    layout: "card",
    fonts: { title: FONTS.bold, kicker: FONTS.bold, body: FONTS.regular, strong: FONTS.bold, mono: FONTS.mono },
    colors: {
      base: "#0d1117",
      text: "#e8e2d6",
      muted: "#8b8f99",
      title: "#ffffff",
      kicker: "#f2c14e",
      heading: "#ff5a62",
      mention: "#ff5a62",
      code: "#f2c14e",
      badge: "#f2c14e",
      badgeText: "#0d1117",
      chip: "#f2c14e",
      track: "#ffffff",
      trackOpacity: 0.12,
      fill: "#f2c14e",
      command: "#ffffff",
      accent: "#e3061f",
      accentEnd: "#f2c14e",
      error: "#ff3b3b",
      warn: "#f2c14e",
      border: "#ffffff",
      borderOpacity: 0.08,
    },
    background: (width, height, tone) => `
<defs>
<radialGradient id="r" cx="0%" cy="0%" r="85%"><stop offset="0" stop-color="${tone}" stop-opacity="0.30"/><stop offset="1" stop-color="${tone}" stop-opacity="0"/></radialGradient>
<radialGradient id="g" cx="100%" cy="100%" r="70%"><stop offset="0" stop-color="#f2c14e" stop-opacity="0.10"/><stop offset="1" stop-color="#f2c14e" stop-opacity="0"/></radialGradient>
</defs>
<rect width="100%" height="100%" fill="#0d1117"/>
<rect width="100%" height="100%" fill="url(#r)"/>
<rect width="100%" height="100%" fill="url(#g)"/>
${accentBar(height, tone, "#f2c14e")}`,
  },
});

export const DEFAULT_THEME = "profil";

export function themeOf(name) {
  return THEMES[name] ?? THEMES[DEFAULT_THEME];
}
