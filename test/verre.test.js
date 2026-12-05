import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import sharp from "sharp";
import { createRouter } from "../src/router.js";
import { AccessControl } from "../src/security/access.js";
import { SpamGuard } from "../src/security/guard.js";
import { laqueAvailable } from "../src/ui/laque/engine.js";
import { closeVerre, renderVerreCard } from "../src/ui/verre-noir/engine.js";
import { scopedCard, visualCommand } from "../src/ui/verre-noir/scope.js";
import { view } from "../src/ui/views.js";
import { MEMBER, OWNER, temporaryDatabase } from "./helpers.js";

const context = { theme: "verre-noir", prefix: "yabujin ", profile: () => null, nameOf: () => "matcha", avatarOf: () => null };
const browser = laqueAvailable();
const posters = new URL("../assets/verre-noir/", import.meta.url);

after(() => closeVerre());

function track(title) {
  return { mode: "music", command: "play", track: { title, durationSeconds: 254, url: "https://www.youtube.com/watch?v=x", thumbnail: null }, request: { kind: "search", value: title }, requester: { id: "req1", name: "matcha" } };
}

function routerWith(t, run) {
  const { db } = temporaryDatabase(t);
  const access = new AccessControl({ ownerIds: [OWNER], db });
  access.allow(MEMBER, OWNER);
  const guard = new SpamGuard({ cooldownMs: 0, burstLimit: 10, burstWindowMs: 10_000, muteSeconds: 60, strikesBeforeBan: 3, autoBanHours: 24, globalPerTenSeconds: 100, minuteLimit: 50, repeatLimit: 5, repeatWindowMs: 60_000 });
  const commands = [
    { names: ["help", "aide"], run },
    { names: ["play", "p"], run },
    { names: ["stop"], owner: true, run },
  ];
  const config = { prefixLower: "yabujin", commandPrefix: "yabujin ", allowedGuildIds: [], replyTheme: "verre-noir", replyStyle: "image", discretion: { deleteCommands: false, replySeconds: 1, errorSeconds: 1 } };
  const route = createRouter({ config, access, guard, screen: { event() {} }, fleet: null, report() {} }, commands);
  const worker = { client: { channels: { cache: new Map() } }, messenger: { remove() {}, send: async () => null }, player: { removeBy: () => 0, removeRecentBy: () => 0 } };
  return (author, content) => route({ content, author: { id: author, bot: false, username: "u", globalName: null }, member: null, channelId: "700000000000000007", channel: { type: "DM", sendTyping: async () => {} }, guild: null, guildId: null, attachments: new Map(), webhookId: null }, worker);
}

describe("thème verre noir", () => {
  it("laisse la carte telle quelle hors d'une commande", () => {
    const card = view.error("Lien refusé").card;
    assert.equal(scopedCard(card, "Lien refusé", []), card);
  });

  it("dit à la carte quelle commande l'a demandée", async () => {
    const card = view.error("Lien refusé").card;
    const scoped = await visualCommand.run({ name: "play", available: ["play"] }, async () => scopedCard(card, "Lien refusé", []));
    assert.equal(scoped.invoked, "play");
    assert.deepEqual(scoped.available, ["play"]);
  });

  it("met l'image seule de pp en carte, sans inventer de carte pour du texte brut", async () => {
    const media = Buffer.from([1, 2, 3]);
    const picture = await visualCommand.run({ name: "pp" }, async () => scopedCard(null, "Avatar de matcha", [{ attachment: media }]));
    assert.equal(picture.kind, "media");
    assert.equal(picture.media, media);
    assert.equal(await visualCommand.run({ name: "play" }, async () => scopedCard(null, "texte", [{ attachment: media }])), null);
  });

  it("lance chaque commande dans sa portée, et l'aide d'un membre ne montre pas les commandes owner", async (t) => {
    const seen = [];
    const send = routerWith(t, () => seen.push(visualCommand.getStore()));
    await send(MEMBER, "yabujin p nuit blanche");
    await send(MEMBER, "yabujin aide");
    await send(OWNER, "yabujin help");
    assert.equal(seen[0].name, "play");
    assert.equal(seen[0].available, undefined);
    assert.deepEqual(seen[1].available, ["help", "play"]);
    assert.deepEqual(seen[2].available, ["help", "play", "stop"]);
  });

  it("ne pose du HTML que pour ses propres icônes, n'ouvre aucun lien et ne titre « Commande refusée » que les vraies erreurs", () => {
    const page = readFileSync(new URL("../src/ui/verre-noir/page.js", import.meta.url), "utf8");
    assert.equal(page.match(/innerHTML/g)?.length, 1);
    assert.match(page, /node\.textContent = String\(text\)/);
    assert.doesNotMatch(page, /href|fetch\(|XMLHttpRequest|\/\/ |\/\*/);
    assert.match(page, /const refused = model\.tone === "error" && model\.kind === "toast";/);
  });

  it("a une affiche pour chaque commande annoncée", { skip: !existsSync(posters) && "affiches absentes (gardées hors du dépôt)" }, () => {
    const catalog = readFileSync(new URL("../src/ui/verre-noir/catalog.js", import.meta.url), "utf8");
    const keys = JSON.parse(/const posterKeys = new Set\((\[[^\]]*\])\)/.exec(catalog)[1]);
    assert.ok(keys.length >= 20);
    for (const key of keys) assert.ok(existsSync(new URL(`${key}.webp`, posters)), key);
  });

  it("dessine une carte de lecture et une carte d'erreur en WebP de 1 280 px", { skip: !browser && "Edge ou Chrome absent" }, async () => {
    const playing = await renderVerreCard({ ...view.nowPlaying(track("Nuit blanche"), { volume: 60, pending: 2 }).card, invoked: "play" }, context);
    const refused = await renderVerreCard({ ...view.error("Lien refusé : ce site n'est pas pris en charge.").card, invoked: "play" }, context);
    for (const image of [playing, refused]) {
      const meta = await sharp(image).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.width, 1280);
    }
    assert.ok((await sharp(playing).metadata()).height > (await sharp(refused).metadata()).height);
  });
});
