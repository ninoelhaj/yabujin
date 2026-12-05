import { cleanLabel, foldName, nameLabel } from "./fold.js";

const PROFILE_TTL_MS = 10 * 60_000;
const PROFILE_TIMEOUT_MS = 4_000;
const PROFILE_CACHE_MAX = 200;
const CDN = "https://cdn.discordapp.com";
const DISCORD_EPOCH = 1_420_070_400_000n;
const HEX = /^#[0-9a-f]{6}$/i;
const CUSTOM_EMOJI = /<a?:(\w{1,32}):\d{15,21}>/g;

const MAX_NAME_NODES = 8;
const MAX_SERVER_NODES = 8;
const MAX_TWINS = 10;
const MAX_FRIEND_NODES = 8;
const MAX_ACCOUNT_NODES = 4;
const MAX_TWINS_PER_NAME = 3;
const MIN_TWIN_NAME = 3;

const profiles = new Map();

export function createdAt(id) {
  try {
    return Number((BigInt(id) >> 22n) + DISCORD_EPOCH);
  } catch {
    return null;
  }
}

function hexOf(color) {
  if (typeof color === "string" && HEX.test(color)) {
    return color.toLowerCase();
  }
  return Number.isInteger(color) && color >= 0 ? `#${color.toString(16).padStart(6, "0")}` : null;
}

function within(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms).unref?.())]);
}

async function profileOf(user, guildId) {
  const key = `${user.id}|${guildId ?? ""}`;
  const cached = profiles.get(key);
  if (cached && Date.now() - cached.at < PROFILE_TTL_MS) {
    return cached.data;
  }
  if (typeof user.getProfile !== "function") {
    return null;
  }
  const ask = (guild) => within(Promise.resolve().then(() => user.getProfile(guild)).catch(() => null), PROFILE_TIMEOUT_MS);
  const data = (guildId ? await ask(guildId) : null) ?? (await ask(undefined));
  if (data) {
    profiles.delete(key);
    profiles.set(key, { at: Date.now(), data });
    if (profiles.size > PROFILE_CACHE_MAX) {
      profiles.delete(profiles.keys().next().value);
    }
  }
  return data;
}

