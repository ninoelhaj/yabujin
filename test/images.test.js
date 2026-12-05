import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import sharp from "sharp";
import { IMAGE_SLOTS, ImageError, ImageStore, MAX_IMAGE_BYTES } from "../src/images.js";
import { temporaryFolder } from "./helpers.js";

async function picture(width, height, { alpha = false, format = "png", exif = false } = {}) {
  const base = sharp({ create: { width, height, channels: alpha ? 4 : 3, background: alpha ? { r: 225, g: 6, b: 19, alpha: 0.5 } : { r: 225, g: 6, b: 19 } } });
  const encoded = format === "jpeg" ? base.jpeg() : base.png();
  return (exif ? encoded.withMetadata({ exif: { IFD0: { Copyright: "secret", Artist: "quelqu'un" } } }) : encoded).toBuffer();
}

function storeIn(t) {
  const root = temporaryFolder(t);
  const changed = [];
  const store = new ImageStore({ root, oldDir: path.join(root, "anciennes"), onChange: (slot) => changed.push(slot.id) });
  return { root, store, changed };
}

describe("images du bot", () => {
  it("couvre chaque image utilisée par le bot, sans doublon", () => {
    const ids = IMAGE_SLOTS.map((slot) => slot.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes("emblem") && ids.includes("emoji") && ids.includes("prunier"));
  });

  it("enregistre une image, retire les métadonnées et prévient le bot", async (t) => {
    const { root, store, changed } = storeIn(t);
    const saved = await store.save("pochette", await picture(3000, 2000, { format: "jpeg", exif: true }));
    assert.deepEqual([saved.width, saved.height], [1500, 1000]);
    const written = readFileSync(path.join(root, "assets", "pp", "pochette.png"));
    const meta = await sharp(written).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.exif, undefined);
    assert.deepEqual(changed, ["pochette"]);
  });

  it("met l'emoji au carré 128 sur fond transparent et signale l'absence de transparence", async (t) => {
    const { root, store } = storeIn(t);
    const saved = await store.save("emoji", await picture(300, 120));
    assert.deepEqual([saved.width, saved.height], [128, 128]);
    assert.match(saved.warnings.join(" "), /transparence/);
    const meta = await sharp(readFileSync(path.join(root, "assets", "pp", "emoji-yabujin.png"))).metadata();
    assert.equal(meta.hasAlpha, true);
  });

  it("recadre à la taille de l'ancienne quand il le faut", async (t) => {
    const { root, store } = storeIn(t);
    mkdirSync(path.join(root, "assets", "pp"), { recursive: true });
    writeFileSync(path.join(root, "assets", "pp", "scene.png"), await picture(1280, 720));
    const saved = await store.save("scene", await picture(800, 800));
    assert.deepEqual([saved.width, saved.height], [1280, 720]);
    assert.match(saved.warnings.join(" "), /recadrée en 1280 × 720/);
  });

  it("refuse ce qui n'est pas une image, une image vide ou trop lourde, et une place inconnue", async (t) => {
    const { store } = storeIn(t);
    await assert.rejects(store.save("pochette", Buffer.from("bonjour")), ImageError);
    await assert.rejects(store.save("pochette", Buffer.alloc(0)), /vide/);
    await assert.rejects(store.save("pochette", Buffer.alloc(MAX_IMAGE_BYTES + 1)), /trop lourde/);
    await assert.rejects(store.save("../../etc", await picture(64, 64)), /inconnue/);
    await assert.rejects(store.save("pochette", await picture(8, 8)), /trop petite/);
  });

  it("garde l'ancienne version et sait y revenir, dans les deux sens", async (t) => {
    const { root, store } = storeIn(t);
    const file = path.join(root, "assets", "pp", "banniere.png");
    await store.save("banniere", await picture(400, 200));
    await store.save("banniere", await picture(600, 200));
    assert.equal((await sharp(readFileSync(file)).metadata()).width, 600);
    await store.restore("banniere");
    assert.equal((await sharp(readFileSync(file)).metadata()).width, 400);
    await store.restore("banniere");
    assert.equal((await sharp(readFileSync(file)).metadata()).width, 600);
    const listed = (await store.list()).find((slot) => slot.id === "banniere");
    assert.equal(listed.exists, true);
    assert.ok(listed.olds >= 1);
  });

  it("revient à la bonne version même après plusieurs envois dans la même seconde", async (t) => {
    const { root, store } = storeIn(t);
    const file = path.join(root, "assets", "pp", "banniere.png");
    for (const width of [300, 400, 500, 600]) {
      await store.save("banniere", await picture(width, 200));
    }
    await store.restore("banniere");
    assert.equal((await sharp(readFileSync(file)).metadata()).width, 500);
    await store.restore("banniere");
    assert.equal((await sharp(readFileSync(file)).metadata()).width, 600);
  });

  it("ne garde que 5 anciennes versions par image", async (t) => {
    const { root, store } = storeIn(t);
    for (let index = 0; index < 8; index += 1) {
      await store.save("logo", await picture(100 + index, 100));
    }
    assert.equal(readdirSync(path.join(root, "anciennes")).filter((name) => name.startsWith("logo-")).length, 5);
  });

  it("dit qu'il n'y a rien à remettre et fait un aperçu léger", async (t) => {
    const { store } = storeIn(t);
    await assert.rejects(store.restore("grues"), /Aucune ancienne/);
    await assert.rejects(store.preview("grues"), /absente/);
    await store.save("grues", await picture(2000, 1200));
    const preview = await sharp(await store.preview("grues")).metadata();
    assert.equal(preview.format, "webp");
    assert.ok(preview.width <= 480);
  });
});
