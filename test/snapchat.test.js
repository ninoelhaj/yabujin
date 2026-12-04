import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSnapchatProfile, snapHandle } from "../src/media/snapchat.js";
import { TikTokCatalog } from "../src/media/tiktok-feed.js";
import { temporaryDatabase } from "./helpers.js";

const NOW = Date.UTC(2026, 10, 27, 12);

function spotlight({ id, contentUrl = `https://cf-st.sc-cdn.net/d/${id}abcdefghij.27.IRZXSOY?mo=x`, description = "Une vraie blague", views = "12000", uploadDateMs = String(NOW - 3_600_000), username = "jeremstar" }) {
  return {
    videoMetadata: {
      description,
      contentUrl,
      thumbnailUrl: "https://cf-st.sc-cdn.net/d/thumb.256.IRZXSOY",
      uploadDateMs,
      durationMs: "42000",
      width: 540,
      height: 960,
      creator: { $case: "personCreator", personCreator: { username } },
    },
    engagementStats: { viewCount: views },
    deeplink: `https://click.snapchat.com/x?af_dp=https://www.snapchat.com/spotlight/${id}&y=1`,
  };
}

function page(entries) {
  const data = { props: { pageProps: { spotlightStoryMetadata: entries } } };
  return `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`;
}

describe("source Snapchat", () => {
  it("normalise les pseudos", () => {
    assert.equal(snapHandle("@JeremStar"), "jeremstar");
    assert.equal(snapHandle("lecomic_devarez"), "lecomic_devarez");
    assert.equal(snapHandle("1abc"), null);
    assert.equal(snapHandle("a b"), null);
  });

  it("lit les Spotlight d'un profil public", () => {
    const [clip] = parseSnapchatProfile(page([spotlight({ id: "W7_EDlXWTBiXAEEniNoMPw" })]), "jeremstar");
    assert.equal(clip.id, "snap-W7_EDlXWTBiXAEEniNoMPw");
    assert.equal(clip.platform, "snapchat");
    assert.equal(clip.url, "https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPw");
    assert.equal(clip.handle, "jeremstar");
    assert.equal(clip.views, 12_000);
    assert.equal(clip.createdAt, NOW - 3_600_000);
    assert.equal(clip.width, 540);
    assert.match(clip.playAddr, /^https:\/\/cf-st\.sc-cdn\.net\//);
  });

  it("refuse une vidéo hors du CDN Snapchat", () => {
    assert.deepEqual(parseSnapchatProfile(page([spotlight({ id: "piege123456", contentUrl: "https://evil.example/video.mp4" })]), "jeremstar"), []);
    assert.deepEqual(parseSnapchatProfile(page([spotlight({ id: "piege123456", contentUrl: "http://cf-st.sc-cdn.net/d/x.27" })]), "jeremstar"), []);
  });

  it("cache la légende générique et les vues masquées", () => {
    const [clip] = parseSnapchatProfile(page([spotlight({ id: "generique123", description: "Another Spotlight Snap brought to you by Snapchat", views: "-1" })]), "jeremstar");
    assert.equal(clip.title, "");
    assert.equal(clip.views, 0);
  });

  it("ignore une date absente", () => {
    const [clip] = parseSnapchatProfile(page([spotlight({ id: "sansdate1234", uploadDateMs: "0" })]), "jeremstar");
    assert.equal(clip.createdAt, null);
  });

  it("renvoie une liste vide sur une page inconnue", () => {
    assert.deepEqual(parseSnapchatProfile("<html>404</html>", "jeremstar"), []);
    assert.deepEqual(parseSnapchatProfile(page([]), "pas valide !"), []);
  });

  it("place les Spotlight dans leur catégorie du mode TikTok", async (t) => {
    const { db } = temporaryDatabase(t);
    const asked = [];
    const catalog = new TikTokCatalog({
      db,
      now: () => NOW,
      sources: { humour: ["drole"], snap: ["jeremstar"], musique: ["m"], actu: ["a"] },
      fetchProfile: async (handle, _signal, platform) => {
        asked.push(`${platform}:${handle}`);
        return platform === "snapchat" ? parseSnapchatProfile(page([spotlight({ id: "W7_EDlXWTBiXAEEniNoMPw" })]), handle) : [];
      },
    });
    await catalog.ready();
    assert.ok(asked.includes("snapchat:jeremstar"));
    assert.ok(asked.includes("tiktok:drole"));
    assert.equal(catalog.poolSize("snap"), 1);
    assert.equal(catalog.pick("snap").platform, "snapchat");
  });
});
