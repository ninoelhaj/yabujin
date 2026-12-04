import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Fleet } from "../src/fleet.js";
import { inviteCode, pickAccounts } from "../src/joiner.js";
import { tiktokLink, tiktokLiveTarget } from "../src/media/tiktok.js";

describe("inviteCode", () => {
  const cases = [
    ["discord.gg/abc123", "abc123"],
    ["https://discord.gg/Abc-12", "Abc-12"],
    ["https://discord.com/invite/yabujin", "yabujin"],
    ["https://discordapp.com/invite/xyz99", "xyz99"],
    ["abc123", "abc123"],
    ["  abc123  ", "abc123"],
  ];
  for (const [input, code] of cases) {
    it(`lit ${input}`, () => assert.equal(inviteCode(input), code));
  }
  for (const input of ["", "a", "pas un code", "https://evil.com/invite/../x", "a".repeat(40)]) {
    it(`refuse « ${input.slice(0, 20)} »`, () => assert.equal(inviteCode(input), null));
  }
});

describe("pickAccounts", () => {
  const fleet = { workers: [{ index: 0 }, { index: 1 }, { index: 2 }] };
  it("prend tous les comptes sans sélection", () => assert.equal(pickAccounts(fleet, []).workers.length, 3));
  it("prend tous les comptes avec « tous »", () => assert.equal(pickAccounts(fleet, ["tous"]).workers.length, 3));
  it("prend les numéros demandés sans doublon", () => {
    const { workers, unknown } = pickAccounts(fleet, ["1,3", "3", "9"]);
    assert.deepEqual(workers.map((worker) => worker.index), [0, 2]);
    assert.deepEqual(unknown, ["9"]);
  });
});

describe("Fleet.claim", () => {
  const worker = () => ({ client: { user: null, channels: { cache: new Map() } }, player: {} });

  it("laisse tout passer avec un seul compte", () => {
    const fleet = new Fleet();
    fleet.add(worker());
    assert.equal(fleet.claim("1"), true);
    assert.equal(fleet.claim("1"), true);
  });

  it("ne traite qu'une fois un message vu par deux comptes, puis oublie", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 0 });
    const fleet = new Fleet();
    fleet.add(worker());
    fleet.add(worker());
    assert.equal(fleet.claim("1"), true);
    assert.equal(fleet.claim("1"), false);
    assert.equal(fleet.claim("2"), true);
    t.mock.timers.tick(121_000);
    assert.equal(fleet.claim("1"), true);
  });
});

describe("tiktokLink", () => {
  it("normalise une vidéo", () => {
    assert.deepEqual(tiktokLink("https://m.tiktok.com/@planete_rap/video/7312345678901234567?lang=fr"), { kind: "video", url: "https://www.tiktok.com/@planete_rap/video/7312345678901234567", id: "7312345678901234567" });
  });
  it("reconnaît un lien court", () => assert.equal(tiktokLink("https://vm.tiktok.com/ZMabc123/").kind, "short"));
  it("reconnaît un profil sans https", () => assert.equal(tiktokLink("tiktok.com/@skyrockfm").url, "https://www.tiktok.com/@skyrockfm"));
  it("refuse un autre site déguisé", () => {
    for (const input of ["https://tiktok.com.evil.com/@a/video/1", "https://user:pass@tiktok.com/@a", "https://tiktok.com:8080/@a", "https://evil.com/@a/video/1"]) {
      assert.equal(tiktokLink(input), null, input);
    }
  });
  it("trouve le live d'un pseudo", () => {
    assert.equal(tiktokLiveTarget("@booska_p"), "https://www.tiktok.com/@booska_p/live");
    assert.equal(tiktokLiveTarget("https://www.tiktok.com/@booska_p"), "https://www.tiktok.com/@booska_p/live");
    assert.equal(tiktokLiveTarget("pas un pseudo !"), null);
  });
});
