import { callUsers, isJoinable, isPrivateCall } from "../calls.js";
import { tiktokLiveTarget } from "../media/tiktok.js";
import { PASSAGES, QURAN, RECITERS, SURAHS, createQuranSession, parseFocus, subjectKey, subjectTitle } from "../media/quran.js";
import { prepareQuranScene } from "../media/quran-scene.js";
import { probeRemote } from "../media/resolver.js";
import { prepareTikTokScene } from "../media/tiktok-scene.js";
import { privateTargetError, sanitizeQuery } from "../security/sanitize.js";
import { ICON, clean, code } from "../ui/theme.js";
import { view } from "../ui/views.js";

const NO_GUILD_VOICE = "Rejoins un salon vocal d'abord.";
const NO_CALL = "Lance ou rejoins l'appel d'abord : je ne démarre jamais d'appel moi-même.";
const PRIVATE_DISABLED = "Les appels de groupe et en MP sont désactivés.";

function isSilenced(app, userId) {
  return Boolean(app.guard?.isMuted?.(userId)) || app.access?.role?.(userId) === "banned";
}

function busyText(ctx) {
  return (ctx.app.fleet?.size ?? 1) > 1 ? "Tous les comptes Yabujin sont déjà pris dans d'autres vocaux." : "Déjà actif dans un autre salon vocal.";
}

async function voiceTarget(ctx) {
  const { message, app } = ctx;
  const { player, client, config } = app;
  if (message.guild) {
    const own = message.member?.voice?.channel ?? message.guild.voiceStates?.cache.get(ctx.user.id)?.channel;
    if (own) {
      return { channel: own };
    }
    if (player.channelId && player.guildId === message.guildId) {
      const current = client.channels.cache.get(player.channelId);
      if (current) {
        return { channel: current };
      }
    }
    return { error: NO_GUILD_VOICE };
  }
  const channel = message.channel;
  if (!isPrivateCall(channel)) {
    return { error: NO_CALL };
  }
  if (!config.allowPrivateCalls) {
    return { error: PRIVATE_DISABLED };
  }
  if (player.channelId === channel.id) {
    return { channel };
  }
  const users = await callUsers(client, channel);
  return users.has(ctx.user.id) ? { channel } : { error: NO_CALL };
}

function allowanceFor(player, config, ctx) {
  return ctx.isOwner ? player.room : Math.min(player.room, config.limits.maxQueuePerUser - player.countFor(ctx.user.id));
}

function fullQueue(ctx, config) {
  return ctx.fail(ctx.isOwner ? `File pleine (${config.limits.maxQueue} max).` : `Limite atteinte : ${config.limits.maxQueuePerUser} médias par personne.`);
}

function tiktokItem(prepared, ctx) {
  const { clip, topic, file, scene, dispose, playSeconds } = prepared;
  return {
    mode: "tiktok",
    command: "tiktok",
    topic: topic.label,
    request: { kind: "file", value: file, trusted: true },
    track: {
      title: clip.title || `Vidéo de @${clip.handle}`,
      artist: `@${clip.handle}`,
      url: clip.url,
      thumbnail: clip.cover,
      durationSeconds: clip.duration,
      isLive: false,
      inputs: [{ url: file, headers: {}, local: true }],
      resolvedAt: Date.now(),
    },
    scene,
    dispose,
    maxSeconds: playSeconds ?? ctx.app.tiktok.maxSeconds,
    retried: true,
    requester: ctx.user,
    channel: ctx.message.channel,
  };
}

