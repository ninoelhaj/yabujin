import { AsyncLocalStorage } from "node:async_hooks";

export const visualCommand = new AsyncLocalStorage();
const visualFiles = new Set(["pp", "banniere", "qr", "emoji", "couleur"]);

export function scopedCard(card, text, files) {
  const scope = visualCommand.getStore();
  if (!scope) return card;
  if (card) return { ...card, invoked: scope.name, available: scope.available };
  const media = files[0]?.attachment;
  if (!visualFiles.has(scope.name) || !Buffer.isBuffer(media)) return null;
  return { command: scope.name, markdown: text, media, kind: "media" };
}
