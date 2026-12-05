import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import sharp from "sharp";
import { segmentsFrom } from "../src/ui/draw.js";
import { closeLaque, laqueAvailable, modelOf, renderLaqueCard } from "../src/ui/laque/engine.js";
import { view } from "../src/ui/views.js";

const context = { theme: "laque", prefix: "yabujin ", profile: () => null, nameOf: () => "matcha", avatarOf: () => null };
const browser = laqueAvailable();

after(() => closeLaque());

describe("thème laque", () => {
  it("découpe le Markdown en morceaux sûrs, sans jamais produire de HTML", () => {
    assert.deepEqual(segmentsFrom("**gras** <@100000000000000001> `3:21` <img src=x>", context), [
      { bold: [{ text: "gras" }] },
      { text: " " },
      { mention: "matcha" },
      { text: " " },
      { code: "3:21" },
      { text: " <img src=x>" },
    ]);
  });

  it("choisit la bonne mise en page pour chaque carte", async () => {
    assert.equal((await modelOf(view.help("yabujin ", true, 100).card, context)).layout, "help");
    assert.equal((await modelOf(view.error("Lien refusé").card, context)).layout, "toast");
    assert.equal((await modelOf(view.status({ uptime: 93_000, ping: 42, memory: 212, playing: false, queued: 0, volume: 60, whitelist: 2, blacklist: 0 }).card, context)).layout, "generic");
    const names = await modelOf(view.prevnames("100000000000000001", [{ kind: "username", scope: "", scopeName: null, value: "matcha", firstSeen: Date.now() - 1000, lastSeen: Date.now() }]).card, context);
    assert.equal(names.title.includes("<@"), false, "les mentions du titre sont résolues en @pseudo");
    assert.equal(names.title, "@matcha");
  });

  it("ne pose du HTML que pour ses propres icônes", () => {
    const page = readFileSync(new URL("../src/ui/laque/page.js", import.meta.url), "utf8");
    assert.equal(page.match(/innerHTML/g)?.length, 1);
    assert.match(page, /holder\.innerHTML = `<svg viewBox="0 0 24 24"/);
    assert.match(page, /textContent = String\(text\)/);
  });

  it("dessine une carte fixe en PNG transparent et une notification animée", { skip: !browser && "Edge ou Chrome absent" }, async () => {
    const help = await renderLaqueCard(view.help("yabujin ", true, 100).card, context, { animated: false });
    const still = await sharp(help).metadata();
    assert.equal(still.format, "png");
    assert.equal(still.width, 1500);
    assert.equal(still.height, 955);
    const corner = await sharp(help).extract({ left: 0, top: 0, width: 4, height: 4 }).raw().toBuffer();
    assert.equal(corner[3], 0);
    const toast = await renderLaqueCard(view.error("Lien refusé : <b>pas</b> de HTML").card, context, { animated: true });
    const moving = await sharp(toast, { animated: true }).metadata();
    assert.equal(moving.format, "webp");
    assert.ok(moving.pages >= 30, `images : ${moving.pages}`);
    assert.ok(toast.length < 8 * 1024 * 1024);
  });
});
