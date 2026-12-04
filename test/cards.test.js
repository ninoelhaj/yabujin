import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import sharp from "sharp";
import { renderCard, PROFILE_THEMES, STILL_THEMES } from "../src/ui/cards.js";
import { RED, renderRougeCard } from "../src/ui/rouge-card.js";
import { GLYPHS, glyphForCommand, glyphForToast, glyphForWord } from "../src/ui/rouge-icons.js";
import { imageExtension } from "../src/ui/messenger.js";
import { view } from "../src/ui/views.js";

const CARD_LIMIT = 8 * 1024 * 1024;
const OFFLINE_COVER = "http://127.0.0.1/cover.png";
const context = { theme: "rouge", prefix: "yabujin ", profile: () => null, nameOf: () => "matcha", avatarOf: () => OFFLINE_COVER };

function item(title, seconds, name) {
  return {
    mode: "music",
    command: "play",
    track: { title, durationSeconds: seconds, url: "https://www.youtube.com/watch?v=x", thumbnail: OFFLINE_COVER },
    request: { kind: "search", value: title },
    requester: { id: "100000000000000009", name },
  };
}

async function landscape(card) {
  const image = await renderRougeCard(card, context);
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.hasAlpha, true);
  assert.equal(meta.width, 2400);
  assert.equal(meta.height, 1528);
  assert.ok(image.length <= CARD_LIMIT);
  const corner = await sharp(image).extract({ left: 0, top: 0, width: 4, height: 4 }).raw().toBuffer();
  assert.equal(corner[3], 0, "le fond autour des panneaux doit être transparent");
  assert.equal(imageExtension(image), "png");
  return image;
}

describe("thème rouge", () => {
  const current = item("Nuit blanche sur la ville — version longue", 254, "matcha");
  const next = ["Pluie de néons", "Sang d'encre", "Hiver 98", "Dernier métro"].map((title, index) => item(title, 180 + index * 20, "léa"));

  it("est le thème fixe par défaut et garde la fiche profil", () => {
    assert.ok(STILL_THEMES.has("rouge"));
    assert.ok(PROFILE_THEMES.has("rouge"));
    assert.equal(RED.core, "#e10613");
  });

  it("rend l'aide, la lecture, la file et l'état en paysage 2400×1528 sous la limite d'envoi", async () => {
    await landscape(view.help("yabujin ", true, 100).card);
    await landscape(view.nowPlaying(current, { volume: 60, pending: 4 }).card);
    await landscape(view.queue(current, next, 97, 60).card);
    await landscape(view.status({ uptime: 93_000, ping: 42, memory: 212, playing: true, queued: 4, volume: 60, whitelist: 12, blacklist: 2 }).card);
    await landscape(view.accessList("blacklist", [{ id: "100000000000000004", until: Date.now() + 3_600_000, reason: "spam" }, { id: "100000000000000005", until: null, reason: null }]).card);
  });

  it("rend une file très longue sans déborder", async () => {
    const many = Array.from({ length: 40 }, (_, index) => item(`Titre ${index} ${"très long ".repeat(index % 4)}`, 200 + index, `membre${index}`));
    await landscape(view.queue(current, many, 97, 60).card);
  });

  it("rend les notifications en bandeau transparent", async () => {
    for (const payload of [view.queued(next[0], 2), view.error("Lien refusé : ce site n'est pas pris en charge.")]) {
      const image = await renderCard(payload.card, context);
      const meta = await sharp(image).metadata();
      assert.equal(meta.format, "png");
      assert.ok(meta.width >= 1120 && meta.width <= 2160);
      assert.ok(meta.height < 800);
      assert.ok(image.length <= CARD_LIMIT);
      assert.equal(meta.hasAlpha, true);
    }
  });

  it("donne une icône dédiée à chaque commande de l'aide", () => {
    const commands = view.help("yabujin ", true, 100).card.sections.flatMap((section) => section.rows.map((row) => row.command.slice("yabujin ".length)));
    for (const command of commands) {
      const name = glyphForCommand(command);
      assert.ok(GLYPHS[name], command);
      assert.notEqual(name, "terminal", command);
    }
  });

  it("associe les libellés et les bandeaux à des icônes existantes", () => {
    assert.equal(glyphForWord("Volume"), "volume");
    assert.equal(glyphForWord("Ping"), "bolt");
    assert.equal(glyphForWord("Demandé par"), "user");
    assert.equal(glyphForWord("inconnu", "info"), "info");
    assert.ok(GLYPHS[glyphForToast("queue")]);
    assert.equal(glyphForToast("absent"), "info");
  });

  it("donne aux cartes de quoi chercher la vraie pochette d'album", () => {
    const track = { title: "Givre - Nuit blanche", song: "Nuit blanche", artist: "Givre", durationSeconds: 254, thumbnail: OFFLINE_COVER, url: "https://www.youtube.com/watch?v=x" };
    const playing = { ...current, track };
    assert.deepEqual(view.nowPlaying(playing, { volume: 60, pending: 0 }).card.albumHint, { title: "Givre - Nuit blanche", song: "Nuit blanche", artist: "Givre", duration: 254, live: false });
    assert.equal(view.queue(playing, next, 30, 60).card.albumHint.artist, "Givre");
    assert.equal(view.nowPlaying({ ...playing, track: { ...track, isLive: true } }, { volume: 60, pending: 0 }).card.albumHint.live, true);
  });

  it("passe la pochette au bandeau d'ajout et les avatars à la file", () => {
    assert.equal(view.queued(next[0], 2).card.thumbnail, OFFLINE_COVER);
    const rows = view.queue(current, next, 30, 60).card.sections[0].rows;
    assert.equal(rows[0].thumbnail, OFFLINE_COVER);
    assert.equal(rows[0].user, "100000000000000009");
  });

  it("montre les vraies images jointes aux notes, même si un fichier manque", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "yabujin-notes-"));
    try {
      await sharp({ create: { width: 640, height: 400, channels: 3, background: "#3a7bd5" } }).png().toFile(path.join(folder, "a.png"));
      const notes = [
        { text: "avec image", authorName: "léa", at: Date.now() - 60_000, images: [{ file: "a.png" }, { file: "absente.png" }] },
        { text: "sans image", authorName: "sam", at: Date.now(), images: [] },
      ];
      const payload = view.noteList("100000000000000001", "matcha", notes, "yabujin ", (file) => path.join(folder, file));
      assert.deepEqual(payload.card.sections[0].rows[0].images, [path.join(folder, "a.png"), path.join(folder, "absente.png")]);
      await landscape(payload.card);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});