import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { FFMPEG_SETUP } from "../src/env.js";
import { clearCoverCache, embeddedCover, findAlbumCover, pickCover } from "../src/media/cover-art.js";
import { BlockedAddressError } from "../src/media/http.js";
import { clearLyricsCache, findLyrics, parseLrc, pickSynced } from "../src/media/lyrics.js";
import { lyricsExpressions } from "../src/media/source.js";
import { temporaryFolder } from "./helpers.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetcher(routes) {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    for (const [pattern, reply] of routes) {
      if (url.includes(pattern)) return reply(url);
    }
    return json({ message: "absent" }, 404);
  };
  return { fetcher, calls };
}

const LRC = "[00:01.50]Première ligne d'essai\n[00:04.00]Deuxième ligne d'essai\n[00:07.25]Troisième ligne d'essai";

function evaluate(expression, time) {
  const body = expression.replace(/\bt\b/g, String(time));
  if (!/^[\d\s.+\-*/(),a-z]*$/.test(body)) throw new Error(`expression inattendue : ${body}`);
  const clip = (value, low, high) => Math.min(high, Math.max(low, value));
  const gte = (first, second) => (first >= second ? 1 : 0);
  const lt = (first, second) => (first < second ? 1 : 0);
  return Function("clip", "gte", "lt", `return (${body});`)(clip, gte, lt);
}

describe("paroles synchronisées", () => {
  beforeEach(() => clearLyricsCache());

  it("lit un fichier LRC : plusieurs horodatages, décalage, lignes vides, caractères cachés", () => {
    const lines = parseLrc("[ar:Artiste]\n[offset:+500]\r\n[00:10.00][00:30.00]Refrain\u200b répété\n[00:20.5]Couplet\u0007\n[00:25.00]\n[00:26.00]\n[00:40.00]Fin");
    assert.deepEqual(lines.map((line) => [Number(line.time.toFixed(2)), line.text]), [
      [9.5, "Refrain répété"],
      [20, "Couplet"],
      [24.5, ""],
      [29.5, "Refrain répété"],
      [39.5, "Fin"],
    ]);
  });

  it("refuse un texte vide ou d'une seule ligne", () => {
    assert.deepEqual(parseLrc(""), []);
    assert.deepEqual(parseLrc("[00:01.00]Seule"), []);
    assert.deepEqual(parseLrc("Paroles sans horodatage\nautre ligne"), []);
  });

  it("choisit la version à la bonne durée et ignore les instrumentales", () => {
    const candidates = [
      { trackName: "Titre", duration: 200, syncedLyrics: "[00:01.00]a\n[00:02.00]b" },
      { trackName: "Titre", duration: 181, syncedLyrics: "[00:01.00]proche\n[00:02.00]b" },
      { trackName: "Titre", duration: 180, instrumental: true, syncedLyrics: null },
    ];
    assert.equal(pickSynced(candidates, { title: "Titre", duration: 180 }).duration, 181);
    assert.equal(pickSynced(candidates, { title: "Titre", duration: 150 }), null);
    assert.equal(pickSynced(candidates, { title: "Autre chose", duration: 0 }), null);
    assert.equal(pickSynced(candidates, { title: "titre", duration: 0 }).duration, 200);
  });

  it("passe par la recherche quand la requête exacte échoue, puis garde le résultat en cache", async () => {
    const { fetcher, calls } = fakeFetcher([
      ["/api/get?", () => json({ message: "absent" }, 404)],
      ["/api/search?", () => json([
        { trackName: "Mon Titre", duration: 120, syncedLyrics: "[00:01.00]mauvaise\n[00:02.00]version" },
        { trackName: "Mon Titre", duration: 211, syncedLyrics: LRC },
      ])],
    ]);
    const lines = await findLyrics({ artist: "Artiste, Invité", title: "Mon Titre", duration: 211 }, { fetcher });
    assert.equal(lines.length, 3);
    assert.equal(lines[0].text, "Première ligne d'essai");
    assert.ok(calls[0].startsWith("https://lrclib.net/api/get?") && calls[0].includes("artist_name=Artiste&"));
    assert.equal(calls.length, 2);
    await findLyrics({ artist: "Artiste, Invité", title: "Mon Titre", duration: 211 }, { fetcher });
    assert.equal(calls.length, 2);
  });

  it("partage une seule requête entre deux demandes simultanées", async () => {
    const { fetcher, calls } = fakeFetcher([["/api/get?", () => json({ syncedLyrics: LRC })]]);
    const [first, second] = await Promise.all([
      findLyrics({ artist: "A", title: "B", duration: 100 }, { fetcher }),
      findLyrics({ artist: "A", title: "B", duration: 100 }, { fetcher }),
    ]);
    assert.equal(first, second);
    assert.equal(calls.length, 1);
  });

  it("ne plante pas : adresse bloquée, réponse cassée, réseau coupé", async () => {
    const blocked = async () => {
      throw new BlockedAddressError("bloqué");
    };
    assert.equal(await findLyrics({ artist: "A", title: "Bloqué", duration: 90 }, { fetcher: blocked }), null);
    const broken = async () => new Response("<html>pas du json", { status: 200 });
    assert.equal(await findLyrics({ artist: "A", title: "Cassé", duration: 90 }, { fetcher: broken }), null);
    const offline = async () => {
      throw new TypeError("fetch failed");
    };
    assert.equal(await findLyrics({ artist: "A", title: "Coupé", duration: 90 }, { fetcher: offline }), null);
    assert.equal(await findLyrics({ artist: "A", title: "", duration: 90 }, { fetcher: offline }), null);
  });
});

