import { Streamer } from "@dank074/discord-video-stream";
import { Client, Constants, Options } from "@lng2004/discord.js-selfbot-v13";
import { othersInVoice } from "./calls.js";
import { Player } from "./player.js";
import { Presence } from "./presence.js";
import { animateCard } from "./ui/animate.js";
import { STILL_THEMES, renderCard } from "./ui/cards.js";
import { Messenger } from "./ui/messenger.js";
import { renderNfo } from "./ui/nfo.js";
import { pageReady, renderPageCard } from "./ui/page-card.js";
import { view } from "./ui/views.js";

const RELATIONS = new Map([
  [Constants.RelationshipTypes.FRIEND, "friend"],
  [Constants.RelationshipTypes.BLOCKED, "blocked"],
  [Constants.RelationshipTypes.PENDING_INCOMING, "pending"],
  [Constants.RelationshipTypes.PENDING_OUTGOING, "outgoing"],
]);
const ROUTE_LABEL = {
  mp: "images bloquées, carte envoyée en MP",
  avertissement: "images bloquées, demande d'ami envoyée",
  texte: "images bloquées, réponse en texte",
};
const ALONE_CHECK_MS = 10_000;
const DAY_MS = 86_400_000;

export function placeOf(channel) {
  if (!channel) {
    return "vocal";
  }
  if (channel.guild) {
    return `${channel.guild.name} · ${channel.name}`;
  }
  return channel.type === "GROUP_DM" ? `groupe ${channel.name ?? ""}`.trim() : "appel MP";
}

