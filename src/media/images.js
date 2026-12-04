import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { downloadImage } from "./http.js";

const ATTACHMENT_TIMEOUT_MS = 20_000;
const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 1920;
export const MAX_INPUT_PIXELS = 100_000_000;
const IMAGE_NAME = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i;

export function isImageAttachment(attachment) {
  const type = attachment?.contentType ?? "";
  return type.startsWith("image/") || IMAGE_NAME.test(attachment?.name ?? "");
}

export async function storeImage(url, directory) {
  const raw = await downloadImage(url, { timeoutMs: ATTACHMENT_TIMEOUT_MS, maxBytes: ATTACHMENT_MAX_BYTES });
  if (!raw) {
    throw new Error("Image illisible ou trop lourde (25 Mo max).");
  }
  await mkdir(directory, { recursive: true });
  const file = `${randomUUID()}.webp`;
  const info = await sharp(raw, { failOn: "none", limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 86, effort: 4 })
    .toFile(path.join(directory, file));
  return { file, width: info.width, height: info.height };
}