describe("karaoké : défilement et balayage", () => {
  const lines = [
    { time: 2, left: 100, width: 300, seconds: 1 },
    { time: 5, left: 50, width: 400, seconds: 2 },
    { time: 9, left: 200, width: 100, seconds: 1 },
  ];

  it("fait monter la ligne au bon moment, en douceur", () => {
    const { index } = lyricsExpressions(lines, 0, { scroll: 0.3, width: 900 });
    assert.equal(evaluate(index, 1), 0);
    assert.ok(Math.abs(evaluate(index, 2.15) - 0.5) < 1e-9);
    assert.equal(evaluate(index, 3), 1);
    assert.equal(evaluate(index, 6), 2);
    assert.equal(evaluate(index, 60), 3);
  });

  it("remplit la ligne chantée de gauche à droite puis passe à la suivante", () => {
    const { wipe } = lyricsExpressions(lines, 0, { scroll: 0.3, width: 900 });
    assert.equal(evaluate(wipe, 1), 0);
    assert.equal(evaluate(wipe, 2), 100);
    assert.equal(evaluate(wipe, 2.5), 250);
    assert.equal(evaluate(wipe, 4), 400);
    assert.equal(evaluate(wipe, 6), 250);
    assert.equal(evaluate(wipe, 30), 300);
  });

  it("reprend au milieu d'un titre avec les lignes passées regroupées", () => {
    const { index, wipe } = lyricsExpressions(lines, 6, { scroll: 0.3, width: 900 });
    assert.ok(index.startsWith("(2+"), index);
    assert.equal(evaluate(index, 0), 2);
    assert.equal(evaluate(wipe, 0), 250);
    assert.equal(evaluate(index, 4), 3);
    assert.ok(!wipe.includes("gte(t,-"), wipe);
  });
});

describe("pochette de la musique", () => {
  beforeEach(() => clearCoverCache());

  const result = (title, artist, cover = "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg", duration = 200) => ({ title, title_short: title, artist: { name: artist }, duration, album: { cover_xl: cover } });

  it("ne prend que le bon artiste et le bon titre", () => {
    const covers = [
      result("Titre (Remix)", "Artiste", "https://cdn-images.dzcdn.net/images/cover/remix/1000x1000.jpg"),
      result("Titre", "Quelqu'un d'autre", "https://cdn-images.dzcdn.net/images/cover/autre/1000x1000.jpg"),
      result("Titre", "Artiste", "https://cdn-images.dzcdn.net/images/cover/bon/1000x1000.jpg"),
    ];
    assert.match(pickCover(covers, { artist: "Artiste", title: "Titre", duration: 0 }), /\/bon\//);
    assert.match(pickCover(covers, { artist: "Invité, Artiste", title: "titre", duration: 0 }), /\/bon\//);
    assert.equal(pickCover(covers, { artist: "Personne", title: "Titre", duration: 0 }), null);
  });

  it("refuse une image hors du CDN Deezer et préfère la durée la plus proche", () => {
    const covers = [
      result("Titre", "Artiste", "https://exemple.com/piege.jpg"),
      result("Titre", "Artiste", "https://cdn-images.dzcdn.net/images/cover/loin/1000x1000.jpg", 260),
      result("Titre", "Artiste", "https://cdn-images.dzcdn.net/images/cover/proche/1000x1000.jpg", 201),
    ];
    assert.match(pickCover(covers, { artist: "Artiste", title: "Titre", duration: 200 }), /\/proche\//);
    assert.equal(pickCover([covers[0]], { artist: "Artiste", title: "Titre", duration: 0 }), null);
  });

  it("cherche sur Deezer une seule fois par titre", async () => {
    const { fetcher, calls } = fakeFetcher([["api.deezer.com/search", () => json({ data: [result("Titre", "Artiste")] })]]);
    const first = await findAlbumCover({ artist: "Artiste", title: "Titre", duration: 200 }, { fetcher });
    const second = await findAlbumCover({ artist: "Artiste", title: "Titre", duration: 200 }, { fetcher });
    assert.equal(first, second);
    assert.match(first, /dzcdn\.net/);
    assert.equal(calls.length, 1);
    assert.equal(await findAlbumCover({ artist: "", title: "Titre" }, { fetcher }), null);
  });

  const ffmpeg = FFMPEG_SETUP.path;
  it("lit l'image intégrée à un mp3", { skip: !(ffmpeg && existsSync(ffmpeg)) && "ffmpeg introuvable" }, async (t) => {
    const folder = temporaryFolder(t);
    const picture = path.join(folder, "pochette.png");
    const withCover = path.join(folder, "avec.mp3");
    const withoutCover = path.join(folder, "sans.mp3");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=300x300", "-frames:v", "1", picture]);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=d=1", "-i", picture, "-map", "0:a", "-map", "1:v", "-c:a", "libmp3lame", "-c:v", "png", "-disposition:v", "attached_pic", withCover]);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=d=1", "-c:a", "libmp3lame", withoutCover]);
    const image = await embeddedCover(withCover, ffmpeg);
    assert.ok(image?.subarray(1, 4).toString() === "PNG", "une image PNG doit sortir");
    assert.equal(await embeddedCover(withoutCover, ffmpeg), null);
  });
});
