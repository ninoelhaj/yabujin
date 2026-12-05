import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { addressFields, addressOf, domainFields, domainOf, insideBlock, looksLikeDomain, networkCommands, serverFor, whoisCommand } from "../src/commands/network.js";
import { emojisIn, nearestColorName, parseHexColor, utilityCommands } from "../src/commands/utilities.js";
import { MEMBER, OWNER, STRANGER } from "./helpers.js";

const BOT = "999999999999999999";
const GUILD = "500000000000000005";
const command = (list, name) => list.find((entry) => entry.names.includes(name));

function fakeContext({ args = "", replyTo = null, guild = null, members = {} } = {}) {
  const sent = [];
  const replies = [];
  const failed = [];
  const users = {
    [MEMBER]: { id: MEMBER, username: "membre", globalName: "Membre" },
    [STRANGER]: { id: STRANGER, username: "inconnu", globalName: "Inconnu" },
    [OWNER]: { id: OWNER, username: "patron", globalName: "Patron" },
  };
  const ctx = {
    app: {
      client: { user: { id: BOT }, users: { cache: new Map(Object.entries(users)), fetch: async (id) => users[id] ?? null } },
      messenger: { sendWithFiles: async (channel, text, files) => sent.push({ text, files }) },
    },
    message: {
      author: { id: MEMBER },
      channel: { id: "salon" },
      guild: guild ? { ...guild, members: { cache: new Map(Object.entries(members)), fetch: async (id) => members[id] ?? Promise.reject(new Error("absent")) } } : null,
      reference: replyTo ? { messageId: "800000000000000008" } : null,
      mentions: { repliedUser: replyTo ? users[replyTo] : null },
    },
    args,
    argv: args ? args.split(/\s+/) : [],
    user: { id: MEMBER, name: "membre" },
    reply: async (payload) => replies.push(payload),
    fail: async (text) => failed.push(text),
  };
  return { ctx, sent, replies, failed };
}

function mockFetch(t, handler) {
  const original = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    return handler(String(url));
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return requested;
}

const textOf = (payload) => (typeof payload === "string" ? payload : payload.text);

