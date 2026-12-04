import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { SpamGuard } from "../src/security/guard.js";
import { MEMBER, OWNER } from "./helpers.js";

const SETTINGS = Object.freeze({
  cooldownMs: 1_000,
  burstLimit: 3,
  burstWindowMs: 10_000,
  muteSeconds: 60,
  strikesBeforeBan: 2,
  autoBanHours: 24,
  globalPerTenSeconds: 100,
  minuteLimit: 50,
  repeatLimit: 3,
  repeatWindowMs: 60_000,
});

describe("SpamGuard", () => {
  let guard;
  beforeEach((t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    guard = new SpamGuard(SETTINGS);
  });

  const later = (t, milliseconds) => t.mock.timers.tick(milliseconds);

  it("laisse passer un owner, sauf deux commandes en moins de 250 ms", (t) => {
    assert.equal(guard.check(OWNER, true, "play a").allowed, true);
    later(t, 100);
    assert.deepEqual(guard.check(OWNER, true, "play b"), { allowed: false });
    later(t, 300);
    assert.equal(guard.check(OWNER, true, "play c").allowed, true);
  });

  it("impose le délai entre deux commandes sans sanction", (t) => {
    assert.equal(guard.check(MEMBER, false, "skip").allowed, true);
    later(t, 500);
    assert.deepEqual(guard.check(MEMBER, false, "queue"), { allowed: false });
    assert.equal(guard.isMuted(MEMBER), false);
  });

  it("réduit au silence après une rafale, puis bannit à la récidive", (t) => {
    for (let index = 0; index < 3; index += 1) {
      assert.equal(guard.check(MEMBER, false, `cmd${index}`).allowed, true);
      later(t, 1_100);
    }
    const mute = guard.check(MEMBER, false, "cmd3");
    assert.equal(mute.notify, "mute");
    assert.equal(mute.seconds, 60);
    assert.equal(guard.isMuted(MEMBER), true);
    assert.deepEqual(guard.check(MEMBER, false, "cmd4"), { allowed: false });
    later(t, 61_000);
    for (let index = 0; index < 3; index += 1) {
      guard.check(MEMBER, false, `again${index}`);
      later(t, 1_100);
    }
    const ban = guard.check(MEMBER, false, "again3");
    assert.equal(ban.notify, "ban");
    assert.equal(ban.hours, 24);
  });

  it("ignore un doublon envoyé trop vite", (t) => {
    assert.equal(guard.check(MEMBER, false, "play jul bande").allowed, true);
    later(t, 2_000);
    assert.equal(guard.check(MEMBER, false, "play  JUL bande").reason, "doublon ignoré");
  });

  it("sanctionne la même commande répétée", (t) => {
    guard.check(MEMBER, false, "play jul bande");
    later(t, 9_000);
    guard.check(MEMBER, false, "play jul bande");
    later(t, 9_000);
    const verdict = guard.check(MEMBER, false, "play jul bande");
    assert.equal(verdict.notify, "mute");
    assert.equal(verdict.why, "même commande répétée");
  });

  it("lève le silence avec reset", (t) => {
    for (let index = 0; index < 4; index += 1) {
      guard.check(MEMBER, false, `x${index}`);
      later(t, 1_100);
    }
    assert.equal(guard.isMuted(MEMBER), true);
    guard.reset(MEMBER);
    assert.equal(guard.isMuted(MEMBER), false);
    assert.deepEqual(guard.mutedEntries(), []);
  });
});
