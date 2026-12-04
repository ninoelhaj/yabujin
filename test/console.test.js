import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OwnerConsole } from "../src/ui/console.js";

const ESCAPES = new RegExp(`${String.fromCharCode(27)}(?:\\[[\\d;]*m|\\][^${String.fromCharCode(7)}]*${String.fromCharCode(7)})`, "g");

function capture(columns, isTTY = true) {
  let text = "";
  const stream = { isTTY, columns, write(chunk) { text += chunk; } };
  return { screen: new OwnerConsole(stream), lines: () => text.split("\n"), raw: () => text };
}

function visible(line) {
  return [...line.replace(ESCAPES, "")].length;
}

function fillScreen(screen) {
  screen.banner("Console owner");
  screen.section("Démarrage");
  screen.step("discord", "ok", "Yabujin connecté · 12 serveurs · 3 groupes · un détail assez long pour dépasser la largeur");
  screen.step("présence", "warn", "PRESENCE_APP_ID absent");
  screen.step("token", "fail", "DISCORD_TOKEN manquant");
  screen.event("music", "Yabujin", "joue un titre au nom vraiment très long qui ne tient pas sur une ligne", "Givre · 4:14");
  screen.event("error", "lecture", "lien refusé", "site non pris en charge", "error");
  screen.info("tape « aide » pour les commandes de la console");
}

describe("console d'owner", () => {
  for (const columns of [60, 78, 120, 200]) {
    it(`ne déborde jamais d'une fenêtre de ${columns} colonnes`, () => {
      const { screen, lines } = capture(columns);
      fillScreen(screen);
      for (const line of lines()) assert.ok(visible(line) <= columns, `${visible(line)} > ${columns} : ${line.replace(ESCAPES, "")}`);
    });
  }

  it("dessine le bandeau en cadre fermé, toutes les lignes de même largeur", () => {
    const { screen, lines } = capture(78);
    screen.banner("Console owner");
    const framed = lines().filter((line) => /[▐▄▀]/.test(line.replace(ESCAPES, "")));
    assert.equal(framed.length, 11);
    assert.equal(new Set(framed.map(visible)).size, 1);
    const plain = framed.map((line) => line.replace(ESCAPES, "")).join("\n");
    assert.match(plain, /C O N S O L E {3}O W N E R/);
    for (const letter of "YABUJIN") assert.match(plain, new RegExp(`\\s${letter}[ ·]*▌`));
  });

  it("garde une seule ligne de marque quand la fenêtre est étroite", () => {
    const { screen, lines } = capture(60);
    screen.banner("Console owner");
    const plain = lines().map((line) => line.replace(ESCAPES, "")).filter(Boolean);
    assert.equal(plain.length, 1);
    assert.match(plain[0], /Y A B U J I N +CONSOLE OWNER/);
  });

  it("n'écrit aucun code couleur hors d'un vrai terminal et garde le lien du dashboard intact", () => {
    const { screen, raw } = capture(78, false);
    fillScreen(screen);
    screen.privately("http://127.0.0.1:7177/?k=abc_DEF-123");
    assert.equal(raw().includes(String.fromCharCode(27)), false);
    assert.match(raw(), /► http:\/\/127\.0\.0\.1:7177\/\?k=abc_DEF-123\n/);
  });

  it("neutralise les caractères de contrôle venus de Discord", () => {
    const { screen, raw } = capture(120, false);
    screen.event("command", `pseudo${String.fromCharCode(27)}[31m${String.fromCharCode(0x202e)}`, "play", "titre");
    assert.equal(new RegExp(`[\u0000-\u0008\u001b\u202e]`).test(raw()), false);
  });
});
