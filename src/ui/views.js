import { ENFORCER, NAME, TAGLINE, WORDMARK } from "../brand.js";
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
const MAX_WHOWAS_ROWS = 8;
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
  return person.display ?? person.username ?? `utilisateur ${String(person.id).slice(-4)}`;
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
    return { value: entry.value, kind: entry.kind, label, detail: since === until ? since : `${since} → ${until}`, current: now };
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
  const named = stats.usernames + stats.displays + stats.nicknames;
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
  tiles.push({
    label: "Sons demandés",
    value: COUNT_FORMAT.format(usage?.requests ?? 0),
    detail: usage?.rank ? `n°${usage.rank} des plus actifs` : "aucun pour l'instant",
  });
  tiles.push({ label: "Notes", value: String(person.notes), detail: person.notes > 0 ? "dans le carnet" : "carnet vide" });
  return tiles.slice(0, 8);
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
    const notes = [
      ["note @user <texte>", "ajouter (images jointes ok)"],
      ["note @user", "lister ses notes"],
      ["note @user 2", "lire la note 2"],
      ["delnote @user 2", "supprimer la note 2"],
      ["notes", "qui a des notes"],
      ["prevnames @user", "anciens pseudos"],
      ["info @user", "fiche complète en image (marche aussi avec un pseudo)"],
      ["whowas <pseudo>", "qui a porté ce nom"],
    ];
    const owner = [
      ["stop", "tout arrêter et quitter le vocal"],
      ["wl @user · unwl @user", "whitelist (wl seul : liste)"],
      ["bl @user [2h] · unbl @user", "blacklist (bl seul : liste)"],
      ["delnote @user all", "vider un carnet"],
      ["delnames @user", "effacer ses anciens pseudos"],
      ["join <id du salon>", "rejoindre un salon précis"],
      ["clean · status", "ménage, état du bot"],
    ];
    const line = ([name, description]) => `${ink.blood(`${prefix}${name}`.padEnd(36))}${ink.bone(description)}`;
    const body = [ink.gold("MUSIQUE"), ...music.map(line), ink.gold("NOTES"), ...notes.map(line)];
    if (isOwner) {
      body.push(ink.gold("OWNER"), ...owner.map(line));
    }
    const sources = "youtube · soundcloud · spotify · apple music · deezer · +1\u202f800 sites";
    const text = plate({ name: "Commandes", title: TAGLINE, label: sources, body, status: "serveurs · appels de groupe · mp" });
    const rows = (list) => list.map(([name, description]) => ({ command: `${prefix}${name}`, description }));
    const sections = [{ heading: "Musique", rows: rows(music) }, { heading: "Notes", rows: rows(notes) }];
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

  noteList(targetId, name, notes, prefix, imagePathOf = null) {
    if (notes.length === 0) {
      return toast(ICON.note, `Aucune note sur <@${targetId}>.`, `note <@${targetId}>`);
    }
    const shown = notes.slice(-8);
    const offset = notes.length - shown.length;
    const imageLabel = (note) => (note.images?.length ? plural(note.images.length, "image") : "");
    const lines = shown.map((note, index) => {
      const number = String(offset + index + 1).padStart(2, "0");
      const text = note.text ? clean(note.text, 150) : "*image*";
      const images = imageLabel(note) ? ` · ${code(imageLabel(note))}` : "";
      return `> ${code(number)} ${text}${images} — **${clean(note.authorName, 24)}** · ${stamp(note.at)}`;
    });
    const header = `${divider("Notes")} · <@${targetId}>${name ? ` ${code(plain(name, 32))}` : ""}`;
    const hidden = offset > 0 ? ` · ${offset} plus ancienne${offset > 1 ? "s" : ""} masquée${offset > 1 ? "s" : ""}` : "";
    const footer = `${plural(notes.length, "note")}${hidden} · ${code(`${prefix}note @user <n°>`)} pour en ouvrir une`;
    return reply([header, ...lines, `-# ${footer}`].join("\n").slice(0, 1990), {
      kicker: `${ICON.note} Notes`,
      command: `note <@${targetId}>`,
      title: `<@${targetId}>`,
      avatarUser: targetId,
      sections: [{
        rows: shown.map((note, index) => ({
          badge: String(offset + index + 1).padStart(2, "0"),
          text: note.text ? String(note.text).slice(0, 220) : `*${(note.images?.length ?? 0) > 1 ? "images seules" : "image seule"}*`,
          meta: [imageLabel(note), `par **${clean(note.authorName, 24)}**`, stamp(note.at)].filter(Boolean).join(" · "),
          images: imagePathOf ? (note.images ?? []).slice(0, 3).map((image) => imagePathOf(image.file)) : [],
        })),
      }],
      footer,
    });
  },

  noteFull(targetId, name, index, note) {
    const body = note.text
      ? String(note.text)
        .replace(/@/g, "@\u200b")
        .replace(/```/g, "ˋˋˋ")
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n")
      : "> *image seule*";
    const images = note.images?.length ? ` · ${plural(note.images.length, "image")} jointe${note.images.length > 1 ? "s" : ""}` : "";
    const text = [
      `${divider("Note")} · <@${targetId}>${name ? ` ${code(plain(name, 32))}` : ""} · ${code(`#${index}`)}`,
      body,
      `-# — ${clean(note.authorName, 32)} · ${stamp(note.at, "f")}${images}`,
    ].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: `${ICON.note} Note n°${index}`,
      command: `note <@${targetId}> ${index}`,
      title: `<@${targetId}>`,
      avatarUser: targetId,
      sections: [{ rows: [{ text: note.text ? String(note.text).slice(0, 1000) : "*image seule*" }] }],
      footer: `par **${clean(note.authorName, 32)}** · ${stamp(note.at, "f")}${images}`,
    });
  },

  noteIndex(entries, prefix) {
    if (entries.length === 0) {
      return toast(ICON.note, "Carnet vide.", "notes");
    }
    const shown = entries.slice(0, 15);
    const details = (entry) => [plural(entry.count, "note"), entry.images ? plural(entry.images, "image") : null, stamp(entry.last)].filter(Boolean).join(" · ");
    const text = [divider("Carnet"), ...shown.map((entry) => `> <@${entry.id}> · ${details(entry)}`), `-# ${plural(entries.length, "utilisateur")} · ${code(`${prefix}note @user`)} pour lire`].join("\n");
    return reply(text, {
      kicker: `${ICON.note} Carnet`,
      command: "notes",
      title: plural(entries.length, "personne"),
      sections: [{ rows: shown.map((entry) => ({ text: `<@${entry.id}>`, meta: details(entry), user: entry.id })) }],
      footer: `${code(`${prefix}note @user`)} pour lire`,
    });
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

  whowas(query, found, prefix) {
    if (found.total === 0) {
      return toast(ICON.note, `Personne n'a porté ${code(plain(query, 40))} devant le bot.`);
    }
    const count = found.capped ? `${found.total}+` : String(found.total);
    const shown = found.people.slice(0, MAX_WHOWAS_ROWS);
    const describe = (person) => {
      const best = person.matches[0];
      const where = best.scopeName ? ` sur *${clean(best.scopeName, 30)}*` : "";
      const others = new Set(person.matches.map((match) => match.value)).size - 1;
      return { best, line: `${NAME_KINDS[best.kind] ?? best.kind} ${code(plain(best.value, 40))}${where}${others > 0 ? ` · +${others} autre${others > 1 ? "s" : ""}` : ""}` };
    };
    const hint = `${code(`${prefix}info @user`)} pour la fiche`;
    const footer = shown.length < found.total || found.capped ? `${shown.length} affiché${shown.length > 1 ? "s" : ""} sur ${count} · ${hint}` : hint;
    const text = [
      `${divider("Whowas")} · ${code(plain(query, 40))} · ${count} personne${found.total > 1 ? "s" : ""}`,
      ...shown.map((person) => {
        const { best, line } = describe(person);
        return `> <@${person.userId}> · ${line} · vu ${stamp(best.lastSeen)} · ${code(person.userId)}`;
      }),
      `-# ${footer}`,
    ].join("\n").slice(0, 1990);
    return reply(text, {
      kicker: "Whowas",
      command: `whowas ${plain(query, 40)}`,
      title: `« ${clean(query, 40)} »`,
      subtitle: `${count} personne${found.total > 1 ? "s ont" : " a"} porté ce nom ou un nom proche`,
      sections: [{
        rows: shown.map((person) => {
          const { best, line } = describe(person);
          const now = [person.display ? `**${clean(person.display, 32)}**` : null, person.username ? `@${clean(person.username, 32)}` : null].filter(Boolean).join(" · ");
          return {
            badge: person.rank === 0 ? "exact" : "proche",
            user: person.userId,
            text: now || `<@${person.userId}>`,
            meta: `${line} · vu ${stamp(best.lastSeen)} · ${code(person.userId)}`,
          };
        }),
      }],
      footer,
    });
  },

  person(person, prefix) {
    const name = personName(person);
    const timeline = timelineOf(person.history, person.legacy);
    const tiles = personTiles(person);
    const chips = personChips(person);
    const servers = person.servers.slice(0, MAX_SERVERS).map((server) => ({ name: server.name ?? "serveur sans accès", detail: server.nick ? `surnom ${server.nick}` : null, icon: server.icon ?? null }));
    const accounts = person.accounts.slice(0, MAX_ACCOUNTS).map((account) => ({ type: accountLabel(account.type), name: account.name, verified: account.verified }));
    const footer = `ID ${person.id} · fiche du ${dayLabel(Date.now())}`;
    const handle = [person.username ? `@${person.username}` : null, person.pronouns].filter(Boolean).join(" · ");
    const text = [
      `${divider("Fiche")} · <@${person.id}> ${code(person.id)}`,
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
        lastNote: person.lastNote ? { text: person.lastNote.text.replace(/\s+/g, " "), when: dayLabel(person.lastNote.at) } : null,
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
