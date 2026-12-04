import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPrivateAddress, isPrivateHostname, resolvesToPrivate } from "../src/security/network.js";

describe("isPrivateAddress", () => {
  const blocked = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:192.168.0.10", "2002:c0a8:0101::1", "64:ff9b::7f00:1"];
  const allowed = ["8.8.8.8", "1.1.1.1", "142.250.74.14", "172.32.0.1", "2606:4700:4700::1111", "2001:4860:4860::8888"];

  for (const address of blocked) {
    it(`refuse ${address}`, () => assert.equal(isPrivateAddress(address), true));
  }
  for (const address of allowed) {
    it(`accepte ${address}`, () => assert.equal(isPrivateAddress(address), false));
  }

  it("accepte les crochets IPv6", () => assert.equal(isPrivateAddress("[::1]"), true));
  it("ignore ce qui n'est pas une IP", () => assert.equal(isPrivateAddress("example.com"), false));
});

describe("isPrivateHostname", () => {
  for (const host of ["localhost", "LOCALHOST", "box.local", "nas.lan", "printer.internal", "router.home.arpa", "intranet", "", "localhost."]) {
    it(`refuse « ${host} »`, () => assert.equal(isPrivateHostname(host), true));
  }
  for (const host of ["youtube.com", "www.twitch.tv", "8.8.8.8"]) {
    it(`accepte ${host}`, () => assert.equal(isPrivateHostname(host), false));
  }
});

describe("resolvesToPrivate", () => {
  it("refuse une IP privée sans requête DNS", async () => assert.equal(await resolvesToPrivate("192.168.0.1"), true));
  it("accepte une IP publique sans requête DNS", async () => assert.equal(await resolvesToPrivate("8.8.8.8"), false));
  it("refuse localhost", async () => assert.equal(await resolvesToPrivate("localhost"), true));
});
