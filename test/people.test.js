import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import sharp from "sharp";
import { nameCommands } from "../src/commands/names.js";
import { openDatabase } from "../src/db.js";
import { foldName } from "../src/fold.js";
import { NameBook } from "../src/names.js";
import { NoteBook } from "../src/notes.js";
import { createdAt, gatherPerson } from "../src/person.js";
import { createRouter } from "../src/router.js";
import { AccessControl } from "../src/security/access.js";
import { SpamGuard } from "../src/security/guard.js";
import { renderCard } from "../src/ui/cards.js";
import { view } from "../src/ui/views.js";
import { UsageBook } from "../src/usage.js";
import { MEMBER, OWNER, STRANGER, temporaryDatabase, temporaryFolder } from "./helpers.js";

const GUILD = "500000000000000005";
const DAY = 86_400_000;

function fancy(text, base) {
  return [...text].map((char) => String.fromCodePoint(base + char.charCodeAt(0) - 97)).join("");
}

function user(id, username, globalName = null, extra = {}) {
  return { id, username, globalName, bot: false, ...extra };
}

describe("pliage des noms", () => {
  it("ramène polices fantaisie, petites capitales, accents et caractères invisibles au texte simple", () => {
    assert.equal(foldName(fancy("matcha", 0x1d4ea)), "matcha");
    assert.equal(foldName("Ｍａｔｃｈａ"), "matcha");
    assert.equal(foldName(String.fromCodePoint(0x1d0d, 0x1d00, 0x1d1b, 0x1d04, 0x029c, 0x1d00)), "matcha");
    assert.equal(foldName(`  Élodie${String.fromCharCode(0x200b)}   X `), "elodie x");
    assert.equal(foldName(null), "");
  });
});

describe("recherche inverse de pseudos", () => {
  it("classe l'exact avant le début de nom puis le milieu, en tolérant les polices fantaisie", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "matcha", "Le Matcha"));
    names.record(user(OWNER, "matchaboy"));
    names.record(user(STRANGER, "iced_matcha"));
    names.record(user("400000000000000004", "autre", fancy("matcha", 0x1d4ea)));
    const found = names.search("MATCHA");
    assert.equal(found.total, 4);
    assert.deepEqual(found.people.map((person) => [person.userId, person.rank]), [
      [found.people[0].userId, 0],
      [found.people[1].userId, 0],
      [OWNER, 1],
      [STRANGER, 2],
    ]);
    assert.deepEqual(new Set(found.people.slice(0, 2).map((person) => person.userId)), new Set([MEMBER, "400000000000000004"]));
    assert.equal(found.people.find((person) => person.userId === MEMBER).matches[0].exact, true);
    assert.equal(names.search(fancy("matcha", 0x1d4ea)).people[0].rank, 0);
    assert.equal(names.search("m"), null);
    assert.equal(names.search("introuvable").total, 0);
  });

  it("garde les surnoms avec leur serveur", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "quelquun"), { guild: { id: GUILD, name: "Salon Givre" }, nickname: "le dj" });
    const [person] = names.search("le dj").people;
    assert.equal(person.matches[0].kind, "nickname");
    assert.equal(person.matches[0].scopeName, "Salon Givre");
  });

  it("prépare une ancienne base une seule fois", (t) => {
    const folder = mkdtempSync(path.join(tmpdir(), "yabujin-old-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, "old.db");
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('json_migrated', '1');");
    old.exec("CREATE TABLE names (user_id TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL DEFAULT '', scope_name TEXT, value TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, PRIMARY KEY (user_id, kind, scope, value))");
    const insert = old.prepare("INSERT INTO names VALUES (?, 'display', '', NULL, ?, 1, 2)");
    for (let index = 0; index < 12; index += 1) {
      insert.run(`8000000000000000${String(index).padStart(2, "0")}`, index === 3 ? fancy("givre", 0x1d4ea) : `nom ${index}`);
    }
    old.close();
    const options = { file, accessFile: path.join(folder, "a.json"), notesFile: path.join(folder, "n.json") };
    const first = openDatabase(options);
    assert.equal(first.migrated.folded, 12);
    assert.equal(new NameBook({ db: first.db }).search("givre").people[0].userId, "800000000000000003");
    first.db.close();
    const second = openDatabase(options);
    assert.equal(second.migrated.folded, 0);
    const plan = second.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM names WHERE folded >= ? AND folded < ?").all("a", "b").map((row) => row.detail).join(" ");
    assert.match(plan, /names_by_folded/);
    second.db.close();
  });
});

describe("compteur de commandes", () => {
  it("compte les commandes, les sons demandés, la préférée et le classement", (t) => {
    const { db } = temporaryDatabase(t);
    const usage = new UsageBook({ db });
    for (const command of ["play", "play", "play", "skip", "video"]) {
      usage.record(MEMBER, command);
    }
    usage.record(OWNER, "help");
    const stats = usage.of(MEMBER);
    assert.equal(stats.total, 5);
    assert.equal(stats.requests, 4);
    assert.deepEqual(stats.favorite, { command: "play", uses: 3 });
    assert.equal(stats.rank, 1);
    assert.equal(usage.of(OWNER).rank, 2);
    assert.deepEqual(stats.top[0], { command: "play", uses: 3 });
    assert.equal(stats.top.length, 3);
    assert.deepEqual(usage.of(STRANGER), { total: 0, requests: 0, favorite: null, top: [], firstAt: null, lastAt: null, rank: null });
  });
});

