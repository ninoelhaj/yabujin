const SOLID = 'fill="currentColor" stroke="none"';

export const GLYPHS = Object.freeze({
  play: `<path d="M7.5 4.8v14.4a1 1 0 0 0 1.5.86l11.2-7.2a1 1 0 0 0 0-1.72L9 3.94a1 1 0 0 0-1.5.86z" ${SOLID}/>`,
  pause: `<rect x="6" y="4.5" width="4" height="15" rx="1.2" ${SOLID}/><rect x="14" y="4.5" width="4" height="15" rx="1.2" ${SOLID}/>`,
  next: `<path d="M4.5 5.6v12.8a.8.8 0 0 0 1.25.66l9.3-6.4a.8.8 0 0 0 0-1.32l-9.3-6.4a.8.8 0 0 0-1.25.66z" ${SOLID}/><rect x="16.6" y="5" width="2.8" height="14" rx="1" ${SOLID}/>`,
  previous: `<path d="M19.5 5.6v12.8a.8.8 0 0 1-1.25.66l-9.3-6.4a.8.8 0 0 1 0-1.32l9.3-6.4a.8.8 0 0 1 1.25.66z" ${SOLID}/><rect x="4.6" y="5" width="2.8" height="14" rx="1" ${SOLID}/>`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="2" ${SOLID}/>`,
  volume: `<path d="M3.5 9.4h3.4L12 5.3v13.4l-5.1-4.1H3.5z" ${SOLID}/><path d="M15.4 9a4.2 4.2 0 0 1 0 6"/><path d="M18.2 6.3a8 8 0 0 1 0 11.4"/>`,
  headphones: `<path d="M4 15.5V12a8 8 0 0 1 16 0v3.5"/><rect x="3" y="13.8" width="4.6" height="6.8" rx="1.6" ${SOLID}/><rect x="16.4" y="13.8" width="4.6" height="6.8" rx="1.6" ${SOLID}/>`,
  clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  music: `<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5" ${SOLID}/><circle cx="16.5" cy="16" r="2.5" ${SOLID}/>`,
  playlist: `<path d="M3.5 6h12M3.5 11h12M3.5 16h7"/><path d="M18 18.5V9.5l3-1"/><circle cx="16.1" cy="18.5" r="2" ${SOLID}/>`,
  user: `<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>`,
  users: `<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0"/><path d="M15.5 5.6a3.3 3.3 0 0 1 0 6M17.5 14.2a6 6 0 0 1 3.5 5.3"/>`,
  disc: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M12 6.2a5.8 5.8 0 0 1 5.8 5.8"/>`,
  wave: `<path d="M4 10v4M8 6.5v11M12 4v16M16 7.5v9M20 10.5v3"/>`,
  pulse: `<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>`,
  bolt: `<path d="M13 3L5 13.5h6L10 21l8.5-11h-6z"/>`,
  chip: `<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/><rect x="10" y="10" width="4" height="4" rx="0.6" ${SOLID}/>`,
  shield: `<path d="M12 3.5l7 2.8v5.2c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6.3z"/><path d="M8.8 12.2l2.3 2.3 4.3-4.6"/>`,
  ban: `<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>`,
  pencil: `<path d="M4 20l1-4.2L15.6 5.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19z"/><path d="M13.5 7.3l3.2 3.2"/>`,
  trash: `<path d="M4.5 7h15"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l.9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/>`,
  notebook: `<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>`,
  history: `<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5v4h4"/><path d="M12 8v4.2l2.8 1.8"/>`,
  card: `<rect x="3" y="5" width="18" height="14" rx="2.2"/><circle cx="8.5" cy="10.8" r="2"/><path d="M5.5 16.2a3.2 3.2 0 0 1 6 0M14 10h4.5M14 13.5h3"/>`,
  search: `<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>`,
  video: `<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="M15.5 10.5l5-3v9l-5-3z"/>`,
  live: `<circle cx="12" cy="12" r="2" ${SOLID}/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 5.3a9.5 9.5 0 0 0 0 13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4"/>`,
  phone: `<rect x="6.5" y="2.5" width="11" height="19" rx="2.4"/><path d="M10.5 18.5h3"/>`,
  book: `<path d="M12 6.5c-2-1.6-4.8-2-8-1.5v13c3.2-.5 6 0 8 1.5 2-1.5 4.8-2 8-1.5V5c-3.2-.5-6-.1-8 1.5z"/><path d="M12 6.5v13"/>`,
  enter: `<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M4 12h11M11 8l4 4-4 4"/>`,
  leave: `<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M9 12h11M16 8l4 4-4 4"/>`,
  sparkle: `<path d="M11 3.5l1.8 4.7 4.7 1.8-4.7 1.8L11 16.5l-1.8-4.7L4.5 10l4.7-1.8z" ${SOLID}/><path d="M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" ${SOLID}/>`,
  eraser: `<path d="M8.5 19.5L3.8 14.8a1.8 1.8 0 0 1 0-2.6l8.4-8.4a1.8 1.8 0 0 1 2.6 0l4.8 4.8a1.8 1.8 0 0 1 0 2.6L11 19.5z"/><path d="M8.5 19.5H20M9 9l6 6"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  cross: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
  warn: `<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.2"/><circle cx="12" cy="16.9" r="1.05" ${SOLID}/>`,
  lock: `<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>`,
  hourglass: `<path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 4.5 4.5 5.5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5.5-4.5 8.5s4.5 4 4.5 8.5"/>`,
  server: `<rect x="4" y="4" width="16" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.8"/><circle cx="7.6" cy="7.25" r="1" ${SOLID}/><circle cx="7.6" cy="16.75" r="1" ${SOLID}/>`,
  terminal: `<rect x="3" y="4.5" width="18" height="15" rx="2.2"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5"/>`,
  tag: `<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.4" ${SOLID}/>`,
  crown: `<path d="M4 17.5L3 7.5l5 4 4-6 4 6 5-4-1 10z"/><path d="M5 20.5h14"/>`,
  image: `<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>`,
  link: `<path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L11.6 6.7"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1.5-1.5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  calendar: `<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>`,
  hash: `<path d="M9.5 4l-2 16M16.5 4l-2 16M4.5 9h15M3.5 15h15"/>`,
  info: `<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1.05" ${SOLID}/>`,
});

