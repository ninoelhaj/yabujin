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

function loadPicture(src) {
  const clean = safeImage(src);
  if (!clean) return Promise.resolve(null);
  const picture = new Image();
  picture.src = clean;
  return picture.decode().then(() => picture).catch(() => null);
}

const INK = {
  gold: "#e2b866",
  goldLight: "#fbe6b4",
  goldDeep: "#8f5d22",
  cream: "#fbf3ea",
  red: "#e10613",
  hot: "#ff2a36",
  lacquer: "#120404",
  muted: "#b3a196",
};

const NODE_STYLE = {
  self: { radius: 40, text: INK.cream },
  name: { radius: 7, text: INK.cream },
  server: { radius: 18, text: INK.goldLight },
  friend: { radius: 16, text: INK.cream },
  twin: { radius: 11, text: "#ff6670" },
  account: { radius: 10, text: INK.cream },
  clan: { radius: 15, text: INK.goldLight },
};

const SHOWN = { name: 6, server: 6, twin: 4, friend: 4, account: 2, clan: 1 };
const COUNT_KEYS = { name: "names", server: "servers", twin: "twins", friend: "friends", account: "accounts" };
const MORE_WORDS = { name: ["autre nom", "autres noms"], server: ["autre serveur", "autres serveurs"], twin: ["autre", "autres"], friend: ["autre ami", "autres amis"] };
const LABEL_FONT = "700 14.5px Satoshi, 'Segoe UI', sans-serif";
const SUB_FONT = "600 10px Satoshi, 'Segoe UI', sans-serif";
const LABEL_MAX = 132;
const RIGHT_COLUMN = 7;

function legendOf(graph) {
  const counts = graph?.counts ?? {};
  return GRAPH_KEYS.filter(([, key]) => (counts[key] ?? 0) > 0).map(([kind, key, one, many]) => ({ kind, text: `${counts[key]} ${counts[key] > 1 ? many : one}` }));
}

function subOf(node) {
  return node.kind === "twin" ? null : node.sub ?? null;
}

function visibleGraph(graph) {
  const used = {};
  const keep = (node) => {
    const limit = SHOWN[node.kind];
    if (limit === undefined) return true;
    used[node.kind] = (used[node.kind] ?? 0) + 1;
    return used[node.kind] <= limit;
  };
  const firstPass = graph.nodes.filter((node) => node.kind !== "twin" && keep(node));
  const shown = new Set(firstPass.map((node) => node.id));
  const owners = new Map(graph.links.filter((link) => link.kind === "same-name").map((link) => [link.target, link.source]));
  const twins = graph.nodes.filter((node) => node.kind === "twin" && shown.has(owners.get(node.id)) && keep(node));
  const nodes = [...firstPass, ...twins];
  const ids = new Set(nodes.map((node) => node.id));
  return { nodes, links: graph.links.filter((link) => ids.has(link.source) && ids.has(link.target)), counts: graph.counts ?? {}, owners };
}

function hiddenOf(graph, kind, shownCount) {
  const total = graph.counts[COUNT_KEYS[kind]] ?? shownCount;
  return Math.max(0, total - shownCount);
}

function measureNode(ctx, node) {
  ctx.letterSpacing = "0px";
  ctx.font = LABEL_FONT;
  const label = ctx.measureText(String(node.label ?? "")).width;
  const sub = subOf(node);
  let subWidth = 0;
  if (sub) {
    ctx.font = SUB_FONT;
    ctx.letterSpacing = "1.4px";
    subWidth = ctx.measureText(String(sub).toLocaleUpperCase("fr-FR")).width;
    ctx.letterSpacing = "0px";
  }
  return Math.min(LABEL_MAX, Math.ceil(Math.max(label, subWidth)));
}

function spread(count, from, to, step) {
  const gap = count > 1 ? Math.min(step, (to - from) / (count - 1)) : 0;
  const start = (from + to) / 2 - (gap * (count - 1)) / 2;
  return Array.from({ length: count }, (_, index) => start + index * gap);
}

