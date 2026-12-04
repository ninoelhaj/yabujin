import path from "node:path";
import { ROOT } from "./config.js";

const asset = (name) => path.join(ROOT, "assets", name);

export const ASSETS = Object.freeze({
  logo: asset("logo.png"),
  emblem: asset("pp/yabujin-sang-net.png"),
  embers: asset("embers.apng"),
  reverb: asset("reverb.wav"),
  cover: asset("pp/pochette.png"),
  goLive: asset("pp/miniature.jpg"),
  musicScene: asset("pp/scene.png"),
  thorns: asset("pp/epines.png"),
  snow: asset("neige.mp4"),
});

export const PALETTE = Object.freeze({
  waveform: "0xF2C14E",
});

const FRAKTUR_UPPER = 0x1d56c;
const FRAKTUR_LOWER = 0x1d586;

export function fraktur(text) {
  let result = "";
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      result += String.fromCodePoint(FRAKTUR_UPPER + code - 65);
    } else if (code >= 97 && code <= 122) {
      result += String.fromCodePoint(FRAKTUR_LOWER + code - 97);
    } else {
      result += char;
    }
  }
  return result;
}

export const NAME = "Yabujin";
export const ENFORCER = "Snxking";
export const WORDMARK = fraktur(NAME);
export const TAGLINE = "Reconnaissance musicale";


