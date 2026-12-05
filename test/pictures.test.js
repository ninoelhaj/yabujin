import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { pictureCommands } from "../src/commands/pictures.js";
import { repliedUserId, targetOf } from "../src/commands/target.js";
import { MEMBER, OWNER, STRANGER } from "./helpers.js";

const BOT = "999999999999999999";
const [pp, banner] = pictureCommands;

function user(id, name, extra = {}) {
  return {
    id,
    username: name,
    globalName: name,
    banner: null,
    displayAvatarURL: () => `https://cdn.discordapp.com/avatars/${id}/abc.png?size=1024`,
    bannerURL: () => null,
    ...extra,
  };
}

function fakeContext({ args = "", replyTo = null, users = {}, guildMembers = {} } = {}) {
  const sent = [];
  const failed = [];
  const known = { [MEMBER]: user(MEMBER, "membre"), [OWNER]: user(OWNER, "patron"), [STRANGER]: user(STRANGER, "inconnu"), [BOT]: user(BOT, "bot"), ...users };
  const guild = {
    id: "500000000000000005",
    members: { cache: new Map(Object.entries(guildMembers)), fetch: async (id) => guildMembers[id] ?? null },
  };
  const message = {
    author: { id: MEMBER },
    channel: { id: "salon" },
    guild,
    reference: replyTo ? { messageId: "800000000000000008" } : null,
    mentions: { repliedUser: replyTo ? known[replyTo] : null },
  };
  const ctx = {
    app: {
      client: { user: { id: BOT }, users: { cache: new Map(Object.entries(known)), fetch: async (id) => known[id] ?? Promise.reject(new Error("inconnu")) } },
      messenger: { sendWithFiles: async (channel, text, files) => sent.push({ channel, text, files }) },
    },
    message,
    args,
    argv: args ? args.split(/\s+/) : [],
    user: { id: MEMBER, name: "membre" },
    fail: async (text) => failed.push(text),
  };
  return { ctx, sent, failed };
}

async function withPictures(t, handler) {
  const original = globalThis.fetch;
  const requested = [];
  const image = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#e10613" } }).png().toBuffer();
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return handler ? handler(String(url), image) : new Response(image, { status: 200, headers: { "content-type": "image/png" } });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return requested;
}

describe("commandes en réponse à un message", () => {
  it("visent la personne à qui on répond, sinon soi-même, jamais le bot", async () => {
    assert.deepEqual(await targetOf(fakeContext({ replyTo: STRANGER }).ctx), { id: STRANGER, from: "reply" });
    assert.deepEqual(await targetOf(fakeContext().ctx), { id: MEMBER, from: "self" });
    assert.equal(await repliedUserId(fakeContext({ replyTo: BOT }).ctx), null);
    assert.deepEqual(await targetOf(fakeContext({ args: `<@${OWNER}>`, replyTo: STRANGER }).ctx), { id: OWNER, from: "argument" });
  });

  it("retrouvent l'auteur du message même quand Discord ne l'a pas donné tout de suite", async () => {
    const { ctx } = fakeContext();
    ctx.message.reference = { messageId: "800000000000000008" };
    ctx.message.fetchReference = async () => ({ author: { id: STRANGER } });
    assert.equal(await repliedUserId(ctx), STRANGER);
  });
});

describe("commande pp", () => {
  it("envoie la photo en fichier, sans aucun lien dans le texte", async (t) => {
    const requested = await withPictures(t);
    const { ctx, sent } = fakeContext();
    await pp.run(ctx);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Photo de profil de \*\*membre\*\*/);
    assert.doesNotMatch(sent[0].text, /https?:|cdn\.|discordapp/);
    assert.equal(sent[0].files[0].name, "image.png");
    assert.ok(Buffer.isBuffer(sent[0].files[0].attachment));
    assert.match(requested[0], /^https:\/\/cdn\.discordapp\.com\/avatars\/200000000000000002\//);
  });

  it("prend la personne à qui on répond", async (t) => {
    await withPictures(t);
    const { ctx, sent } = fakeContext({ replyTo: STRANGER });
    await pp.run(ctx);
    assert.match(sent[0].text, /\*\*inconnu\*\*/);
  });

  it("donne la photo propre au serveur, ou dit qu'il n'y en a pas", async (t) => {
    await withPictures(t);
    const member = { displayName: "Surnom", avatarURL: () => "https://cdn.discordapp.com/guilds/5/users/2/avatars/xyz.png?size=1024" };
    const withOwn = fakeContext({ args: "serveur", guildMembers: { [MEMBER]: member } });
    await pp.run(withOwn.ctx);
    assert.match(withOwn.sent[0].text, /sur ce serveur de \*\*Surnom\*\*/);
    const without = fakeContext({ args: "serveur", guildMembers: { [MEMBER]: { displayName: "Surnom", avatarURL: () => null } } });
    await pp.run(without.ctx);
    assert.match(without.failed[0], /pas de photo propre à ce serveur/);
  });

  it("ne télécharge jamais une image hors du CDN de Discord", async (t) => {
    const requested = await withPictures(t);
    const { ctx, sent, failed } = fakeContext({ users: { [MEMBER]: user(MEMBER, "membre", { displayAvatarURL: () => "http://127.0.0.1/piege.png" }) } });
    await pp.run(ctx);
    assert.equal(sent.length, 0);
    assert.equal(requested.length, 0);
    assert.match(failed[0], /impossible à récupérer/);
  });

  it("refuse un argument qui n'est ni une mention ni un ID", async (t) => {
    await withPictures(t);
    const { ctx, failed } = fakeContext({ args: "nimportequoi" });
    await pp.run(ctx);
    assert.match(failed[0], /Mentionne quelqu'un/);
  });
});

describe("commande bannière", () => {
  it("envoie la bannière en fichier, ou dit qu'il n'y en a pas", async (t) => {
    await withPictures(t);
    const none = fakeContext();
    await banner.run(none.ctx);
    assert.match(none.failed[0], /pas de bannière/);
    const fromProfile = fakeContext({ users: { [MEMBER]: user(MEMBER, "membre", { getProfile: async () => ({ user_profile: { banner: "a_123" } }) }) } });
    const requested = await withPictures(t);
    await banner.run(fromProfile.ctx);
    assert.match(fromProfile.sent[0].text, /Bannière de \*\*membre\*\*/);
    assert.doesNotMatch(fromProfile.sent[0].text, /https?:/);
    assert.match(requested.at(-1), /\/banners\/200000000000000002\/a_123\.gif/);
  });
});
