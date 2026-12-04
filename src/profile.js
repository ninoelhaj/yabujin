import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { downloadImage } from "./media/http.js";

const DOWNLOAD = Object.freeze({ timeoutMs: 8_000, maxBytes: 12 * 1024 * 1024 });
export const PROFILE_FALLBACK = Object.freeze({
  name: "Yabujin",
  handle: "yabujin",
  colors: Object.freeze(["#000000", "#55c8f5"]),
  bannerKey: null,
  avatarKey: null,
  banner: null,
  avatar: null,
});

function hex(value) {
  return Number.isInteger(value) ? `#${value.toString(16).padStart(6, "0")}` : null;
}

function readOptional(file) {
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
}

export class BotProfile {
  #dir;
  #state;
  #pending = null;

  constructor({ dir }) {
    this.#dir = dir;
    this.#state = this.#fromDisk();
  }

  get current() {
    return this.#state;
  }

  #file(name) {
    return path.join(this.#dir, name);
  }

  #fromDisk() {
    let saved = {};
    try {
      saved = JSON.parse(readFileSync(this.#file("profile.json"), "utf8"));
    } catch {}
    const colors = Array.isArray(saved.colors) && saved.colors.length === 2 ? saved.colors : PROFILE_FALLBACK.colors;
    const banner = saved.bannerKey ? readOptional(this.#file("banner.png")) : null;
    const avatar = saved.avatarKey ? readOptional(this.#file("avatar.png")) : null;
    return {
      ...PROFILE_FALLBACK,
      name: saved.name || PROFILE_FALLBACK.name,
      handle: saved.handle || PROFILE_FALLBACK.handle,
      colors,
      bannerKey: banner ? saved.bannerKey : null,
      avatarKey: avatar ? saved.avatarKey : null,
      banner,
      avatar,
    };
  }

  async #image(file, key, url, previousKey, previous) {
    if (!key) {
      return { key: null, data: null };
    }
    if (key === previousKey && previous) {
      return { key, data: previous };
    }
    const data = await downloadImage(url, DOWNLOAD).catch(() => null);
    if (!data) {
      return { key: previousKey, data: previous };
    }
    await writeFile(this.#file(file), data);
    return { key, data };
  }

  refresh(client) {
    this.#pending ??= this.#refresh(client).finally(() => {
      this.#pending = null;
    });
    return this.#pending;
  }

  async #refresh(client) {
    const user = client.user;
    if (!user) {
      return this.#state;
    }
    const data = await user.getProfile().catch(() => null);
    const themeColors = data?.user_profile?.theme_colors;
    const colors = Array.isArray(themeColors) && themeColors.length >= 2 && themeColors.every(Number.isInteger)
      ? themeColors.slice(0, 2).map(hex)
      : this.#state.colors;
    const bannerHash = data?.user?.banner ?? user.banner ?? null;
    const avatarUrl = user.displayAvatarURL({ format: "png", size: 256, dynamic: false });
    await mkdir(this.#dir, { recursive: true });
    const [banner, avatar] = await Promise.all([
      this.#image("banner.png", bannerHash ? `${user.id}/${bannerHash}` : null, bannerHash ? client.rest.cdn.Banner(user.id, bannerHash, "png", 1024) : null, this.#state.bannerKey, this.#state.banner),
      this.#image("avatar.png", user.avatar ? `${user.id}/${user.avatar}` : null, avatarUrl, this.#state.avatarKey, this.#state.avatar),
    ]);
    this.#state = {
      name: data?.user?.global_name ?? user.globalName ?? user.username,
      handle: user.username,
      colors,
      bannerKey: banner.key,
      avatarKey: avatar.key,
      banner: banner.data,
      avatar: avatar.data,
    };
    const { name, handle, bannerKey, avatarKey } = this.#state;
    await writeFile(this.#file("profile.json"), JSON.stringify({ name, handle, colors, bannerKey, avatarKey }, null, 2));
    return this.#state;
  }
}
