import sharp from "sharp";
import { centipedeFrames } from "../media/centipede.js";
import { themeOf } from "./themes.js";

const CARD_WIDTH = 880;
const BANNER_BAND = 190;
const EDGE_BAND = 60;
const TOAST_BUCKET = 80;
const TOAST_HEIGHT = 76;
const QUALITY = 82;

const LANES = Object.freeze({
  banner: () => ({ height: BANNER_BAND, top: 0, scene: { scale: 0.75, baseY: 70 } }),
  edge: () => ({ height: EDGE_BAND, top: 0, scene: { scale: 0.42, baseY: 16, amplitude: 4, wavelength: 380, reach: 200 } }),
  toast: (height) => ({ height: 30, top: height - 30, scene: { scale: 0.3, baseY: 19, amplitude: 2, wavelength: 300, reach: 110, shots: 2, stopAt: 0.55 } }),
});

function laneOf(card, theme, height) {
  if (card?.kind === "toast") {
    return LANES.toast(height);
  }
  return themeOf(theme).layout === "profile" ? LANES.banner() : LANES.edge();
}

function blend(target, width, height, top, overlay, overlayWidth, overlayHeight) {
  const rows = Math.min(overlayHeight, height - top);
  const columns = Math.min(width, overlayWidth);
  for (let y = 0; y < rows; y += 1) {
    let source = y * overlayWidth * 4;
    let destination = ((y + top) * width) * 4;
    for (let x = 0; x < columns; x += 1, source += 4, destination += 4) {
      const alpha = (overlay[source + 3] * target[destination + 3]) / 255;
      if (alpha < 1) {
        continue;
      }
      const keep = 255 - alpha;
      target[destination] = (overlay[source] * alpha + target[destination] * keep) / 255;
      target[destination + 1] = (overlay[source + 1] * alpha + target[destination + 1] * keep) / 255;
      target[destination + 2] = (overlay[source + 2] * alpha + target[destination + 2] * keep) / 255;
    }
  }
}

export async function animateCard(still, card, theme) {
  const { data, info } = await sharp(still).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const lane = laneOf(card, theme, info.height);
  const bandWidth = card?.kind === "toast" ? Math.ceil(info.width / TOAST_BUCKET) * TOAST_BUCKET : info.width;
  const bandHeight = Math.min(lane.height, info.height);
  const overlay = await centipedeFrames(bandWidth, bandHeight, lane.scene);
  const frameSize = data.length;
  const stacked = Buffer.allocUnsafe(frameSize * overlay.frames.length);
  overlay.frames.forEach((frame, index) => {
    const target = stacked.subarray(index * frameSize, (index + 1) * frameSize);
    data.copy(target);
    blend(target, info.width, info.height, Math.max(0, lane.top), frame, overlay.width, overlay.height);
  });
  return sharp(stacked, { raw: { width: info.width, height: info.height * overlay.frames.length, channels: 4, pageHeight: info.height } })
    .webp({ quality: QUALITY, alphaQuality: 90, effort: 4, smartSubsample: true, loop: 0, delay: overlay.frames.map(() => overlay.delay) })
    .toBuffer();
}

export async function warmAnimations(theme) {
  const main = themeOf(theme).layout === "profile" ? LANES.banner() : LANES.edge();
  await centipedeFrames(CARD_WIDTH, main.height, main.scene);
  const toast = LANES.toast(TOAST_HEIGHT);
  for (let width = 400; width <= CARD_WIDTH; width += TOAST_BUCKET) {
    await centipedeFrames(width, toast.height, toast.scene);
  }
}