function timestampOf(value) {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

function bioOf(text) {
  const bio = String(text ?? "").replace(CUSTOM_EMOJI, ":$1:").trim();
  return bio || null;
}

function avatarOf(user, id) {
  if (user?.displayAvatarURL) {
    return user.displayAvatarURL({ format: "png", size: 512, dynamic: false });
  }
  return `${CDN}/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`;
}

function bannerOf(id, hash) {
  return hash ? `${CDN}/banners/${id}/${hash}.png?size=1024` : null;
}

function paletteOf(profile, user) {
  const theme = (profile?.user_profile?.theme_colors ?? []).map(hexOf).filter(Boolean);
  if (theme.length >= 2) {
    return theme.slice(0, 2);
  }
  const accent = hexOf(profile?.user_profile?.accent_color ?? profile?.user?.accent_color ?? user?.accentColor ?? null);
  return accent ? [accent, accent] : null;
}

function guildIcon(guild) {
  try {
    return guild?.iconURL?.({ format: "png", size: 128, dynamic: false }) ?? null;
  } catch {
    return null;
  }
}

function mutualServers(client, target, profile) {
  const listed = profile?.mutual_guilds;
  if (Array.isArray(listed)) {
    return listed.map((entry) => ({ id: entry.id, name: client.guilds.cache.get(entry.id)?.name ?? null, nick: entry.nick ?? null, icon: guildIcon(client.guilds.cache.get(entry.id)) }));
  }
  return [...client.guilds.cache.values()]
    .filter((guild) => guild.members?.cache?.has(target))
    .map((guild) => ({ id: guild.id, name: guild.name, nick: guild.members.cache.get(target)?.nickname ?? null, icon: guildIcon(guild) }));
}

function nameStats(history) {
  const distinct = (kind) => new Set(history.filter((entry) => entry.kind === kind).map((entry) => entry.value)).size;
  const times = history.flatMap((entry) => [entry.firstSeen, entry.lastSeen]);
  return {
    usernames: distinct("username"),
    displays: distinct("display"),
    nicknames: distinct("nickname"),
    servers: new Set(history.filter((entry) => entry.kind === "nickname").map((entry) => entry.scope)).size,
    firstSeen: times.length ? Math.min(...times) : null,
    lastSeen: times.length ? Math.max(...times) : null,
  };
}

function latestName(names, userId) {
  const history = names.history(userId);
  const pick = (kind) => history.find((entry) => entry.kind === kind)?.value ?? null;
  return { display: pick("display"), username: pick("username"), lastSeen: history.reduce((latest, entry) => Math.max(latest, entry.lastSeen ?? 0), 0) || null };
}

function byRecent(left, right) {
  return (right.lastSeen ?? 0) - (left.lastSeen ?? 0);
}

function byLabel(left, right) {
  return left.label.localeCompare(right.label, "fr", { sensitivity: "base" });
}

export function relationGraph(names, target, { history = [], servers = [], friends = [], accounts = [], clan = null } = {}) {
  const nodes = [{ id: "self", kind: "self" }];
  const links = [];
  const link = (source, targetId, kind) => {
    if (source !== targetId && !links.some((entry) => entry.source === source && entry.target === targetId)) {
      links.push({ source, target: targetId, kind });
    }
  };
  const serverNodes = new Map();
  const members = servers
    .filter((server) => /^\d{15,21}$/.test(String(server.id ?? "")))
    .map((server) => ({ ...server, label: nameLabel(server.name ?? "serveur inconnu", 26) }))
    .sort(byLabel);
  for (const server of members.slice(0, MAX_SERVER_NODES)) {
    const node = { id: `server:${server.id}`, kind: "server", label: server.label, sub: server.nick ? `surnom ${nameLabel(server.nick, 20)}` : "en commun", icon: server.icon ?? null };
    serverNodes.set(String(server.id), node);
    nodes.push(node);
    link("self", node.id, "member");
  }
  const ordered = [...history].filter((entry) => cleanLabel(entry.value)).sort(byRecent);
  const nameNodes = new Map();
  for (const entry of ordered) {
    const key = foldName(entry.value) || cleanLabel(entry.value);
    const known = nameNodes.get(key);
    const node = known?.node ?? (nameNodes.size < MAX_NAME_NODES ? { id: `name:${nameNodes.size}`, kind: "name", label: nameLabel(entry.value, 22), nameKind: entry.kind, lastSeen: entry.lastSeen } : null);
    if (!node) {
      continue;
    }
    if (!known) {
      nameNodes.set(key, { node, value: entry.value });
      nodes.push(node);
      link("self", node.id, "wore");
    }
    if (entry.kind === "nickname" && /^\d{15,21}$/.test(String(entry.scope ?? ""))) {
      let server = serverNodes.get(String(entry.scope));
      if (!server && serverNodes.size < MAX_SERVER_NODES) {
        server = { id: `server:${entry.scope}`, kind: "server", label: nameLabel(entry.scopeName ?? "serveur quitté", 26), sub: "ancien surnom", icon: null, past: true };
        serverNodes.set(String(entry.scope), server);
        nodes.push(server);
      }
      if (server) {
        link(node.id, server.id, "nickname");
      }
    }
  }
  const twins = new Map();
  for (const { node, value } of nameNodes.values()) {
    if ([...foldName(value)].length < MIN_TWIN_NAME) {
      continue;
    }
    const found = names.search(value);
    const exact = (found?.people ?? [])
      .filter((person) => person.rank === 0 && person.userId !== target && /^\d{15,21}$/.test(person.userId))
      .map((person) => ({ person, now: latestName(names, person.userId) }))
      .sort((left, right) => (right.now.lastSeen ?? 0) - (left.now.lastSeen ?? 0))
      .slice(0, MAX_TWINS_PER_NAME);
    for (const { person, now } of exact) {
      if (!twins.has(person.userId)) {
        if (twins.size >= MAX_TWINS) {
          break;
        }
        const twin = { id: `user:${person.userId}`, kind: "twin", userId: person.userId, label: now.username ? `@${nameLabel(now.username, 20)}` : nameLabel(now.display, 20), lastSeen: now.lastSeen };
        twins.set(person.userId, twin);
        nodes.push(twin);
      }
      link(node.id, `user:${person.userId}`, "same-name");
    }
  }
  const friendNodes = friends
    .filter((friend) => /^\d{15,21}$/.test(String(friend.id ?? "")) && friend.id !== target)
    .map((friend) => ({ id: `friend:${friend.id}`, kind: "friend", userId: friend.id, label: nameLabel(friend.display ?? friend.username, 20), icon: friend.avatar ?? null }))
    .sort(byLabel)
    .slice(0, MAX_FRIEND_NODES);
  for (const friend of friendNodes) {
    const twin = twins.get(friend.userId);
    if (twin) {
      link("self", twin.id, "friend");
      continue;
    }
    nodes.push(friend);
    link("self", friend.id, "friend");
  }
  const accountNodes = accounts
    .filter((account) => account?.type && cleanLabel(account.name))
    .slice(0, MAX_ACCOUNT_NODES)
    .map((account, index) => ({ id: `account:${index}`, kind: "account", label: nameLabel(account.name, 20), accountType: String(account.type), verified: Boolean(account.verified) }));
  for (const account of accountNodes) {
    nodes.push(account);
    link("self", account.id, "linked");
  }
  if (clan?.tag && cleanLabel(clan.tag)) {
    const server = clan.guildId ? serverNodes.get(String(clan.guildId)) : null;
    if (server) {
      server.sub = `tag ${nameLabel(clan.tag, 8)}`;
    } else {
      const node = { id: "clan", kind: "clan", label: nameLabel(clan.tag, 8), sub: "tag de serveur", icon: clan.badge ?? null };
      nodes.push(node);
      link("self", node.id, "tag");
    }
  }
  return {
    nodes,
    links,
    counts: { names: nameNodes.size, servers: serverNodes.size, twins: twins.size, friends: friendNodes.length, accounts: accountNodes.length },
  };
}

export async function gatherPerson({ client, names, access, usage }, target, guild = null) {
  const user = (await within(client.users.fetch(target, { force: true }).catch(() => null), PROFILE_TIMEOUT_MS)) ?? client.users.cache.get(target) ?? null;
  const [profile, member] = await Promise.all([
    user && !user.bot ? profileOf(user, guild?.id) : null,
    guild?.members?.cache?.get(target) ?? null,
  ]);
  if (user) {
    names.record(user, member ?? null, "lookup");
  }
  const history = names.history(target);
  if (!user && history.length === 0) {
    return null;
  }
  const latest = (kind) => history.find((entry) => entry.kind === kind)?.value ?? null;
  const info = profile?.user ?? {};
  const role = access.role(target);
  const ban = role === "banned" ? access.ban(target) : null;
  const joinedAt = timestampOf(profile?.guild_member?.joined_at) ?? member?.joinedTimestamp ?? null;
  const person = {
    id: target,
    username: user?.username ?? info.username ?? latest("username") ?? null,
    display: user?.globalName ?? info.global_name ?? latest("display") ?? null,
    nickname: member?.nickname ?? profile?.guild_member?.nick ?? null,
    bot: Boolean(user?.bot),
    avatar: avatarOf(user, target),
    banner: bannerOf(target, profile?.user_profile?.banner ?? info.banner ?? user?.banner ?? null),
    palette: paletteOf(profile, user),
    pronouns: String(profile?.user_profile?.pronouns ?? "").trim() || null,
    bio: bioOf(profile?.user_profile?.bio ?? info.bio),
    tag: user?.primaryGuild?.identityEnabled !== false ? user?.primaryGuild?.tag ?? null : null,
    tagBadge: user?.primaryGuild?.tag && typeof user.clanBadgeURL === "function" ? user.clanBadgeURL() : null,
    legacy: profile?.legacy_username ?? null,
    badges: (profile?.badges ?? []).filter((badge) => badge?.icon).map((badge) => ({ label: String(badge.description ?? badge.id ?? ""), icon: `${CDN}/badge-icons/${badge.icon}.png` })),
    nitroSince: timestampOf(profile?.premium_since),
    boostSince: timestampOf(profile?.premium_guild_since),
    createdAt: createdAt(target),
    joinedAt,
    guildName: guild?.name ?? null,
    servers: user ? mutualServers(client, target, profile) : [],
    friends: Number.isInteger(profile?.mutual_friends_count) ? profile.mutual_friends_count : null,
    accounts: (profile?.connected_accounts ?? []).filter((account) => account?.type && account?.name).map((account) => ({ type: String(account.type), name: String(account.name), verified: Boolean(account.verified) })),
    role,
    ban: ban ? { until: ban.until ?? null, reason: ban.reason ?? null } : null,
    usage: usage?.of(target) ?? null,
    history,
    stats: nameStats(history),
  };
  const friends = (Array.isArray(profile?.mutual_friends) ? profile.mutual_friends : []).map((friend) => ({ id: String(friend?.id ?? ""), username: friend?.username ?? null, display: friend?.global_name ?? null, avatar: friend?.id && friend?.avatar ? `${CDN}/avatars/${friend.id}/${friend.avatar}.png?size=128` : null }));
  const clan = user?.primaryGuild?.tag && user.primaryGuild.identityEnabled !== false ? { tag: user.primaryGuild.tag, guildId: user.primaryGuild.identityGuildId ?? null, badge: person.tagBadge } : null;
  person.graph = relationGraph(names, target, { history, servers: person.servers, friends, accounts: person.accounts, clan });
  return person;
}
