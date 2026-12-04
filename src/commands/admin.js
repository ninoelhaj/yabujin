import { parseUserId } from "../security/access.js";
import { ICON, code, span } from "../ui/theme.js";
import { view } from "../ui/views.js";
import { warmUsers } from "../users.js";

const UNITS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, j: 86_400_000 };
const DURATION = /^(\d{1,4})([smhdj])$/i;

function parseDuration(text) {
  const match = DURATION.exec(text ?? "");
  return match ? Number(match[1]) * UNITS[match[2].toLowerCase()] : null;
}

function targetOf(ctx) {
  return parseUserId(ctx.argv[0]);
}

export const adminCommands = [
  {
    names: ["stop", "leave"],
    owner: true,
    run(ctx) {
      ctx.app.player.leave();
      return ctx.reply(view.toast(ICON.stop, "Tout est arrêté, file vidée, vocal quitté"));
    },
  },
  {
    names: ["wl"],
    owner: true,
    async run(ctx) {
      const { access, client } = ctx.app;
      if (ctx.argv.length === 0) {
        const entries = access.whitelistEntries();
        await warmUsers(client, entries.slice(0, 15).map((entry) => entry.id));
        return ctx.reply(view.accessList("whitelist", entries), 25);
      }
      const id = targetOf(ctx);
      if (!id) {
        return ctx.fail("Usage : wl @user · wl seul pour la liste");
      }
      return access.allow(id, ctx.user.id)
        ? ctx.reply(view.toast(ICON.shield, `<@${id}> ajouté à la whitelist`))
        : ctx.fail("Un owner n'a pas besoin d'être whitelisté.");
    },
  },
  {
    names: ["unwl"],
    owner: true,
    run(ctx) {
      const { access, player } = ctx.app;
      const id = targetOf(ctx);
      if (!id) {
        return ctx.fail("Usage : unwl @user");
      }
      for (const worker of ctx.app.fleet?.workers ?? [{ player }]) {
        worker.player.removeBy(id);
      }
      return access.disallow(id)
        ? ctx.reply(view.toast(ICON.shield, `<@${id}> retiré de la whitelist`))
        : ctx.fail("Pas dans la whitelist.");
    },
  },
  {
    names: ["bl"],
    owner: true,
    async run(ctx) {
      const { access, player, client } = ctx.app;
      if (ctx.argv.length === 0) {
        const entries = access.blacklistEntries();
        await warmUsers(client, entries.slice(0, 15).map((entry) => entry.id));
        return ctx.reply(view.accessList("blacklist", entries), 25);
      }
      const id = targetOf(ctx);
      if (!id) {
        return ctx.fail("Usage : bl @user [30m|2h|1d] [raison] · bl seul pour la liste");
      }
      const banLength = parseDuration(ctx.argv[1]);
      const reason = ctx.argv.slice(banLength ? 2 : 1).join(" ").slice(0, 120) || null;
      if (!access.blacklist(id, { by: ctx.user.id, reason, until: banLength ? Date.now() + banLength : null })) {
        return ctx.fail("Impossible de blacklister un owner.");
      }
      for (const worker of ctx.app.fleet?.workers ?? [{ player }]) {
        worker.player.removeBy(id);
      }
      const length = banLength ? `pour ${code(span(banLength / 1000))}` : "définitivement";
      return ctx.reply(view.toast(ICON.ban, `<@${id}> blacklisté ${length}`));
    },
  },
  {
    names: ["unbl"],
    owner: true,
    run(ctx) {
      const { access, guard } = ctx.app;
      const id = targetOf(ctx);
      if (!id) {
        return ctx.fail("Usage : unbl @user");
      }
      guard.reset(id);
      return access.unblacklist(id)
        ? ctx.reply(view.toast(ICON.ban, `<@${id}> retiré de la blacklist`))
        : ctx.fail("Pas dans la blacklist.");
    },
  },
  {
    names: ["clean"],
    owner: true,
    async run(ctx) {
      const { client } = ctx.app;
      const count = Math.min(50, Math.max(1, Number.parseInt(ctx.argv[0], 10) || 20));
      const fetched = await ctx.message.channel.messages.fetch({ limit: 100 });
      const own = [...fetched.values()].filter((message) => message.author.id === client.user.id).slice(0, count);
      let deleted = 0;
      for (const message of own) {
        if (await message.delete().then(() => true, () => false)) {
          deleted += 1;
        }
      }
      return ctx.reply(view.toast(ICON.broom, `${deleted} message${deleted > 1 ? "s" : ""} effacé${deleted > 1 ? "s" : ""}`), 4);
    },
  },
  {
    names: ["status"],
    owner: true,
    run(ctx) {
      const { client, player, access } = ctx.app;
      const memory = Math.round(process.memoryUsage().rss / 1_048_576);
      return ctx.reply(
        view.status({
          uptime: process.uptime(),
          ping: Math.round(client.ws.ping),
          memory,
          playing: Boolean(player.current),
          queued: player.queue.length,
          volume: player.volumePercent,
          whitelist: access.whitelistEntries().length,
          blacklist: access.blacklistEntries().length,
        }),
        20,
      );
    },
  },
];