function fakeClient({ users = [], profile = null, guilds = [] } = {}) {
  const cache = new Map();
  const known = new Map(users.map((entry) => [entry.id, entry]));
  return {
    users: {
      cache,
      fetch: async (id) => {
        const found = known.get(id);
        if (!found) {
          throw new Error("Unknown User");
        }
        const result = { ...found, getProfile: async () => profile, displayAvatarURL: () => `https://cdn.discordapp.com/avatars/${id}/a.png` };
        cache.set(id, result);
        return result;
      },
    },
    guilds: { cache: new Map(guilds.map((guild) => [guild.id, guild])) },
  };
}

function stores(t) {
  const { db } = temporaryDatabase(t);
  const folder = temporaryFolder(t);
  const access = new AccessControl({ ownerIds: [OWNER], db });
  return {
    db,
    access,
    names: new NameBook({ db }),
    notes: new NoteBook({ db, mediaDir: folder, maxPerUser: 10, maxLength: 500, maxImages: 2 }),
    usage: new UsageBook({ db }),
  };
}

describe("fiche d'une personne", () => {
  const profile = {
    user: { id: MEMBER, username: "matcha.wav", global_name: "matcha", banner: "b4nn3r", accent_color: null, bio: null },
    user_profile: { bio: "dj <:neige:123456789012345678> du dimanche", pronouns: "il/lui", theme_colors: [0x1d3d6b, 0x7fd1ff], banner: "b4nn3r" },
    badges: [{ id: "hypesquad", description: "HypeSquad", icon: "abc" }, { id: "x", description: "sans icône" }],
    mutual_guilds: [{ id: GUILD, nick: "le dj" }, { id: "900000000000000009", nick: null }],
    mutual_friends_count: 4,
    connected_accounts: [{ type: "spotify", id: "1", name: "matcha", verified: true }],
    premium_since: "2024-01-02T00:00:00.000Z",
    guild_member: { joined_at: "2025-03-04T00:00:00.000Z" },
    legacy_username: "matcha#4021",
  };

  it("rassemble le profil Discord public et ce que le bot sait déjà", async (t) => {
    const { access, names, notes, usage } = stores(t);
    access.allow(MEMBER, OWNER);
    names.record(user(MEMBER, "ancien_nom"));
    notes.add(MEMBER, { author: OWNER, authorName: "owner", text: "sympa", images: [] });
    usage.record(MEMBER, "play");
    const client = fakeClient({ users: [user(MEMBER, "matcha.wav", "matcha")], profile, guilds: [{ id: GUILD, name: "Salon Givre", members: { cache: new Map() } }] });
    const person = await gatherPerson({ client, names, notes, access, usage }, MEMBER, { id: GUILD, name: "Salon Givre", members: { cache: new Map() } });
    assert.equal(person.display, "matcha");
    assert.equal(person.username, "matcha.wav");
    assert.equal(person.banner, `https://cdn.discordapp.com/banners/${MEMBER}/b4nn3r.png?size=1024`);
    assert.deepEqual(person.palette, ["#1d3d6b", "#7fd1ff"]);
    assert.equal(person.bio, "dj :neige: du dimanche");
    assert.deepEqual(person.badges, [{ label: "HypeSquad", icon: "https://cdn.discordapp.com/badge-icons/abc.png" }]);
    assert.deepEqual(person.servers, [{ id: GUILD, name: "Salon Givre", nick: "le dj", icon: null }, { id: "900000000000000009", name: null, nick: null, icon: null }]);
    assert.equal(person.joinedAt, Date.parse("2025-03-04T00:00:00.000Z"));
    assert.equal(person.legacy, "matcha#4021");
    assert.equal(person.friends, 4);
    assert.equal(person.role, "member");
    assert.equal(person.notes, 1);
    assert.equal(person.usage.total, 1);
    assert.equal(person.createdAt, createdAt(MEMBER));
    assert.deepEqual(names.history(MEMBER).map((entry) => entry.value).sort(), ["ancien_nom", "matcha", "matcha.wav"]);
    assert.equal(person.stats.usernames, 2);
  });

  it("se contente de l'historique quand Discord ne répond pas, et renonce sans rien du tout", async (t) => {
    const { access, names, notes, usage } = stores(t);
    names.record(user(STRANGER, "disparu", "Fantôme"));
    const client = fakeClient();
    const person = await gatherPerson({ client, names, notes, access, usage }, STRANGER);
    assert.equal(person.display, "Fantôme");
    assert.equal(person.banner, null);
    assert.deepEqual(person.servers, []);
    assert.equal(await gatherPerson({ client, names, notes, access, usage }, "999999999999999999"), null);
  });

  it("donne une carte image et un texte qui tient dans un message", async (t) => {
    const { access, names, notes, usage } = stores(t);
    const now = Date.now();
    for (let index = 0; index < 14; index += 1) {
      names.record(user(MEMBER, `pseudo_${index}`, `Nom ${index} ${"✦".repeat(index % 3)}`));
    }
    access.blacklist(MEMBER, { by: OWNER, reason: "test", until: now + 2 * DAY });
    const person = await gatherPerson({ client: fakeClient(), names, notes, access, usage }, MEMBER);
    const payload = view.person({ ...person, avatar: null }, "yabujin ");
    assert.equal(payload.card.kind, "person");
    assert.ok(payload.text.length < 2000);
    assert.equal(payload.card.person.chips[0].tone, "red");
    assert.ok(payload.card.person.tiles.length <= 8);
    assert.equal(payload.card.person.timeline.length, 9);
    assert.equal(payload.card.person.hiddenNames, person.history.length - 9);
    assert.equal(payload.card.person.timeline.filter((entry) => entry.current).length, 2);
    for (const theme of ["rouge", "profil", "retro"]) {
      const image = await renderCard(payload.card, { theme, prefix: "yabujin ", profile: () => null, nameOf: () => "x", avatarOf: () => null });
      const meta = await sharp(image).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.width, 2400);
      assert.equal(meta.height, 1528);
    }
  });

  it("liste les porteurs d'un nom", () => {
    const now = Date.now();
    const found = {
      query: "matcha", total: 1, capped: false,
      people: [{ userId: MEMBER, rank: 0, lastSeen: now, display: "Matcha", username: "matcha", matches: [{ kind: "username", value: "matcha", exact: true, scopeName: null, firstSeen: now, lastSeen: now }] }],
    };
    const payload = view.whowas("matcha", found, "yabujin ");
    assert.match(payload.text, new RegExp(`<@${MEMBER}>`));
    assert.equal(payload.card.sections[0].rows[0].badge, "exact");
    assert.match(payload.card.footer, /yabujin info @user/);
    assert.equal(view.whowas("zz", { query: "zz", total: 0, capped: false, people: [] }, "yabujin ").card.kind, "toast");
  });
});

