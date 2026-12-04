import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { readFile } from "node:fs/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const asset = (name) => path.join(root, "assets", name);

const W = 1000;
const CRIMSON = "#b3122b";
const BLOOD = "#e01b35";
const GOLD = "#ffd27a";
const ASH = "#8b8f99";
const NIGHT = "#0b0d12";
const SERIF = "'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif";
const MONO = "'Cascadia Code','JetBrains Mono',Consolas,'DejaVu Sans Mono','Courier New',monospace";

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function dataUri(buffer, type) {
  return `data:${type};base64,${buffer.toString("base64")}`;
}

const titleSizes = JSON.parse(await readFile(asset("titres/titres.json"), "utf8"));

async function gothic(slug) {
  const size = titleSizes[slug];
  return {
    href: await dataUri(await readFile(asset(`titres/${slug}.png`)), "image/png"),
    width: size.width / 2,
    height: size.height / 2,
  };
}

function sparkle(x, y, size, delay, duration = 3.2) {
  const s = size;
  return `<g transform="translate(${x} ${y})"><path d="M0,${-s} C${s * 0.12},${-s * 0.18} ${s * 0.18},${-s * 0.12} ${s},0 C${s * 0.18},${s * 0.12} ${s * 0.12},${s * 0.18} 0,${s} C${-s * 0.12},${s * 0.18} ${-s * 0.18},${s * 0.12} ${-s},0 C${-s * 0.18},${-s * 0.12} ${-s * 0.12},${-s * 0.18} 0,${-s}Z" fill="#fff" opacity="0">
    <animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.25;.5;1" dur="${duration}s" begin="${delay}s" repeatCount="indefinite"/>
    <animateTransform attributeName="transform" type="rotate" values="0;45;90" dur="${duration}s" begin="${delay}s" repeatCount="indefinite"/>
  </path></g>`;
}

function diamond(x, y, r, fill = BLOOD) {
  return `<path d="M${x},${y - r} L${x + r * 0.6},${y} L${x},${y + r} L${x - r * 0.6},${y}Z" fill="${fill}"/>`;
}

function ribbon(cx, y, width, text) {
  const half = width / 2;
  const h = 46;
  const sag = 10;
  const band = `M${cx - half},${y} Q${cx},${y + sag} ${cx + half},${y} L${cx + half},${y + h} Q${cx},${y + h + sag} ${cx - half},${y + h}Z`;
  const tail = (side) => {
    const edge = cx + side * half;
    const out = edge + side * 70;
    return `<path d="M${edge},${y + 12} L${out},${y + 12} L${out - side * 22},${y + 12 + (h - 6) / 2} L${out},${y + h + 6} L${edge},${y + h + 6}Z" fill="url(#ribbonDark)" stroke="#5a2e06" stroke-width="1"/>
      <path d="M${edge},${y + h + 6} L${edge - side * 14},${y + h} L${edge},${y + h}Z" fill="#4a2604"/>`;
  };
  return `<g>
    ${tail(-1)}${tail(1)}
    <path d="${band}" fill="url(#ribbonGold)" stroke="#7a4810" stroke-width="1.2"/>
    <path d="M${cx - half + 8},${y + 7} Q${cx},${y + sag + 7} ${cx + half - 8},${y + 7}" fill="none" stroke="#fff3c8" stroke-opacity=".7" stroke-width="1.2"/>
    <path d="M${cx - half + 8},${y + h - 7} Q${cx},${y + h + sag - 7} ${cx + half - 8},${y + h - 7}" fill="none" stroke="#6a3a08" stroke-opacity=".6" stroke-width="1.2"/>
    <clipPath id="ribbonClip"><path d="${band}"/></clipPath>
    <g clip-path="url(#ribbonClip)">
      <rect x="${cx - half - 120}" y="${y - 10}" width="90" height="${h + 30}" fill="url(#sheen)" transform="skewX(-20)">
        <animate attributeName="x" values="${cx - half - 160};${cx + half + 120};${cx + half + 120}" keyTimes="0;.45;1" dur="5.5s" repeatCount="indefinite"/>
      </rect>
    </g>
    <text x="${cx}" y="${y + h / 2 + sag / 2 + 6}" text-anchor="middle" font-family="${SERIF}" font-size="17" font-weight="700" fill="#4a2604" letter-spacing="4">${escape(text.toUpperCase())}</text>
  </g>`;
}

