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
  const node = picture ?? add(el("span", "avatar"), letter ? document.createTextNode(letter) : icon("user"));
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

const LAYOUTS = {
  listen(model) {
    const grid = board("repeat(4, minmax(0, 1fr))", "minmax(0, 1fr) 168px");
    const top = hero({
      kickerText: model.kicker,
      title: model.title,
      lead: model.lead,
      art: model.art,
      cover: Boolean(model.art),
      size: model.titleSize,
      extra: [progressBlock(model.progress), transport(model.pending)],
    });
    add(grid, span(top.panel, "1 / -1"), ...model.stats.map(stat));
    root.append(grid);
    fitTitle(top.heading, 34);
    placeBrush(top.panel, top.artWidth);
  },

  queue(model) {
    const grid = board("minmax(0, 1fr)", "300px minmax(0, 1fr)");
    const top = hero({ kickerText: model.kicker, title: model.title, lead: model.lead, art: model.art, cover: Boolean(model.art), size: model.titleSize, artWidth: 50, extra: [progressBlock(model.progress), transport(model.pending)] });
    const table = el("section", "panel flame pad");
    const head = add(el("div", "card-head"), el("div", "card-title", model.heading), ring("playlist"));
    const list = el("div", "list");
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

  person(model) {
    const grid = board("minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 1fr)", "250px minmax(0, 1fr)");
    const panel = el("section", "panel hero");
    const artBox = add(el("div", "hero-art"), image(model.banner) ?? image(DECOR + "grues.webp"));
    artBox.style.width = "40%";
    const face = avatar(model.avatar, (model.name ?? "?").slice(0, 1).toUpperCase(), 170);
    face.style.borderWidth = "3px";
    face.style.boxShadow = "0 0 40px rgba(255, 31, 44, 0.45)";
    face.style.fontSize = "64px";
    const name = el("h1", "title", model.name);
    name.style.margin = "0";
    name.style.fontSize = "64px";
    name.style.webkitLineClamp = "1";
    name.dataset.fit = "64";
    const nameRow = add(el("div"), name, model.tag ? el("span", "gold-chip", model.tag) : null);
    nameRow.style.cssText = "display: flex; align-items: center; gap: 16px; margin-top: 10px; min-width: 0;";
    const facts = add(el("div", "facts"), ...model.facts.map((fact) => add(el("div", "fact"), el("b", "", fact.value), el("span", "", fact.label))));
    const text = add(el("div", "hero-text"), kicker(model.kicker), nameRow, model.handle ? add(el("div", "lead"), rich(model.handle)) : null, facts);
    text.style.paddingLeft = "0";
    const inner = add(el("div"), face, text);
    inner.style.cssText = "position: relative; z-index: 3; display: flex; align-items: center; gap: 30px; padding: 0 34px; min-width: 0;";
    add(panel, artBox, inner, el("div", "brush", "YABUJIN"));
    const names = el("section", "panel flame pad");
    const nameList = el("div", "list");
    add(names, add(el("div", "card-head"), el("div", "card-title", "Noms portés"), ring("history")), nameList);
    const shared = el("section", "panel pad");
    const serverList = el("div", "list");
    add(shared, add(el("div", "card-head"), el("div", "card-title", "En commun"), ring("server")), serverList);
    const usage = el("section", "panel pad");
    const usageList = el("div", "list");
    add(usage, add(el("div", "card-head"), el("div", "card-title", "Avec le bot"), ring("terminal")), usageList);
    if (model.note) {
      const note = add(el("div"), kicker(`Dernière note · ${model.note.when}`), el("div", "", `« ${model.note.text} »`));
      note.style.cssText = "flex: none; margin-top: 10px; padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, 0.16);";
      note.lastChild.style.cssText = "margin-top: 8px; color: var(--soft); font-size: 13px; line-height: 1.45; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;";
      note.firstChild.querySelector("img")?.remove();
      note.firstChild.style.fontSize = "10.5px";
      usage.append(note);
    }
    add(grid, span(panel, "1 / -1"), names, shared, usage);
    root.append(grid);
    fitTitle(name, 34);
    placeBrush(panel, 40);
    const brush = panel.querySelector(".brush");
    if (brush) text.style.maxWidth = `${Math.max(300, brush.offsetLeft - face.offsetWidth - 84)}px`;
    fitList(nameList, model.timeline.map((entry, index) => add(el("div", "row"), el("span", "rank", `#${index + 1}`),
      add(el("div", "row-main"), add(el("div", "row-name"), rich(entry.value)), el("div", "row-sub", entry.label ?? "")),
      el("div", "row-end", entry.detail ?? ""))), (count) => `+${count + (model.hiddenNames ?? 0)} autres noms`);
    const servers = model.servers.map((server) => add(el("div", "row"), image(server.icon, "avatar") ?? add(el("span", "ring"), document.createTextNode((server.name ?? "?").slice(0, 1).toUpperCase())),
      add(el("div", "row-main"), el("div", "row-name", server.name), server.detail ? el("div", "row-sub", server.detail) : null)));
    if (!servers.length) servers.push(el("div", "row-sub", "Aucun serveur visible"));
    fitList(serverList, servers, (count) => `+${count + (model.moreServers ?? 0)} de plus`);
    if (model.moreServers > 0 && !serverList.querySelector(".more")) serverList.append(el("div", "more", `+${model.moreServers} de plus`));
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
    fitList(usageList, usageRows, (count) => `+${count} de plus`);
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

window.draw = async (model) => {
  document.body.classList.remove("overlay", "toast-mode");
  root.replaceChildren();
  const layout = LAYOUTS[model?.layout];
  if (!layout) throw new Error(`mise en page inconnue : ${model?.layout}`);
  await document.fonts.ready;
  layout(model);
  await settle();
  for (const heading of root.querySelectorAll(".title")) fitTitle(heading, 28);
  if (model.layout === "toast") {
    const rect = root.firstElementChild.getBoundingClientRect();
    return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
  }
  return { width: W, height: H };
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