describe("couleur", () => {
  it("lit les codes à 3 ou 6 chiffres et nomme la couleur la plus proche", () => {
    assert.deepEqual(parseHexColor("#e10613"), { hex: "#E10613", red: 225, green: 6, blue: 19 });
    assert.deepEqual(parseHexColor("fff"), { hex: "#FFFFFF", red: 255, green: 255, blue: 255 });
    assert.equal(parseHexColor("#12345"), null);
    assert.equal(parseHexColor("rouge"), null);
    assert.equal(nearestColorName(225, 6, 19), "rouge");
    assert.equal(nearestColorName(0, 0, 0), "noir");
    assert.equal(nearestColorName(30, 90, 220), "bleu");
  });

  it("envoie un carré de la couleur en image, avec son code et son nom", async () => {
    const { ctx, sent, failed } = fakeContext({ args: "#e10613" });
    await command(utilityCommands, "couleur").run(ctx);
    assert.equal(failed.length, 0);
    assert.match(sent[0].text, /\*\*#E10613\*\* · rgb\(225, 6, 19\) · proche de « rouge »/);
    const meta = await sharp(sent[0].files[0].attachment).metadata();
    assert.deepEqual([meta.width, meta.height, meta.format], [256, 256, "png"]);
    const wrong = fakeContext({ args: "bleu" });
    await command(utilityCommands, "couleur").run(wrong.ctx);
    assert.match(wrong.failed[0], /Usage : couleur/);
  });
});

describe("id et âge du compte", () => {
  it("donne l'ID et la date de création, pour soi ou la personne à qui on répond", async () => {
    const self = fakeContext();
    await command(utilityCommands, "id").run(self.ctx);
    assert.match(textOf(self.replies[0]), /\*\*Membre\*\* · ID `200000000000000002` · compte créé le/);
    const replied = fakeContext({ replyTo: STRANGER });
    await command(utilityCommands, "age").run(replied.ctx);
    assert.match(textOf(replied.replies[0]), /\*\*Inconnu\*\* · ID `300000000000000003`/);
    const wrong = fakeContext({ args: "pasunid" });
    await command(utilityCommands, "id").run(wrong.ctx);
    assert.match(wrong.failed[0], /Mentionne quelqu'un/);
  });
});

describe("rôles et serveur", () => {
  const roles = new Map([
    [GUILD, { id: GUILD, name: "@everyone", position: 0, color: 0 }],
    ["1", { id: "1", name: "Modo", position: 5, color: 0xe10613 }],
    ["2", { id: "2", name: "Membre", position: 2, color: 0 }],
  ]);
  const member = { displayName: "Membre ici", user: { id: MEMBER }, joinedTimestamp: Date.UTC(2024, 0, 2), roles: { cache: roles } };

  it("liste les rôles du plus haut au plus bas, sans @everyone", async () => {
    const { ctx, replies } = fakeContext({ guild: { id: GUILD }, members: { [MEMBER]: member } });
    await command(utilityCommands, "roles").run(ctx);
    const card = replies[0].card;
    assert.deepEqual(card.sections[0].rows.map((row) => row.text), ["Modo", "Membre"]);
    assert.equal(card.sections[0].rows[0].meta, "#E10613");
    assert.match(card.subtitle, /2 rôles · plus haut : Modo/);
  });

  it("refuse hors serveur, ou pour quelqu'un qui n'y est pas", async () => {
    const outside = fakeContext();
    await command(utilityCommands, "roles").run(outside.ctx);
    assert.match(outside.failed[0], /seulement dans un serveur/);
    const absent = fakeContext({ guild: { id: GUILD }, args: `<@${STRANGER}>` });
    await command(utilityCommands, "roles").run(absent.ctx);
    assert.match(absent.failed[0], /pas sur ce serveur/);
  });

  it("résume le serveur sans aucun lien, même sans icône", async () => {
    const guild = { id: GUILD, name: "Salon Laque", description: "Le QG", memberCount: 1234, premiumSubscriptionCount: 7, premiumTier: "TIER_2", createdTimestamp: Date.UTC(2020, 4, 1), ownerId: OWNER, channels: { cache: new Map([["a", {}], ["b", {}]]) }, roles: { cache: roles }, emojis: { cache: new Map([["e", {}]]) }, iconURL: () => null };
    const { ctx, replies } = fakeContext({ guild, members: { [OWNER]: { displayName: "Le Patron", user: { id: OWNER } } } });
    await command(utilityCommands, "serveur").run(ctx);
    const card = replies[0].card;
    assert.equal(card.title, "Salon Laque");
    const rows = Object.fromEntries(card.sections[0].rows.map((row) => [row.badge, row.text]));
    assert.equal(rows.Membres, "1234");
    assert.equal(rows.Boosts, "7 · niveau 2");
    assert.equal(rows.Rôles, "2");
    assert.equal(rows.Propriétaire, "Le Patron");
    assert.equal(rows.Description, "Le QG");
    assert.doesNotMatch(replies[0].text, /https?:|discord\.gg/);
  });
});

describe("emoji en grand", () => {
  it("repère les emojis de serveur, sans doublon", () => {
    assert.deepEqual(emojisIn("salut <:yabujin:123456789012345678> et <a:feu:223456789012345678> <:yabujin:123456789012345678>"), [
      { animated: false, name: "yabujin", id: "123456789012345678" },
      { animated: true, name: "feu", id: "223456789012345678" },
    ]);
    assert.deepEqual(emojisIn("😀 rien de spécial"), []);
  });

  it("envoie l'emoji en fichier depuis le CDN de Discord, ou explique quoi faire", async (t) => {
    const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#e10613" } }).png().toBuffer();
    const requested = mockFetch(t, () => new Response(image, { status: 200, headers: { "content-type": "image/png" } }));
    const { ctx, sent } = fakeContext({ args: "<a:feu:223456789012345678>" });
    await command(utilityCommands, "emoji").run(ctx);
    assert.equal(sent[0].files[0].name, "feu.gif");
    assert.match(requested[0], /^https:\/\/cdn\.discordapp\.com\/emojis\/223456789012345678\.gif/);
    assert.doesNotMatch(sent[0].text, /https?:/);
    const none = fakeContext({ args: "😀" });
    await command(utilityCommands, "emoji").run(none.ctx);
    assert.match(none.failed[0], /emoji de serveur/);
  });
});

describe("outils réseau", () => {
  it("reconnaît un domaine, une IP, et ne confond pas un pseudo avec un domaine", () => {
    assert.equal(domainOf("https://Exemple.FR/page?x=1"), "exemple.fr");
    assert.equal(domainOf("exemple.fr."), "exemple.fr");
    assert.equal(domainOf("localhost"), null);
    assert.equal(domainOf("127.0.0.1"), null);
    assert.equal(domainOf("pas un domaine"), null);
    assert.equal(addressOf("1.1.1.1"), "1.1.1.1");
    assert.equal(addressOf("[2606:4700::1111]"), "2606:4700::1111");
    assert.equal(addressOf("1.1.1"), null);
    assert.equal(looksLikeDomain("google.com"), "google.com");
    assert.equal(looksLikeDomain("kuro.sable"), null);
    assert.equal(looksLikeDomain("https://kuro.sable"), "kuro.sable");
  });

  it("lit les données publiques du registre d'un domaine, sans le propriétaire", () => {
    const data = {
      status: ["client transfer prohibited", "active"],
      events: [{ eventAction: "registration", eventDate: "1997-09-15T04:00:00Z" }, { eventAction: "expiration", eventDate: "2028-09-14T04:00:00Z" }],
      nameservers: [{ ldhName: "NS1.EXEMPLE.FR" }],
      entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Registrar SAS"]]] }, { roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "Jean Dupont"]]] }],
    };
    const fields = Object.fromEntries(domainFields("exemple.fr", data));
    assert.equal(fields["Bureau d'enregistrement"], "Registrar SAS");
    assert.equal(fields["Créé le"], "15 septembre 1997");
    assert.equal(fields["Serveurs DNS"], "ns1.exemple.fr");
    assert.equal(fields.Statut, "transfer prohibited, active");
    assert.equal(JSON.stringify(fields).includes("Jean Dupont"), false);
  });

  it("lit le réseau d'une IP : organisation et pays d'enregistrement seulement", () => {
    const data = { name: "APNIC-LABS", handle: "1.1.1.0 - 1.1.1.255", country: "AU", type: "ASSIGNED PORTABLE", cidr0_cidrs: [{ v4prefix: "1.1.1.0", length: 24 }], entities: [{ roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "APNIC and Cloudflare DNS Resolver project"]]] }] };
    const fields = Object.fromEntries(addressFields("1.1.1.1", data, "one.one.one.one"));
    assert.equal(fields.Bloc, "1.1.1.0/24");
    assert.equal(fields["Pays d'enregistrement"], "AU");
    assert.equal(fields.Organisation, "APNIC and Cloudflare DNS Resolver project");
    assert.equal(fields["Nom inverse"], "one.one.one.one");
    assert.equal(Object.keys(fields).some((key) => /ville|latitude|position/i.test(key)), false);
  });

  it("trouve le bon registre dans l'annuaire officiel, le bloc le plus précis gagnant", () => {
    assert.equal(insideBlock("1.1.1.1", "1.0.0.0/8"), true);
    assert.equal(insideBlock("1.1.1.1", "2.0.0.0/8"), false);
    assert.equal(insideBlock("2606:4700::1111", "2600::/12"), true);
    assert.equal(insideBlock("2a00:1450::1", "2600::/12"), false);
    assert.equal(insideBlock("1.1.1.1", "2600::/12"), false);
    const services = [[["1.0.0.0/8"], ["http://large.example/", "https://large.example/rdap"]], [["1.1.0.0/16"], ["https://precis.example/rdap/"]]];
    assert.equal(serverFor(services, (block) => (insideBlock("1.1.1.1", block) ? Number(block.split("/")[1]) : false)), "https://precis.example/rdap/");
    assert.equal(serverFor(services, (block) => (insideBlock("9.9.9.9", block) ? 1 : false)), null);
  });

  it("interroge le registre trouvé et affiche le réseau d'une IP publique, sans lien", async (t) => {
    const requested = mockFetch(t, (url) => {
      if (url.endsWith("/ipv4.json")) return Response.json({ services: [[["1.0.0.0/8"], ["https://registre.example/rdap/"]]] });
      if (url === "https://registre.example/rdap/ip/1.1.1.1") return Response.json({ name: "APNIC-LABS", country: "AU", cidr0_cidrs: [{ v4prefix: "1.1.1.0", length: 24 }] });
      return new Response("introuvable", { status: 404 });
    });
    const { ctx, replies } = fakeContext({ args: "1.1.1.1" });
    await command(networkCommands, "ip").run(ctx);
    const fields = Object.fromEntries(replies[0].card.sections[0].rows.filter((row) => row.badge !== "·").map((row) => [row.badge, row.text.replace(/`/g, "")]));
    assert.equal(fields.Bloc, "1.1.1.0/24");
    assert.equal(fields["Pays d'enregistrement"], "AU");
    assert.ok(requested.includes("https://data.iana.org/rdap/ipv4.json"));
    assert.doesNotMatch(replies[0].text, /https?:/);
  });

  it("refuse les adresses privées sans rien demander à personne", async (t) => {
    const requested = mockFetch(t, () => new Response("{}"));
    for (const address of ["192.168.1.10", "127.0.0.1", "10.0.0.1"]) {
      const { ctx, failed } = fakeContext({ args: address });
      await command(networkCommands, "ip").run(ctx);
      assert.match(failed[0], /privée ou réservée/);
    }
    assert.equal(requested.length, 0);
  });

  it("whois choisit seul : IP ou domaine vers le registre, pseudo vers la fiche Discord", async () => {
    const calls = [];
    const whois = whoisCommand({ run: async (ctx) => calls.push(["fiche", ctx.args]) });
    const ip = command(networkCommands, "ip");
    const domain = command(networkCommands, "domaine");
    const originals = [ip.run, domain.run];
    ip.run = async (ctx) => calls.push(["ip", ctx.args]);
    domain.run = async (ctx) => calls.push(["domaine", ctx.args]);
    try {
      for (const args of ["1.1.1.1", "google.com", "kuro.sable", "matcha", `<@${STRANGER}>`, ""]) {
        await whois.run(fakeContext({ args }).ctx);
      }
    } finally {
      [ip.run, domain.run] = originals;
    }
    assert.deepEqual(calls, [["ip", "1.1.1.1"], ["domaine", "google.com"], ["fiche", "kuro.sable"], ["fiche", "matcha"], ["fiche", `<@${STRANGER}>`], ["fiche", ""]]);
  });
});
