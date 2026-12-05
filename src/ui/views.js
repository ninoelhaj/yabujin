import { TRASH_DAYS, sizeLabel } from "../vault.js";
import { ENFORCER, NAME, TAGLINE, WORDMARK } from "../brand.js";
import { foldName, nameLabel } from "../fold.js";
import { ICON, clean, code, divider, duration, ink, link, plain, plate, progress, span, toast as textToast } from "./theme.js";

const MODE_ICON = { music: ICON.music, video: ICON.video, tiktok: ICON.video };
const MODE_LABEL = { music: "musique", video: "vidéo", tiktok: "TikTok" };
const ERROR_ICONS = new Set([ICON.error, ICON.ban]);
const WARN_ICONS = new Set([ICON.warn, ICON.lock]);

const SOURCES = [
  [/music\.youtube\.com/i, "YouTube Music"],
  [/youtube\.com|youtu\.be/i, "YouTube"],
  [/soundcloud\.com/i, "SoundCloud"],
  [/spotify\.(com|link)/i, "Spotify"],
  [/deezer\.(com|page\.link)/i, "Deezer"],
  [/apple\.com/i, "Apple Music"],
  [/bandcamp\.com/i, "Bandcamp"],
  [/twitch\.tv/i, "Twitch"],
  [/tidal\.com/i, "Tidal"],
  [/mixcloud\.com/i, "Mixcloud"],
  [/tiktok\.com/i, "TikTok"],
];

function sourceOf(item) {
  if (item.request.kind === "file") {
    return "fichier local";
  }
  const url = item.track.url ?? (item.request.kind === "url" ? item.request.value : "");
  if (!url) {
    return item.track.matched ? "correspondance" : "recherche";
  }
  for (const [pattern, name] of SOURCES) {
    if (pattern.test(url)) {
      return name;
    }
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "lien";
  }
}

function length(track) {
  return track.isLive ? "live" : duration(track.durationSeconds);
}

function label(item) {
  return [MODE_LABEL[item.mode], sourceOf(item), item.topic].filter(Boolean).join(" · ");
}

function plural(count, word) {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

function stamp(time, style = "R") {
  return `<t:${Math.floor(time / 1000)}:${style}>`;
}

const DAY_MS = 86_400_000;
const DAY_FORMAT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const MONTH_FORMAT = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" });
const COUNT_FORMAT = new Intl.NumberFormat("fr-FR");
const NAME_KINDS = Object.freeze({ username: "pseudo", display: "nom affiché", nickname: "surnom" });
const ACCOUNT_LABELS = Object.freeze({
  spotify: "Spotify", steam: "Steam", twitch: "Twitch", youtube: "YouTube", github: "GitHub", xbox: "Xbox", playstation: "PlayStation",
  battlenet: "Battle.net", reddit: "Reddit", twitter: "X", tiktok: "TikTok", instagram: "Instagram", leagueoflegends: "League of Legends",
  riotgames: "Riot Games", epicgames: "Epic Games", roblox: "Roblox", bluesky: "Bluesky", crunchyroll: "Crunchyroll", domain: "Site",
  mastodon: "Mastodon", facebook: "Facebook", paypal: "PayPal", ebay: "eBay", skype: "Skype", bungie: "Bungie.net", amazonmusic: "Amazon Music",
});
const ROLE_CHIPS = Object.freeze({ owner: ["Owner", "gold"], member: ["Whitelist", "green"], banned: ["Blacklist", "red"] });
const MAX_TIMELINE = 9;
const MAX_SERVERS = 8;
const MAX_ACCOUNTS = 6;
const MAX_SEARCH_ROWS = 6;
const RHYTHM_MONTHS = 12;

function dayLabel(time) {
  return DAY_FORMAT.format(new Date(time));
}

function monthLabel(time) {
  return MONTH_FORMAT.format(new Date(time));
}

function ageLabel(time, now = Date.now()) {
  const days = Math.floor((now - time) / DAY_MS);
  if (days < 1) {
    return "aujourd'hui";
  }
  if (days < 31) {
    return plural(days, "jour");
  }
  if (days < 365) {
    return `${Math.floor(days / 30.44)} mois`;
  }
  return plural(Math.floor(days / 365.25), "an");
}

function uptimeLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds < DAY_MS / 1000) {
    return duration(seconds);
  }
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  return hours > 0 ? `${days} j ${hours} h` : `${days} j`;
}

