import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BlockedAddressError, BodyTooLargeError, downloadImage, fetchJson, guardedFetch, isVideoThumbnail, readLimited, thumbnailCandidates } from "../src/media/http.js";
import { trackLabels } from "../src/media/cover-art.js";
import { pageTitle } from "../src/media/platforms.js";

const realFetch = globalThis.fetch;

function fakeWeb(routes) {
  const requested = [];
  globalThis.fetch = async (url) => {
    const href = String(url);
    requested.push(href);
    const route = routes[href];
    if (!route) return new Response("absent", { status: 404 });
    return typeof route === "function" ? route() : route;
  };
  return requested;
}

const redirect = (location, status = 302) => () => new Response(null, { status, headers: { location } });

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("guardedFetch", () => {
  it("suit une redirection publique", async () => {
    fakeWeb({
      "https://8.8.8.8/depart": redirect("https://1.1.1.1/arrivee"),
      "https://1.1.1.1/arrivee": () => new Response("ok", { status: 200 }),
    });
    const response = await guardedFetch("https://8.8.8.8/depart");
    assert.equal(await response.text(), "ok");
  });

  it("coupe une redirection vers le réseau local avant de la suivre", async () => {
    const requested = fakeWeb({ "https://8.8.8.8/piege": redirect("http://127.0.0.1:8080/admin") });
    await assert.rejects(guardedFetch("https://8.8.8.8/piege"), BlockedAddressError);
    assert.deepEqual(requested, ["https://8.8.8.8/piege"]);
  });

  it("coupe une redirection relative vers un autre schéma", async () => {
    fakeWeb({ "https://8.8.8.8/x": redirect("file:///C:/Windows/win.ini") });
    await assert.rejects(guardedFetch("https://8.8.8.8/x"), BlockedAddressError);
  });

  it("refuse une adresse locale dès le départ", async () => {
    const requested = fakeWeb({});
    await assert.rejects(guardedFetch("http://192.168.0.1/"), /locale refusée/);
    assert.equal(requested.length, 0);
  });

  it("refuse les identifiants dans l'URL", async () => {
    await assert.rejects(guardedFetch("https://a:b@8.8.8.8/"), BlockedAddressError);
  });

  it("arrête une boucle de redirections", async () => {
    fakeWeb({
      "https://8.8.8.8/a": redirect("https://8.8.8.8/b"),
      "https://8.8.8.8/b": redirect("https://8.8.8.8/a"),
    });
    await assert.rejects(guardedFetch("https://8.8.8.8/a", { maxRedirects: 3 }), /Trop de redirections/);
  });
});

describe("downloadImage", () => {
  it("renvoie null pour une redirection piégée", async () => {
    fakeWeb({ "https://8.8.8.8/image.png": redirect("http://10.0.0.1/camera.jpg") });
    assert.equal(await downloadImage("https://8.8.8.8/image.png", { timeoutMs: 2_000, maxBytes: 1_000 }), null);
  });

  it("refuse une image trop lourde", async () => {
    fakeWeb({ "https://8.8.8.8/big.png": () => new Response(new Uint8Array(5_000), { status: 200, headers: { "content-type": "image/png" } }) });
    assert.equal(await downloadImage("https://8.8.8.8/big.png", { timeoutMs: 2_000, maxBytes: 1_000 }), null);
  });

  it("refuse ce qui n'est pas une image", async () => {
    fakeWeb({ "https://8.8.8.8/page": () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }) });
    assert.equal(await downloadImage("https://8.8.8.8/page", { timeoutMs: 2_000, maxBytes: 1_000 }), null);
  });

  it("renvoie les octets d'une vraie image", async () => {
    fakeWeb({ "https://8.8.8.8/ok.png": () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } }) });
    assert.deepEqual([...await downloadImage("https://8.8.8.8/ok.png", { timeoutMs: 2_000, maxBytes: 1_000 })], [1, 2, 3]);
  });
});