export function createWorker({ index, token, shared, encoder, profile, rescue }) {
  const { config, resolver, screen } = shared;
  const client = new Client({
    makeCache: Options.cacheWithLimits({
      ...Options.defaultMakeCacheSettings,
      PresenceManager: 0,
      ReactionManager: 0,
      MessageManager: 50,
    }),
  });
  const streamer = new Streamer(client);
  const worker = { index, client, streamer, label: `compte ${index + 1}` };
  const tag = (text) => (shared.fleet.size > 1 ? `${text} · ${worker.label}` : text);
  const played = { day: Math.floor(Date.now() / DAY_MS), count: 0 };
  const since = Date.now();

  const cardContext = {
    theme: config.replyTheme,
    animate: config.replyAnimation !== "off",
    onRenderError(error) {
      rescue("cartes laque", error);
    },
    prefix: config.commandPrefix,
    profile: () => profile.current,
    nameOf(id) {
      const user = client.users.cache.get(id) ?? shared.fleet.primary?.client.users.cache.get(id);
      return user?.globalName ?? user?.username ?? `utilisateur ${String(id).slice(-4)}`;
    },
    avatarOf(id) {
      const user = client.users.cache.get(id) ?? shared.fleet.primary?.client.users.cache.get(id);
      return user?.displayAvatarURL({ format: "png", size: 256, dynamic: false }) ?? null;
    },
  };

  function permissionsIn(channel) {
    return channel?.guild && client.user ? channel.permissionsFor?.(client.user) ?? null : null;
  }

  function canSpeak(channel) {
    const permissions = permissionsIn(channel);
    if (!permissions) {
      return true;
    }
    return permissions.has("VIEW_CHANNEL") && permissions.has(channel.isThread?.() ? "SEND_MESSAGES_IN_THREADS" : "SEND_MESSAGES");
  }

  const messenger = new Messenger({
    perFiveSeconds: config.discretion.outgoingPerFiveSeconds,
    style: config.replyStyle,
    async render(card) {
      if (STILL_THEMES.has(config.replyTheme) || card.kind === "person") {
        return renderCard(card, cardContext);
      }
      if (config.replyAnimation === "readme" && pageReady()) {
        try {
          return await renderPageCard(card, cardContext);
        } catch (error) {
          rescue("page", error);
        }
      }
      const still = await renderCard(card, cardContext);
      if (config.replyAnimation === "off") {
        return still;
      }
      try {
        return await animateCard(still, card, config.replyTheme);
      } catch (error) {
        rescue("animation", error);
        return still;
      }
    },
    textRender: (card) => renderNfo(card, cardContext),
    direct: {
      canSpeak,
      canAttach(channel) {
        const permissions = permissionsIn(channel);
        return !permissions || (canSpeak(channel) && permissions.has("ATTACH_FILES"));
      },
      relationOf: (id) => RELATIONS.get(client.relationships?.cache?.get(id)) ?? "none",
      selfId: () => client.user?.id ?? null,
      async openDm(id) {
        const user = client.users.cache.get(id) ?? (await client.users.fetch(id));
        return user.bot ? null : user.createDM();
      },
    },
    notices: {
      friend: (id, relation) => view.friendNeeded(id, relation),
      closed: (id) => view.dmClosed(id),
      sent: () => view.sentInDm(),
    },
    onRoute(kind, id) {
      screen.event(kind === "mp" ? "ok" : "warn", "envoi", tag(ROUTE_LABEL[kind] ?? kind), cardContext.nameOf(id), kind === "mp" ? undefined : "warn");
    },
    onError(error) {
      const captcha = /captcha/i.test(`${error?.message} ${error?.code} ${JSON.stringify(error?.captcha ?? "")}`);
      const detail = captcha ? "Discord demande un captcha pour ce message" : `${error?.code ? `${error.code} · ` : ""}${error?.message ?? error}`;
      screen.event("error", "envoi", tag("réponse non envoyée"), detail, "error");
    },
  });

  const presence = new Presence({
    client,
    appId: config.presence.appId,
    status: config.presence.status,
    emoji: config.presence.emoji,
    prefix: config.commandPrefix,
    onError(error) {
      screen.event("error", "présence", tag("présence refusée"), String(error?.message ?? error).slice(0, 160), "error");
    },
    onNotice(text) {
      screen.event("warn", "présence", tag("avertissement"), String(text).slice(0, 160), "warn");
    },
    stats() {
      const today = Math.floor(Date.now() / DAY_MS);
      if (today !== played.day) {
        played.day = today;
        played.count = 0;
      }
      return {
        guilds: client.guilds.cache.size,
        groups: client.channels.cache.filter((channel) => channel.type === "GROUP_DM").size,
        played: played.count,
        since,
      };
    },
  });

  const player = new Player({
    streamer,
    resolver,
    media: config.media,
    limits: config.limits,
    encoder,
    hooks: {
      onStart(item) {
        played.count += 1;
        const action = item.mode === "tiktok" ? `TikTok · ${item.topic}` : item.mode === "quran" ? `Coran · ${item.topic}` : item.mode === "video" ? "prépare le Go Live" : "lecture";
        screen.event(item.mode === "music" ? "music" : "video", item.requester.name, tag(action), item.track.title, "gold");
        if (config.presence.enabled) {
          void presence.playing(item);
        }
        if (item.mode === "tiktok" || item.mode === "quran" || !item.channel) {
          return null;
        }
        const seconds = Math.min(config.discretion.nowPlayingSeconds, item.track.durationSeconds ?? config.discretion.nowPlayingSeconds);
        return messenger.send(item.channel, view.nowPlaying(item, { volume: player.volumePercent, pending: player.queue.length }), Math.max(5, seconds), false, item.requester.id);
      },
      onStream(item, { visual, afterMs }) {
        const kind = item.mode === "tiktok" || item.mode === "quran" ? "caméra" : item.mode === "video" ? "go live" : config.media.musicDisplay === "camera" ? "caméra" : "go live";
        const scene = item.mode === "tiktok" ? " · scène TikTok" : item.mode === "quran" ? " · scène Coran" : item.mode === "video" ? "" : visual ? " · scène lecteur" : " · scène simple";
        screen.event("ok", "flux", tag(`${kind} envoyé`), `${(afterMs / 1000).toFixed(1)} s${scene}`);
      },
      onPosition(item, state) {
        if (config.presence.enabled) {
          void presence.playing(item, state);
        }
      },
      onEnd(_item, handle) {
        Promise.resolve(handle).then((entry) => messenger.discard(entry));
        if (config.presence.enabled && !player.current) {
          void presence.idle();
        }
      },
      onRetry(item, error) {
        screen.event("warn", item.requester.name, tag("nouvel essai"), `${item.track.title} : ${error.message}`, "warn");
      },
      onError(item, error) {
        screen.event("error", item.requester.name, tag("lecture impossible"), `${item.track.title} : ${error.message}`, "error");
        if (item.channel) messenger.send(item.channel, view.error(`${item.track.title.slice(0, 60)} : ${String(error.message).slice(0, 160)}`), config.discretion.errorSeconds, true, item.requester.id);
      },
      onAbort(item, error, dropped) {
        screen.event("error", item.requester.name, tag("lecture interrompue"), `${error.message} · ${dropped} retirés`, "error");
        if (item.channel) messenger.send(item.channel, view.aborted(String(error.message).slice(0, 160), dropped), config.discretion.errorSeconds * 2, true, item.requester.id);
      },
      onJoin(channel) {
        screen.event("voice", "vocal", tag("rejoint"), placeOf(channel));
      },
      onLeave() {
        screen.event("leave", "vocal", tag("quitté"));
        if (config.presence.enabled) {
          void presence.idle();
        }
      },
    },
  });

  let aloneSince = 0;
  const aloneWatch = setInterval(() => {
    const channel = player.channelId ? client.channels.cache.get(player.channelId) : null;
    const others = othersInVoice(client, channel);
    if (others === null || others > 0) {
      aloneSince = 0;
      return;
    }
    aloneSince ||= Date.now();
    if (Date.now() - aloneSince >= config.limits.aloneLeaveSeconds * 1000) {
      aloneSince = 0;
      screen.event("leave", "vocal", tag("seul dans l'appel"), "départ automatique", "warn");
      player.leave();
    }
  }, ALONE_CHECK_MS);
  aloneWatch.unref();

  client.on("voiceStateUpdate", (_before, after) => {
    if (!after || after.id !== client.user?.id || !player.channelId) {
      return;
    }
    if (!after.channelId) {
      screen.event("leave", "vocal", tag("déconnecté du vocal"), "état remis à zéro, play pour revenir", "warn");
      player.voiceLost();
    } else if (after.channelId !== player.channelId) {
      player.voiceMoved(after.channelId, after.guild?.id ?? null);
      screen.event("voice", "vocal", tag("déplacé"), placeOf(client.channels.cache.get(after.channelId)));
    }
  });
  client.on("error", (error) => rescue("discord", error));
  client.on("shardError", (error) => rescue("discord", error));
  client.on("shardDisconnect", (event) => screen.event("warn", "discord", tag("déconnecté"), `code ${event?.code ?? "?"} · reconnexion auto`, "warn"));
  client.on("shardReconnecting", () => screen.event("warn", "discord", tag("reconnexion…"), "", "warn"));
  client.on("shardResume", () => screen.event("ok", "discord", tag("reconnecté")));

  Object.assign(worker, {
    player,
    messenger,
    presence,
    cardContext,
    login: () => client.login(token),
    async startPresence() {
      if (!config.presence.enabled) {
        return null;
      }
      const status = await presence.ensureStatus();
      await presence.start();
      setTimeout(() => void presence.start(), 4_000).unref?.();
      return status;
    },
    async stop() {
      clearInterval(aloneWatch);
      presence.stop();
      player.leave();
      await messenger.flush();
      client.destroy();
    },
  });
  return worker;
}
