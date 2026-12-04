const PROFILE_TTL_MS = 10 * 60_000;
const PROFILE_TIMEOUT_MS = 4_000;
const PROFILE_CACHE_MAX = 200;
const CDN = "https://cdn.discordapp.com";
const DISCORD_EPOCH = 1_420_070_400_000n;
const HEX = /^#[0-9a-f]{6}$/i;
const CUSTOM_EMOJI = /<a?:(\w{1,32}):\d{15,21}>/g;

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

function lastNoteOf(list) {
  const note = list.filter((entry) => entry.text).at(-1);
  return note ? { text: note.text, at: note.at, author: note.authorName ?? null } : null;
}

export async function gatherPerson({ client, names, notes, access, usage }, target, guild = null) {
  const user = (await within(client.users.fetch(target, { force: true }).catch(() => null), PROFILE_TIMEOUT_MS)) ?? client.users.cache.get(target) ?? null;
  const [profile, member] = await Promise.all([
    user && !user.bot ? profileOf(user, guild?.id) : null,
    guild?.members?.cache?.get(target) ?? null,
  ]);
  if (user) {
    names.record(user, member ?? null);
  }
  const history = names.history(target);
  if (!user && history.length === 0) {
    return null;
  }
  const latest = (kind) => history.find((entry) => entry.kind === kind)?.value ?? null;
  const info = profile?.user ?? {};
  const role = access.role(target);
  const noteList = notes.list(target);
  const ban = role === "banned" ? access.ban(target) : null;
  const joinedAt = timestampOf(profile?.guild_member?.joined_at) ?? member?.joinedTimestamp ?? null;
  return {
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
    notes: noteList.length,
    lastNote: lastNoteOf(noteList),
    usage: usage?.of(target) ?? null,
    history,
    stats: nameStats(history),
  };
}
