import { gatherPerson } from "../person.js";
import { parseUserId } from "../security/access.js";
import { ICON } from "../ui/theme.js";
import { view } from "../ui/views.js";

const READ_SECONDS = 45;
const CARD_SECONDS = 90;
const LEADING_AT = /^@+/;

function withCurrentNames(client, names, found) {
  const people = found.people.map((person) => {
    const user = client.users.cache.get(person.userId);
    const history = user ? [] : names.history(person.userId);
    const latest = (kind) => history.find((entry) => entry.kind === kind)?.value ?? null;
    return { ...person, display: user?.globalName ?? latest("display"), username: user?.username ?? latest("username") };
  });
  return { ...found, people };
}

function pickOne(found) {
  const exact = found.people.filter((person) => person.rank === 0);
  if (exact.length === 1) {
    return exact[0].userId;
  }
  return exact.length === 0 && found.total === 1 ? found.people[0].userId : null;
}

export const nameCommands = [
  {
    names: ["prevnames", "pn"],
    async run(ctx) {
      const { names, client } = ctx.app;
      const target = ctx.argv.length === 0 ? ctx.user.id : parseUserId(ctx.argv[0]);
      if (!target) {
        return ctx.fail("Usage : prevnames @user");
      }
      const user = client.users.cache.get(target) ?? (await client.users.fetch(target).catch(() => null));
      if (user) {
        names.record(user);
      }
      return ctx.reply(view.prevnames(target, names.history(target)), READ_SECONDS);
    },
  },
  {
    names: ["whowas", "ww", "qui"],
    run(ctx) {
      const { names, client } = ctx.app;
      const query = ctx.args.replace(LEADING_AT, "").trim();
      if (!query) {
        return ctx.fail("Usage : whowas <pseudo>");
      }
      const found = names.search(query);
      if (!found) {
        return ctx.fail("Au moins 2 lettres pour chercher un pseudo.");
      }
      return ctx.reply(view.whowas(query, withCurrentNames(client, names, found), ctx.app.config.commandPrefix), READ_SECONDS);
    },
  },
  {
    names: ["info", "whois", "ui"],
    async run(ctx) {
      const { names, client, config } = ctx.app;
      let target = ctx.argv.length === 0 ? ctx.user.id : parseUserId(ctx.argv[0]);
      if (!target) {
        const query = ctx.args.replace(LEADING_AT, "").trim();
        const found = names.search(query);
        if (!found) {
          return ctx.fail("Usage : info @user · info <id> · info <pseudo>");
        }
        target = pickOne(found);
        if (!target) {
          return ctx.reply(view.whowas(query, withCurrentNames(client, names, found), ctx.app.config.commandPrefix), READ_SECONDS);
        }
      }
      const person = await gatherPerson(ctx.app, target, ctx.message.guild ?? null);
      if (!person) {
        return ctx.fail("Introuvable : ni sur Discord, ni dans l'historique du bot.");
      }
      return ctx.reply(view.person(person, config.commandPrefix), CARD_SECONDS);
    },
  },
  {
    names: ["delnames"],
    owner: true,
    run(ctx) {
      const { names } = ctx.app;
      const target = parseUserId(ctx.argv[0]);
      if (!target) {
        return ctx.fail("Usage : delnames @user");
      }
      const removed = names.clear(target);
      return ctx.reply(view.toast(ICON.note, `${removed} nom${removed > 1 ? "s" : ""} effacé${removed > 1 ? "s" : ""} pour <@${target}>`));
    },
  },
];
