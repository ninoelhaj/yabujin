import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Player, joinRefusal } from "../src/player.js";

function idlePlayer(streamer = {}) {
  return new Player({
    streamer,
    resolver: {},
    media: {},
    limits: { defaultVolume: 60, maxQueue: 5, idleLeaveSeconds: 60, maxTrackMinutes: 180 },
    hooks: {},
    encoder: {},
  });
}

describe("entrée dans un salon vocal", () => {
  it("dit tout de suite pourquoi il ne peut pas entrer", () => {
    assert.match(joinRefusal({ guild: {}, joinable: false, full: true }), /plein/);
    assert.match(joinRefusal({ guild: {}, joinable: false, full: false }), /permission/);
    assert.equal(joinRefusal({ guild: {}, joinable: true }), null);
  });

  it("laisse passer les appels privés et les salons dont les droits sont inconnus", () => {
    assert.equal(joinRefusal({ type: "GROUP_DM" }), null);
    const unknown = { guild: {} };
    Object.defineProperty(unknown, "joinable", {
      get() {
        throw new TypeError("Cannot read properties of null (reading 'communicationDisabledUntilTimestamp')");
      },
    });
    assert.equal(joinRefusal(unknown), null);
  });

  it("refuse sans attendre le délai de connexion de Discord", async () => {
    let joined = false;
    const player = idlePlayer({ joinVoiceChannel: async () => { joined = true; } });
    const started = Date.now();
    await assert.rejects(player.connect({ id: "vocal", guild: {}, joinable: false, full: false }), /permission/);
    assert.equal(joined, false);
    assert.ok(Date.now() - started < 1_000);
    assert.equal(player.channelId, null);
  });
});
