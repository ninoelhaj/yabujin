import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, Collection } from "@lng2004/discord.js-selfbot-v13";
import { FIELDS } from "../src/dashboard/settings-schema.js";
import { Presence, statusEmoji } from "../src/presence.js";

const YABUJIN = { id: null, name: "emojiyabujin", animated: false };

async function sentEmoji({ emoji, premiumType = 2, emojis = [] }) {
  const notices = [];
  let sent = null;
  const client = new Client();
  client.user = { id: "111111111111111111", premiumType, displayAvatarURL: () => null, setPresence: (presence) => { sent = presence; } };
  Object.defineProperty(client, "emojis", { value: { cache: new Collection(emojis.map((entry) => [entry.id, entry])) } });
  const presence = new Presence({
    client,
    emoji,
    status: "online",
    prefix: "+",
    stats: () => ({ guilds: 1, groups: 0, played: 0, since: Date.now() }),
    onNotice: (text) => notices.push(text),
  });
  await presence.start();
  presence.stop();
  client.destroy();
  return { emoji: sent.activities[0].emoji, notices };
}

describe("emoji du statut", () => {
  it("prend l'emoji Yabujin par défaut et accepte un emoji normal", () => {
    assert.deepEqual(statusEmoji(""), YABUJIN);
    assert.deepEqual(statusEmoji(undefined), YABUJIN);
    assert.equal(statusEmoji("🔥"), "🔥");
    assert.equal(statusEmoji(" ❤️ "), "❤️");
  });

  it("lit un emoji de serveur écrit <:nom:id>, animé ou non, ou :nom:", () => {
    assert.deepEqual(statusEmoji("<:yabujin:123456789012345678>"), { id: "123456789012345678", name: "yabujin", animated: false });
    assert.deepEqual(statusEmoji("<a:yabujin:123456789012345678>"), { id: "123456789012345678", name: "yabujin", animated: true });
    assert.deepEqual(statusEmoji(":yabujin:"), { id: null, name: "yabujin", animated: false });
  });

  it("refuse du texte ou un emoji mal écrit et revient à l'emoji Yabujin", () => {
    for (const value of ["yabujin", "<:yabujin:12>", "<:a:123456789012345678>", "🔥 feu", ":a:"]) {
      assert.deepEqual(statusEmoji(value), YABUJIN, value);
    }
  });

  it("retrouve l'emoji :nom: dans les serveurs du compte", async () => {
    const { emoji, notices } = await sentEmoji({ emoji: "", emojis: [{ id: "222222222222222222", name: "emojiyabujin", animated: true }] });
    assert.equal(emoji.id, "222222222222222222");
    assert.equal(emoji.name, "emojiyabujin");
    assert.equal(emoji.animated, true);
    assert.deepEqual(notices, []);
  });

  it("revient au sang si l'emoji est introuvable ou sans Nitro", async () => {
    const missing = await sentEmoji({ emoji: ":emojiyabujin:" });
    assert.equal(missing.emoji.name, "🩸");
    assert.match(missing.notices[0], /introuvable/);
    const free = await sentEmoji({ emoji: ":emojiyabujin:", premiumType: 0, emojis: [{ id: "222222222222222222", name: "emojiyabujin" }] });
    assert.equal(free.emoji.name, "🩸");
    assert.match(free.notices[0], /Nitro/);
  });

  it("valide la même chose dans les réglages du dashboard", () => {
    const field = FIELDS.find((entry) => entry.key === "PRESENCE_EMOJI");
    assert.ok(field);
    assert.equal(field.default, ":emojiyabujin:");
    for (const value of ["🩸", "🔥", ":emojiyabujin:", "<:yabujin:123456789012345678>", "<a:yabujin:123456789012345678>"]) assert.match(value, field.pattern);
    for (const value of ["yabujin", "<:yabujin:12>", "🔥 feu"]) assert.doesNotMatch(value, field.pattern);
  });
});