async function tiktokMode(ctx) {
  const { app, user } = ctx;
  const { player, config } = app;
  if (ctx.args) {
    return ctx.fail(`Utilise ${config.commandPrefix}tiktok sans argument : la même commande lance et arrête le mode TikTok.`);
  }
  const active = player.feedRequester;
  if (active) {
    if (active.id !== user.id && !ctx.isOwner) {
      return ctx.fail("Le mode TikTok tourne déjà dans ce vocal.");
    }
    player.stopFeed();
    player.idleSoon();
    return ctx.reply(view.toast(ICON.stop, "Mode TikTok arrêté.", "tiktok"));
  }
  const revision = player.revision;
  const target = await voiceTarget(ctx);
  if (target.error) return ctx.fail(target.error);
  if (player.revision !== revision) return;
  if (player.isBusy && player.channelId !== target.channel.id) return ctx.fail(busyText(ctx));
  await player.connect(target.channel);
  if (player.revision !== revision || isSilenced(app, user.id)) {
    player.idleSoon();
    return;
  }
  const session = app.tiktok.session({
    prepareScene: prepareTikTokScene,
    fallbackDownload: (clip, file, signal) => app.resolver.downloadClip(clip.url, file, signal),
  });
  const started = player.startFeed({
    requester: user,
    async next(signal) {
      if (isSilenced(app, user.id)) return null;
      const prepared = await session.next(signal);
      if (signal.aborted || isSilenced(app, user.id)) {
        await prepared.dispose();
        return null;
      }
      return tiktokItem(prepared, ctx);
    },
    onError: (error) => ctx.fail(error.message),
    onStop: () => session.close(),
  });
  if (!started) {
    await session.close();
    return ctx.fail("Le mode TikTok tourne déjà.");
  }
  return ctx.reply(view.toast(ICON.video, `Mode TikTok en caméra : humour, snaps Spotlight, underground et actu, en continu. ${config.commandPrefix}skip passe la vidéo, retape ${config.commandPrefix}tiktok pour arrêter.`, "tiktok"));
}

function quranItem(prepared, ctx, maxSeconds) {
  const { pick, track, scene, dispose } = prepared;
  const live = Boolean(pick.live);
  return {
    mode: "quran",
    command: "quran",
    topic: live ? "direct de La Mecque" : pick.reciter.name,
    request: { kind: "url", value: track.url ?? prepared.entry.url, trusted: false },
    track: {
      ...track,
      title: live ? "En direct de La Mecque" : subjectTitle(pick.subject),
      artist: live ? "Masjid al-Haram" : pick.reciter.name,
    },
    scene,
    dispose,
    maxSeconds,
    requester: ctx.user,
    channel: ctx.message.channel,
  };
}

function quranHelp(prefix) {
  return `Utilise ${prefix}quran (sourates au hasard), ${prefix}quran <sourate> (mulk, yasin, rahman, kahf, 67, kursi…), ${prefix}quran <récitateur> (sudais, maher, alafasy, husary, minshawi…), ou ${prefix}quran live.`;
}

async function quranMode(ctx) {
  const { app, user } = ctx;
  const { player, config } = app;
  const prefix = config.commandPrefix;
  const parsed = parseFocus(ctx.args);
  if (parsed.error) return ctx.fail(`Je ne connais pas « ${clean(ctx.args, 40)} ». ${quranHelp(prefix)}`);
  if (parsed.refused) return ctx.fail(`${parsed.refused} ${quranHelp(prefix)}`);
  const active = player.feedRequester;
  if (active && !ctx.args && player.feedKind === "quran") {
    if (active.id !== user.id && !ctx.isOwner) return ctx.fail("Le mode Coran tourne déjà dans ce vocal.");
    player.stopFeed();
    player.idleSoon();
    return ctx.reply(view.toast(ICON.stop, "Mode Coran arrêté.", "quran"));
  }
  if (active && active.id !== user.id && !ctx.isOwner) {
    return ctx.fail(player.feedKind === "quran" ? "Le mode Coran tourne déjà dans ce vocal." : "Un défilé TikTok tourne déjà dans ce vocal.");
  }
  const revision = player.revision;
  const target = await voiceTarget(ctx);
  if (target.error) return ctx.fail(target.error);
  if (player.revision !== revision) return;
  if (player.isBusy && player.channelId !== target.channel.id) return ctx.fail(busyText(ctx));
  await player.connect(target.channel);
  if (player.revision !== revision || isSilenced(app, user.id)) {
    player.idleSoon();
    return;
  }
  const maxSeconds = Math.min(QURAN.maxSeconds, config.limits.maxTrackMinutes * 60);
  const session = createQuranSession({
    probe: (url) => probeRemote(config.media.ffmpegPath, url),
    resolver: app.resolver,
    prepareScene: prepareQuranScene,
    focus: parsed.focus ?? {},
    maxSeconds,
  });
  if (parsed.live) {
    if (player.room <= 0) return fullQueue(ctx, config);
    let prepared;
    try {
      prepared = await session.live();
    } catch (error) {
      player.idleSoon();
      return ctx.fail(error.message);
    }
    if (player.revision !== revision) {
      await prepared.dispose();
      return;
    }
    if (player.feedKind === "quran") player.stopFeed();
    const { position } = player.enqueue([quranItem(prepared, ctx, config.limits.maxTrackMinutes * 60)]);
    return ctx.reply(view.toast(ICON.video, position > 0 ? `Direct de La Mecque ajouté en position ${position}.` : "Direct de La Mecque en caméra.", "quran"));
  }
  if (active) player.stopFeed();
  const started = player.startFeed({
    kind: "quran",
    requester: user,
    async next(signal) {
      if (isSilenced(app, user.id)) return null;
      const prepared = await session.next(signal);
      if (signal.aborted || isSilenced(app, user.id)) {
        await prepared.dispose();
        return null;
      }
      return quranItem(prepared, ctx, maxSeconds);
    },
    onError: (error) => ctx.fail(error.message),
    onStop: () => session.close(),
  });
  if (!started) {
    await session.close();
    return ctx.fail("Un défilé tourne déjà.");
  }
  const focus = parsed.focus ?? {};
  const what = focus.reciter ? `récitations de ${RECITERS.find((entry) => entry.id === focus.reciter).name}`
    : focus.subject ? `${subjectTitle([...SURAHS, ...PASSAGES].find((entry) => subjectKey(entry) === focus.subject))} par différents récitateurs`
      : "sourates et passages au hasard, des plus belles voix";
  return ctx.reply(view.toast(ICON.video, `Mode Coran en caméra : ${what}, en continu. Son tiré de la base coranique mp3quran. ${prefix}skip passe à la suivante, retape ${prefix}quran pour arrêter.`, "quran"));
}