function bevel(x, y, w, h, c) {
  return `M${x + c},${y} H${x + w - c} L${x + w},${y + c} V${y + h - c} L${x + w - c},${y + h} H${x + c} L${x},${y + h - c} V${y + c}Z`;
}

function frame(x, y, w, h, { delay = 0, spark = true } = {}) {
  const outer = bevel(x, y, w, h, 16);
  const inner = bevel(x + 7, y + 7, w - 14, h - 14, 12);
  const corners = [
    [x + 4, y + 4],
    [x + w - 4, y + 4],
    [x + 4, y + h - 4],
    [x + w - 4, y + h - 4],
  ]
    .map(([cx, cy]) => diamond(cx, cy, 5))
    .join("");
  const travel = spark
    ? `<path d="${outer}" fill="none" stroke="${GOLD}" stroke-width="2.2" stroke-linecap="round" pathLength="1000" stroke-dasharray="26 974" opacity=".9">
        <animate attributeName="stroke-dashoffset" from="1000" to="0" dur="7s" begin="${delay}s" repeatCount="indefinite"/>
      </path>`
    : "";
  return `<path d="${outer}" fill="#0d1016" stroke="${CRIMSON}" stroke-width="1.6"/>
    <path d="${inner}" fill="none" stroke="${CRIMSON}" stroke-opacity=".45" stroke-width="1"/>
    ${corners}${travel}`;
}

function pill(x, y, text, color = CRIMSON) {
  const h = 20;
  const w = text.length * 7.4 + 30;
  const points = [
    [x, y + h / 2],
    [x + 9, y],
    [x + w - 9, y],
    [x + w, y + h / 2],
    [x + w - 9, y + h],
    [x + 9, y + h],
  ]
    .map((point) => point.join(","))
    .join(" ");
  return {
    width: w,
    svg: `<polygon points="${points}" fill="none" stroke="${color}" stroke-width="1"/>
      <text x="${x + w / 2}" y="${y + 14.5}" text-anchor="middle" font-family="${MONO}" font-size="12" fill="${color}">${escape(text)}</text>`,
  };
}

function pillRow(x, y, labels, gap = 12, color) {
  let cursor = x;
  const parts = [];
  for (const label of labels) {
    const item = pill(cursor, y, label, color);
    parts.push(item.svg);
    cursor += item.width + gap;
  }
  return { svg: parts.join(""), width: cursor - x - gap };
}

function centeredPills(y, labels, color) {
  const probe = pillRow(0, 0, labels, 12, color);
  return pillRow((W - probe.width) / 2, y, labels, 12, color).svg;
}

function caps(x, y, text, color, anchor = "start", size = 13, spacing = 2.5) {
  return `<text x="${x}" y="${y}" font-family="${SERIF}" font-size="${size}" font-weight="700" fill="${color}" text-anchor="${anchor}" letter-spacing="${spacing}">${escape(text.toUpperCase())}</text>`;
}

function prose(x, y, lines, color = ASH, size = 15.5, leading = 23) {
  return lines
    .map((line, index) => `<text x="${x}" y="${y + index * leading}" font-family="${SERIF}" font-size="${size}" fill="${color}">${escape(line)}</text>`)
    .join("");
}

function divider(y, title) {
  const cx = W / 2;
  const half = title.width / 2 + 28;
  return `<rect x="60" y="${y - 0.7}" width="${cx - half - 60}" height="1.4" fill="url(#ruleLeft)"/>
    <rect x="${cx + half}" y="${y - 0.7}" width="${W - 60 - cx - half}" height="1.4" fill="url(#ruleRight)"/>
    ${diamond(60, y, 6)}${diamond(W - 60, y, 6)}
    ${sparkle(cx - half - 6, y, 9, 0.4)}
    <image href="${title.href}" x="${cx - title.width / 2}" y="${y - title.height / 2 - 2}" width="${title.width}" height="${title.height}"/>`;
}