describe("commandes whowas et info", () => {
  function setup(t) {
    const stored = stores(t);
    stored.access.allow(MEMBER, OWNER);
    const guard = new SpamGuard({
      cooldownMs: 0, burstLimit: 50, burstWindowMs: 10_000, muteSeconds: 60, strikesBeforeBan: 3,
      autoBanHours: 24, globalPerTenSeconds: 100, minuteLimit: 50, repeatLimit: 50, repeatWindowMs: 60_000,
    });
    const config = { prefixLower: "yabujin", commandPrefix: "yabujin ", allowedGuildIds: [], discretion: { deleteCommands: false, replySeconds: 1, errorSeconds: 1 } };
    const sent = [];
    const route = createRouter({ config, guard, screen: null, fleet: null, ...stored }, [...nameCommands, { names: ["play", "p"], run() {} }]);
    const worker = {
      client: { channels: { cache: new Map() }, ...fakeClient({ users: [user(STRANGER, "matcha", "Le Vrai")] }) },
      messenger: { remove() {}, send: async (channel, payload) => { sent.push(payload); return null; } },
    };
    const send = (content) => route({
      content,
      author: { id: MEMBER, bot: false, username: "membre", globalName: null },
      member: null,
      channelId: "700000000000000007",
      channel: { type: "DM", sendTyping: async () => {} },
      guild: null,
      guildId: null,
      attachments: new Map(),
      webhookId: null,
    }, worker);
    return { ...stored, sent, send };
  }

  it("cherche un pseudo, ouvre la fiche du seul porteur exact et compte les commandes sous leur vrai nom", async (t) => {
    const { names, usage, sent, send } = setup(t);
    names.record(user(STRANGER, "matcha", "Le Vrai"));
    names.record(user(OWNER, "matchaboy"));
    await send("yabujin qui matcha");
    assert.equal(sent[0].card.kicker, "Whowas");
    assert.equal(sent[0].card.sections[0].rows.length, 2);
    await send("yabujin info @matcha");
    assert.equal(sent[1].card.kind, "person");
    assert.equal(sent[1].card.person.id, STRANGER);
    await send("yabujin p");
    await send("yabujin ww x");
    assert.match(sent.at(-1).text, /2 lettres/);
    assert.deepEqual(usage.of(MEMBER).favorite, { command: "whowas", uses: 2 });
    assert.equal(usage.of(MEMBER).requests, 1);
    assert.equal(usage.of(MEMBER).total, 4);
  });

  it("montre la liste quand plusieurs personnes ont porté le même nom", async (t) => {
    const { names, sent, send } = setup(t);
    names.record(user(STRANGER, "jumeau"));
    names.record(user(OWNER, "autre", "jumeau"));
    await send("yabujin info jumeau");
    assert.equal(sent[0].card.kicker, "Whowas");
    assert.equal(sent[0].card.sections[0].rows.length, 2);
  });
});
