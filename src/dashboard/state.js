import { statSync } from "node:fs";
import { availableParallelism, freemem, release, totalmem, type, version } from "node:os";

const PEOPLE_TTL_MS = 60_000;
const SLOW_TTL_MS = 30_000;
const QUEUE_PREVIEW = 50;
const LAG_PROBE_MS = 500;
const SNOWFLAKE = /^\d{15,21}$/;

function webUrl(value) {
  return typeof value === "string" && /^https?:\/\/[^\s]+$/i.test(value) && value.length <= 2_000 ? value : null;
}

function count(cache, predicate) {
  let total = 0;
  for (const value of cache?.values?.() ?? []) {
    if (predicate(value)) total += 1;
  }
  return total;
}

function placeOf(channel) {
  if (!channel) return "vocal";
  if (channel.guild) return `${channel.guild.name} · ${channel.name}`;
  return channel.type === "GROUP_DM" ? `groupe ${channel.name ?? ""}`.trim() : "appel MP";
}

function othersIn(channel, selfId) {
  const members = channel?.members;
  if (!members?.values) return null;
  return count(members, (member) => member?.id !== selfId && !member?.user?.bot);
}

function ownVoiceChannelId(client) {
  const id = client.user?.id;
  if (!id) return null;
  try {
    const call = client.voiceStates?.cache?.get?.(id)?.channelId;
    if (call) return call;
    for (const guild of client.guilds?.cache?.values?.() ?? []) {
      const channelId = guild.voiceStates?.cache?.get?.(id)?.channelId;
      if (channelId) return channelId;
    }
  } catch {}
  return null;
}

function avatarOf(user) {
  try {
    return webUrl(user?.displayAvatarURL?.({ format: "png", size: 64, dynamic: false }));
  } catch {
    return null;
  }
}

function trackOf(item, elapsed = null) {
  const track = item?.track ?? {};
  return {
    title: String(track.title ?? "Sans titre").slice(0, 200),
    artist: track.artist ? String(track.artist).slice(0, 120) : null,
    url: webUrl(track.url),
    thumbnail: webUrl(track.thumbnail),
    duration: Number.isFinite(track.durationSeconds) ? track.durationSeconds : null,
    live: Boolean(track.isLive),
    mode: item?.mode === "tiktok" || item?.mode === "quran" ? "camera" : item?.mode === "video" ? "video" : "music",
    requester: String(item?.requester?.name ?? "?").slice(0, 60),
    elapsed,
  };
}

function cached(ttl, read) {
  let value;
  let expires = 0;
  return () => {
    const now = Date.now();
    if (now >= expires) {
      try {
        value = read();
      } catch {
        value ??= null;
      }
      expires = now + ttl;
    }
    return value;
  };
}

