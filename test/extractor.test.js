import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { Resolver } from "../src/media/resolver.js";
import { PROJECT_ROOT } from "./helpers.js";

const run = promisify(execFile);
const PYTHON = process.env.PYTHON_PATH || "python";
const PYTHON_ENV = { ...process.env, PYTHONPATH: [path.join(PROJECT_ROOT, "vendor", "python"), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter), PYTHONIOENCODING: "utf-8" };
const CURL_PROBE = [
  "import json, sys",
  "sys.path.insert(0, sys.argv[1])",
  "import extractor, yt_dlp",
  "from yt_dlp.networking import Request",
  "from yt_dlp.networking.impersonate import ImpersonateTarget",
  "politique = extractor.adresse_privee",
  "resultats = {'garde': extractor.RAPPEL_CURL is not None}",
  "with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True}) as ydl:",
  "    for nom, url, public, autorise in json.loads(sys.argv[2]):",
  "        extractor.adresse_privee = (lambda ip, permis=autorise: ip != permis) if autorise else politique",
  "        extractor.GARDE.public = public",
  "        extractor.GARDE.jetons = []",
  "        try:",
  "            ydl.urlopen(Request(url, extensions={'impersonate': ImpersonateTarget('chrome')})).read()",
  "            resultats[nom] = 'passe'",
  "        except Exception as erreur:",
  "            resultats[nom] = 'bloque' if extractor.connexion_bloquee(extractor.GARDE.jetons) else f'erreur : {erreur}'",
  "        finally:",
  "            extractor.GARDE.public = False",
  "print(json.dumps(resultats))",
].join("\n");

function curlReady() {
  const probe = spawnSync(PYTHON, ["-c", "import curl_cffi, yt_dlp"], { env: PYTHON_ENV, timeout: 30_000 });
  return probe.status === 0;
}

function trap(host, redirect = null) {
  const hits = [];
  const server = createServer((request, response) => {
    hits.push(request.url);
    if (redirect) {
      response.writeHead(302, { location: redirect() });
      response.end();
      return;
    }
    response.end("secret interne");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => resolve({ server, hits, url: (route) => `http://${host}:${server.address().port}${route}` }));
  });
}

describe("extracteur yt-dlp et réseau local", () => {
  let resolver;
  let ready = false;

  before(async () => {
    resolver = new Resolver({ pythonPath: process.env.PYTHON_PATH || "python", ytDlpPath: "yt-dlp", videoMaxHeight: 720 });
    ready = (await resolver.init()) && resolver.backend.startsWith("module Python");
  });

  after(() => resolver?.stop());

  it("refuse le réseau local pour un membre, même via yt-dlp", async (t) => {
    if (!ready) return t.skip("module Python yt-dlp indisponible");
    await assert.rejects(resolver.expand({ kind: "url", value: "http://127.0.0.1:9/son.mp3", trusted: false }, "music", 1), /locale refusée/);
  });

  it("laisse un owner viser son réseau local", async (t) => {
    if (!ready) return t.skip("module Python yt-dlp indisponible");
    await assert.rejects(resolver.expand({ kind: "url", value: "http://127.0.0.1:9/son.mp3", trusted: true }, "music", 1), (error) => !/locale refusée/.test(error.message));
  });

  it("lit un fichier local d'owner sans passer par yt-dlp", async () => {
    const track = await resolver.resolve({ kind: "file", value: "C:\\musique\\titre.mp3", trusted: true }, "music");
    assert.deepEqual(track.inputs, [{ url: "C:\\musique\\titre.mp3", headers: {}, local: true }]);
    assert.equal(track.title, "titre");
    assert.equal(track.durationSeconds, null);
  });
});

describe("garde réseau de curl_cffi (requêtes qui imitent un navigateur)", { skip: !curlReady() && "curl_cffi ou yt-dlp indisponible" }, () => {
  let inside;
  let relay;

  before(async () => {
    inside = await trap("127.0.0.2").catch(() => null);
    if (inside) relay = await trap("127.0.0.1", () => inside.url("/apres-redirection"));
  });

  after(() => {
    inside?.server.close();
    relay?.server.close();
  });

  async function probe(cases) {
    const { stdout } = await run(PYTHON, ["-c", CURL_PROBE, path.join(PROJECT_ROOT, "src", "media"), JSON.stringify(cases)], { env: PYTHON_ENV, encoding: "utf8", timeout: 60_000 });
    return JSON.parse(stdout.trim().split("\n").at(-1));
  }

  it("coupe la connexion d'un membre vers le réseau local avant l'envoi, redirection comprise", async (t) => {
    if (!inside) return t.skip("127.0.0.2 indisponible sur ce système");
    inside.hits.length = 0;
    relay.hits.length = 0;
    const result = await probe([
      ["direct", inside.url("/direct"), true, ""],
      ["redirection", relay.url("/depart"), true, "127.0.0.1"],
    ]);
    assert.equal(result.garde, true);
    assert.equal(result.direct, "bloque");
    assert.equal(result.redirection, "bloque");
    assert.deepEqual(relay.hits, ["/depart"]);
    assert.deepEqual(inside.hits, []);
  });

  it("laisse un owner joindre son réseau local", async (t) => {
    if (!inside) return t.skip("127.0.0.2 indisponible sur ce système");
    inside.hits.length = 0;
    const result = await probe([
      ["direct", inside.url("/owner"), false, ""],
      ["redirection", relay.url("/owner"), false, "127.0.0.1"],
    ]);
    assert.equal(result.direct, "passe");
    assert.equal(result.redirection, "passe");
    assert.deepEqual(inside.hits, ["/owner", "/apres-redirection"]);
  });
});
