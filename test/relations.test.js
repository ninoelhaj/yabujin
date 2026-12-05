import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INVISIBLE_NAME, cleanLabel, nameLabel } from "../src/fold.js";
import { relationGraph } from "../src/person.js";

const char = (point) => String.fromCodePoint(point);
const SELF = "100000000000000001";
const OTHER = "200000000000000002";
const THIRD = "300000000000000003";
const GUILD = "111111111111111111";

function book(people = {}) {
  return {
    search(value) {
      const ids = people[value] ?? [];
      return { total: ids.length, capped: false, people: ids.map((userId) => ({ userId, rank: 0, matches: [] })) };
    },
    history(userId) {
      return userId === OTHER ? [{ kind: "username", value: "double", lastSeen: 5 }] : [];
    },
  };
}

function entry(value, kind = "display", extra = {}) {
  return { kind, scope: "", scopeName: null, value, firstSeen: 1, lastSeen: 2, ...extra };
}

describe("pseudos piégés", () => {
  it("retire les caractères invisibles et les inversions de sens", () => {
    assert.equal(cleanLabel(`ma${char(0x200b)}tcha${char(0x202e)}`), "matcha");
    assert.equal(nameLabel(`${char(0x3164)}${char(0x3164)}`), INVISIBLE_NAME);
    assert.equal(nameLabel(`${char(0x2800)} ${char(0x115f)}`), INVISIBLE_NAME);
    assert.equal(nameLabel(""), INVISIBLE_NAME);
  });

  it("limite le zalgo, les caractères géants et les noms trop longs", () => {
    assert.equal([...cleanLabel(`Z${char(0x0336).repeat(50)}`)].length, 3);
    assert.equal(cleanLabel(`${char(0xfdfd)}x`), "□x");
    const long = cleanLabel("x".repeat(200), 20);
    assert.equal([...long].length, 20);
    assert.ok(long.endsWith("…"));
  });
});

describe("graphe de relations", () => {
  it("regroupe les variantes d'un même nom et range les noms du plus récent au plus ancien", () => {
    const fancy = [..."matcha"].map((letter) => char(0x1d4ea + letter.charCodeAt(0) - 97)).join("");
    const graph = relationGraph(book(), SELF, { history: [entry("matcha", "display", { lastSeen: 10 }), entry(fancy, "display", { lastSeen: 20 }), entry("ancien", "username", { lastSeen: 1 })] });
    const names = graph.nodes.filter((node) => node.kind === "name");
    assert.equal(names.length, 2);
    assert.equal(names[1].label, "ancien");
    assert.equal(graph.counts.names, 2);
  });

  it("n'invente pas de serveur avec un identifiant douteux et relie les surnoms au bon serveur", () => {
    const graph = relationGraph(book(), SELF, {
      history: [entry("le dj", "nickname", { scope: GUILD, scopeName: "Salon Givre" }), entry("x", "nickname", { scope: "pas-un-id", scopeName: "Faux" })],
      servers: [{ id: GUILD, name: "Salon Givre", nick: "le dj" }, { id: "abc", name: "Bidon" }],
    });
    const servers = graph.nodes.filter((node) => node.kind === "server");
    assert.deepEqual(servers.map((node) => node.label), ["Salon Givre"]);
    assert.ok(graph.links.some((link) => link.target === `server:${GUILD}` && link.kind === "nickname"));
    assert.ok(graph.links.some((link) => link.target === `server:${GUILD}` && link.kind === "member"));
  });

  it("relie les autres comptes au même nom sans jamais se relier à soi-même", () => {
    const graph = relationGraph(book({ double: [SELF, OTHER], ab: [THIRD] }), SELF, { history: [entry("double"), entry("ab")] });
    const twins = graph.nodes.filter((node) => node.kind === "twin");
    assert.deepEqual(twins.map((node) => node.userId), [OTHER]);
    assert.equal(twins[0].label, "@double");
    assert.ok(!graph.links.some((link) => link.target === `user:${SELF}`));
  });

  it("ne duplique pas un ami qui porte aussi le même pseudo et ignore les amis invalides", () => {
    const graph = relationGraph(book({ double: [OTHER] }), SELF, {
      history: [entry("double")],
      friends: [{ id: OTHER, username: "double" }, { id: SELF, username: "moi" }, { id: "x", username: "faux" }, { id: THIRD, username: "lea", display: `${char(0x3164)}` }],
    });
    assert.equal(graph.nodes.filter((node) => node.userId === OTHER).length, 1);
    assert.ok(graph.links.some((link) => link.source === "self" && link.target === `user:${OTHER}` && link.kind === "friend"));
    const friend = graph.nodes.find((node) => node.kind === "friend");
    assert.equal(friend.userId, THIRD);
    assert.equal(friend.label, INVISIBLE_NAME);
    assert.equal(graph.counts.friends, 2);
  });

  it("pose le tag de clan sur son serveur quand il est connu, sinon à part", () => {
    const known = relationGraph(book(), SELF, { servers: [{ id: GUILD, name: "Salon Givre" }], clan: { tag: "GIVR", guildId: GUILD } });
    assert.equal(known.nodes.find((node) => node.id === `server:${GUILD}`).sub, "tag GIVR");
    assert.equal(known.nodes.some((node) => node.kind === "clan"), false);
    const alone = relationGraph(book(), SELF, { clan: { tag: "GIVR", guildId: null } });
    assert.equal(alone.nodes.find((node) => node.kind === "clan").label, "GIVR");
  });
});