function layoutGraph(ctx, graph, width, height) {
  const placed = new Map();
  const more = [];
  const group = (kind) => graph.nodes.filter((node) => node.kind === kind);
  const names = group("name");
  const servers = group("server");
  const order = new Map(names.map((node, index) => [node.id, index]));
  const twins = group("twin").sort((left, right) => (order.get(graph.owners.get(left.id)) ?? 0) - (order.get(graph.owners.get(right.id)) ?? 0));
  const right = [...servers, ...group("clan"), ...group("account")].slice(0, RIGHT_COLUMN);
  const upper = twins;
  const lower = group("friend");
  const upperBand = upper.length ? 78 : null;
  const lowerBand = lower.length ? height - 38 : null;
  const columnTop = upperBand ? upperBand + 58 : 76;
  const columnBottom = lowerBand ? lowerBand - 64 : height - 34;
  const centre = { x: width / 2, y: (columnTop + columnBottom) / 2 };
  placed.set("self", { ...centre, side: 1, room: 0 });

  const columnX = (list, side) => {
    const radius = Math.max(...list.map((node) => NODE_STYLE[node.kind].radius));
    const edge = Math.max(...list.map((node) => measureNode(ctx, node))) + radius + 24;
    return side < 0 ? Math.min(centre.x - 160, Math.max(edge, 70)) : Math.max(centre.x + 160, Math.min(width - edge, width - 70));
  };

  const column = (list, side, from, to) => {
    if (!list.length) return;
    const radius = Math.max(...list.map((node) => NODE_STYLE[node.kind].radius));
    const baseX = columnX(list, side);
    const rows = spread(list.length, from, to, 60);
    const half = Math.max(1, centre.y - from, to - centre.y);
    list.forEach((node, index) => {
      const lean = Math.min(1, ((rows[index] - centre.y) / half) ** 2);
      const x = baseX - side * 30 * lean;
      placed.set(node.id, { x, y: rows[index], side, room: side < 0 ? x - radius - 18 : width - x - radius - 18 });
    });
    const hidden = hiddenOf(graph, list[0].kind, list.filter((node) => node.kind === list[0].kind).length);
    const words = MORE_WORDS[list[0].kind];
    if (hidden > 0 && words) {
      const last = placed.get(list[list.length - 1].id);
      more.push({ x: last.x + side * (radius + 9), y: last.y + 30, side, text: `+${hidden} ${hidden > 1 ? words[1] : words[0]}` });
    }
  };

  const fitBand = (list, room, gap) => {
    let chosen = list;
    let share = 0;
    while (chosen.length) {
      const fixed = chosen.reduce((sum, node) => sum + NODE_STYLE[node.kind].radius * 2 + 10, 0) + gap * (chosen.length - 1);
      share = (room - fixed) / chosen.length;
      if (share >= 64) break;
      chosen = chosen.slice(0, -1);
    }
    const labels = chosen.map((node) => measureNode(ctx, node));
    let cap = LABEL_MAX;
    while (labels.reduce((sum, value) => sum + Math.min(value, cap), 0) > share * chosen.length && cap > 64) cap -= 2;
    return chosen.map((node, index) => [node, NODE_STYLE[node.kind].radius * 2 + 10 + Math.min(labels[index], cap)]);
  };

  const band = (list, y, align, limit = width - 26) => {
    if (!list.length) return;
    const gap = 26;
    const room = align === "left" ? limit - 26 : width - 52;
    const kind = list[0].kind;
    const words = MORE_WORDS[kind];
    let kept = fitBand(list, room, gap);
    let hidden = hiddenOf(graph, kind, kept.length);
    if (hidden > 0 && words) {
      kept = fitBand(list, room - 96, gap);
      hidden = hiddenOf(graph, kind, kept.length);
    }
    const total = kept.reduce((sum, [, size]) => sum + size, 0) + gap * Math.max(0, kept.length - 1) + (hidden > 0 && words ? 96 : 0);
    let x = align === "left" ? 26 : (width - total) / 2;
    for (const [node, size] of kept) {
      const radius = NODE_STYLE[node.kind].radius;
      placed.set(node.id, { x: x + radius, y, side: 1, room: size - radius * 2 - 10 });
      x += size + gap;
    }
    if (hidden > 0 && words) more.push({ x, y, side: 1, text: `+${hidden} ${hidden > 1 ? words[1] : words[0]}` });
  };

  const rightStart = right.length ? columnX(right, 1) - Math.max(...right.map((node) => NODE_STYLE[node.kind].radius)) - 40 : width - 26;
  band(upper, upperBand, "left", rightStart);
  band(lower, lowerBand, "centre");
  column(names, -1, columnTop, columnBottom);
  column(right, 1, right.length > 5 ? 70 : columnTop, columnBottom);
  return { placed, centre, more };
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

function drawLabel(ctx, node, point) {
  const style = NODE_STYLE[node.kind] ?? NODE_STYLE.name;
  const side = point.side;
  const x = point.x + side * (style.radius + 10);
  const room = Math.max(40, Math.min(LABEL_MAX, point.room));
  const sub = subOf(node);
  ctx.textAlign = side > 0 ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
  ctx.shadowBlur = 6;
  ctx.fillStyle = style.text;
  ctx.font = LABEL_FONT;
  ctx.letterSpacing = "0px";
  ctx.fillText(fitText(ctx, node.label ?? "", room), x, sub ? point.y - 8 : point.y);
  if (sub) {
    ctx.fillStyle = "rgba(226, 184, 102, 0.82)";
    ctx.font = SUB_FONT;
    ctx.letterSpacing = "1.4px";
    ctx.fillText(fitText(ctx, String(sub).toLocaleUpperCase("fr-FR"), room), x, point.y + 9);
    ctx.letterSpacing = "0px";
  }
  ctx.shadowBlur = 0;
}

function drawMore(ctx, marker) {
  ctx.textAlign = marker.side > 0 ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(226, 184, 102, 0.7)";
  ctx.font = SUB_FONT;
  ctx.letterSpacing = "1.4px";
  ctx.fillText(marker.text.toLocaleUpperCase("fr-FR"), marker.x, marker.y);
  ctx.letterSpacing = "0px";
}

function curveOf(from, to, bend) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { x: (from.x + to.x) / 2 - dy * bend, y: (from.y + to.y) / 2 + dx * bend };
}

