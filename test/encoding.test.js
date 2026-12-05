import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { EncodingError, asciiCodes, caesar, codeBlock, decodeLayers, encodingCommands, fromBase64, fromBinary, fromHex, fromMorse, hashes, rot13, toBase64, toBinary, toHex, toMorse, unicodeReport, unmask, urlDecode, urlEncode } from "../src/commands/encoding.js";
import { imitationOf, inspectLink, linkCommands, parseLink, registrable, snowflakeInfo } from "../src/commands/links.js";

const command = (list, name) => list.find((entry) => entry.names.includes(name));

function fakeContext(args, extra = {}) {
  const replies = [];
  const failed = [];
  const files = [];
  const ctx = {
    args,
    argv: args ? args.trim().split(/\s+/) : [],
    app: { client: { guilds: { cache: new Map() }, users: { cache: new Map() }, channels: { cache: new Map() } }, messenger: { sendWithFiles: async (channel, text, list) => files.push({ text, list }) } },
    message: { channel: { id: "salon" }, author: { id: "200000000000000002" } },
    reply: async (payload) => replies.push(payload),
    fail: async (text) => failed.push(text),
    ...extra,
  };
  return { ctx, replies, failed, files };
}

describe("encodage", () => {
  it("encode et décode base64, hexadécimal et binaire, accents compris", () => {
    const text = "Été à Kyōto 🍵";
    assert.equal(fromBase64(toBase64(text)), text);
    assert.equal(fromHex(toHex(text)), text);
    assert.equal(fromBinary(toBinary(text)), text);
    assert.equal(toHex("ab"), "61 62");
    assert.equal(toBinary("A"), "01000001");
    assert.equal(fromHex("0x48 65 6c 6c 6f"), "Hello");
    assert.equal(fromBase64("aGVsbG8gbW9uZGU"), "hello monde");
  });

  it("refuse ce qui n'est pas valide, ou qui ne donne pas du texte", () => {
    assert.throws(() => fromBase64("pas du base64 !"), EncodingError);
    assert.throws(() => fromBase64(Buffer.from([0, 1, 2, 255, 254, 253]).toString("base64")), /pas du texte lisible/);
    assert.throws(() => fromHex("abc"), EncodingError);
    assert.throws(() => fromBinary("0101"), EncodingError);
    assert.throws(() => urlDecode("%E0%A4%A"), EncodingError);
    assert.throws(() => fromMorse("bonjour"), EncodingError);
  });

  it("gère morse, ROT13, César et encodage d'adresse", () => {
    assert.equal(toMorse("SOS été"), "... --- ... / . - .");
    assert.equal(fromMorse("... --- ... / . - ."), "sos ete");
    assert.equal(rot13("Bonjour"), "Obawbhe");
    assert.equal(rot13(rot13("Bonjour")), "Bonjour");
    assert.equal(caesar("abc xyz", 3), "def abc");
    assert.equal(caesar("def", -3), "abc");
    assert.equal(urlEncode("a b&c=é"), "a%20b%26c%3D%C3%A9");
    assert.equal(urlDecode("a+b%20c"), "a b c");
    assert.match(asciiCodes("A b"), /^A 65 · ␣ 32 · b 98$/);
  });

  it("décode tout seul plusieurs couches, et dit quand il ne reconnaît rien", () => {
    const layered = toBase64(toHex("message secret"));
    const layers = decodeLayers(layered);
    assert.deepEqual(layers.map((layer) => layer.kind), ["base64", "hexadécimal"]);
    assert.equal(layers.at(-1).value, "message secret");
    assert.equal(decodeLayers(toBinary("ok cool")).at(-1).value, "ok cool");
    assert.equal(decodeLayers("bonjour tout le monde").length, 0);
  });

  it("démasque les polices fantaisie, petites capitales, invisibles et zalgo, sans toucher aux accents", () => {
    const hidden = String.fromCharCode(0x200b);
    const result = unmask(`ʏᴀʙᴜᴊɪɴ 𝓶𝓪𝓽𝓬𝓱𝓪 z̷̢̛a̵l̸g̶o̷ s${hidden}ecret café`);
    assert.equal(result.text, "yabujin matcha zalgo secret café");
    assert.equal(result.changed, true);
    assert.equal(unmask("rien à voir").changed, false);
  });

  it("repère les écritures mélangées d'un texte déguisé", () => {
    const report = unicodeReport("pаypal");
    assert.deepEqual(report.mixed, ["latin", "cyrillique"]);
    assert.match(report.lines[1], /U\+0430\s+cyrillique/);
    assert.equal(unicodeReport("paypal").mixed, null);
  });

  it("calcule les empreintes connues", () => {
    const values = Object.fromEntries(hashes("abc"));
    assert.equal(values.MD5, "900150983cd24fb0d6963f7d28e17f72");
    assert.equal(values["SHA-256"], "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("affiche tout résultat en bloc de code : lien pas cliquable, aucun accent grave pour en sortir", async () => {
    assert.equal(codeBlock("a```b"), "```\naˋˋˋb\n```");
    const piege = toBase64("https://grabify.link/piege @everyone");
    const { ctx, replies } = fakeContext(piege);
    await command(encodingCommands, "decode").run(ctx);
    assert.match(replies[0].text, /^\*\*Décodé en 1 couche\*\*[^\n]*\n```\nCouches : base64\nRésultat : https:\/\/grabify\.link\/piege @everyone\n```$/);
    assert.equal(replies[0].card.kicker, "Décodage");
    assert.ok(replies[0].card.sections[0].rows.some((row) => row.text.includes("grabify.link")));
    const long = codeBlock("x".repeat(5000));
    assert.ok(long.length < 1800);
  });

  it("explique l'usage quand on ne donne rien, et refuse proprement une entrée invalide", async () => {
    const empty = fakeContext("");
    await command(encodingCommands, "b64").run(empty.ctx);
    assert.match(empty.failed[0], /Usage : b64/);
    const wrong = fakeContext("zz");
    await command(encodingCommands, "hexd").run(wrong.ctx);
    assert.match(wrong.failed[0], /pas de l'hexadécimal/);
    const brute = fakeContext("Obawbhe");
    await command(encodingCommands, "cesar").run(brute.ctx);
    assert.match(brute.replies[0].text, /\+13 : Bonjour/);
    assert.ok(brute.replies[0].card.sections[0].rows.length > 0);
  });
});

describe("vérification de liens sans les ouvrir", () => {
  const verdictOf = (text, options) => inspectLink(parseLink(text), options);

  it("repère les liens de traçage d'IP, les raccourcis, les faux sites et les @ piégés", () => {
    assert.equal(verdictOf("https://grabify.link/ABC").verdict, "dangereux");
    assert.equal(verdictOf("iplogger.org/2abc").verdict, "dangereux");
    assert.match(verdictOf("bit.ly/xyz").doubt.join(" "), /raccourcisseur/);
    assert.match(verdictOf("dlscord-nitro.gift/claim").danger.join(" "), /imite « discord »/);
    assert.match(verdictOf("steamcommunlty.com/tradeoffer").danger.join(" "), /imite « steamcommunity »/);
    assert.match(verdictOf("paypa1.com").danger.join(" "), /imite « paypal »/);
    assert.match(verdictOf("https://discord.com@evil.example/login").danger.join(" "), /un @ dans l'adresse/);
    assert.match(verdictOf("https://xn--dscord-6ve.com").danger.join(" "), /punycode/);
  });

  it("ne signale rien sur les vrais sites, ni « non chiffré » pour un lien tapé sans https", () => {
    for (const link of ["discord.com/channels/@me", "https://www.youtube.com/watch?v=x", "wikipedia.org", "exemple.fr"]) {
      assert.equal(verdictOf(link).verdict, "rien de louche vu", link);
    }
    assert.match(verdictOf("http://exemple.fr").doubt.join(" "), /http sans s/);
    assert.equal(imitationOf("discord"), null);
    assert.equal(imitationOf("blog"), null);
  });

  it("tient compte de l'âge du site trouvé au registre", () => {
    const now = Date.UTC(2026, 11, 5);
    assert.match(verdictOf("nouveau-site.fr", { registered: now - 3 * 86_400_000, now }).danger.join(" "), /créé il y a 3 jours/);
    assert.equal(verdictOf("vieux-site.fr", { registered: Date.UTC(2010, 0, 1), now }).verdict, "rien de louche vu");
  });

  it("trouve le domaine enregistré, même derrière un sous-domaine", () => {
    assert.equal(registrable("a.b.exemple.fr"), "exemple.fr");
    assert.equal(registrable("shop.exemple.co.uk"), "exemple.co.uk");
    assert.equal(parseLink("pas un lien"), null);
    assert.equal(parseLink("12345"), null);
  });

  it("la commande url n'ouvre jamais le lien : elle ne demande que le registre", async (t) => {
    const original = globalThis.fetch;
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      if (String(url).endsWith("/dns.json")) return Response.json({ services: [[["fr"], ["https://registre.example/"]]] });
      if (String(url).includes("/domain/")) return Response.json({ events: [{ eventAction: "registration", eventDate: new Date(Date.now() - 2 * 86_400_000).toISOString() }] });
      return new Response("non", { status: 404 });
    };
    t.after(() => {
      globalThis.fetch = original;
    });
    const { ctx, replies } = fakeContext("https://piege-nitro.fr/cadeau?id=1");
    await command(linkCommands, "url").run(ctx);
    assert.equal(asked.some((url) => url.includes("piege-nitro.fr/cadeau")), false);
    assert.ok(asked.every((url) => url.startsWith("https://data.iana.org/") || url.startsWith("https://registre.example/")));
    assert.match(replies[0].text, /Lien dangereux/);
    assert.match(replies[0].text, /créé il y a 2 jours/);
    assert.match(replies[0].text, /```/);
    assert.equal(replies[0].card.tone, "error");
  });
});

describe("invitations, ID et QR code", () => {
  it("décode un ID Discord en date exacte", () => {
    const info = snowflakeInfo("175928847299117063");
    assert.equal(new Date(info.time).toISOString(), "2016-04-30T11:18:25.796Z");
    assert.equal(snowflakeInfo("123"), null);
    assert.equal(snowflakeInfo("999999999999999999999"), null);
  });

  it("montre le serveur derrière une invitation sans le rejoindre", async () => {
    const asked = [];
    const { ctx, replies } = fakeContext("https://discord.gg/abcDEF");
    ctx.app.client.fetchInvite = async (code) => {
      asked.push(code);
      return { guild: { id: "175928847299117063", name: "Serveur Test" }, memberCount: 1500, presenceCount: 300, channel: { name: "accueil" }, expiresTimestamp: null };
    };
    await command(linkCommands, "invite").run(ctx);
    assert.deepEqual(asked, ["abcDEF"]);
    assert.match(replies[0].text, /Serveur : Serveur Test/);
    assert.match(replies[0].text, /Membres : 1500 \(300 en ligne\)/);
    assert.match(replies[0].text, /le bot n'a pas rejoint le serveur/);
    assert.equal(replies[0].card.kicker, "Invitation");
    const dead = fakeContext("discord.gg/mort");
    dead.ctx.app.client.fetchInvite = async () => { throw new Error("Unknown Invite"); };
    await command(linkCommands, "invite").run(dead.ctx);
    assert.match(dead.failed[0], /invalide ou expirée/);
  });

  it("fabrique un QR code en image PNG", async () => {
    const { ctx, files } = fakeContext("yabujin coffre");
    await command(linkCommands, "qr").run(ctx);
    const meta = await sharp(files[0].list[0].attachment).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.width, 512);
    const tooLong = fakeContext("x".repeat(1000));
    await command(linkCommands, "qr").run(tooLong.ctx);
    assert.match(tooLong.failed[0], /trop long/);
  });
});
