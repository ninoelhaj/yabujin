"use strict";

const LOGO = "../../../assets/pp/yabujin-sang-net.png";
const DECOR = "../../dashboard/web/decor/";
const W = 1200;
const H = 764;
const ICONS = new Map();
const root = document.getElementById("root");
const canvas = document.getElementById("petals");

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function add(parent, ...children) {
  for (const child of children) {
    if (child) parent.append(child);
  }
  return parent;
}

function safeImage(src) {
  return typeof src === "string" && (src.startsWith("data:image/png;base64,") || src.startsWith("data:image/jpeg;base64,") || src.startsWith("data:image/webp;base64,") || src.startsWith("../")) ? src : null;
}

function image(src, className = "") {
  const clean = safeImage(src);
  if (!clean) return null;
  const node = el("img", className);
  node.alt = "";
  node.src = clean;
  return node;
}

function icon(name) {
  const body = ICONS.get(name) ?? ICONS.get("info");
  const holder = document.createElement("span");
  holder.style.display = "contents";
  holder.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body ?? ""}</svg>`;
  return holder.firstElementChild;
}

function ring(name, className = "") {
  return add(el("span", `ring ${className}`.trim()), icon(name));
}

function rich(segments) {
  const fragment = document.createDocumentFragment();
  for (const segment of Array.isArray(segments) ? segments : [{ text: segments ?? "" }]) {
    if (segment.text !== undefined) fragment.append(document.createTextNode(String(segment.text)));
    else if (segment.bold) fragment.append(add(el("b"), rich(segment.bold)));
    else if (segment.italic) fragment.append(add(el("i"), rich(segment.italic)));
    else if (segment.code !== undefined) fragment.append(el("code", "", segment.code));
    else if (segment.mention !== undefined) fragment.append(el("span", "mention", `@${segment.mention}`));
    else if (segment.link !== undefined) fragment.append(el("u", "", segment.link));
  }
  return fragment;
}

function avatar(src, letter = "", size = 34) {
  const picture = image(src, "avatar");
  const initial = letter ? initialOf(letter) : "?";
  const node = picture ?? add(el("span", "avatar"), initial !== "?" ? document.createTextNode(initial) : icon("user"));
  node.style.width = `${size}px`;
  node.style.height = `${size}px`;
  return node;
}

function kicker(text) {
  return add(el("div", "kicker"), image(LOGO), document.createTextNode(text ?? ""));
}

function hero({ kickerText, title, lead = null, art = null, cover = false, decor = "grues.webp", artWidth = 54, size = 56, lines = 2, extra = [], brush = true }) {
  const panel = el("section", "panel hero");
  const artBox = el("div", `hero-art${cover ? " cover" : ""}`);
  artBox.style.width = `${artWidth}%`;
  add(artBox, image(art) ?? image(DECOR + decor));
  const text = el("div", "hero-text");
  const heading = el("h1", "title", title);
  heading.style.fontSize = `${size}px`;
  heading.style.webkitLineClamp = String(lines);
  heading.dataset.fit = String(size);
  add(text, kicker(kickerText), heading, lead ? add(el("div", "lead"), rich(lead)) : null, ...extra);
  add(panel, artBox, text);
  if (brush) panel.append(el("div", "brush", "YABUJIN"));
  return { panel, text, heading, artWidth };
}

function fitTitle(heading, minimum = 30) {
  let size = Number(heading.dataset.fit) || 56;
  while (heading.scrollHeight > heading.clientHeight + 2 && size > minimum) {
    size -= 4;
    heading.style.fontSize = `${size}px`;
  }
}

function placeBrush(panel, artWidth) {
  const brush = panel.querySelector(".brush");
  if (!brush) return;
  const box = panel.getBoundingClientRect();
  const left = box.width * (1 - artWidth / 100) + box.width * (artWidth / 100) * 0.12 - brush.offsetWidth / 2;
  brush.style.left = `${Math.round(left)}px`;
  brush.style.top = `${Math.round(Math.max(10, (box.height - brush.offsetHeight) / 2))}px`;
  if (brush.offsetHeight > box.height - 16) {
    brush.style.fontSize = `${Math.max(30, Math.floor((60 * (box.height - 20)) / brush.offsetHeight))}px`;
    brush.style.top = `${Math.round((box.height - brush.offsetHeight) / 2)}px`;
  }
  const text = panel.querySelector(".hero-text");
  if (text) text.style.maxWidth = `${Math.max(320, brush.offsetLeft - 20)}px`;
}

function overflowing(list) {
  return list.scrollHeight > list.clientHeight + 1;
}

function trim(list, rows, moreText, floor) {
  let shown = rows.length;
  const more = el("div", "more");
  while (shown > floor && overflowing(list)) {
    shown -= 1;
    list.replaceChildren(...rows.slice(0, shown), more);
    more.textContent = moreText(rows.length - shown);
  }
}

function fitList(list, rows, moreText) {
  list.replaceChildren(...rows);
  if (!overflowing(list)) return;
  list.classList.add("compact");
  if (!overflowing(list)) return;
  trim(list, rows, moreText, Math.min(rows.length, 4));
  if (!overflowing(list)) return;
  list.classList.add("dense");
  list.replaceChildren(...rows);
  trim(list, rows, moreText, 1);
}

function stat({ label, value, note = "", iconName = "info", face = null, faceLetter = "" }) {
  const panel = el("section", "panel flame stat");
  const head = add(el("div", "card-head"), add(el("div", "row-main"), el("div", "card-title", label), note ? el("div", "card-sub", note) : null), ring(iconName));
  const body = face !== undefined && (face || faceLetter) ? add(el("div", "stat-person"), avatar(face, faceLetter, 38), el("div", "stat-value", value)) : el("div", "stat-value", value);
  return add(panel, head, body);
}

function strip(stats) {
  const panel = el("section", "panel strip");
  panel.style.gridTemplateColumns = `repeat(${Math.max(1, stats.length)}, minmax(0, 1fr))`;
  for (const item of stats) {
    const visual = item.face !== undefined && (item.face || item.faceLetter) ? avatar(item.face, item.faceLetter, 40) : ring(item.iconName ?? "info", "gold");
    const text = add(el("div", "row-main"), el("div", "strip-label", item.label), el("div", "strip-value", item.value), item.note ? el("div", "strip-note", item.note) : null);
    panel.append(add(el("div", "strip-cell"), visual, text));
  }
  return panel;
}

function progressBlock(progress, width = 470) {
  if (!progress) return null;
  const block = el("div");
  block.style.width = `${width}px`;
  block.style.marginTop = "22px";
  const bar = el("div", "progress");
  const ratio = Math.max(0, Math.min(1, Number(progress.ratio) || 0));
  const fill = el("span");
  fill.style.width = `${ratio * 100}%`;
  const knob = el("i");
  knob.style.left = `${ratio * 100}%`;
  add(bar, fill, knob);
  return add(block, bar, add(el("div", "times"), el("span", "", progress.left ?? ""), el("span", "", progress.right ?? "")));
}

function transport(note, paused = false) {
  const row = add(el("div", "transport"), ring("previous"), ring(paused ? "play" : "pause", "solid"), ring("next"), note ? el("span", "note", note) : null);
  row.style.marginTop = "14px";
  return row;
}

function board(columns, rowsTemplate) {
  const node = el("div", "board");
  node.style.gridTemplateColumns = columns;
  node.style.gridTemplateRows = rowsTemplate;
  return node;
}

function span(node, value) {
  node.style.gridColumn = value;
  return node;
}

const GRAPH_KEYS = [
  ["name", "names", "nom", "noms"],
  ["server", "servers", "serveur", "serveurs"],
  ["friend", "friends", "ami en commun", "amis en commun"],
  ["twin", "twins", "même pseudo", "mêmes pseudos"],
  ["account", "accounts", "compte lié", "comptes liés"],
];

function seeded(seedValue) {
  let state = seedValue >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function loadPicture(src) {
  const clean = safeImage(src);
  if (!clean) return Promise.resolve(null);
  const picture = new Image();
  picture.src = clean;
  return picture.decode().then(() => picture).catch(() => null);
}

const NODE_STYLE = {
  self: { radius: 30, color: "#ff2a36", glow: "rgba(255, 31, 44, 0.85)", text: "#fbf3ea" },
  name: { radius: 4.5, color: "#fbf3ea", glow: "rgba(255, 255, 255, 0.9)", text: "#fbf3ea" },
  server: { radius: 14, color: "#e2b866", glow: "rgba(226, 184, 102, 0.85)", text: "#fbe6b4" },
  friend: { radius: 11, color: "#7fd1ff", glow: "rgba(127, 209, 255, 0.85)", text: "#cfeeff" },
  twin: { radius: 5.5, color: "#ff5a66", glow: "rgba(255, 90, 102, 0.9)", text: "#ff9aa3" },
  account: { radius: 5, color: "#b9a6ff", glow: "rgba(185, 166, 255, 0.85)", text: "#ddd3ff" },
  clan: { radius: 12, color: "#e2b866", glow: "rgba(226, 184, 102, 0.85)", text: "#fbe6b4" },
};

function legendOf(graph) {
  const counts = graph?.counts ?? {};
  return GRAPH_KEYS.filter(([, key]) => (counts[key] ?? 0) > 0).map(([kind, key, one, many]) => ({ kind, text: `${counts[key]} ${counts[key] > 1 ? many : one}` }));
}

function labelWidth(node) {
  if (node.kind === "self") return 0;
  const text = Math.min(150, Math.max([...String(node.label ?? "")].length * 7.2, [...String(node.sub ?? "")].length * 5.8));
  return text + (NODE_STYLE[node.kind]?.radius ?? 5) + 16;
}

function layoutGraph(graph, width, height) {
  const random = seeded(7331);
  const centre = { x: width * 0.5, y: height * 0.52 };
  const rx = width * 0.3;
  const ry = height * 0.36;
  const placed = new Map();
  placed.set("self", { ...centre, angle: 0 });
  const group = (kind) => graph.nodes.filter((node) => node.kind === kind);
  const ring = (list, from, to, scale) => list.forEach((node, index) => {
    const angle = list.length === 1 ? (from + to) / 2 : from + (index / (list.length - 1)) * (to - from);
    const wobble = 1 + (random() - 0.5) * 0.1;
    placed.set(node.id, { x: centre.x + Math.cos(angle) * rx * scale * wobble, y: centre.y + Math.sin(angle) * ry * scale * wobble, angle });
  });
  ring(group("name"), Math.PI * 1.32, Math.PI * 0.68, 0.8);
  ring(group("server"), Math.PI * -0.34, Math.PI * 0.34, 0.8);
  ring(group("friend"), Math.PI * 0.62, Math.PI * 0.38, 0.95);
  ring([...group("account"), ...group("clan")], Math.PI * 1.4, Math.PI * 1.6, 0.92);
  const owners = new Map();
  for (const link of graph.links) {
    if (link.kind === "same-name" && !owners.has(link.target)) owners.set(link.target, link.source);
  }
  const perName = new Map();
  for (const [twin, owner] of owners) perName.set(owner, [...(perName.get(owner) ?? []), twin]);
  for (const [owner, twins] of perName) {
    const base = placed.get(owner);
    if (!base) continue;
    twins.forEach((twin, index) => {
      const angle = base.angle + (index - (twins.length - 1) / 2) * 0.26;
      placed.set(twin, { x: centre.x + Math.cos(angle) * rx * 1.42, y: centre.y + Math.sin(angle) * ry * 1.3, angle });
    });
  }
  const nodes = graph.nodes.filter((node) => placed.has(node.id));
  const sideOf = (node) => (placed.get(node.id).x >= centre.x ? 1 : -1);
  const boxOf = (node) => {
    const point = placed.get(node.id);
    const reach = labelWidth(node);
    const radius = NODE_STYLE[node.kind]?.radius ?? 5;
    if (node.kind === "self") return { left: point.x - 36, right: point.x + 36, top: point.y - 36, bottom: point.y + 36 };
    return sideOf(node) > 0
      ? { left: point.x - radius, right: point.x + reach, top: point.y - 16, bottom: point.y + 16 }
      : { left: point.x - reach, right: point.x + radius, top: point.y - 16, bottom: point.y + 16 };
  };
  const clamp = (node) => {
    const point = placed.get(node.id);
    const reach = labelWidth(node);
    const radius = NODE_STYLE[node.kind]?.radius ?? 5;
    point.x = sideOf(node) > 0 ? Math.min(width - 8 - reach, Math.max(centre.x + 44, point.x)) : Math.max(8 + reach, Math.min(centre.x - 44, point.x));
    point.y = Math.max(radius + 52, Math.min(height - radius - 16, point.y));
  };
  for (const node of nodes) if (node.kind !== "self") clamp(node);
  for (let step = 0; step < 160; step += 1) {
    let moved = false;
    for (let a = 0; a < nodes.length; a += 1) {
      for (let b = a + 1; b < nodes.length; b += 1) {
        const first = boxOf(nodes[a]);
        const second = boxOf(nodes[b]);
        const overlapX = Math.min(first.right, second.right) - Math.max(first.left, second.left);
        const overlapY = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
        if (overlapX <= 0 || overlapY <= 0) continue;
        moved = true;
        const pointA = placed.get(nodes[a].id);
        const pointB = placed.get(nodes[b].id);
        const push = Math.min(overlapY, 12) / 2 + 0.5;
        const direction = pointA.y <= pointB.y ? -1 : 1;
        if (nodes[a].kind === "self") pointB.y += (pointB.y >= centre.y ? 1 : -1) * push * 2;
        else if (nodes[b].kind === "self") pointA.y += (pointA.y >= centre.y ? 1 : -1) * push * 2;
        else {
          pointA.y += direction * push;
          pointB.y -= direction * push;
        }
      }
    }
    for (const node of nodes) if (node.kind !== "self") clamp(node);
    if (!moved) break;
  }
  return placed;
}

function initialOf(text) {
  if (String(text ?? "") === "(nom invisible)") return "?";
  const letter = [...String(text ?? "")].find((character) => /[\p{L}\p{N}]/u.test(character));
  return letter ? letter.toLocaleUpperCase("fr-FR") : "?";
}

function fitText(ctx, text, maxWidth) {
  const value = String(text ?? "");
  if (ctx.measureText(value).width <= maxWidth) return value;
  const characters = [...value];
  while (characters.length > 1 && ctx.measureText(`${characters.join("")}…`).width > maxWidth) characters.pop();
  return `${characters.join("").trimEnd()}…`;
}

function drawLabel(ctx, node, point, side, width) {
  const style = NODE_STYLE[node.kind] ?? NODE_STYLE.name;
  const gap = style.radius + 8;
  const x = point.x + side * gap;
  const room = Math.max(40, side > 0 ? width - x - 8 : x - 8);
  ctx.textAlign = side > 0 ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.95)";
  ctx.shadowBlur = 6;
  ctx.fillStyle = style.text;
  ctx.font = "600 12.5px Satoshi, 'Segoe UI', sans-serif";
  ctx.fillText(fitText(ctx, node.label ?? "", room), x, node.sub ? point.y - 7 : point.y);
  if (node.sub) {
    ctx.fillStyle = "rgba(232, 217, 204, 0.72)";
    ctx.font = "500 10.5px Satoshi, 'Segoe UI', sans-serif";
    ctx.fillText(fitText(ctx, node.sub, room), x, point.y + 8);
  }
  ctx.shadowBlur = 0;
}

let sky = null;

function paintSky(progress) {
  if (!sky) return false;
  const { ctx, width, height, graph, placed, pictures, stars, kinds } = sky;
  const turn = progress * Math.PI * 2;
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 0.6;
  for (const [from, to, strength] of sky.web) {
    ctx.strokeStyle = `rgba(232, 217, 204, ${(strength * (0.75 + 0.25 * Math.sin(turn + from.phase))).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  for (const star of stars) {
    ctx.fillStyle = `rgba(251, 243, 234, ${(star.a * (0.55 + 0.45 * Math.sin(turn * star.twinkle + star.phase))).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }
  graph.links.forEach((link, index) => {
    const from = placed.get(link.source);
    const to = placed.get(link.target);
    if (!from || !to) return;
    const gradient = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    gradient.addColorStop(0, NODE_STYLE[kinds.get(link.source)]?.glow ?? "rgba(255,255,255,0.6)");
    gradient.addColorStop(1, NODE_STYLE[kinds.get(link.target)]?.glow ?? "rgba(255,255,255,0.6)");
    ctx.strokeStyle = gradient;
    ctx.globalAlpha = link.kind === "same-name" ? 0.7 : link.kind === "nickname" ? 0.38 : 0.5;
    ctx.lineWidth = link.kind === "member" || link.kind === "friend" ? 1.4 : 1;
    ctx.setLineDash(link.kind === "same-name" ? [4, 4] : link.kind === "nickname" ? [2, 5] : []);
    ctx.lineDashOffset = -progress * 16;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const travel = (progress + (index * 0.137) % 1) % 1;
    const x = from.x + (to.x - from.x) * travel;
    const y = from.y + (to.y - from.y) * travel;
    ctx.globalAlpha = 0.9 * Math.sin(Math.PI * travel);
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = NODE_STYLE[kinds.get(link.target)]?.glow ?? "#ffffff";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  });
  ctx.globalAlpha = 1;
  const centre = placed.get("self");
  graph.nodes.forEach((node, index) => {
    const point = placed.get(node.id);
    if (!point) return;
    const style = NODE_STYLE[node.kind] ?? NODE_STYLE.name;
    const picture = pictures.get(node.id);
    const pulse = 0.5 + 0.5 * Math.sin(turn + index * 0.9);
    ctx.shadowColor = style.glow;
    ctx.shadowBlur = (node.kind === "self" ? 22 : 8) + pulse * (node.kind === "self" ? 16 : 10);
    ctx.fillStyle = style.color;
    ctx.beginPath();
    ctx.arc(point.x, point.y, style.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (picture) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(point.x, point.y, style.radius - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(picture, point.x - style.radius + 2, point.y - style.radius + 2, (style.radius - 2) * 2, (style.radius - 2) * 2);
      ctx.restore();
      ctx.strokeStyle = node.kind === "self" ? "#ffffff" : style.color;
      ctx.lineWidth = node.kind === "self" ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(point.x, point.y, style.radius - 1, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style.radius >= 10) {
      ctx.fillStyle = "#1a0b02";
      ctx.font = "700 12px Satoshi, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initialOf(node.label), point.x, point.y + 0.5);
    }
    if (node.kind === "self") {
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.rotate(turn);
      ctx.strokeStyle = "rgba(226, 184, 102, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, style.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.setLineDash([]);
    } else {
      drawLabel(ctx, node, point, point.x >= centre.x ? 1 : -1, width);
    }
  });
  return true;
}

async function drawConstellation(host, graph) {
  const width = host.clientWidth;
  const height = host.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  const surface = document.createElement("canvas");
  surface.width = Math.round(width * ratio);
  surface.height = Math.round(height * ratio);
  surface.style.width = `${width}px`;
  surface.style.height = `${height}px`;
  host.append(surface);
  const ctx = surface.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const random = seeded(2026);
  const stars = Array.from({ length: 110 }, () => ({ x: random() * width, y: random() * height, r: 0.4 + random() * 1.2, a: 0.15 + random() * 0.45, twinkle: 1 + Math.floor(random() * 3), phase: random() * Math.PI * 2 }));
  const web = [];
  for (const star of stars) {
    stars
      .map((other) => ({ other, d: Math.hypot(other.x - star.x, other.y - star.y) }))
      .filter((entry) => entry.d > 0 && entry.d < 70)
      .sort((left, right) => left.d - right.d)
      .slice(0, 2)
      .forEach(({ other, d }) => web.push([star, other, 0.12 * (1 - d / 70)]));
  }
  if (!graph || graph.nodes.length <= 1) {
    sky = { ctx, width, height, graph: { nodes: [], links: [] }, placed: new Map(), pictures: new Map(), stars, web, kinds: new Map() };
    paintSky(0);
    ctx.fillStyle = "rgba(232, 217, 204, 0.7)";
    ctx.font = "500 14px Satoshi, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Aucune relation connue pour l'instant", width / 2, height / 2);
    sky = null;
    return null;
  }
  const placed = layoutGraph(graph, width, height);
  const pictures = new Map(await Promise.all(graph.nodes.filter((node) => node.icon).map(async (node) => [node.id, await loadPicture(node.icon)])));
  sky = { ctx, width, height, graph, placed, pictures, stars, web, kinds: new Map(graph.nodes.map((node) => [node.id, node.kind])) };
  paintSky(0);
  const box = host.getBoundingClientRect();
  return { x: Math.floor(box.left), y: Math.floor(box.top), width: Math.ceil(box.width), height: Math.ceil(box.height) };
}

window.renderSky = (progress) => paintSky(progress);

const LAYOUTS = {
  listen(model) {
    const grid = board("minmax(0, 1fr)", "minmax(0, 1fr) 116px");
    const top = hero({
      kickerText: model.kicker,
      title: model.title,
      lead: model.lead,
      art: model.art,
      cover: Boolean(model.art),
      size: model.titleSize,
      extra: [progressBlock(model.progress), transport(model.pending)],
    });
    add(grid, top.panel, strip(model.stats));
    root.append(grid);
    fitTitle(top.heading, 34);
    placeBrush(top.panel, top.artWidth);
  },

  queue(model) {
    const grid = board("minmax(0, 1fr)", "300px minmax(0, 1fr)");
    const top = hero({ kickerText: model.kicker, title: model.title, lead: model.lead, art: model.art, cover: Boolean(model.art), size: model.titleSize, artWidth: 50, extra: [progressBlock(model.progress), transport(model.pending)] });
    const table = el("section", "panel pad lacquer");
    const head = add(el("div", "card-head"), el("div", "card-title", model.heading), ring("playlist", "gold"));
    const list = el("div", "list next-up");
    add(table, head, list);
    add(grid, top.panel, table);
    root.append(grid);
    fitTitle(top.heading, 30);
    placeBrush(top.panel, top.artWidth);
    const rows = model.rows.map((row) => add(el("div", "row"),
      el("span", "rank", row.rank ?? ""),
      image(row.thumb, "thumb") ?? ring("music"),
      add(el("div", "row-main"), add(el("div", "row-name"), rich(row.title)), row.by ? el("div", "row-sub", row.by) : null),
      row.by ? avatar(row.avatar, (row.by ?? "?").slice(0, 1).toUpperCase(), 28) : null,
      row.time ? el("div", "row-end", row.time) : null));
    fitList(list, rows, (count) => `+${count} de plus`);
  },

  help(model) {
    const count = Math.max(1, model.sections.length);
    const grid = board(model.sections.map((_, index) => (index === 0 ? "minmax(0, 1.12fr)" : "minmax(0, 1fr)")).join(" ") || "1fr", "200px minmax(0, 1fr)");
    const top = hero({ kickerText: model.kicker, title: model.title, lead: model.lead, decor: "prunier.webp", artWidth: 46, size: 62, lines: 1 });
    top.panel.querySelector(".hero-art img")?.style.setProperty("object-position", "60% 30%");
    grid.append(span(top.panel, `1 / span ${count}`));
    const lists = [];
    model.sections.forEach((section, index) => {
      const panel = el("section", `panel pad${index === 0 ? " flame" : ""}`);
      const list = el("div", "list");
      add(panel, add(el("div", "card-head"), el("div", "card-title", section.heading), ring(section.icon)), list);
      grid.append(panel);
      lists.push([list, section]);
    });
    root.append(grid);
    fitTitle(top.heading, 36);
    placeBrush(top.panel, top.artWidth);
    for (const [list, section] of lists) {
      const rows = section.rows.map((row) => add(el("div", "row"), ring(row.icon),
        add(el("div", "row-main"), add(el("div", "row-name"), document.createTextNode(row.name), row.args ? el("span", "args", ` ${row.args}`) : null), row.sub ? el("div", "row-sub", row.sub) : null)));
      fitList(list, rows, (left) => `+${left} autre${left > 1 ? "s" : ""}`);
    }
  },

  async person(model) {
    const grid = board("minmax(0, 1.5fr) minmax(0, 1fr)", "236px minmax(0, 1fr)");
    const panel = el("section", "panel hero");
    const artBox = add(el("div", "hero-art"), image(DECOR + "grues.webp"));
    artBox.style.width = "34%";
    const face = avatar(model.avatar, (model.name ?? "?").slice(0, 1).toUpperCase(), 150);
    face.style.borderWidth = "3px";
    face.style.boxShadow = "0 0 40px rgba(255, 31, 44, 0.45)";
    face.style.fontSize = "56px";
    const name = el("h1", "title", model.name);
    name.style.margin = "0";
    name.style.fontSize = "60px";
    name.style.webkitLineClamp = "1";
    name.dataset.fit = "60";
    const badges = model.badges.length ? add(el("div", "badges"), ...model.badges.map((src) => image(src))) : null;
    const nameRow = add(el("div", "name-row"), name, model.tag ? el("span", "gold-chip", model.tag) : null, badges);
    const facts = add(el("div", "facts"), ...model.facts.map((fact) => add(el("div", "fact"), el("b", "", fact.value), el("span", "", fact.label))));
    const text = add(el("div", "hero-text"), kicker(model.kicker), nameRow, model.handle ? el("div", "lead", model.handle) : null, facts);
    text.style.paddingLeft = "0";
    const inner = add(el("div", "person-head"), face, text);
    add(panel, artBox, inner, el("div", "brush", "YABUJIN"));

    const sky = el("section", "panel sky");
    const legend = add(el("div", "legend"), ...legendOf(model.graph).map((item) => add(el("span", `key ${item.kind}`), el("i"), document.createTextNode(item.text))));
    const canvasBox = el("div", "sky-canvas");
    add(sky, canvasBox, legend);

    const side = el("div", "side");
    const names = el("section", "panel pad lacquer");
    const nameList = el("div", "list");
    add(names, add(el("div", "card-head"), el("div", "card-title", "Noms portés"), ring("history", "gold")), nameList);
    const lower = el("section", "panel pad lacquer");
    const lowerList = el("div", "list");
    const lowerTitle = model.search ? `Recherche « ${model.search.query} »` : "Avec le bot";
    add(lower, add(el("div", "card-head"), add(el("div", "row-main"), el("div", "card-title", lowerTitle), model.search ? el("div", "card-sub", `${model.search.total} résultat${model.search.total === "1" ? "" : "s"}`) : null), ring(model.search ? "search" : "terminal", "gold")), lowerList);
    add(side, names, lower);

    add(grid, span(panel, "1 / -1"), sky, side);
    root.append(grid);
    fitTitle(name, 34);
    placeBrush(panel, 34);
    const brush = panel.querySelector(".brush");
    if (brush) text.style.maxWidth = `${Math.max(300, brush.offsetLeft - face.offsetWidth - 84)}px`;

    fitList(nameList, model.timeline.map((entry, index) => add(el("div", "row"), el("span", "rank", `#${index + 1}`),
      add(el("div", "row-main"), add(el("div", "row-name"), rich(entry.value)), el("div", "row-sub", entry.label ?? "")),
      el("div", "row-end", entry.detail ?? ""))), (count) => `+${count + (model.hiddenNames ?? 0)} autres noms`);
    if (model.search) {
      fitList(lowerList, model.search.rows.map((row) => add(el("div", `row${row.chosen ? " chosen" : ""}`), el("span", "rank word", row.rank),
        avatar(row.avatar, (row.name ?? "?").slice(0, 1).toUpperCase(), 30),
        add(el("div", "row-main"), el("div", "row-name", row.name), el("div", "row-sub", row.match)),
        el("div", "row-end", row.seen))), (count) => `+${count} de plus`);
    } else {
      const peak = Math.max(1, ...model.activity.map((item) => item.uses));
      const usageRows = model.activity.map((item) => {
        const bar = el("div", "bar");
        const fill = el("span");
        fill.style.width = `${Math.round((item.uses / peak) * 100)}%`;
        bar.append(fill);
        const row = add(el("div", "row"), el("span", "row-name", item.command), bar, el("span", "row-end", item.uses));
        row.firstChild.style.width = "64px";
        return row;
      });
      if (!usageRows.length) usageRows.push(el("div", "row-sub", "Aucune commande pour l'instant"));
      fitList(lowerList, usageRows, (count) => `+${count} de plus`);
    }
    animationRegion = await drawConstellation(canvasBox, model.graph);
  },

  generic(model) {
    const grid = board("minmax(0, 1fr)", "214px minmax(0, 1fr)");
    const facts = model.facts.length ? add(el("div", "facts"), ...model.facts.map((fact) => add(el("div", "fact"), el("b", "", fact.value), el("span", "", fact.label)))) : null;
    const top = hero({ kickerText: model.kicker, title: model.title, lead: model.lead, decor: model.decor, artWidth: 44, size: 54, lines: 1, extra: [facts] });
    if (model.crest) {
      const crest = avatar(model.crest, "", 64);
      crest.style.cssText += "position: absolute; z-index: 5; right: 26px; top: 22px; border-width: 2px; box-shadow: 0 0 24px rgba(0, 0, 0, 0.6);";
      top.panel.append(crest);
    }
    grid.append(top.panel);
    let body;
    if (model.rows.length || !model.tiles.length) {
      body = el("section", `panel pad${model.tone === "error" ? "" : " flame"}`);
      const list = el("div", "list");
      add(body, add(el("div", "card-head"), el("div", "card-title", model.heading), ring(model.icon)), list);
      grid.append(body);
      root.append(grid);
      fitTitle(top.heading, 30);
      placeBrush(top.panel, top.artWidth);
      const rows = model.rows.map((row) => {
        if (row.group) {
          const group = el("div", "row card-title", row.group);
          group.style.paddingTop = "12px";
          return group;
        }
        return add(el("div", "row"), el("span", /^#/.test(row.rank ?? "#") ? "rank" : "rank word", row.rank ?? ""),
          row.avatar || row.user ? avatar(row.avatar, "", 34) : row.icon ? ring(row.icon) : null,
          add(el("div", "row-main"), add(el("div", "row-name"), rich(row.text)), row.sub ? add(el("div", "row-sub"), rich(row.sub)) : null),
          row.gallery?.length ? add(el("div", "gallery"), ...row.gallery.map((src) => image(src))) : null,
          row.aside ? el("div", "row-end", row.aside) : null);
      });
      if (!rows.length) rows.push(el("div", "row-sub", model.empty ?? "Rien à afficher"));
      fitList(list, rows, (count) => `+${count} de plus`);
      if (model.footnote) list.append(add(el("div", "more"), rich(model.footnote)));
    } else {
      body = el("div", "tiles");
      const count = model.tiles.length;
      body.style.gridTemplateColumns = `repeat(${count <= 2 ? count : count === 4 ? 2 : 3}, minmax(0, 1fr))`;
      model.tiles.forEach((tileModel, index) => {
        const tile = el("section", `panel tile${index % 2 === 0 ? " flame" : ""}`);
        const ratio = tileModel.ratio;
        add(tile, add(el("div", "card-head"), el("div", "card-title", tileModel.label), ring(tileModel.icon)),
          add(el("div"), el("div", "tile-value", tileModel.value), ratio === null || ratio === undefined ? null : add(el("div", "gauge"), (() => {
            const fill = el("span");
            fill.style.width = `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
            return fill;
          })())));
        body.append(tile);
      });
      grid.append(body);
      root.append(grid);
      fitTitle(top.heading, 30);
      placeBrush(top.panel, top.artWidth);
    }
  },

  toast(model) {
    document.body.classList.add("toast-mode");
    const box = el("section", `toast${model.tone === "error" ? " flame" : ""}`);
    const main = el("div", "toast-main");
    const head = add(el("div", "toast-head"), ring(model.icon, model.tone === "error" ? "" : "solid"), el("div", "toast-word", model.word), model.prompt ? add(el("div", "toast-prompt"), icon("terminal"), document.createTextNode(model.prompt)) : null);
    add(main, head, add(el("div", "toast-body"), rich(model.body)));
    add(box, image(model.cover, "toast-cover"), main);
    root.append(box);
  },
};

async function settle() {
  await document.fonts.ready;
  await Promise.all([...document.images].map((picture) => picture.decode().catch(() => null)));
}

window.setIcons = (icons) => {
  ICONS.clear();
  for (const [name, body] of Object.entries(icons ?? {})) ICONS.set(name, String(body));
  return ICONS.size;
};

let animationRegion = null;

window.draw = async (model) => {
  animationRegion = null;
  sky = null;
  document.body.classList.remove("overlay", "toast-mode");
  root.replaceChildren();
  const layout = LAYOUTS[model?.layout];
  if (!layout) throw new Error(`mise en page inconnue : ${model?.layout}`);
  await document.fonts.ready;
  await layout(model);
  await settle();
  for (const heading of root.querySelectorAll(".title")) fitTitle(heading, 28);
  if (model.layout === "toast") {
    const rect = root.firstElementChild.getBoundingClientRect();
    return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
  }
  return { width: W, height: H, region: animationRegion };
};

let seed = 2026;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const PETAL_COLORS = ["#e10613", "#ff1f2c", "#b0000e", "#ff4d5e"];
const petals = Array.from({ length: 24 }, () => {
  const depth = random();
  return {
    x: random() * W,
    y: random() * H - 40,
    fall: 110 + depth * 90,
    size: 5 + depth * 7,
    drift: 8 + random() * 18,
    sway: 0.8 + random() * 1.2,
    spin: (random() - 0.5) * 5,
    flutter: 2 + random() * 3,
    phase: random() * Math.PI * 2,
    angle: random() * Math.PI * 2,
    offset: random(),
    color: PETAL_COLORS[Math.floor(random() * PETAL_COLORS.length)],
    alpha: 0.55 + depth * 0.4,
  };
});
const motes = Array.from({ length: 50 }, () => ({ x: random() * W, y: random() * H, r: 0.6 + random() * 1.5, twinkle: 1 + Math.floor(random() * 3), phase: random() * Math.PI * 2, alpha: 0.25 + random() * 0.5 }));

window.overlay = (on) => {
  document.body.classList.toggle("overlay", Boolean(on));
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  return true;
};

window.renderPetals = (progress) => {
  const ratio = window.devicePixelRatio || 1;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#e2b866";
  ctx.shadowColor = "rgba(226, 184, 102, 0.9)";
  ctx.shadowBlur = 6;
  for (const mote of motes) {
    ctx.globalAlpha = mote.alpha * (0.5 + 0.5 * Math.sin(mote.phase + progress * Math.PI * 2 * mote.twinkle));
    ctx.beginPath();
    ctx.arc(mote.x + Math.sin(mote.phase + progress * Math.PI * 2) * 4, mote.y + Math.cos(mote.phase + progress * Math.PI * 2) * 4, mote.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  for (const petal of petals) {
    const life = (progress + petal.offset) % 1;
    const fade = Math.sin(Math.PI * life);
    const y = petal.y + life * petal.fall;
    const x = petal.x + Math.sin(petal.phase + life * Math.PI * 2 * petal.sway) * petal.drift + life * 20;
    const tilt = petal.phase + life * Math.PI * 2 * petal.flutter;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(petal.angle + life * petal.spin);
    ctx.scale(1, 0.35 + Math.abs(Math.cos(tilt)) * 0.65);
    ctx.globalAlpha = petal.alpha * fade;
    const gradient = ctx.createLinearGradient(0, -petal.size, 0, petal.size);
    gradient.addColorStop(0, "#ff5a66");
    gradient.addColorStop(0.55, petal.color);
    gradient.addColorStop(1, "#5c0006");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, -petal.size);
    ctx.quadraticCurveTo(petal.size * 0.95, -petal.size * 0.2, 0, petal.size);
    ctx.quadraticCurveTo(-petal.size * 0.95, -petal.size * 0.2, 0, -petal.size);
    ctx.fill();
    ctx.strokeStyle = "#e2b866";
    ctx.globalAlpha = petal.alpha * fade * 0.7;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  return true;
};

window.laqueReady = true;
