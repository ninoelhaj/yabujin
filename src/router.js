import { view } from "./ui/views.js";
import { visualCommand } from "./ui/verre-noir/scope.js";

const HOUR = 3_600_000;

const PRIVATE_COMMANDS = new Set(["coffre", "cf", "vault"]);
const TYPING_AFTER_MS = 1_200;
const INTERNAL_ERRORS = new Set(["TypeError", "ReferenceError", "RangeError", "SyntaxError"]);

function isInternal(error) {
  return INTERNAL_ERRORS.has(error?.name) || /cannot read propert|is not a function|is not defined|is not iterable/i.test(String(error?.message ?? ""));
}

function placeOf(message) {
  if (message.guild) {
    return `${message.guild.name} #${message.channel?.name ?? ""}`;
  }
  return message.channel?.type === "GROUP_DM" ? `groupe ${message.channel.name ?? ""}`.trim() : "MP";
}

function displayName(message) {
  return message.member?.displayName ?? message.author.globalName ?? message.author.username;
}

export function createRouter(app, commands) {
  const registry = new Map();
  for (const command of commands) {
    for (const name of command.names) {
      registry.set(name, command);
    }
  }
  const bareCommands = commands.filter((command) => command.bare);

  function bareBody(content) {
    const text = String(content ?? "").trim();
    const space = text.search(/\s/);
    const word = (space === -1 ? text : text.slice(0, space)).toLowerCase();
    const command = bareCommands.find((entry) => entry.bare.names.includes(word));
    if (!command) return null;
    const args = space === -1 ? "" : text.slice(space + 1).trim();
    return command.bare.accepts(args) ? text : null;
  }

  const { config, access, guard, screen } = app;
  const { prefixLower } = config;
  const prefixLength = prefixLower.length;
  const needsSpace = /[\p{L}\p{N}]$/u.test(prefixLower);
  const { deleteCommands, replySeconds, errorSeconds } = config.discretion;
  const allowedGuilds = new Set(config.allowedGuildIds);

  function rollback(userId, since, players) {
    let removed = 0;
    for (const player of players) {
      try {
        removed += since === null ? player.removeBy(userId) : player.removeRecentBy(userId, since);
      } catch {}
    }
    return removed;
  }

  function punish(message, verdict, user, messenger, ownPlayer) {
    const why = verdict.why ?? "spam répété";
    const players = new Set([...(app.fleet?.workers ?? []).map((worker) => worker.player), ownPlayer].filter(Boolean));
    const cancelledNote = (removed) => (removed > 0 ? ` · ${removed} annulé${removed > 1 ? "s" : ""}` : "");
    if (verdict.notify === "mute") {
      const removed = rollback(user.id, verdict.since ?? Date.now() - HOUR, players);
      screen?.event("lock", user.name, "réduit au silence", `${verdict.seconds} s · ${why}${cancelledNote(removed)}`, "warn");
      messenger.send(message.channel, view.muted(user.name, verdict.seconds, removed), replySeconds);
      return;
    }
    access.blacklist(user.id, { by: "anti-spam", reason: why, until: Date.now() + verdict.hours * HOUR });
    const removed = rollback(user.id, null, players);
    screen?.event("ban", user.name, "blacklisté automatiquement", `${verdict.hours} h · ${why}${cancelledNote(removed)}`, "error");
    messenger.send(message.channel, view.autoBanned(user.name, verdict.hours, removed), replySeconds);
  }

  function silenced(authorId, isOwner) {
    return !isOwner && (Boolean(guard.isMuted?.(authorId)) || access.role(authorId) === "banned");
  }

  return async function route(incoming, worker) {
    const channel = worker.client.channels.cache.get(incoming.channelId) ?? incoming.channel;
    const message = channel === incoming.channel ? incoming : Object.create(incoming, { channel: { value: channel }, client: { value: worker.client } });
    const { messenger } = worker;
    const local = { ...app, client: worker.client, streamer: worker.streamer, player: worker.player, messenger, presence: worker.presence, worker };
    const content = message.content;
    if (!content || message.author.bot || message.webhookId) {
      return;
    }
    const prefixed = content.length >= prefixLength &&
      content.slice(0, prefixLength).toLowerCase() === prefixLower &&
      !(needsSpace && content.length > prefixLength && !/\s/.test(content[prefixLength]));
    const bare = prefixed ? null : bareBody(content);
    if (!prefixed && bare === null) {
      return;
    }

    const authorId = message.author.id;
    const authorName = displayName(message);
    const where = placeOf(message);
    const role = access.role(authorId);
    if (role !== "owner" && role !== "member") {
      if (bare === null) {
        screen?.event("warn", authorName, "ignoré", `${role === "banned" ? "blacklisté" : "ni owner ni whitelisté"} · ${where}`, "warn");
      }
      return;
    }
    const isOwner = role === "owner";
    if (!isOwner && allowedGuilds.size > 0 && message.guildId && !allowedGuilds.has(message.guildId)) {
      screen?.event("warn", authorName, "ignoré", `serveur hors ALLOWED_GUILD_IDS · ${where}`, "warn");
      return;
    }

    const body = bare ?? content.slice(prefixLength).trim();
    const space = body.search(/\s/);
    const name = (space === -1 ? body : body.slice(0, space)).toLowerCase() || "help";
    const command = registry.get(name);
    if (!command) {
      screen?.event("warn", authorName, `commande inconnue « ${name} »`, where, "warn");
      return;
    }
    if (command.owner && !isOwner) {
      screen?.event("warn", authorName, `${name} ignoré`, `réservé aux owners · ${where}`, "warn");
      return;
    }

    const user = { id: authorId, name: authorName };
    const verdict = guard.check(authorId, isOwner, body);
    const keepUntilDone = verdict.allowed && message.attachments?.size > 0;
    if (deleteCommands && !keepUntilDone) {
      messenger.remove(message);
    }
    if (!verdict.allowed) {
      if (verdict.notify) {
        punish(message, verdict, user, messenger, worker.player);
      } else if (verdict.reason) {
        screen?.event("warn", user.name, verdict.reason, `${name} · ${where}`, "warn");
      }
      return;
    }

    const args = space === -1 ? "" : body.slice(space + 1).trim();
    screen?.event("command", user.name, `${name}${args && !PRIVATE_COMMANDS.has(name) ? ` ${args}` : ""}`, where);
    app.usage?.record(authorId, command.names[0]);
    const ctx = {
      app: local,
      message,
      args,
      argv: args ? args.split(/\s+/) : [],
      isOwner,
      user,
      reply: (text, seconds = replySeconds) =>
        silenced(authorId, isOwner) ? Promise.resolve(null) : messenger.send(message.channel, text, seconds, false, message.author.id),
      fail: (text) => {
        if (silenced(authorId, isOwner)) {
          return Promise.resolve(null);
        }
        screen?.event("error", user.name, `${name} refusé`, text, "error");
        return messenger.send(message.channel, view.error(text), errorSeconds, true, message.author.id);
      },
    };

    const typing = setTimeout(() => {
      Promise.resolve()
        .then(() => message.channel?.sendTyping?.())
        .catch(() => {});
    }, TYPING_AFTER_MS);
    try {
      if (config.replyTheme === "verre-noir" && config.replyStyle === "image") {
        const available = command.names[0] === "help" ? commands.filter((item) => !item.owner || isOwner).map((item) => item.names[0]) : undefined;
        await visualCommand.run({ name: command.names[0], available }, () => command.run(ctx));
      } else {
        await command.run(ctx);
      }
    } catch (error) {
      if (isInternal(error)) {
        app.report?.("commande", error);
        ctx.fail("Petit raté de mon côté, réessaie : c'est noté et ça ne bloque rien.");
      } else {
        ctx.fail(String(error?.message ?? error).slice(0, 200));
      }
    } finally {
      clearTimeout(typing);
      if (deleteCommands && keepUntilDone) {
        messenger.remove(message);
      }
    }
  };
}