describe("thumbnailCandidates", () => {
  it("propose la version haute définition d'une miniature YouTube, puis la version standard", () => {
    assert.deepEqual(thumbnailCandidates("https://i.ytimg.com/vi_webp/dQw4w9WgXcQ/mqdefault.webp?x=1"), [
      "https://i.ytimg.com/vi_webp/dQw4w9WgXcQ/mqdefault.webp?x=1",
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg",
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    ]);
  });

  it("garde tel quel un lien qui n'est pas YouTube et ignore l'absence de lien", () => {
    assert.deepEqual(thumbnailCandidates("https://cdn.example.com/cover.png"), ["https://cdn.example.com/cover.png"]);
    assert.deepEqual(thumbnailCandidates(null), []);
  });

  it("reconnaît une miniature de vidéo YouTube, à remplacer par la pochette d'album", () => {
    assert.equal(isVideoThumbnail("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"), true);
    assert.equal(isVideoThumbnail("https://i9.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg"), true);
    assert.equal(isVideoThumbnail("https://i1.sndcdn.com/artworks-x-t500x500.jpg"), false);
    assert.equal(isVideoThumbnail(null), false);
  });
});

describe("trackLabels", () => {
  it("sépare l'artiste du titre et retire les mentions de clip ou de featuring", () => {
    assert.deepEqual(trackLabels({ title: "Ninho - Jefe (Clip officiel)" }), { title: "Jefe", artist: "Ninho" });
    assert.deepEqual(trackLabels({ song: "Jefe (feat. Niska)", artist: "Ninho", title: "peu importe" }), { title: "Jefe", artist: "Ninho" });
    assert.deepEqual(trackLabels({ title: "Nuit blanche" }), { title: "Nuit blanche", artist: "" });
  });
});

describe("pageTitle", () => {
  it("lit le titre og:title d'une page publique", async () => {
    fakeWeb({ "https://8.8.8.8/titre": () => new Response('<meta property="og:title" content="Nekfeu - On Verra | TIDAL">', { status: 200 }) });
    const result = await pageTitle("https://8.8.8.8/titre");
    assert.equal(result.entries[0].query, "Nekfeu - On Verra");
  });

  it("ne lit jamais le titre d'une page du réseau local", async () => {
    const requested = fakeWeb({ "https://8.8.8.8/fuite": redirect("http://192.168.1.1/") });
    await assert.rejects(pageTitle("https://8.8.8.8/fuite"), /locale refusée/);
    assert.equal(requested.includes("http://192.168.1.1/"), false);
  });

  it("lit le début d'un énorme fichier sans tout charger en mémoire", async () => {
    const pulled = { bytes: 0, cancelled: false };
    fakeWeb({ "https://8.8.8.8/enorme": () => new Response(endless('<meta property="og:title" content="Gazo - DIE">', pulled), { status: 200 }) });
    const result = await pageTitle("https://8.8.8.8/enorme");
    assert.equal(result.entries[0].query, "Gazo - DIE");
    assert.ok(pulled.bytes < 2 * 1024 * 1024, `${pulled.bytes} octets lus`);
    assert.equal(pulled.cancelled, true);
  });
});

function endless(head, pulled) {
  const filler = new Uint8Array(64 * 1024).fill(32);
  let first = true;
  return new ReadableStream({
    pull(controller) {
      const chunk = first ? new TextEncoder().encode(head) : filler;
      first = false;
      pulled.bytes += chunk.length;
      controller.enqueue(chunk);
    },
    cancel() {
      pulled.cancelled = true;
    },
  });
}

describe("readLimited et fetchJson", () => {
  it("refuse une réponse plus grosse que la limite", async () => {
    const pulled = { bytes: 0, cancelled: false };
    await assert.rejects(readLimited(new Response(endless("{", pulled)), 200_000), BodyTooLargeError);
    assert.equal(pulled.cancelled, true);
  });

  it("refuse d'après content-length sans rien lire", async () => {
    const response = new Response("x".repeat(10), { headers: { "content-length": "999999" } });
    await assert.rejects(readLimited(response, 100), BodyTooLargeError);
  });

  it("renvoie null pour un JSON trop lourd, cassé ou bloqué", async () => {
    const fetcher = async (url) => {
      if (url.endsWith("/lourd")) return new Response(JSON.stringify({ data: "x".repeat(5_000) }));
      if (url.endsWith("/casse")) return new Response("{pas du json");
      throw new BlockedAddressError("Adresse réseau locale refusée.");
    };
    for (const route of ["/lourd", "/casse", "/bloque"]) {
      assert.equal(await fetchJson(`https://8.8.8.8${route}`, { maxBytes: 1_000, fetcher }), null);
    }
    assert.deepEqual(await fetchJson("https://8.8.8.8/ok", { maxBytes: 1_000, fetcher: async () => new Response('{"ok":true}') }), { ok: true });
  });
});
