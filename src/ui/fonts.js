import { existsSync } from "node:fs";

const FONT_DIR = "C:\\Windows\\Fonts\\";

export const FONTS = Object.freeze({
  heavy: { family: "Segoe UI Bold", file: `${FONT_DIR}segoeuib.ttf` },
  bold: { family: "Segoe UI Semi-Bold", file: `${FONT_DIR}seguisb.ttf` },
  regular: { family: "Segoe UI", file: `${FONT_DIR}segoeui.ttf` },
  light: { family: "Segoe UI Light", file: `${FONT_DIR}segoeuil.ttf` },
  display: { family: "Bahnschrift SemiBold", file: `${FONT_DIR}bahnschrift.ttf` },
  displayLight: { family: "Bahnschrift Light", file: `${FONT_DIR}bahnschrift.ttf` },
  mono: { family: "Cascadia Mono", file: `${FONT_DIR}CascadiaMono.ttf` },
  code: { family: "Cascadia Code", file: `${FONT_DIR}CascadiaCode.ttf` },
  serif: { family: "Palatino Linotype", file: `${FONT_DIR}pala.ttf` },
  serifBold: { family: "Palatino Linotype Bold", file: `${FONT_DIR}palab.ttf` },
  monoBold: { family: "Cascadia Mono Bold", file: `${FONT_DIR}CascadiaMono.ttf` },
});

export function fontFile(font) {
  return existsSync(font.file) ? font.file : undefined;
}

export function escapeMarkup(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
}
