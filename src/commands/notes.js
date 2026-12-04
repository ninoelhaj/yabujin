import { isImageAttachment, storeImage } from "../media/images.js";
import { parseUserId } from "../security/access.js";
import { ICON } from "../ui/theme.js";
import { view } from "../ui/views.js";
import { warmUsers } from "../users.js";

const READ_SECONDS = 45;
const NUMBER = /^#?(\d{1,3})$/;
const EVERYTHING = new Set(["all", "tout", "tous"]);

function targetName(client, id) {
  return client.users.cache.get(id)?.globalName ?? client.users.cache.get(id)?.username ?? null;
}

async function storeAttachments(attachments, notes) {
  const chosen = attachments.slice(0, notes.maxImages);
  const results = await Promise.allSettled(chosen.map((attachment) => storeImage(attachment.url, notes.mediaDir)));
  const stored = results.filter((result) => result.status === "fulfilled").map((result) => result.value);
  if (stored.length < results.length) {
    notes.discardFiles(stored);
    throw new Error(chosen.length > 1 ? "Une des images n'a pas pu être enregistrée, la note n'est pas ajoutée." : "L'image n'a pas pu être enregistrée, la note n'est pas ajoutée.");
  }
  return stored;
}

export const noteCommands = [
  {
    names: ["note"],
    async run(ctx) {
      const { notes, client, config, messenger } = ctx.app;
      const prefix = config.commandPrefix;
      const target = parseUserId(ctx.argv[0]);
      if (!target) {
        return ctx.fail(`Usage : ${prefix}note @user texte · ${prefix}note @user · ${prefix}note @user 2`);
      }
      const rest = ctx.argv.slice(1);
      const attachments = [...(ctx.message.attachments?.values() ?? [])].filter(isImageAttachment);
      await warmUsers(client, [target]);
      const name = targetName(client, target);

      if (rest.length === 0 && attachments.length === 0) {
        return ctx.reply(view.noteList(target, name, notes.list(target), prefix, (file) => notes.imagePath(file)), READ_SECONDS);
      }

      const single = rest.length === 1 && attachments.length === 0 ? NUMBER.exec(rest[0]) : null;
      if (single) {
        const index = Number(single[1]);
        const note = notes.get(target, index);
        if (!note) {
          return ctx.fail(`Pas de note n°${index} sur cet utilisateur.`);
        }
        const files = note.images.map((image) => notes.imagePath(image.file));
        return messenger.sendWithFiles(ctx.message.channel, view.noteFull(target, name, index, note), files, READ_SECONDS, ctx.message.author.id);
      }

      const text = rest.length > 0 ? ctx.args.slice(ctx.args.indexOf(ctx.argv[0]) + ctx.argv[0].length).trim() : "";
      const images = attachments.length > 0 ? await storeAttachments(attachments, notes) : [];
      try {
        const index = notes.add(target, { author: ctx.user.id, authorName: ctx.user.name, text, images });
        const extra = images.length > 0 ? ` avec ${images.length} image${images.length > 1 ? "s" : ""}` : "";
        return ctx.reply(view.toast(ICON.note, `Note n°${index} ajoutée sur <@${target}>${extra}`));
      } catch (error) {
        notes.discardFiles(images);
        throw error;
      }
    },
  },
  {
    names: ["delnote"],
    run(ctx) {
      const { notes, config } = ctx.app;
      const target = parseUserId(ctx.argv[0]);
      const which = ctx.argv[1]?.toLowerCase();
      if (!target || !which) {
        return ctx.fail(`Usage : ${config.commandPrefix}delnote @user 2 · ${config.commandPrefix}delnote @user all`);
      }
      if (EVERYTHING.has(which)) {
        if (!ctx.isOwner) {
          return ctx.fail("Seul un owner peut vider tout le carnet.");
        }
        const count = notes.clear(target);
        return ctx.reply(view.toast(ICON.note, `${count} note${count > 1 ? "s" : ""} supprimée${count > 1 ? "s" : ""} sur <@${target}>`));
      }
      const index = Number(NUMBER.exec(which)?.[1]);
      if (!index) {
        return ctx.fail(`Usage : ${config.commandPrefix}delnote @user 2`);
      }
      notes.remove(target, index, { requesterId: ctx.user.id, isOwner: ctx.isOwner });
      return ctx.reply(view.toast(ICON.note, `Note n°${index} supprimée sur <@${target}>`));
    },
  },
  {
    names: ["notes"],
    async run(ctx) {
      const entries = ctx.app.notes.users();
      await warmUsers(ctx.app.client, entries.slice(0, 15).map((entry) => entry.id));
      return ctx.reply(view.noteIndex(entries, ctx.app.config.commandPrefix), READ_SECONDS);
    },
  },
];