function tiktokLive(ctx) {
  const url = tiktokLiveTarget(ctx.args);
  if (!url) return ctx.fail(`Utilise ${ctx.app.config.commandPrefix}tiktoklive <pseudo ou lien live>.`);
  return enqueue(ctx, "video", url);
}

async function enqueue(ctx, mode, liveUrl = null) {
  const { app, isOwner } = ctx;
  const { player, config } = app;
  const message = ctx.message;
  const revision = player.revision;
  const request = liveUrl ? { kind: "url", value: liveUrl, trusted: isOwner } : sanitizeQuery(ctx.args, { isOwner, maxLength: config.limits.maxQueryLength });
  if (request.error) {
    return ctx.fail(request.error);
  }
  const refused = await privateTargetError(request, { isOwner });
  if (refused) {
    return ctx.fail(refused);
  }
  const target = await voiceTarget(ctx);
  if (target.error) {
    return ctx.fail(target.error);
  }
  const { channel } = target;
  if (player.isBusy && player.channelId !== channel.id) {
    return ctx.fail(busyText(ctx));
  }
  const already = player.positionOf(ctx.user.id, mode, request);
  if (already >= 0) {
    return ctx.reply(view.alreadyQueued(already));
  }
  const allowance = allowanceFor(player, config, ctx);
  if (allowance <= 0) {
    return fullQueue(ctx, config);
  }

  let expanded;
  try {
    const take = liveUrl ? 1 : Math.min(config.limits.maxPlaylistItems, allowance);
    expanded = await app.resolver.expand(request, mode, take);
  } catch (error) {
    player.idleSoon();
    throw error;
  }

  if (player.revision !== revision || isSilenced(app, ctx.user.id)) {
    player.idleSoon();
    return;
  }
  const late = player.positionOf(ctx.user.id, mode, request);
  if (late >= 0) {
    return ctx.reply(view.alreadyQueued(late));
  }

  if (liveUrl && (expanded.items.length !== 1 || !expanded.items[0].track.isLive)) {
    player.idleSoon();
    return ctx.fail("Ce lien TikTok ne renvoie pas de live en cours.");
  }
  const maxSeconds = config.limits.maxTrackMinutes * 60;
  const fitting = isOwner ? expanded.items : expanded.items.filter(({ track }) => !(track.durationSeconds > maxSeconds));
  if (fitting.length === 0) {
    player.idleSoon();
    return ctx.fail(`Trop long : ${config.limits.maxTrackMinutes} min max.`);
  }

  await player.connect(channel);
  if (player.revision !== revision || isSilenced(app, ctx.user.id)) {
    player.idleSoon();
    return;
  }
  const positionNow = player.positionOf(ctx.user.id, mode, request);
  if (positionNow >= 0) {
    return ctx.reply(view.alreadyQueued(positionNow));
  }
  const remaining = allowanceFor(player, config, ctx);
  if (remaining <= 0) {
    player.idleSoon();
    return fullQueue(ctx, config);
  }
  const items = fitting.slice(0, Math.min(allowance, remaining)).map(({ request: itemRequest, track }) => ({
    mode,
    command: liveUrl ? "tiktoklive" : undefined,
    origin: request,
    request: itemRequest,
    track,
    requester: ctx.user,
    channel: message.channel,
  }));
  const { added, position } = player.enqueue(items);
  const skipped = expanded.items.length - added;

  if (items.length > 1 || expanded.title) {
    return ctx.reply(view.batch(expanded.title, added, skipped, mode));
  } else if (position > 0) {
    return ctx.reply(view.queued(items[0], position));
  }
}

