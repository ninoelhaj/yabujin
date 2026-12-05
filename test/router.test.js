import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRouter } from "../src/router.js";
import { AccessControl } from "../src/security/access.js";
import { SpamGuard } from "../src/security/guard.js";
import { MEMBER, OWNER, STRANGER, temporaryDatabase } from "./helpers.js";

const GUILD = "500000000000000005";
const OTHER_GUILD = "600000000000000006";

function setup(t, { allowedGuildIds = [] } = {}) {
  const { db } = temporaryDatabase(t);
  const access = new AccessControl({ ownerIds: [OWNER], db });
  access.allow(MEMBER, OWNER);
  const guard = new SpamGuard({
    cooldownMs: 0, burstLimit: 3, burstWindowMs: 10_000, muteSeconds: 60, strikesBeforeBan: 3,
    autoBanHours: 24, globalPerTenSeconds: 100, minuteLimit: 50, repeatLimit: 5, repeatWindowMs: 60_000,
  });
  const calls = [];
  const sent = [];
  const events = [];
  const removedFor = [];
  const commands = [
    { names: ["ping", "p"], run: (ctx) => calls.push({ name: "ping", user: ctx.user.id, args: ctx.args, argv: ctx.argv, isOwner: ctx.isOwner }) },
    { names: ["secret"], owner: true, run: (ctx) => calls.push({ name: "secret", user: ctx.user.id }) },
    { names: ["boom"], run: () => { throw new TypeError("x is not a function"); } },
    { names: ["refus"], run: () => { throw new Error("Lien refusé."); } },
    { names: ["coffre", "vault"], bare: { names: ["vault"], accepts: (args) => args === "" || /^(add|aide|\d+)(\s|$)/i.test(args) }, run: (ctx) => calls.push({ name: "vault", user: ctx.user.id, args: ctx.args }) },
  ];
  const config = {
    prefixLower: "yabujin",
    commandPrefix: "yabujin ",
    allowedGuildIds,
    discretion: { deleteCommands: false, replySeconds: 1, errorSeconds: 1 },
  };
  const reports = [];
  const route = createRouter({ config, access, guard, screen: { event: (...args) => events.push(args) }, fleet: null, report: (kind, error) => reports.push([kind, error]) }, commands);
  const worker = {
    client: { channels: { cache: new Map() } },
    messenger: { remove() {}, send: async (channel, payload) => { sent.push(payload); return null; } },
    player: { removeBy: (id) => { removedFor.push(id); return 0; }, removeRecentBy: (id) => { removedFor.push(id); return 0; } },
  };
  const message = (author, content, extra = {}) => ({
    content,
    author: { id: author, bot: false, username: "u", globalName: null },
    member: null,
    channelId: "700000000000000007",
    channel: { type: "DM", sendTyping: async () => {} },
    guild: null,
    guildId: null,
    attachments: new Map(),
    webhookId: null,
    ...extra,
  });
  const send = (author, content, extra) => route(message(author, content, extra), worker);
  return { access, calls, sent, events, reports, removedFor, send };
}

describe("routeur de commandes", () => {
  it("accepte vault sans préfixe pour les membres, seulement avec une vraie sous-commande", async (t) => {
    const { calls, events, send } = setup(t);
    await send(MEMBER, "vault add acheter du lait");
    await send(MEMBER, "Vault 12");
    await send(MEMBER, "vault");
    await send(MEMBER, "vault c'est trop bien ce jeu");
    await send(MEMBER, "le vault add de ce matin");
    await send(MEMBER, "vaultadd x");
    assert.deepEqual(calls.map((call) => call.args), ["add acheter du lait", "12", ""]);
    const before = events.length;
    await send(STRANGER, "vault add coucou");
    assert.equal(calls.length, 3);
    assert.equal(events.length, before);
    await send(OWNER, "yabujin vault add avec préfixe");
    assert.equal(calls.at(-1).args, "add avec préfixe");
  });

  it("exécute une commande d'un membre avec ses arguments", async (t) => {
    const { calls, send } = setup(t);
    await send(MEMBER, "yabujin ping  un   deux");
    assert.deepEqual(calls, [{ name: "ping", user: MEMBER, args: "un   deux", argv: ["un", "deux"], isOwner: false }]);
  });

  it("accepte le préfixe en majuscules et les alias", async (t) => {
    const { calls, send } = setup(t);
    await send(MEMBER, "YABUJIN p");
    assert.equal(calls[0]?.name, "ping");
  });

  it("ignore un préfixe collé au mot suivant", async (t) => {
    const { calls, send } = setup(t);
    await send(MEMBER, "yabujinping");
    assert.equal(calls.length, 0);
  });

  it("ignore les inconnus, les bannis et les bots", async (t) => {
    const { access, calls, send } = setup(t);
    await send(STRANGER, "yabujin ping");
    access.blacklist(MEMBER, { by: OWNER });
    await send(MEMBER, "yabujin ping");
    await send(OWNER, "yabujin ping", { author: { id: OWNER, bot: true } });
    await send(OWNER, "yabujin ping", { webhookId: "1" });
    assert.equal(calls.length, 0);
  });

  it("réserve les commandes owner aux owners", async (t) => {
    const { calls, send } = setup(t);
    await send(MEMBER, "yabujin secret");
    assert.equal(calls.length, 0);
    await send(OWNER, "yabujin secret");
    assert.deepEqual(calls, [{ name: "secret", user: OWNER }]);
  });

  it("limite les membres aux serveurs autorisés, pas les owners", async (t) => {
    const { calls, send } = setup(t, { allowedGuildIds: [GUILD] });
    const elsewhere = { guildId: OTHER_GUILD, guild: { id: OTHER_GUILD, name: "Autre" }, channel: { type: "GUILD_TEXT", name: "général", sendTyping: async () => {} } };
    await send(MEMBER, "yabujin ping", elsewhere);
    assert.equal(calls.length, 0);
    await send(OWNER, "yabujin ping", elsewhere);
    assert.equal(calls.length, 1);
  });

  it("réduit au silence un membre qui spamme et annule ses ajouts", async (t) => {
    const { calls, sent, removedFor, send } = setup(t);
    for (let index = 0; index < 4; index += 1) await send(MEMBER, `yabujin ping ${index}`);
    assert.equal(calls.length, 3);
    assert.equal(sent.length, 1);
    assert.deepEqual(removedFor, [MEMBER]);
    await send(MEMBER, "yabujin ping encore");
    assert.equal(calls.length, 3);
  });

  it("cache les erreurs internes et signale le bug", async (t) => {
    const { reports, sent, send } = setup(t);
    await send(MEMBER, "yabujin boom");
    assert.equal(reports.length, 1);
    assert.equal(sent.length, 1);
  });

  it("montre les erreurs prévues sans les signaler comme bug", async (t) => {
    const { reports, sent, send } = setup(t);
    await send(MEMBER, "yabujin refus");
    assert.equal(reports.length, 0);
    assert.equal(sent.length, 1);
  });
});
