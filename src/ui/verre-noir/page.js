const root = document.querySelector("#card");
const assets = "../../../assets/";
const textCommands = new Set("b64 b64d hex hexd bin bind unicode urlenc urldec vrai ascii rot13 cesar decode morse morsed".split(" "));
const titles = {
  qr: "Code QR",
  pp: "Avatar",
  banniere: "Bannière",
  emoji: "Émoji",
  couleur: "Couleur",
  vol: "Volume",
  join: "Salon vocal",
  stop: "Lecture arrêtée",
  skip: "Titre passé",
  queue: "File d’attente",
  clean: "Nettoyage",
  wl: "Whitelist",
  bl: "Blacklist",
  unwl: "Whitelist",
  unbl: "Blacklist",
  delnames: "Historique",
  id: "Identifiant",
};
const wording = { member: "membre de", wore: "a porté", nickname: "surnom sur", "same-name": "aussi porté par", friend: "ami de", linked: "compte lié", tag: "porte le tag" };
const kinds = { self: "PROFIL", server: "SERVEUR", name: "PSEUDO", friend: "AMI EN COMMUN", twin: "AUTRE PROFIL", account: "COMPTE LIÉ", clan: "CLAN" };
const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function icon(key) {
  const node = el("span", "icon");
  const glyph = Object.hasOwn(window.icons, key) ? window.icons[key] : window.icons.terminal;
  node.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyph}</svg>`;
  return node;
}

function img(src, className = "") {
  const node = el("img", className);
  node.src = src;
  return node;
}

function heading(label, glyph) {
  const node = el("h2", "entity");
  node.append(icon(glyph), label);
  return node;
}

function line(label, value, meta, aside) {
  const node = el("div", "line");
  if (label) node.append(el("span", "badge", label));
  const content = el("div", "value", value);
  if (meta) content.append(el("small", "", meta));
  node.append(content);
  if (aside) node.append(el("span", "aside", aside));
  return node;
}

function stats(entries) {
  const node = el("div", "glass fields");
  for (const [key, value, detail] of entries) {
    const stat = el("div", "stat");
    stat.append(el("small", "", key), el("strong", "", value));
    if (detail) stat.append(el("div", "meta", detail));
    node.append(stat);
  }
  return node;
}

function help(model) {
  const groups = el("div", "helpgrid");
  const shownByDefault = helpGroups
    .filter((group) => group.title !== "Administration" || model.sections.some((section) => /owner/i.test(section.heading)))
    .flatMap((group) => group.rows.flatMap((row) => row[0].split(" / ")));
  const visible = new Set(model.available ?? shownByDefault);
  const intro = el("div", "hero art");
  intro.append(el("div", "cap", "GUIDE DES COMMANDES"), el("h1", "", "Répertoire"), el("p", "lead", `${visible.size} commandes · ${visible.has("wl") ? "Vue propriétaire" : "Vue membre"}`));
  root.append(intro);
  const example = el("div", "glass");
  example.append(el("small", "badge", "EXEMPLE EN VOCAL"), el("div", "mono", `${model.prefix}play nuit blanche`));
  root.append(example);
  for (const group of helpGroups) {
    const section = el("section");
    section.append(heading(group.title, group.icon));
    for (const [keys, argument, description] of group.rows) {
      const names = keys.split(" / ").filter((key) => visible.has(key));
      if (!names.length) continue;
      const row = el("div", "hrow");
      const left = el("div");
      left.append(el("b", "", names.join(" / ")));
      if (argument) left.append(" ", el("small", "badge", argument));
      row.append(left, el("span", "desc", description));
      section.append(row);
    }
    if (section.childElementCount > 1) groups.append(section);
  }
  root.append(groups, el("p", "meta", "<valeur> requise   ·   [valeur] facultative"));
}

function svg(tag, attributes, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

function graph(data) {
  const panel = el("section", "group");
  panel.append(heading("Graphe des relations", "link"));
  if (!data?.links?.length) {
    panel.append(el("p", "empty", "Aucune relation disponible."));
    return panel;
  }
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  const edges = data.links.filter((edge) => byId.has(edge.source) && byId.has(edge.target));
  const branches = edges.filter((edge) => edge.source === "self");
  const radial = data.nodes.length <= 8 && branches.length <= 6 && edges.length > 0;
  const height = radial ? 545 : branches.reduce((total, edge) => total + Math.max(1, edges.filter((child) => child.source === edge.target).length) * 92, 50);
  const canvas = svg("svg", { class: "graph", viewBox: `0 0 1170 ${height}` });
  const defs = svg("defs", {});
  const marker = svg("marker", { id: "arrow", markerWidth: 7, markerHeight: 7, refX: 6, refY: 3, orient: "auto" });
  marker.append(svg("path", { d: "M0,0 L6,3 L0,6", fill: "#d28198" }));
  defs.append(marker);
  canvas.append(defs);

  function node(id, x, y) {
    const entry = byId.get(id);
    if (!entry) return;
    const self = id === "self";
    canvas.append(svg("rect", { x, y: y - 34, width: 234, height: 68, rx: 12, fill: self ? "#370e1b" : "#141015", stroke: self ? "#e06b86" : "#6b555f", "stroke-width": 2 }));
    canvas.append(svg("text", { x: x + 13, y: y - 8, fill: "#e6a9bc", "font-size": 15, "font-family": "Consolas" }, kinds[entry.kind] ?? "ENTITÉ"));
    const label = svg("text", { x: x + 13, y: y + 20, fill: "white", "font-size": 23, "font-family": "Satoshi", "font-weight": 700 }, entry.label);
    canvas.append(label);
    if ([...String(entry.label)].length > 16) {
      label.setAttribute("textLength", "205");
      label.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
  }

  function edge(x1, y1, x2, y2, kind) {
    const via = x1 + 28;
    canvas.append(svg("path", { d: `M${x1} ${y1} H${via} V${y2} H${x2 - 4}`, stroke: "#ae7183", "stroke-width": 2, fill: "none", "marker-end": "url(#arrow)" }));
    canvas.append(svg("text", { x: (via + x2) / 2, y: y2 - 8, fill: "#d8c8cf", "text-anchor": "middle", "font-size": 17 }, wording[kind] ?? kind));
  }

  if (radial) {
    const slots = [[333, 90], [894, 90], [1018, 272], [871, 452], [400, 448], [168, 273]];
    const positions = new Map([["self", [590, 267]]]);
    const order = [...new Set([...branches.map((edge) => edge.target), ...edges.flatMap((edge) => [edge.source, edge.target])])].filter((id) => id !== "self");
    if (order.length > slots.length) slots.push([140, 452]);
    order.forEach((id, index) => positions.set(id, slots[index]));
    for (const link of edges) {
      const from = positions.get(link.source);
      const to = positions.get(link.target);
      if (!from || !to) continue;
      const dx = to[0] - from[0];
      const dy = to[1] - from[1];
      const margin = Math.min(117 / Math.max(1, Math.abs(dx)), 34 / Math.max(1, Math.abs(dy)));
      canvas.append(svg("line", { x1: from[0] + dx * margin, y1: from[1] + dy * margin, x2: to[0] - dx * margin, y2: to[1] - dy * margin, stroke: "#c78a9e", "stroke-width": 2, "marker-end": "url(#arrow)" }));
      canvas.append(svg("text", { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 - 8, fill: "#eedce5", stroke: "#09080b", "stroke-width": 5, "paint-order": "stroke", "text-anchor": "middle", "font-size": 18 }, wording[link.kind] ?? link.kind));
    }
    for (const [id, position] of positions) {
      if (position) node(id, position[0] - 117, position[1]);
    }
    panel.append(canvas);
    return panel;
  }

  const center = height / 2;
  let top = 25;
  for (const branch of branches) {
    const children = edges.filter((child) => child.source === branch.target);
    const block = Math.max(1, children.length) * 92;
    const middle = top + block / 2;
    edge(250, center, 475, middle, branch.kind);
    children.forEach((child, index) => {
      const y = top + 46 + index * 92;
      edge(709, middle, 915, y, child.kind);
      node(child.target, 915, y);
    });
    node(branch.target, 475, middle);
    top += block;
  }
  node("self", 16, center);
  panel.append(canvas);
  return panel;
}

function profile(model) {
  const person = model.person;
  const hero = el("div", "hero art");
  const cap = el("div", "cap");
  cap.append(icon("card"), "Fiche de profil");
  const identity = el("div", "head");
  const words = el("div");
  words.append(el("h1", "", person.name), el("div", "lead", [person.handle, person.tag].filter(Boolean).join(" · ")));
  if (person.badges.length) {
    const badges = el("div", "badges");
    badges.append(...person.badges.map((src) => img(src)));
    words.append(badges);
  }
  identity.append(person.avatar ? img(person.avatar) : el("div", "initial", person.name.slice(0, 1)), words);
  hero.append(cap, identity);
  if (person.bio) hero.append(el("p", "lead copy", person.bio));
  hero.append(el("small", "meta", `ID  ${person.id}`));
  root.append(hero);
  if (person.tiles.length) root.append(stats(person.tiles.map((tile) => [tile.label, tile.value, tile.detail])));

  const columns = el("div", "twocol group");
  const names = el("section", "block");
  const activity = el("section", "block");
  names.append(heading("Noms portés", "history"));
  for (const entry of person.timeline) {
    const value = entry.value.map((segment) => segment.text ?? segment.bold?.map((part) => part.text).join("")).join("");
    names.append(line("", value, entry.label, entry.detail));
  }
  if (!person.timeline.length) names.append(el("p", "empty", "Aucun nom enregistré."));
  if (person.hiddenNames) names.append(el("small", "meta", `+${person.hiddenNames} autres noms`));

  activity.append(heading(person.search ? "Recherche de profil" : "Commandes utilisées", person.search ? "search" : "pulse"));
  if (person.search) {
    activity.append(el("p", "meta", `${person.search.query} · ${person.search.total} résultat(s)`));
    for (const hit of person.search.rows) activity.append(line(hit.rank, hit.name, hit.match, hit.seen));
  } else {
    const most = Math.max(1, ...person.activity.map((entry) => entry.uses));
    for (const entry of person.activity) {
      const row = el("div", "metarow");
      const bar = el("div", "bar");
      const filled = el("i");
      filled.style.width = `${(100 * entry.uses) / most}%`;
      bar.append(filled);
      row.append(el("b", "", entry.command), bar, el("small", "", entry.uses));
      activity.append(row);
    }
    if (!person.activity.length) activity.append(el("p", "empty", "Aucune commande enregistrée."));
  }
  columns.append(names, activity);
  root.append(columns, graph(person.graph));

  if (!person.graph?.links?.length && (person.accounts.length || person.servers.length)) {
    const links = el("section", "glass");
    for (const server of person.servers) links.append(line("Serveur", server.name, server.detail));
    for (const account of person.accounts) links.append(line(account.type, account.name));
    root.append(links);
  }
}

function volumeMeter(model) {
  const match = /(\d+)\s*%/.exec(model.message);
  if (!match) return;
  const box = root.lastElementChild;
  const meter = el("div", "meter");
  const percent = Number(match[1]);
  for (let index = 0; index < 40; index += 1) {
    const tick = el("i");
    if (index * 2.5 < percent) tick.className = "on";
    meter.append(tick);
  }
  box.append(meter);
}

function player(model, progress) {
  const box = el("div", "glass");
  const wave = el("div", "wave");
  const ends = el("div", "ends mono");
  box.append(el("small", "badge", model.command === "queue" ? "EN COURS" : "EN LECTURE"));
  const position = Math.max(0, Math.min(1, Number(progress.ratio) || 0));
  for (let index = 0; index < 112; index += 1) {
    const bar = el("i");
    bar.style.height = `${6 + 54 * Math.abs(Math.sin(index * 0.22) * Math.cos(index * 1.9))}px`;
    if (index / 112 < position) bar.className = "on";
    wave.append(bar);
  }
  ends.append(el("span", "", progress.left), el("span", "", progress.right));
  box.append(wave, ends);
  root.append(box);
}

function conversion(rows) {
  const grid = el("div", "twocol conversion");
  rows.forEach((row, index) => {
    if (index) grid.append(el("div", "arrow", "→"));
    const cell = el("div");
    cell.append(el("div", "badge", row.badge), el("div", "value", row.text));
    if (row.meta) cell.append(el("div", "meta", row.meta));
    grid.append(cell);
  });
  return grid;
}

function standard(model, art) {
  const hero = el("section", `hero${art && model.kind !== "toast" ? " art" : ""}`);
  const copy = el("div", "copy");
  const cap = el("div", "cap");
  cap.append(icon(model.icon), model.command);
  copy.append(cap);
  const refused = model.tone === "error" && model.kind === "toast";
  copy.append(el("h1", "", refused ? "Commande refusée" : model.title || titles[model.command] || model.kicker || model.command));
  if (model.media) hero.append(img(model.media, `cover ${model.command}`));
  if (model.artist || model.subtitle) copy.append(el("p", "lead", model.artist || model.subtitle));
  hero.append(copy);
  root.append(hero);

  if (model.message) {
    const box = el("div", "glass");
    box.append(el("div", "value", model.message));
    root.append(box);
  }
  if (model.command === "vol" && model.kind === "toast" && model.tone !== "error") volumeMeter(model);

  const duration = model.fields.find(([key]) => key === "Durée")?.[1];
  const progress = model.progress ?? (model.activity && model.command !== "queue" ? { left: "", right: duration ?? "", ratio: 0 } : null);
  if (progress) player(model, progress);

  const fields = model.activity && progress ? model.fields.filter(([label]) => label !== "Durée" && label !== "Source") : model.fields;
  if (fields.length) root.append(stats(fields));

  for (const section of model.sections ?? []) {
    const box = el("section", "glass");
    if (section.heading) box.append(el("h2", "", section.heading));
    if (section.rows.length === 2 && textCommands.has(model.command)) {
      box.append(conversion(section.rows));
    } else {
      for (const row of section.rows) {
        box.append(line(row.badge, row.text, row.meta, row.aside));
        if (row.gallery?.some(Boolean)) {
          const pictures = el("div", "media-row");
          pictures.append(...row.gallery.filter(Boolean).map((url) => img(url)));
          box.append(pictures);
        }
      }
    }
    root.append(box);
  }
  if (model.chips.length && !model.fields.length) root.append(el("p", "meta", model.chips.join("  ·  ")));
}

window.draw = async (model) => {
  root.replaceChildren();
  const key = model.person?.search ? "info-recherche" : model.command;
  const art = posterKeys.has(key);
  if (art) root.append(img(`${assets}verre-noir/${key}.webp`, "poster"));
  const group = helpGroups.find((entry) => entry.rows.some((row) => row[0].split(" / ").includes(model.command)));
  const header = el("header");
  header.append(img(`${assets}pp/yabujin-sang-net.png`), el("strong", "", "Yabujin"), el("small", "", (group?.title ?? "Yabujin").toUpperCase()));
  root.append(header);
  if (model.person) profile(model);
  else if (model.command === "help" && model.kind !== "toast") help(model);
  else standard(model, art);
  root.classList.toggle("player", Boolean(model.activity));
  const requester = model.activity && model.fields.some(([key]) => key === "Par") && Boolean(model.footer?.startsWith("demandé par"));
  if (model.footer && !requester) root.append(el("div", "meta", model.footer));
  const foot = el("footer");
  foot.append(el("span", "", model.prefix + model.prompt));
  root.append(foot);
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll("img")].map((image) => image.decode().catch(() => image.remove())));
  return { width: 1280, height: Math.ceil(root.getBoundingClientRect().height) };
};
window.laqueReady = true;