const WORD_GLYPHS = Object.freeze([
  [/^(source|plateforme|site)/, "disc"],
  [/^(volume|vol|son)$/, "volume"],
  [/^(durée|temps|position)/, "clock"],
  [/^(file|en file|ensuite|attente)/, "playlist"],
  [/^(par|demandé par|auteur|membre|qui)/, "user"],
  [/^(uptime|en ligne)/, "pulse"],
  [/^ping/, "bolt"],
  [/^(ram|mémoire)/, "chip"],
  [/^whitelist/, "shield"],
  [/^blacklist/, "ban"],
  [/^(musique|sons?|titres?|sons demandés)/, "music"],
  [/^(notes?|carnet)/, "pencil"],
  [/^owner/, "crown"],
  [/^(préfixe|commandes?)/, "terminal"],
  [/^total/, "hash"],
  [/^(noms?|noms portés|pseudos?|prevnames)/, "tag"],
  [/^(serveurs?|serveurs en commun)/, "server"],
  [/^(compte|suivi|ici|depuis)/, "calendar"],
  [/^(whowas|recherche)/, "search"],
  [/^(fiche|info)/, "card"],
  [/^(images?)/, "image"],
  [/^(lecture|en écoute|écoute)/, "headphones"],
  [/^(vidéo|go live)/, "video"],
  [/^(état|statut)/, "pulse"],
]);

export function glyphForWord(word, fallback = null) {
  const key = String(word ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim().toLocaleLowerCase("fr-FR");
  return WORD_GLYPHS.find(([pattern]) => pattern.test(key))?.[1] ?? fallback;
}

const COMMAND_GLYPHS = Object.freeze({
  play: "play", p: "play", video: "video", v: "video", tiktoklive: "live", tiktok: "phone", quran: "book", coran: "book",
  skip: "next", s: "next", queue: "playlist", q: "playlist", vol: "volume", volume: "volume", join: "enter", stop: "stop", leave: "leave",
  note: "pencil", notes: "notebook", delnote: "trash", prevnames: "history", delnames: "eraser", info: "card", whois: "card", whowas: "search",
  wl: "shield", unwl: "shield", bl: "ban", unbl: "ban", clean: "sparkle", status: "pulse", help: "info", aide: "info",
  coffre: "lock", cf: "lock", vault: "lock",
  serveur: "server", server: "server", si: "server", serverinfo: "server", roles: "tag", "rôles": "tag", id: "hash", age: "calendar", "âge": "calendar",
  emoji: "image", emote: "image", jumbo: "image", couleur: "sparkle", color: "sparkle", colour: "sparkle", col: "sparkle",
  decode: "search", dec: "search", auto: "search", b64: "hash", base64: "hash", b64d: "hash", hex: "hash", hexd: "hash", bin: "hash", bind: "hash", morse: "hash", morsed: "hash", rot13: "hash", cesar: "hash", ascii: "hash", unicode: "search", urlenc: "hash", urldec: "hash",
  vrai: "eraser", demasque: "eraser", hash: "hash", url: "shield", lien: "shield", scan: "shield", invite: "link", inv: "link", snowflake: "clock", sf: "clock", qr: "image", qrcode: "image",
  whois: "search", dns: "server", ip: "server", domaine: "search", domain: "search", rdap: "search",
  pp: "image", avatar: "image", av: "image", pfp: "image", banniere: "image", "bannière": "image", banner: "image", bn: "image",
});

export function glyphForCommand(command) {
  const name = String(command ?? "").trim().split(/\s+/)[0]?.toLocaleLowerCase("fr-FR") ?? "";
  return COMMAND_GLYPHS[name] ?? "terminal";
}

const TOAST_GLYPHS = Object.freeze({
  ok: "check", error: "cross", warn: "warn", queue: "playlist", volume: "volume", skip: "next", stop: "stop", leave: "leave", join: "enter",
  lock: "lock", ban: "ban", shield: "shield", time: "hourglass", broom: "sparkle", note: "pencil", music: "music", video: "video",
});

export function glyphForToast(key) {
  return TOAST_GLYPHS[key] ?? "info";
}
