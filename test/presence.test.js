import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FIELDS } from "../src/dashboard/settings-schema.js";
import { statusEmoji } from "../src/presence.js";

describe("emoji du statut", () => {
  it("garde le sang par défaut et accepte un emoji normal", () => {
    assert.equal(statusEmoji(""), "🩸");
    assert.equal(statusEmoji(undefined), "🩸");
    assert.equal(statusEmoji("🔥"), "🔥");
    assert.equal(statusEmoji(" ❤️ "), "❤️");
  });

  it("lit un emoji de serveur écrit <:nom:id>, animé ou non", () => {
    assert.deepEqual(statusEmoji("<:yabujin:123456789012345678>"), { id: "123456789012345678", name: "yabujin", animated: false });
    assert.deepEqual(statusEmoji("<a:yabujin:123456789012345678>"), { id: "123456789012345678", name: "yabujin", animated: true });
  });

  it("refuse du texte ou un emoji mal écrit et revient au sang", () => {
    for (const value of ["yabujin", ":yabujin:", "<:yabujin:12>", "<:a:123456789012345678>", "🔥 feu"]) {
      assert.equal(statusEmoji(value), "🩸", value);
    }
  });

  it("valide la même chose dans les réglages du dashboard", () => {
    const field = FIELDS.find((entry) => entry.key === "PRESENCE_EMOJI");
    assert.ok(field);
    for (const value of ["🩸", "🔥", "<:yabujin:123456789012345678>", "<a:yabujin:123456789012345678>"]) assert.match(value, field.pattern);
    for (const value of ["yabujin", "<:yabujin:12>", "🔥 feu"]) assert.doesNotMatch(value, field.pattern);
  });
});