function accountLabel(type) {
  return ACCOUNT_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

function personName(person) {
  return nameLabel(person.display ?? person.username ?? `utilisateur ${String(person.id).slice(-4)}`, 32);
}

function timelineOf(history, legacy) {
  const current = new Set();
  const entries = history.slice(0, MAX_TIMELINE).map((entry) => {
    const slot = `${entry.kind}|${entry.scope}`;
    const now = !current.has(slot);
    current.add(slot);
    const label = entry.kind === "nickname" && entry.scopeName ? `surnom · ${entry.scopeName}` : NAME_KINDS[entry.kind] ?? entry.kind;
    const since = monthLabel(entry.firstSeen);
    const until = now ? "maintenant" : monthLabel(entry.lastSeen);
    return { value: nameLabel(entry.value, 40), kind: entry.kind, label: entry.kind === "nickname" && entry.scopeName ? `surnom · ${nameLabel(entry.scopeName, 28)}` : label, detail: since === until ? since : `${since} → ${until}`, current: now };
  });
  if (legacy) {
    entries.push({ value: legacy, kind: "legacy", label: "ancien tag Discord", detail: "avant les pseudos uniques", current: false });
  }
  return { entries, hidden: Math.max(0, history.length - MAX_TIMELINE) };
}

function rhythmOf(history, now = Date.now()) {
  const current = new Date(now);
  const months = Array.from({ length: RHYTHM_MONTHS }, () => 0);
  for (const entry of history) {
    const seen = new Date(entry.firstSeen);
    const back = (current.getFullYear() - seen.getFullYear()) * 12 + current.getMonth() - seen.getMonth();
    if (back >= 0 && back < RHYTHM_MONTHS) {
      months[RHYTHM_MONTHS - 1 - back] += 1;
    }
  }
  return months;
}

function personTiles(person) {
  const tiles = [];
  const { stats, usage } = person;
  if (person.createdAt) {
    tiles.push({ label: "Compte", value: ageLabel(person.createdAt), detail: `créé le ${dayLabel(person.createdAt)}` });
  }
  if (stats.firstSeen) {
    tiles.push({ label: "Suivi depuis", value: ageLabel(stats.firstSeen), detail: dayLabel(stats.firstSeen) });
  }
  const named = new Set(person.history.map((entry) => foldName(entry.value)).filter(Boolean)).size;
  tiles.push({ label: "Noms portés", value: String(named), detail: `${plural(stats.usernames, "pseudo")} · ${stats.displays} affiché${stats.displays > 1 ? "s" : ""} · ${plural(stats.nicknames, "surnom")}` });
  tiles.push({
    label: "Serveurs en commun",
    value: String(person.servers.length),
    detail: person.friends !== null ? `${plural(person.friends, "ami")} en commun` : stats.servers > 0 ? `surnoms sur ${plural(stats.servers, "serveur")}` : "aucun visible d'ici",
  });
  if (person.joinedAt) {
    tiles.push({ label: "Sur ce serveur", value: ageLabel(person.joinedAt), detail: `arrivé le ${dayLabel(person.joinedAt)}` });
  }
  tiles.push({
    label: "Commandes",
    value: COUNT_FORMAT.format(usage?.total ?? 0),
    detail: usage?.favorite ? `préférée : ${usage.favorite.command} ×${usage.favorite.uses}` : "aucune pour l'instant",
  });
  if (person.graph?.counts?.twins > 0) {
    tiles.push({ label: "Même pseudo", value: String(person.graph.counts.twins), detail: `compte${person.graph.counts.twins > 1 ? "s" : ""} qui ont porté un de ses noms` });
  }
  tiles.push({
    label: "Sons demandés",
    value: COUNT_FORMAT.format(usage?.requests ?? 0),
    detail: usage?.rank ? `n°${usage.rank} des plus actifs` : "aucun pour l'instant",
  });
  return tiles.slice(0, 9);
}

function graphOf(person) {
  const graph = person.graph;
  if (!graph) {
    return null;
  }
  return {
    counts: graph.counts,
    links: graph.links,
    nodes: graph.nodes.map((node) => {
      if (node.kind === "self") {
        return { id: node.id, kind: node.kind, label: personName(person) };
      }
      if (node.kind === "name") {
        return { id: node.id, kind: node.kind, label: node.label, sub: NAME_KINDS[node.nameKind] ?? node.nameKind };
      }
      if (node.kind === "twin") {
        return { id: node.id, kind: node.kind, label: node.label, sub: node.lastSeen ? `vu ${dayLabel(node.lastSeen)}` : "même pseudo", userId: node.userId };
      }
      if (node.kind === "friend") {
        return { id: node.id, kind: node.kind, label: node.label, sub: "ami", icon: node.icon ?? null };
      }
      if (node.kind === "account") {
        return { id: node.id, kind: node.kind, label: node.label, sub: `${accountLabel(node.accountType)}${node.verified ? " · vérifié" : ""}` };
      }
      return { id: node.id, kind: node.kind, label: node.label, sub: node.sub ?? null, icon: node.icon ?? null };
    }),
  };
}

function searchOf(search, person) {
  if (!search) {
    return null;
  }
  const rows = search.people.slice(0, MAX_SEARCH_ROWS).map((candidate) => {
    const best = candidate.matches[0];
    const where = best.scopeName ? ` · ${nameLabel(best.scopeName, 24)}` : "";
    const display = candidate.display ? nameLabel(candidate.display, 24) : null;
    const username = candidate.username ? `@${nameLabel(candidate.username, 24)}` : null;
    return {
      userId: candidate.userId,
      chosen: candidate.userId === person.id,
      rank: candidate.rank === 0 ? "exact" : "proche",
      name: [display, username].filter(Boolean).join(" · ") || candidate.userId,
      match: `${NAME_KINDS[best.kind] ?? best.kind} « ${nameLabel(best.value, 28)} »${where}`,
      seen: dayLabel(best.lastSeen),
    };
  });
  return { query: search.query, total: search.capped ? `${search.total}+` : String(search.total), rows };
}

function personChips(person) {
  const chips = [];
  const role = ROLE_CHIPS[person.role];
  if (role) {
    const [label, tone] = role;
    chips.push({ label: person.role === "banned" && person.ban?.until ? `${label} jusqu'au ${dayLabel(person.ban.until)}` : label, tone });
  }
  if (person.bot) {
    chips.push({ label: "Bot", tone: "blue" });
  }
  if (person.nitroSince) {
    chips.push({ label: `Nitro depuis ${monthLabel(person.nitroSince)}`, tone: "pink" });
  }
  if (person.boostSince) {
    chips.push({ label: `Booste depuis ${monthLabel(person.boostSince)}`, tone: "pink" });
  }
  if (person.nickname) {
    chips.push({ label: `surnom ici : ${person.nickname}`, tone: "plain" });
  }
  return chips;
}

function vaultRoom(usage, unlimited) {
  if (unlimited) return `${sizeLabel(usage.bytes)} utilisés · place illimitée`;
  const percent = usage.maxBytes ? Math.min(100, Math.round((usage.bytes / usage.maxBytes) * 100)) : 0;
  return `${sizeLabel(usage.bytes)} sur ${sizeLabel(usage.maxBytes)} (${percent} %)`;
}

const TOOL_CHUNK = 92;
const TOOL_ROWS = 12;

function toolPieces(value, width) {
  const pieces = [];
  for (const line of value.split(/\r?\n/)) {
    let rest = line;
    while (rest.length > width) {
      const space = rest.lastIndexOf(" ", width);
      const cut = space > width * 0.6 ? space : width;
      pieces.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    pieces.push(rest);
  }
  return pieces.length ? pieces : [""];
}

function reply(text, card, caption = null) {
  return { text, card, caption };
}

function cancelled(removed) {
  return removed > 0 ? ` · ${removed} ajout${removed > 1 ? "s" : ""} annulé${removed > 1 ? "s" : ""}` : "";
}

function albumHintOf(track) {
  return { title: track.title ?? null, song: track.song ?? null, artist: track.artist ?? null, duration: track.durationSeconds ?? null, live: Boolean(track.isLive) };
}

function toast(icon, markdown, command, extra = {}) {
  const tone = ERROR_ICONS.has(icon) ? "error" : WARN_ICONS.has(icon) ? "warn" : "normal";
  return reply(textToast(icon, markdown), { kind: "toast", icon, markdown, tone, command, ...extra });
}

export const view = {
  toast,

  friendNeeded(userId, relation) {
    const ask = {
      pending: `ta demande d'ami à **${NAME}** attend d'être acceptée, dès que c'est fait tu reçois les cartes en MP. Patience, ${ENFORCER} surveille 👀`,
      outgoing: `accepte la demande d'ami de **${NAME}** pour recevoir les cartes en MP… sinon ${ENFORCER} passe te tabasser 🥊`,
    }[relation] ?? `ajoute **${NAME}** en ami pour recevoir les cartes en MP… sinon ${ENFORCER} passe te tabasser 🥊`;
    return `📸 Ce salon bloque les images. <@${userId}>, ${ask}`;
  },

  dmClosed(userId) {
    return `📸 Ce salon bloque les images et tes MP sont fermés. <@${userId}>, ouvre tes MP à **${NAME}**… sinon ${ENFORCER} passe te tabasser 🥊`;
  },

  sentInDm() {
    return "📩 Ce salon bloque les images : réponse envoyée en MP.";
  },

  ok: (text) => toast(ICON.ok, text),

  error: (text) => toast(ICON.error, text),

  aborted(reason, dropped) {
    const rest = dropped > 0 ? ` · ${dropped} titre${dropped > 1 ? "s" : ""} retiré${dropped > 1 ? "s" : ""} de la file` : "";
    return toast(ICON.error, `Lecture interrompue : ${clean(reason, 140)}${rest}`);
  },

  nowPlaying(item, { volume, pending }) {
    const { track } = item;
    const chips = [length(track), `vol ${volume}%`, pending ? `${pending} en attente` : null];
    const text = plate({
      name: "Lecture",
      title: `${MODE_ICON[item.mode]} ${track.title}`,
      label: label(item),
      chips,
      status: `demandé par ${plain(item.requester.name, 32)}`,
      after: track.url ? `↳ ${link("ouvrir la source", track.url)}` : null,
    });
    return reply(
      text,
      {
        kicker: `${MODE_ICON[item.mode]} Lecture`,
        command: item.command ?? (item.mode === "video" ? "video" : "play"),
        title: clean(track.title, 120),
        subtitle: label(item),
        thumbnail: track.thumbnail ?? null,
        albumHint: albumHintOf(track),
        activity: item.mode === "video" ? "Regarde en Go Live" : "Écoute dans le vocal",
        chips,
        fields: [
          ["Source", label(item)],
          ["Durée", length(track)],
          ["Volume", `${volume}%`],
          ["File", pending ? `${pending} en attente` : "vide"],
          ["Par", clean(item.requester.name, 32)],
        ],
        footer: `demandé par **${clean(item.requester.name, 32)}**`,
        footerUser: item.requester.id ?? null,
      },
      track.url ? `-# ↳ ${link("ouvrir la source", track.url)}` : null,
    );
  },

  queued(item, position) {
    return toast(ICON.queue, `#${position} · **${clean(item.track.title, 60)}** · ${code(length(item.track))} · ${clean(item.requester.name, 32)}`, item.command ?? (item.mode === "video" ? "video" : "play"), { thumbnail: item.track.thumbnail ?? null });
  },

  batch(title, added, skipped, mode) {
    const from = title ? ` · *${clean(title, 50)}*` : "";
    const rest = skipped > 0 ? ` · ${skipped} ignoré${skipped > 1 ? "s" : ""}` : "";
    return toast(ICON.queue, `**${added}** ${mode === "video" ? "vidéo" : "titre"}${added > 1 ? "s" : ""} ajouté${added > 1 ? "s" : ""}${from}${rest}`);
  },

  queue(current, items, elapsedSeconds, volume, autoplay = false) {
    if (!current && items.length === 0) {
      return toast(ICON.queue, autoplay ? "Défilement TikTok, recherche de la prochaine vidéo…" : "Rien en lecture, file vide.", "queue");
    }
    const body = [];
    const ratio = current?.track.durationSeconds ? elapsedSeconds / current.track.durationSeconds : 0;
    if (current) {
      body.push(`${ink.gold(progress(ratio))} ${ink.bone(`${duration(elapsedSeconds)} / ${length(current.track)}`)}`);
      body.push(ink.ash(`demandé par ${plain(current.requester.name, 32)} · vol ${volume}%`));
    }
    if (items.length > 0) {
      body.push(ink.blood("ENSUITE"));
      for (const [index, item] of items.slice(0, 10).entries()) {
        body.push(`${ink.gold(String(index + 1).padStart(2, "0"))} ${ink.bone(plain(item.track.title, 46))} ${ink.ash(length(item.track))}`);
      }
      if (items.length > 10) {
        body.push(ink.ash(`+${items.length - 10} autres`));
      }
    }
    const waiting = items.reduce((sum, item) => sum + (item.track.durationSeconds ?? 0), 0);
    const queued = items.length > 0 ? `${items.length} en attente · ${duration(waiting)}` : "";
    const status = [queued, autoplay ? "TikTok en continu" : ""].filter(Boolean).join(" · ") || "rien après";
    const text = plate({
      name: "File",
      title: current ? `${MODE_ICON[current.mode]} ${current.track.title}` : "En attente",
      label: current ? label(current) : null,
      body,
      status,
    });
    const rows = items.slice(0, 10).map((item, index) => ({
      badge: String(index + 1).padStart(2, "0"),
      text: clean(item.track.title, 90),
      meta: `${length(item.track)} · ${clean(item.requester.name, 32)}`,
      aside: length(item.track),
      by: `demandé par ${clean(item.requester.name, 32)}`,
      thumbnail: item.track.thumbnail ?? null,
      user: item.requester.id ?? null,
    }));
    if (items.length > 10) {
      rows.push({ text: `*+${items.length - 10} autres*` });
    }
    return reply(text, {
      kicker: `${ICON.queue} File`,
      command: "queue",
      title: current ? clean(current.track.title, 120) : "En attente",
      subtitle: current ? `${label(current)} · demandé par **${clean(current.requester.name, 32)}** · vol ${volume}%` : null,
      thumbnail: current?.track.thumbnail ?? null,
      albumHint: current ? albumHintOf(current.track) : null,
      activity: current ? (current.mode === "video" ? "Regarde en Go Live" : "Écoute dans le vocal") : null,
      progress: current ? { ratio, left: duration(elapsedSeconds), right: length(current.track) } : null,
      footerUser: current?.requester.id ?? null,
      sections: rows.length ? [{ heading: "Ensuite", rows }] : [],
      footer: status,
      fields: current
        ? [["Source", label(current)], ["Par", clean(current.requester.name, 32)], ["Volume", `${volume}%`], ["Attente", status]]
        : null,
    });
  },

  help(prefix, isOwner, safeVolume) {
    const music = [
      ["play <titre ou lien>", "jouer une musique"],
      ["video <titre ou lien>", "vidéo ou live Twitch et Kick"],
      ["tiktoklive <pseudo ou lien>", "diffuser un live TikTok public"],
      ["tiktok", "mode TikTok en caméra : humour, snaps, underground, actu (retape pour arrêter)"],
      ["quran [sourate, récitateur, live]", "Coran en caméra : sourates et passages des plus belles voix, son de la base mp3quran (retape pour arrêter)"],
      ["skip", "passer"],
      ["queue", "en cours et à suivre"],
      [`vol <0-${isOwner ? 200 : safeVolume}>`, "volume"],
      ["join", "rejoindre ton vocal"],
    ];
    const profiles = [
      ["info @user", "fiche complète, graphe de relations (ou en réponse à son message)"],
      ["info <pseudo>", "recherche : qui a porté ce nom, avec la fiche du plus probable"],
      ["info <id>", "fiche d'un compte, même hors serveur"],
      ["prevnames @user", "tous les anciens pseudos"],
      ["pp [@user] [serveur]", "photo de profil en grand, envoyée en image (sans lien)"],
      ["banniere [@user]", "bannière du profil, envoyée en image"],
      ["id [@user]", "ID et âge exact du compte"],
      ["roles [@user]", "ses rôles sur ce serveur"],
      ["serveur", "infos du serveur : membres, boosts, création"],
      ["emoji <:emoji:>", "un emoji de serveur en grand, en fichier"],
      ["couleur #e10613", "un carré de la couleur et son nom"],
      ["whois exemple.fr · whois 1.1.1.1", "registre public d'un domaine ou d'une IP (sinon : fiche Discord)"],
      ["dns exemple.fr", "enregistrements DNS d'un domaine"],
      ["ip 1.1.1.1", "réseau, organisation et pays d'enregistrement"],
    ];
    const vault = [
      ["vault add <texte ou image>", "ranger dans ton coffre privé : texte ou image détecté tout seul (marche aussi sans le préfixe)"],
      ["vault · vault <n°>", "voir ton coffre, ouvrir un objet (réponses en MP)"],
      ["vault cherche <mots> · vault supprime <n°>", "retrouver, effacer (corbeille 30 jours)"],
      ["vault aide", "le mode d'emploi complet"],
    ];
    const tools = [
      ["url <lien>", "vérifie un lien suspect sans l'ouvrir (IP grabber, faux Discord ou Steam)"],
      ["invite <lien> · snowflake <id>", "serveur derrière une invitation, date d'un ID Discord"],
      ["decode <texte>", "décode tout seul base64, hex, binaire, morse… même en plusieurs couches"],
      ["b64 · hex · bin · morse · rot13 · cesar", "encoder (b64d, hexd, bind, morsed pour décoder)"],
      ["vrai <texte> · unicode <texte>", "démasque les lettres déguisées, détail de chaque caractère"],
      ["hash <texte> · qr <texte>", "empreintes MD5 et SHA, QR code en image"],
    ];
    const owner = [
      ["stop", "tout arrêter et quitter le vocal"],
      ["wl @user · unwl @user", "whitelist (wl seul : liste)"],
      ["bl @user [2h] · unbl @user", "blacklist (bl seul : liste)"],
      ["delnames @user", "effacer ses anciens pseudos"],
      ["vault @user · vault place @user 5go", "ouvrir le coffre d'un membre, lui donner plus de place"],
      ["join <id du salon>", "rejoindre un salon précis"],
      ["clean · status", "ménage, état du bot"],
    ];
    const line = ([name, description]) => `${ink.blood(`${prefix}${name}`.padEnd(36))}${ink.bone(description)}`;
    const body = [ink.gold("MUSIQUE"), ...music.map(line), ink.gold("PROFILS"), ...profiles.map(line), ink.gold("COFFRE"), ...vault.map(line), ink.gold("OUTILS"), ...tools.map(line)];
    if (isOwner) {
      body.push(ink.gold("OWNER"), ...owner.map(line));
    }
    const sources = "youtube · soundcloud · spotify · apple music · deezer · +1\u202f800 sites";
    const text = plate({ name: "Commandes", title: TAGLINE, label: sources, body, status: "serveurs · appels de groupe · mp" });
    const rows = (list) => list.map(([name, description]) => ({ command: `${prefix}${name}`, description }));
    const sections = [{ heading: "Musique", rows: rows(music) }, { heading: "Profils", rows: rows(profiles) }, { heading: "Coffre", rows: rows(vault) }, { heading: "Outils", rows: rows(tools) }];
    if (isOwner) {
      sections.push({ heading: "Owner", rows: rows(owner) });
    }
    return reply(text, {
      kicker: "Commandes",
      command: "help",
      title: WORDMARK,
      sections,
      footer: `${sources} · serveurs · appels de groupe · mp`,
      sources,
      reach: ["Serveurs", "Groupes", "MP"],
    });
  },

  accessList(kind, entries) {
    const isBan = kind === "blacklist";
    if (entries.length === 0) {
      return toast(isBan ? ICON.ban : ICON.shield, isBan ? "Blacklist vide." : "Whitelist vide.");
    }
    const details = (entry) => {
      const parts = [code(entry.id)];
      if (isBan) {
        parts.push(entry.until ? `expire ${stamp(entry.until)}` : "définitif");
        if (entry.reason) {
          parts.push(clean(entry.reason, 40));
        }
      }
      return parts.join(" · ");
    };
    const shown = entries.slice(0, 15);
    const text = [divider(isBan ? "Blacklist" : "Whitelist"), ...shown.map((entry) => `> <@${entry.id}> · ${details(entry)}`), `-# ${entries.length} entrée${entries.length > 1 ? "s" : ""}`].join("\n");
    const several = entries.length > 1 ? "s" : "";
    const lasting = entries.filter((entry) => entry.until).length;
    const forever = entries.length - lasting;
    const subtitle = isBan
      ? [`ignorée${several} par le bot`, lasting ? `${lasting} temporaire${lasting > 1 ? "s" : ""}` : null, forever ? `${forever} définitif${forever > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")
      : `autorisée${several} à utiliser le bot`;
    return reply(text, {
      kicker: `${isBan ? ICON.ban : ICON.shield} ${isBan ? "Blacklist" : "Whitelist"}`,
      command: isBan ? "bl" : "wl",
      title: plural(entries.length, "personne"),
      subtitle,
      tone: isBan ? "error" : "normal",
      sections: [{ rows: shown.map((entry) => ({ text: `<@${entry.id}>`, meta: details(entry), user: entry.id })) }],
    });
  },

  status({ uptime, ping, memory, playing, queued, volume, whitelist, blacklist }) {
    const chips = [`${queued} en file`, `vol ${volume}%`, `${whitelist} whitelist`, `${blacklist} blacklist`];
    const subtitle = `uptime ${uptimeLabel(uptime)} · ping ${ping} ms · ram ${memory} Mo`;
    const text = plate({ name: "Etat", title: playing ? "En lecture" : "Au repos", label: subtitle, chips });
    return reply(text, {
      kicker: "État",
      command: "status",
      title: playing ? "En lecture" : "Au repos",
      subtitle,
      chips,
      fields: [
        ["Uptime", uptimeLabel(uptime)],
        ["Ping", `${ping} ms`],
        ["RAM", `${memory} Mo`],
        ["File", `${queued}`],
        ["Volume", `${volume}%`],
        ["Whitelist", `${whitelist}`],
        ["Blacklist", `${blacklist}`],
      ],
    });
  },

  vaultHelp({ prefix, self = true, usage = null, unlimited = false, contact = null }) {
    const command = "vault";
    const rows = [
      ["Ranger", `${command} add mon texte`, "un texte, ou joins une image : c'est détecté tout seul"],
      ["Voir", `${command}`, "tout ton coffre, rangé en Textes et Images"],
      ["Ouvrir", `${command} 12`, "ouvre l'objet n°12"],
      ["Trouver", `${command} cherche lait`, "cherche dans tout le coffre"],
      ["Effacer", `${command} supprime 12`, `à la corbeille ${TRASH_DAYS} jours`],
      ["Retour", `${command} restaure 12`, "le récupère depuis la corbeille"],
      ["Export", `${command} export`, "tout ton coffre en .zip dans tes MP"],
      ["Rangé", `${command} add #idées mon texte`, "facultatif : dans une catégorie à toi"],
    ].map(([badge, text, meta]) => ({ badge, text: code(text), meta }));
    const extra = `Pas besoin de taper ${prefix.trim()} devant vault · aussi : ${command} partage 12 @ami · ${command} 24h idées code wifi (s'efface tout seul) · liste images 7j · place · verrou`;
    const space = usage ? vaultRoom(usage, unlimited) : null;
    const more = !unlimited && contact ? `Plus de place : contacte ${contact.name} (<@${contact.id}>)` : null;
    const subtitle = [space ? `${self ? "Ta place" : "Place"} : ${space}` : null, "réponses en MP"].filter(Boolean).join(" · ");
    const text = [`${divider("Coffre")} · ${self ? "Ton coffre privé" : "Coffre privé"}`, ...rows.map((row) => `> ${row.text} · ${row.meta}`), `-# ${[subtitle, more].filter(Boolean).join(" · ")}`].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.shield} Coffre`,
      command: "coffre aide",
      title: self ? "Ton coffre privé" : "Coffre privé",
      subtitle,
      sections: [{ heading: "Comment ça marche", rows: rows.slice(0, 8) }],
      footer: [extra, more].filter(Boolean).join(" · "),
    });
  },

  vaultOverview({ ownerId, self, categories, usage, prefix, unlimited = false, contact = null }) {
    if (categories.length === 0) {
      return view.vaultHelp({ prefix, self, usage, unlimited, contact });
    }
    const where = self ? "Ton coffre" : `Coffre de <@${ownerId}>`;
    const space = vaultRoom(usage, unlimited);
    const subtitle = `${plural(usage.items, "objet")} · ${space}`;
    const hint = usage.nearlyFull && !unlimited && contact
      ? `Bientôt plein : contacte ${contact.name} (<@${contact.id}>) pour plus de place`
      : `vault add <texte ou image> pour ranger · vault <catégorie> pour l'ouvrir · vault aide`;
    const lockOf = (category) => (category.locked === 2 ? `${ICON.lock} owner · ` : category.locked === 1 ? `${ICON.lock} ` : "");
    const stateOf = (category) => (category.locked === 2 ? "Owner" : category.locked === 1 ? "Verrou" : "Libre");
    const shown = categories.slice(0, 20);
    const rows = shown.map((category) => ({
      badge: stateOf(category),
      text: clean(category.label, 30),
      meta: [plural(category.items, "objet"), category.images ? plural(category.images, "image") : null, category.texts ? plural(category.texts, "texte") : null, category.lastAt ? stamp(category.lastAt) : null].filter(Boolean).join(" · "),
    }));
    const text = [`${divider("Coffre")} · ${where}`, ...rows.map((row, index) => `> **${lockOf(shown[index])}${row.text}** · ${row.meta}`), `-# ${subtitle} · ${hint}`].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.shield} Coffre`,
      command: "coffre",
      title: where,
      subtitle,
      avatarUser: self ? null : ownerId,
      fields: [["Place", unlimited ? "Illimitée" : `${sizeLabel(usage.bytes)} / ${sizeLabel(usage.maxBytes)}`], ["Objets", String(usage.items)], ["Catégories", String(categories.length)]],
      sections: [{ heading: "Catégories", rows }],
      footer: hint,
    });
  },

  vaultTrash({ ownerId, self, items, total, bytes, page, pages, prefix }) {
    const where = self ? "Ta corbeille" : `Corbeille de <@${ownerId}>`;
    if (items.length === 0) {
      return toast(ICON.broom, `${where} est vide. Un objet supprimé y reste ${TRASH_DAYS} jours avant d'être effacé pour de bon.`);
    }
    const rows = items.map((item) => ({
      badge: String(item.number),
      text: item.kind === "image" ? `${item.animated ? "GIF" : "Image"} ${item.width} × ${item.height}${item.text ? ` · ${clean(item.text, 50)}` : ""}` : clean(item.text.replace(/\s+/g, " "), 70),
      meta: `${clean(item.category, 30)} · supprimé ${stamp(item.deletedAt)} · effacé pour de bon ${stamp(item.purgeAt)}`,
    }));
    const subtitle = `${plural(total, "objet")} · ${sizeLabel(bytes)}${pages > 1 ? ` · page ${page}/${pages}` : ""}`;
    const hint = `${prefix}coffre restaure <n°> pour le récupérer · ${prefix}coffre corbeille vide pour tout effacer`;
    const text = [`${divider("Coffre")} · ${where}`, ...rows.map((row) => `> ${code(`n°${row.badge}`)} ${row.text} · ${row.meta}`), `-# ${subtitle} · ${hint}`].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.broom} Corbeille`,
      command: "coffre corbeille",
      title: where,
      subtitle,
      sections: [{ rows }],
      footer: hint,
    });
  },

  vaultList({ ownerId, self, items, total, filters, page, pages }) {
    const where = self ? "Ton coffre" : `Coffre de <@${ownerId}>`;
    const described = [filters.category ? `« ${clean(filters.category, 30)} »` : null, filters.kind === "image" ? "images" : filters.kind === "text" ? "textes" : null, filters.span ?? null, filters.query ? `« ${clean(filters.query, 30)} »` : null].filter(Boolean).join(" · ");
    if (items.length === 0) {
      return toast(ICON.shield, `${where} : rien ne correspond${described ? ` (${described})` : ""}.`);
    }
    const rows = items.map((item) => ({
      badge: String(item.number),
      text: item.kind === "image" ? `${item.animated ? "GIF" : "Image"} ${item.width} × ${item.height}${item.text ? ` · ${clean(item.text, 50)}` : ""}` : clean(item.text.replace(/\s+/g, " "), 70),
      meta: `${clean(item.category, 30)} · ${stamp(item.createdAt)}${item.expiresAt ? ` · s'efface ${stamp(item.expiresAt)}` : ""}`,
    }));
    const next = pages > page ? ` · page suivante : coffre liste page ${page + 1}` : "";
    const subtitle = `${plural(total, "objet")}${described ? ` · ${described}` : ""}${pages > 1 ? ` · page ${page}/${pages}` : ""}`;
    const text = [`${divider("Coffre")} · ${where}`, ...rows.map((row) => `> ${code(`n°${row.badge}`)} ${row.text} · ${row.meta}`), `-# ${subtitle} · coffre <n°> pour l'ouvrir${next}`].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.shield} Coffre`,
      command: "coffre liste",
      title: where,
      subtitle,
      sections: [{ rows }],
      footer: `coffre <n°> pour l'ouvrir${next}`,
    });
  },

  vaultItem({ ownerId, self, item }) {
    const where = self ? "Ton coffre" : `Coffre de <@${ownerId}>`;
    const head = `n°${item.number} · ${clean(item.category, 30)}`;
    const paragraphs = item.text ? item.text.split(/\n+/).map((line) => line.trim()).filter(Boolean) : [];
    const details = item.kind === "image" ? `${item.animated ? "GIF animé" : "Image"} ${item.width} × ${item.height} · ${sizeLabel(item.bytes)}` : plural(item.text.length, "caractère");
    const expiry = item.expiresAt ? ` · s'efface ${stamp(item.expiresAt)}` : "";
    const text = [`${divider("Coffre")} · ${where} · **${head}**`, ...paragraphs.map((line) => `> ${clean(line, 400)}`), `-# ${details} · rangé ${stamp(item.createdAt)}${expiry}`].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.shield} Coffre`,
      command: `coffre voir ${item.number}`,
      title: head,
      subtitle: `${details} · rangé ${stamp(item.createdAt, "f")}${expiry}`,
      sections: paragraphs.length ? [{ rows: paragraphs.slice(0, 14).map((line) => ({ text: clean(line, 160) })) }] : [],
      footer: where,
    });
  },

  vaultAdded({ added, skipped, category, usage = null, unlimited = false, contact = null, expiresAt = null }) {
    const numbers = added.map((item) => `n°${item.number}`).join(", ");
    const images = added.filter((item) => item.kind === "image").length;
    const what = images ? plural(images, "image") : "texte";
    const ignored = skipped.length ? ` · ignoré : ${skipped.map((entry) => `${clean(entry.name, 30)} (${clean(entry.reason, 60)})`).join(", ")}` : "";
    const space = usage ? ` · ${vaultRoom(usage, unlimited)}` : "";
    const warning = usage?.nearlyFull && !unlimited ? ` · bientôt plein${contact ? ` : contacte ${contact.name} (<@${contact.id}>) pour plus de place` : ""}` : "";
    const expiry = expiresAt ? ` · s'efface ${stamp(expiresAt)}` : "";
    return toast(ICON.shield, `Rangé dans « ${clean(category, 30)} » : ${what} ${numbers}${expiry}${ignored}${space}${warning}`);
  },

  vaultSpace({ ownerId, self, usage, unlimited = false, contact = null }) {
    const whose = self ? "Ton coffre" : `Coffre de <@${ownerId}>`;
    const more = unlimited ? "" : contact ? ` · plus de place : contacte ${contact.name} (<@${contact.id}>)` : "";
    const custom = usage.custom && !unlimited ? " (place agrandie)" : "";
    return toast(ICON.shield, `${whose} : ${vaultRoom(usage, unlimited)}${custom} · ${plural(usage.items, "objet")}${more}`);
  },

  serverInfo(server) {
    const rows = [
      { label: "Membres", value: String(server.members) },
      { label: "Salons", value: String(server.channels) },
      { label: "Rôles", value: String(server.roles) },
      { label: "Emojis", value: String(server.emojis) },
      { label: "Boosts", value: server.boosts ? `${server.boosts} · niveau ${server.tier}` : "aucun" },
      { label: "Créé le", value: `${dayLabel(server.createdAt)} · il y a ${ageLabel(server.createdAt)}` },
      { label: "Propriétaire", value: server.ownerName ?? "inconnu" },
      { label: "ID", value: server.id, mono: true },
    ];
    if (server.description) rows.push({ label: "Description", value: server.description });
    return view.toolCard({ kicker: "Serveur", command: "serveur", title: server.name, subtitle: `${plural(server.members, "membre")} · créé le ${dayLabel(server.createdAt)}`, rows });
  },

  memberRoles({ name, roles, joinedAt }) {
    const who = clean(name, 40);
    if (roles.length === 0) {
      return toast(ICON.shield, `**${who}** n'a aucun rôle sur ce serveur.`);
    }
    const shown = roles.slice(0, 20);
    const rows = shown.map((role) => ({ text: clean(role.name, 40), meta: role.color ? role.color.toUpperCase() : "sans couleur" }));
    const subtitle = [plural(roles.length, "rôle"), `plus haut : ${clean(roles[0].name, 30)}`, joinedAt ? `arrivé le ${dayLabel(joinedAt)}` : null].filter(Boolean).join(" · ");
    const text = plate({ name: "Roles", title: who, label: subtitle, body: shown.map((role) => `${role.color ? role.color.toUpperCase() : "       "}  ${plain(role.name, 40)}`) });
    return reply(text, {
      kicker: "Rôles",
      command: "roles",
      title: who,
      subtitle,
      sections: [{ rows }],
      footer: roles.length > shown.length ? `+${roles.length - shown.length} autres rôles` : null,
    });
  },

  lookup({ kicker, command, title, subtitle, fields }) {
    return view.toolCard({ kicker, command, title, subtitle, rows: fields.map(([label, value]) => ({ label, value: String(value) })) });
  },

  accountId({ id, name, createdAt }) {
    return toast(ICON.shield, `**${clean(name, 40)}** · ID ${code(id)} · compte créé le ${dayLabel(createdAt)} (${ageLabel(createdAt)})`);
  },

  toolCard({ kicker, title, subtitle = null, rows, tone = null, footer = null, command = null, mono = false }) {
    const lines = rows.map((row) => `${row.label} : ${row.value}`);
    const full = lines.join("\n");
    const block = full.replace(/`/g, "ˋ");
    const text = `**${clean(title, 80)}**${subtitle ? ` · ${clean(subtitle, 120)}` : ""}\n\`\`\`\n${block.length > 1700 ? `${block.slice(0, 1700)}…` : block || " "}\n\`\`\``;
    const shown = [];
    let overflow = false;
    for (const row of rows) {
      const pieces = toolPieces(String(row.value ?? ""), TOOL_CHUNK);
      pieces.forEach((piece, index) => {
        if (shown.length >= TOOL_ROWS) {
          overflow = true;
          return;
        }
        const code = row.mono ?? mono;
        shown.push({ badge: index === 0 ? row.label : "·", text: row.raw ? piece : code ? `\`${piece.replace(/`/g, "ˋ")}\`` : clean(piece, TOOL_CHUNK + 10), meta: index === pieces.length - 1 && row.note ? clean(row.note, 160) : null });
      });
    }
    const note = overflow ? "résultat complet dans le fichier joint" : null;
    return {
      ...reply(text, {
        kicker,
        command,
        title: clean(title, 60),
        subtitle: subtitle ? clean(subtitle, 160) : null,
        tone,
        sections: [{ rows: shown }],
        footer: [footer ? clean(footer, 200) : null, note].filter(Boolean).join(" · ") || null,
      }),
      full: overflow || block.length > 1700 ? full : null,
    };
  },

  prevnames(targetId, entries) {
    if (entries.length === 0) {
      return toast(ICON.note, `Aucun nom enregistré pour <@${targetId}>.`);
    }
    const byKind = (kind) => entries.filter((entry) => entry.kind === kind);
    const since = Math.min(...entries.map((entry) => entry.firstSeen));
    const kinds = [["username", "Pseudos"], ["display", "Noms affichés"], ["nickname", "Surnoms de serveur"]];
    const textSection = (title, rows) => {
      if (rows.length === 0) {
        return [];
      }
      const shown = rows.slice(0, 10).map((row) => `${code(plain(row.value, 40))}${row.scopeName ? ` · *${clean(row.scopeName, 30)}*` : ""} ${stamp(row.lastSeen)}`);
      const hidden = rows.length > shown.length ? ` · +${rows.length - shown.length}` : "";
      return [`> **${title}** · ${shown.join(" · ")}${hidden}`];
    };
    const footer = `${plural(entries.length, "nom")} · suivi depuis ${stamp(since)}`;
    const text = [
      `${divider("Prevnames")} · <@${targetId}> ${code(targetId)}`,
      ...kinds.flatMap(([kind, title]) => textSection(title, byKind(kind))),
      `-# ${footer}`,
    ].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: "Prevnames",
      command: `prevnames <@${targetId}>`,
      title: `<@${targetId}>`,
      subtitle: code(targetId),
      avatarUser: targetId,
      sections: kinds
        .map(([kind, title]) => ({
          heading: title,
          rows: byKind(kind).slice(0, 8).map((row) => ({
            text: code(plain(row.value, 60)),
            meta: [row.scopeName ? `*${clean(row.scopeName, 40)}*` : null, `vu ${stamp(row.lastSeen)}`, `depuis ${stamp(row.firstSeen)}`].filter(Boolean).join(" · "),
          })),
        }))
        .filter((section) => section.rows.length > 0),
      footer,
    });
  },

  person(person, prefix, search = null) {
    const name = personName(person);
    const timeline = timelineOf(person.history, person.legacy);
    const tiles = personTiles(person);
    const chips = personChips(person);
    const servers = person.servers.slice(0, MAX_SERVERS).map((server) => ({ name: server.name ?? "serveur sans accès", detail: server.nick ? `surnom ${server.nick}` : null, icon: server.icon ?? null }));
    const accounts = person.accounts.slice(0, MAX_ACCOUNTS).map((account) => ({ type: accountLabel(account.type), name: account.name, verified: account.verified }));
    const found = searchOf(search, person);
    const footer = `ID ${person.id} · fiche du ${dayLabel(Date.now())}`;
    const handle = [person.username ? `@${person.username}` : null, person.pronouns].filter(Boolean).join(" · ");
    const text = [
      `${divider("Fiche")} · <@${person.id}> ${code(person.id)}`,
      ...(found ? [`> **Recherche** ${code(plain(found.query, 40))} · ${found.total} résultat${found.total === "1" ? "" : "s"} · ${found.rows.filter((row) => !row.chosen).map((row) => `<@${row.userId}>`).join(" · ") || "aucun autre"}`] : []),
      `> **${clean(name, 40)}**${handle ? ` · ${clean(handle, 60)}` : ""}${chips.length ? ` · ${chips.map((chip) => clean(chip.label, 40)).join(" · ")}` : ""}`,
      ...(person.bio ? [`> *${clean(person.bio.replace(/\s+/g, " "), 160)}*`] : []),
      `> ${tiles.map((tile) => `**${tile.label}** ${tile.value}`).join(" · ")}`,
      ...(timeline.entries.length ? [`> **Noms** · ${timeline.entries.slice(0, 6).map((entry) => `${code(plain(entry.value, 32))} *${entry.label}*`).join(" · ")}`] : []),
      ...(servers.length ? [`> **Serveurs en commun** · ${servers.map((server) => clean(server.name, 30)).join(" · ")}`] : []),
      ...(accounts.length ? [`> **Comptes liés** · ${accounts.map((account) => `${account.type} ${code(plain(account.name, 30))}`).join(" · ")}`] : []),
      `-# ${footer} · ${code(`${prefix}prevnames @user`)} pour tout l'historique`,
    ].join("\n").slice(0, 1990);
    return reply(text, {
      kind: "person",
      kicker: "Fiche",
      command: `info <@${person.id}>`,
      title: `<@${person.id}>`,
      subtitle: handle || code(person.id),
      avatarUser: person.id,
      sections: [
        { heading: "Infos", rows: tiles.map((tile) => ({ text: `**${tile.label}** · ${tile.value}`, meta: tile.detail })) },
        { heading: "Noms", rows: timeline.entries.map((entry) => ({ text: code(plain(entry.value, 60)), meta: `${entry.label} · ${entry.detail}` })) },
        ...(servers.length ? [{ heading: "Serveurs en commun", rows: servers.map((server) => ({ text: clean(server.name, 50), meta: server.detail ?? undefined })) }] : []),
      ],
      footer,
      person: {
        id: person.id,
        name,
        handle,
        tag: person.role === "owner" ? "OWNER" : person.tag,
        tagBadge: person.tagBadge,
        avatar: person.avatar,
        banner: person.banner,
        palette: person.palette,
        badges: person.badges,
        chips,
        bio: person.bio,
        tiles,
        timeline: timeline.entries,
        hiddenNames: timeline.hidden,
        servers,
        moreServers: Math.max(0, person.servers.length - servers.length),
        accounts,
        footer,
        rhythm: rhythmOf(person.history),
        activity: person.usage?.top ?? [],
        friends: person.friends,
        graph: graphOf(person),
        search: found,
      },
    });
  },

  alreadyQueued(position) {
    return toast(ICON.queue, position === 0 ? "Déjà en lecture" : `Déjà dans la file · position ${code(position)}`);
  },

  muted(name, seconds, removed = 0) {
    return toast(ICON.lock, `${clean(name, 32)} réduit au silence ${code(span(seconds))} · anti-spam${cancelled(removed)}`);
  },

  autoBanned(name, hours, removed = 0) {
    return toast(ICON.ban, `${clean(name, 32)} blacklisté ${code(span(hours * 3600))} · spam répété${cancelled(removed)}`);
  },
};