export function createStateReader({ config, fleet, access, guard, names, backups = null, collection = null, versions, started, databaseFile }) {
  const people = new Map();
  let lagPeak = 0;
  let lagExpected = Date.now() + LAG_PROBE_MS;
  const lagProbe = setInterval(() => {
    const now = Date.now();
    lagPeak = Math.max(lagPeak, now - lagExpected);
    lagExpected = now + LAG_PROBE_MS;
  }, LAG_PROBE_MS);
  lagProbe.unref();
  let cpuMark = { usage: process.cpuUsage(), at: process.hrtime.bigint() };
  const cores = availableParallelism();

  const databaseSize = cached(SLOW_TTL_MS, () => [databaseFile, `${databaseFile}-wal`]
    .reduce((total, file) => {
      try {
        return total + statSync(file).size;
      } catch {
        return total;
      }
    }, 0));
  const totals = cached(SLOW_TTL_MS, () => ({ people: names.peopleCount }));

  function person(id) {
    for (const worker of fleet.workers) {
      const user = worker.client?.user?.id === id ? worker.client.user : worker.client?.users?.cache?.get(id);
      if (user) {
        return { id, name: user.globalName ?? user.username ?? null, handle: user.username ?? null, avatar: avatarOf(user) };
      }
    }
    const known = people.get(id);
    if (known && known.expires > Date.now()) return known.value;
    let value = { id, name: null, handle: null, avatar: null };
    try {
      const history = names.history(id);
      const display = history.find((entry) => entry.kind === "display")?.value;
      const username = history.find((entry) => entry.kind === "username")?.value;
      value = { id, name: display ?? username ?? null, handle: username ?? null, avatar: null };
    } catch {}
    people.set(id, { value, expires: Date.now() + PEOPLE_TTL_MS });
    if (people.size > 500) people.delete(people.keys().next().value);
    return value;
  }

  function nameOf(id) {
    if (!id || !SNOWFLAKE.test(id)) return null;
    const known = person(id);
    return known.name ?? known.handle ?? null;
  }

  function cpuPercent() {
    const usage = process.cpuUsage();
    const at = process.hrtime.bigint();
    const spent = usage.user - cpuMark.usage.user + usage.system - cpuMark.usage.system;
    const elapsed = Number(at - cpuMark.at) / 1_000;
    cpuMark = { usage, at };
    return elapsed > 0 ? Math.min(100, Math.max(0, (spent / elapsed / cores) * 100)) : 0;
  }

  function lagMs() {
    const peak = Math.max(0, lagPeak, Date.now() - lagExpected);
    lagPeak = 0;
    return peak;
  }

  function account(worker) {
    const { client, player } = worker;
    const user = client.user;
    const voiceId = player.channelId ?? ownVoiceChannelId(client);
    const channel = voiceId ? client.channels?.cache?.get(voiceId) : null;
    const current = player.current;
    const queue = player.queue;
    return {
      index: worker.index,
      label: worker.label,
      id: user?.id ?? null,
      name: user?.globalName ?? user?.username ?? worker.label,
      handle: user?.username ?? null,
      avatar: avatarOf(user),
      online: Boolean(client.isReady?.()),
      ping: Number.isFinite(client.ws?.ping) && client.ws.ping >= 0 ? Math.round(client.ws.ping) : null,
      guilds: client.guilds?.cache?.size ?? 0,
      groups: count(client.channels?.cache, (entry) => entry?.type === "GROUP_DM"),
      voice: voiceId ? { place: placeOf(channel), others: othersIn(channel, user?.id), linked: Boolean(player.channelId) } : null,
      player: {
        volume: player.volumePercent,
        feed: player.feedRequester?.name ?? null,
        feedKind: player.feedKind ?? null,
        current: current ? trackOf(current, Math.round(player.elapsedSeconds * 10) / 10) : null,
        paused: Boolean(player.paused),
        seekable: Boolean(player.seekable),
        queue: queue.slice(0, QUEUE_PREVIEW).map((item) => trackOf(item)),
        queueLength: queue.length,
      },
    };
  }

  function accessState() {
    return {
      owners: config.ownerIds.length,
      whitelist: access.whitelistEntries().map((entry) => ({ ...person(entry.id), by: entry.by, byName: nameOf(entry.by), at: entry.at })),
      blacklist: access.blacklistEntries().map((entry) => ({ ...person(entry.id), by: entry.by, byName: nameOf(entry.by), reason: entry.reason, until: entry.until, at: entry.at })),
      muted: guard.mutedEntries().map((entry) => ({ ...person(entry.id), until: entry.until })),
    };
  }

  function settingsSummary() {
    return [
      ["Préfixe", config.commandPrefix.trim()],
      ["Réponses", `${config.replyStyle} · thème ${config.replyTheme} · animation ${config.replyAnimation}`],
      ["Musique", config.media.musicDisplay === "camera" ? "caméra" : "go live"],
      ["Encodeur voulu", config.media.videoEncoder],
      ["Volume par défaut", `${config.limits.defaultVolume} %`],
      ["File", `${config.limits.maxQueue} titres · ${config.limits.maxQueuePerUser} par membre`],
      ["Départ auto", `${config.limits.idleLeaveSeconds} s inactif · ${config.limits.aloneLeaveSeconds} s seul`],
      ["Présence", config.presence.enabled ? config.presence.status : "coupée"],
      ["Appels privés", config.allowPrivateCalls ? "autorisés" : "refusés"],
      ["Serveurs autorisés", config.allowedGuildIds.length ? String(config.allowedGuildIds.length) : "tous"],
      ["Commandes effacées", config.discretion.deleteCommands ? "oui" : "non"],
    ];
  }

  function collectState() {
    try {
      return { ...names.health(), backup: backups?.status?.() ?? null, ...(collection?.status?.() ?? { accounts: [], coverage: null }) };
    } catch {
      return null;
    }
  }

  return {
    snapshot() {
      const memory = process.memoryUsage();
      return {
        now: Date.now(),
        startedAt: started,
        accounts: fleet.workers.map(account),
        access: accessState(),
        totals: totals(),
        collect: collectState(),
        system: {
          node: process.version,
          platform: version() || `${type()} ${release()}`,
          pid: process.pid,
          ffmpeg: versions.ffmpeg,
          extractor: versions.extractor,
          encoder: versions.encoder,
          hardware: versions.hardware,
          memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal, total: totalmem(), free: freemem() },
          cpu: Math.round(cpuPercent() * 10) / 10,
          lag: Math.round(lagMs() * 10) / 10,
          database: databaseSize(),
          settings: settingsSummary(),
        },
      };
    },
    stop() {
      clearInterval(lagProbe);
    },
  };
}