export const playbackCommands = [
  {
    names: ["play", "p"],
    run: (ctx) => enqueue(ctx, "music"),
  },
  {
    names: ["video", "v", "stream"],
    run: (ctx) => enqueue(ctx, "video"),
  },
  {
    names: ["tiktok"],
    run: tiktokMode,
  },
  {
    names: ["tiktoklive"],
    run: tiktokLive,
  },
  {
    names: ["quran", "coran"],
    run: quranMode,
  },
  {
    names: ["skip", "s"],
    run(ctx) {
      const { player } = ctx.app;
      const current = player.current;
      if (!current) {
        return ctx.reply(view.toast(ICON.skip, "Rien en lecture."));
      }
      if (!ctx.isOwner && current.requester.id !== ctx.user.id && current.mode !== "tiktok" && current.mode !== "quran") {
        return ctx.fail("Tu ne peux passer que tes propres médias.");
      }
      player.skip();
      return ctx.reply(view.toast(ICON.skip, `Passé : **${clean(current.track.title, 50)}**`));
    },
  },
  {
    names: ["queue", "q"],
    run(ctx) {
      const { player } = ctx.app;
      return ctx.reply(view.queue(player.current, player.queue, player.elapsedSeconds, player.volumePercent, Boolean(player.feedRequester)), 20);
    },
  },
  {
    names: ["vol"],
    async run(ctx) {
      const { player, config } = ctx.app;
      if (!ctx.args) {
        return ctx.reply(view.toast(ICON.volume, `Volume ${code(`${player.volumePercent}%`)}`));
      }
      const { safeVolume, maxVolume } = config.limits;
      const percent = Number(ctx.args.replace("%", ""));
      if (!Number.isInteger(percent) || percent < 0 || percent > maxVolume) {
        return ctx.fail(`Volume entre 0 et ${ctx.isOwner ? maxVolume : safeVolume}.`);
      }
      if (!ctx.isOwner && percent > safeVolume) {
        return ctx.fail(`${safeVolume} % maximum.`);
      }
      const applied = await player.setVolumePercent(percent);
      return ctx.reply(view.toast(ICON.volume, applied ? `Volume ${code(`${percent}%`)}` : `Volume ${code(`${percent}%`)} au prochain média`));
    },
  },
  {
    names: ["join"],
    async run(ctx) {
      const { player, client, config } = ctx.app;
      let target;
      if (ctx.isOwner && ctx.argv[0]) {
        target = client.channels.cache.get(ctx.argv[0]) ?? (await client.channels.fetch(ctx.argv[0]).catch(() => null));
        if (!isJoinable(target)) {
          return ctx.fail("Salon vocal introuvable.");
        }
        if (isPrivateCall(target)) {
          if (!config.allowPrivateCalls) {
            return ctx.fail(PRIVATE_DISABLED);
          }
          if ((await callUsers(client, target)).size === 0) {
            return ctx.fail("Aucun appel en cours ici : je ne démarre jamais d'appel moi-même.");
          }
        }
      } else {
        const found = await voiceTarget(ctx);
        if (found.error) {
          return ctx.fail(found.error);
        }
        target = found.channel;
      }
      if (player.isBusy && player.channelId !== target.id) {
        return ctx.fail(busyText(ctx));
      }
      await player.connect(target);
      player.idleSoon();
      const name = target.name ?? (isPrivateCall(target) ? "l'appel" : "le salon");
      return ctx.reply(view.toast(ICON.join, `Connecté à **${clean(name, 40)}**`));
    },
  },
  {
    names: ["help", "aide"],
    run(ctx) {
      return ctx.reply(view.help(ctx.app.config.commandPrefix, ctx.isOwner, ctx.app.config.limits.safeVolume), 30);
    },
  },
];