function roundedSquare(ctx, x, y, half, corner) {
  ctx.beginPath();
  ctx.roundRect(x - half, y - half, half * 2, half * 2, corner);
}

function lacquerFill(ctx, x, y, radius) {
  const fill = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.4, 1, x, y, radius * 1.2);
  fill.addColorStop(0, "#5c0006");
  fill.addColorStop(1, "#1a0203");
  return fill;
}

function drawInitial(ctx, text, x, y, size, color) {
  ctx.fillStyle = color;
  ctx.font = `700 ${size}px Satoshi, 'Segoe UI', sans-serif`;
  ctx.letterSpacing = "0px";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initialOf(text), x, y + 0.5);
}

function drawPicture(ctx, picture, x, y, half, shape) {
  ctx.save();
  if (shape === "square") roundedSquare(ctx, x, y, half, half * 0.32);
  else {
    ctx.beginPath();
    ctx.arc(x, y, half, 0, Math.PI * 2);
  }
  ctx.clip();
  ctx.drawImage(picture, x - half, y - half, half * 2, half * 2);
  ctx.restore();
}

function drawHalo(ctx, x, y, radius, colour, strength) {
  const halo = ctx.createRadialGradient(x, y, radius * 0.6, x, y, radius * 2.2);
  halo.addColorStop(0, `rgba(${colour}, ${strength.toFixed(3)})`);
  halo.addColorStop(1, `rgba(${colour}, 0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawEnso(ctx, x, y, radius) {
  const steps = 90;
  const start = -Math.PI * 0.62;
  const sweep = Math.PI * 1.78;
  ctx.lineCap = "round";
  for (let step = 0; step < steps; step += 1) {
    const share = step / steps;
    const from = start + share * sweep;
    const to = start + (share + 1 / steps) * sweep + 0.01;
    ctx.strokeStyle = share < 0.5 ? INK.goldLight : INK.gold;
    ctx.globalAlpha = 0.55 + 0.4 * Math.sin(Math.PI * Math.min(1, share * 1.3));
    ctx.lineWidth = 0.8 + 3.6 * Math.sin(Math.PI * Math.min(1, 0.12 + share * 0.95)) ** 0.7;
    ctx.beginPath();
    ctx.arc(x, y, radius + Math.sin(share * 9) * 0.6, from, to);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";
}

function drawNode(ctx, node, point, picture, breath) {
  const { x, y } = point;
  const radius = NODE_STYLE[node.kind]?.radius ?? 5;
  if (node.kind === "name") {
    drawHalo(ctx, x, y, radius, "226, 184, 102", 0.12 + 0.14 * breath);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = INK.lacquer;
    ctx.fillRect(-radius - 1.5, -radius - 1.5, radius * 2 + 3, radius * 2 + 3);
    const shine = ctx.createLinearGradient(-radius, -radius, radius, radius);
    shine.addColorStop(0, INK.goldLight);
    shine.addColorStop(1, INK.goldDeep);
    ctx.fillStyle = shine;
    ctx.fillRect(-radius * 0.72, -radius * 0.72, radius * 1.44, radius * 1.44);
    ctx.restore();
    return;
  }
  if (node.kind === "twin") {
    drawHalo(ctx, x, y, radius, "225, 6, 19", 0.18 + 0.2 * breath);
    roundedSquare(ctx, x, y, radius, 3);
    ctx.fillStyle = INK.red;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 214, 204, 0.6)";
    ctx.lineWidth = 1;
    roundedSquare(ctx, x, y, radius - 2.8, 2);
    ctx.stroke();
    drawInitial(ctx, String(node.label ?? "").replace(/^@/, ""), x, y, 12, INK.cream);
    return;
  }
  if (node.kind === "server") {
    drawHalo(ctx, x, y, radius, "226, 184, 102", 0.08 + 0.12 * breath);
    roundedSquare(ctx, x, y, radius, radius * 0.34);
    ctx.fillStyle = lacquerFill(ctx, x, y, radius);
    ctx.fill();
    if (picture) drawPicture(ctx, picture, x, y, radius - 2, "square");
    else drawInitial(ctx, node.label, x, y, 15, INK.goldLight);
    roundedSquare(ctx, x, y, radius, radius * 0.34);
    ctx.strokeStyle = INK.gold;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    return;
  }
  if (node.kind === "account") {
    drawHalo(ctx, x, y, radius, "226, 184, 102", 0.08 + 0.12 * breath);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = INK.lacquer;
    ctx.fill();
    ctx.strokeStyle = INK.gold;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = INK.goldLight;
    ctx.fill();
    return;
  }
  if (node.kind === "self") {
    drawHalo(ctx, x, y, radius, "225, 6, 19", 0.28 + 0.22 * breath);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = lacquerFill(ctx, x, y, radius);
    ctx.fill();
    if (picture) drawPicture(ctx, picture, x, y, radius - 2, "circle");
    else drawInitial(ctx, node.label, x, y, 28, INK.goldLight);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = INK.cream;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    drawEnso(ctx, x, y, radius + 11);
    return;
  }
  drawHalo(ctx, x, y, radius, "226, 184, 102", 0.08 + 0.12 * breath);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = lacquerFill(ctx, x, y, radius);
  ctx.fill();
  if (picture) drawPicture(ctx, picture, x, y, radius - 2, "circle");
  else drawInitial(ctx, node.label, x, y, node.kind === "clan" ? 12 : 14, node.kind === "clan" ? INK.goldLight : INK.cream);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = node.kind === "clan" ? INK.gold : "rgba(251, 243, 234, 0.85)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

const WAVE = 17;

function wavePattern(width, height) {
  const strip = document.createElement("canvas");
  strip.width = Math.ceil(width + WAVE * 4);
  strip.height = Math.ceil(height);
  const paint = strip.getContext("2d");
  const rows = Math.ceil(height / (WAVE / 2)) + 2;
  for (let row = 0; row < rows; row += 1) {
    const y = row * (WAVE / 2);
    for (let x = (row % 2) * WAVE - WAVE; x < strip.width + WAVE; x += WAVE * 2) {
      paint.beginPath();
      paint.arc(x, y, WAVE, 0, Math.PI * 2);
      paint.fillStyle = "#0b0303";
      paint.fill();
      for (const share of [1, 0.72, 0.44]) {
        paint.beginPath();
        paint.arc(x, y, WAVE * share - 0.6, Math.PI, Math.PI * 2);
        paint.strokeStyle = "rgba(226, 184, 102, 0.5)";
        paint.lineWidth = 1;
        paint.stroke();
      }
    }
  }
  paint.globalCompositeOperation = "destination-in";
  const fade = paint.createLinearGradient(0, 0, 0, strip.height);
  fade.addColorStop(0, "rgba(0, 0, 0, 0)");
  fade.addColorStop(0.55, "rgba(0, 0, 0, 0.55)");
  fade.addColorStop(1, "rgba(0, 0, 0, 1)");
  paint.fillStyle = fade;
  paint.fillRect(0, 0, strip.width, strip.height);
  return strip;
}

async function blossomDecor(width, height) {
  const picture = await loadPicture(DECOR + "prunier.webp");
  if (!picture) return null;
  const layer = document.createElement("canvas");
  const size = Math.round(height * 0.95);
  layer.width = size;
  layer.height = size;
  const paint = layer.getContext("2d");
  const crop = { x: picture.naturalWidth * 0.3, y: 0, w: picture.naturalWidth * 0.7, h: picture.naturalWidth * 0.7 };
  paint.drawImage(picture, crop.x, crop.y, crop.w, crop.h, 0, 0, size, size);
  paint.globalCompositeOperation = "destination-in";
  const fade = paint.createRadialGradient(size, 0, size * 0.15, size, 0, size * 0.95);
  fade.addColorStop(0, "rgba(0, 0, 0, 1)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  paint.fillStyle = fade;
  paint.fillRect(0, 0, size, size);
  return { layer, x: width - size, y: 0 };
}

const LINK_STYLE = {
  member: { color: "226, 184, 102", alpha: 0.5, width: 1.4, dash: [], pulse: true },
  friend: { color: "251, 243, 234", alpha: 0.36, width: 1.2, dash: [], pulse: true },
  wore: { color: "226, 184, 102", alpha: 0.42, width: 1.2, dash: [], pulse: true },
  linked: { color: "226, 184, 102", alpha: 0.38, width: 1.1, dash: [2, 4], pulse: true },
  tag: { color: "226, 184, 102", alpha: 0.42, width: 1.1, dash: [], pulse: true },
  nickname: { color: "226, 184, 102", alpha: 0.22, width: 1, dash: [1.5, 4], pulse: false },
  "same-name": { color: "255, 42, 54", alpha: 0.6, width: 1.2, dash: [5, 4], pulse: false },
};

let sky = null;

function paintSky(progress) {
  if (!sky) return false;
  const { ctx, width, height, graph, placed, centre, pictures, waves, decor, more } = sky;
  const turn = progress * Math.PI * 2;
  ctx.clearRect(0, 0, width, height);
  if (decor) {
    ctx.globalAlpha = 0.3;
    ctx.drawImage(decor.layer, decor.x, decor.y);
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = 0.55;
  ctx.drawImage(waves, -WAVE * 2 * progress - WAVE, height - waves.height);
  ctx.globalAlpha = 1;
  const pulse = Math.sin(Math.PI * progress);
  for (const link of graph.links) {
    const from = placed.get(link.source);
    const to = placed.get(link.target);
    if (!from || !to) continue;
    const style = LINK_STYLE[link.kind] ?? LINK_STYLE.wore;
    const bend = link.kind === "same-name" ? 0.12 : link.kind === "nickname" ? 0.06 : (to.x >= from.x ? -0.07 : 0.07);
    const control = curveOf(from, to, bend);
    const line = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    const base = `rgba(${style.color}, ${style.alpha})`;
    const tail = `rgba(${style.color}, ${(style.alpha * 0.6).toFixed(3)})`;
    line.addColorStop(0, base);
    if (style.pulse) {
      const peak = `rgba(251, 230, 180, ${(style.alpha + 0.45 * pulse).toFixed(3)})`;
      const mid = Math.min(0.92, Math.max(0.08, progress));
      line.addColorStop(Math.max(0, mid - 0.08), base);
      line.addColorStop(mid, peak);
      line.addColorStop(Math.min(1, mid + 0.08), tail);
    }
    line.addColorStop(1, tail);
    ctx.strokeStyle = line;
    ctx.lineWidth = style.width;
    ctx.setLineDash(style.dash);
    ctx.lineDashOffset = 0;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(control.x, control.y, to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  graph.nodes.forEach((node, index) => {
    const point = placed.get(node.id);
    if (!point) return;
    const breath = 0.5 + 0.5 * Math.sin(turn + index * 0.7);
    drawNode(ctx, node, point, pictures.get(node.id), node.kind === "self" ? 0.5 + 0.5 * Math.sin(turn) : breath);
    if (node.kind !== "self") drawLabel(ctx, node, point);
  });
  for (const marker of more) drawMore(ctx, marker);
  return true;
}

async function drawConstellation(host, fullGraph) {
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
  const waves = wavePattern(width, 96);
  const decor = await blossomDecor(width, height);
  if (!fullGraph || fullGraph.nodes.length <= 1) {
    sky = { ctx, width, height, graph: { nodes: [], links: [] }, placed: new Map(), centre: { x: width / 2, y: height / 2 }, pictures: new Map(), waves, decor, more: [] };
    paintSky(0);
    sky = null;
    ctx.fillStyle = "rgba(232, 217, 204, 0.7)";
    ctx.font = "500 15px Satoshi, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Aucune relation connue pour l'instant", width / 2, height / 2);
    return null;
  }
  const graph = visibleGraph(fullGraph);
  const { placed, centre, more } = layoutGraph(ctx, graph, width, height);
  const pictures = new Map(await Promise.all(graph.nodes.filter((node) => node.icon).map(async (node) => [node.id, await loadPicture(node.icon)])));
  sky = { ctx, width, height, graph, placed, centre, pictures, waves, decor, more };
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