function card(x, y, w, h, { title, label, lines, tags, status, delay }) {
  const labelY = y + 18 + title.height + 14;
  const linesY = labelY + 32;
  const tagsY = linesY + lines.length * 23 - 4;
  return `<g>
    ${frame(x, y, w, h, { delay })}
    <image href="${title.href}" x="${x + 26}" y="${y + 18}" width="${title.width}" height="${title.height}"/>
    ${caps(x + 34, labelY, label, CRIMSON)}
    ${prose(x + 34, linesY, lines)}
    ${pillRow(x + 34, tagsY, tags).svg}
    ${caps(x + 34, y + h - 26, status, ASH, "start", 12, 2)}
  </g>`;
}

async function build() {
  const logo = await dataUri(await sharp(asset("logo.png")).resize(240, 240).png().toBuffer(), "image/png");

  const [features, platforms, commandsTitle, music, stream, guardian, shadow] = await Promise.all([
    gothic("fonctionnalites"),
    gothic("plateformes"),
    gothic("commandes"),
    gothic("musique"),
    gothic("stream"),
    gothic("gardien"),
    gothic("ombre"),
  ]);

  const parts = [];
  let y = 0;

  y = 70;
  parts.push(`<g transform="translate(${W / 2} ${y + 6})">
    <circle r="60" fill="${NIGHT}" stroke="${CRIMSON}" stroke-width="1.8"/>
    <circle r="52" fill="none" stroke="${CRIMSON}" stroke-opacity=".5" stroke-width="1"/>
    <circle r="60" fill="none" stroke="${GOLD}" stroke-width="2" pathLength="1000" stroke-dasharray="40 960" opacity=".85">
      <animate attributeName="stroke-dashoffset" from="0" to="-1000" dur="5s" repeatCount="indefinite"/>
    </circle>
    <g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="16s" repeatCount="indefinite"/>
      <image href="${logo}" x="-40" y="-40" width="80" height="80"/></g>
  </g>`);

  y += 84;
  parts.push(ribbon(W / 2, y, 520, "Reconnaissance musicale"));
  y += 100;
  parts.push(caps(W / 2, y, "Selfbot discord · musique · go live · mmxxvi", CRIMSON, "middle", 13, 3.5));
  parts.push(`<text x="${W / 2}" y="${y + 30}" text-anchor="middle" font-family="${SERIF}" font-size="16" fill="${ASH}">${escape("Musique et vidéo dans les salons vocaux, depuis un compte utilisateur.")}</text>`);

  y += 100;
  parts.push(divider(y, features));

  y += 50;
  const cw = 470;
  const ch = 336;
  parts.push(card(20, y, cw, ch, {
    title: music,
    label: "Vocal · caméra animée",
    lines: ["Le son passe direct dans le salon vocal.", "La caméra montre la scène Yabujin", "et une onde dorée qui suit la musique."],
    tags: ["opus", "ffmpeg", "yt-dlp"],
    status: "Youtube · soundcloud · spotify · deezer",
    delay: 0,
  }));
  parts.push(card(W - 20 - cw, y, cw, ch, {
    title: stream,
    label: "Go live · h.264 · 720p",
    lines: ["Partage d'écran vidéo depuis un lien", "ou une simple recherche, miniature", "Yabujin, encodage NVENC possible."],
    tags: ["go-live", "x264", "nvenc"],
    status: "Chiffrement dave de bout en bout",
    delay: 1.7,
  }));
  y += ch + 24;
  parts.push(card(20, y, cw, ch, {
    title: guardian,
    label: "Whitelist · blacklist · anti-spam",
    lines: ["Owners, membres et bannis. Sourdine", "progressive puis blacklist automatique.", "IP locales et fichiers du PC bloqués."],
    tags: ["whitelist", "blacklist", "anti-ssrf"],
    status: "3 récidives · 24 h de blacklist",
    delay: 3.4,
  }));
  parts.push(card(W - 20 - cw, y, cw, ch, {
    title: shadow,
    label: "Discrétion",
    lines: ["Commandes effacées, réponses qui", "s'autodétruisent, aucune mention,", "ménage complet à l'arrêt."],
    tags: ["auto-delete", "clean", "no-ping"],
    status: "Rien ne traîne",
    delay: 5.1,
  }));

  y += ch + 70;
  parts.push(divider(y, platforms));
  y += 48;
  parts.push(centeredPills(y, ["YouTube", "YouTube Music", "SoundCloud", "Spotify", "Apple Music", "Deezer"]));
  parts.push(centeredPills(y + 34, ["Bandcamp", "Twitch", "Mixcloud", "Vimeo", "TikTok", "liens directs", "+1800 sites"], ASH));
  parts.push(`<text x="${W / 2}" y="${y + 88}" text-anchor="middle" font-family="${SERIF}" font-size="14" font-style="italic" fill="${ASH}">${escape("Spotify, Apple Music et Deezer : titres, albums et playlists, joués via YouTube Music.")}</text>`);

  y += 150;
  parts.push(divider(y, commandsTitle));
  y += 44;
  const commands = [
    ["yabujin play <lien|recherche>", "musique dans ton vocal"],
    ["yabujin stream <lien|recherche>", "vidéo en go live"],
    ["yabujin skip · queue · np · vol", "contrôle de la lecture"],
    ["yabujin wl · bl <@user>", "whitelist et blacklist"],
    ["yabujin clean · brand · status", "ménage, logo, état"],
  ];
  const boxH = commands.length * 34 + 56;
  parts.push(frame(110, y, W - 220, boxH, { delay: 2.5 }));
  commands.forEach(([command, text], index) => {
    const ly = y + 46 + index * 34;
    parts.push(`<text x="150" y="${ly}" font-family="${MONO}" font-size="15" fill="${BLOOD}">${escape(command)}</text>`);
    parts.push(`<text x="${W - 150}" y="${ly}" text-anchor="end" font-family="${SERIF}" font-size="15" fill="${ASH}">${escape(text)}</text>`);
  });

  y += boxH + 50;
  parts.push(`<rect x="120" y="${y - 0.5}" width="${W - 240}" height="1" fill="url(#ruleCenter)"/>${sparkle(W / 2, y, 12, 0)}`);
  y += 30;

  y = Math.ceil(y);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}">
  <defs>
    <linearGradient id="ruleLeft" x1="0" x2="1"><stop offset="0" stop-color="${CRIMSON}" stop-opacity=".2"/><stop offset="1" stop-color="${BLOOD}"/></linearGradient>
    <linearGradient id="ruleRight" x1="0" x2="1"><stop offset="0" stop-color="${BLOOD}"/><stop offset="1" stop-color="${CRIMSON}" stop-opacity=".2"/></linearGradient>
    <linearGradient id="ruleCenter" x1="0" x2="1"><stop offset="0" stop-color="${CRIMSON}" stop-opacity="0"/><stop offset=".5" stop-color="${BLOOD}"/><stop offset="1" stop-color="${CRIMSON}" stop-opacity="0"/></linearGradient>
    <radialGradient id="heroRadial" cx="50%" cy="42%" r="62%"><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
    <linearGradient id="heroBottom" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000"/></linearGradient>
    <linearGradient id="sheen" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="ribbonGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1b0"/><stop offset=".35" stop-color="#f2c14e"/><stop offset=".75" stop-color="#d9a33a"/><stop offset="1" stop-color="#9a5a12"/></linearGradient>
    <linearGradient id="ribbonDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8ac40"/><stop offset="1" stop-color="#7a4810"/></linearGradient>
    <linearGradient id="goldSweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff3c0" stop-opacity="0"/><stop offset=".5" stop-color="#fffaf0" stop-opacity=".95"/><stop offset="1" stop-color="#fff3c0" stop-opacity="0"/></linearGradient>
    <radialGradient id="goldHalo"><stop offset="0" stop-color="#fff2b8" stop-opacity=".8"/><stop offset="1" stop-color="#ffc83c" stop-opacity="0"/></radialGradient>
    <radialGradient id="goldGlint"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#fff4c4"/><stop offset="1" stop-color="#ffd257" stop-opacity=".2"/></radialGradient>
  </defs>
  <rect width="${W}" height="${y}" rx="18" fill="${NIGHT}"/>
  ${parts.join("\n")}
</svg>`;

  await writeFile(asset("readme.svg"), svg);
  console.log(`assets/readme.svg ${W}x${y} · ${(Buffer.byteLength(svg) / 1024).toFixed(0)} Ko`);
}

await build();
