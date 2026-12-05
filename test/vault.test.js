import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";
import { vaultCommands } from "../src/commands/vault.js";
import { createActions } from "../src/dashboard/actions.js";
import { Journal } from "../src/dashboard/journal.js";
import { createDashboard } from "../src/dashboard/server.js";
import { createVaultApi } from "../src/dashboard/vault-api.js";
import { openDatabase } from "../src/db.js";
import { view } from "../src/ui/views.js";
import { inflateRawSync } from "node:zlib";
import { LOCK, TRASH_DAYS, Vault, VaultError, VaultFullError, lifetimeLabel, parseLifetime, parseSize, sizeLabel } from "../src/vault.js";
import { memoryZip } from "../src/zip.js";
import { MEMBER, OWNER, PROJECT_ROOT, STRANGER, temporaryDatabase, temporaryFolder } from "./helpers.js";

const CONTACT = "336328104693989376";
const owner = { isOwner: true };
const member = {};

function picture(color, width = 64, height = 48) {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}

function openVault(t, options = {}) {
  const { db } = temporaryDatabase(t);
  const dir = path.join(temporaryFolder(t), "coffre");
  return { vault: new Vault({ db, dir, ...options }), dir };
}

function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "fin d'archive absente");
  const count = buffer.readUInt16LE(end + 10);
  let cursor = buffer.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressed = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + compressed);
    files.set(name, method === 8 ? inflateRawSync(body) : Buffer.from(body));
    cursor += 46 + nameLength;
  }
  return files;
}

async function refusal(task, pattern) {
  await assert.rejects(task, (error) => error instanceof VaultError && pattern.test(error.message));
}

describe("coffre-fort", () => {
  it("range textes et images par catégorie, sans doublon, catégorie retrouvée sans accent ni majuscule", async (t) => {
    const { vault, dir } = openVault(t);
    const red = await picture("#c0392b");
    const text = await vault.add(MEMBER, { category: "Idées", text: "première note" }, member);
    assert.equal(text.added[0].number, 1);
    assert.equal(text.added[0].kind, "text");
    const images = await vault.add(MEMBER, { category: "IDEES", text: "légende", images: [{ name: "a.png", data: red }, { name: "a-bis.png", data: red }, { name: "b.png", data: await picture("#2b6cc0") }] }, member);
    assert.equal(images.category, "Idées");
    assert.deepEqual(images.added.map((item) => item.number), [2, 3]);
    assert.deepEqual(images.skipped, [{ name: "a-bis.png", reason: "envoyée deux fois" }]);
    assert.ok(images.added.every((item) => item.text === "légende" && item.width === 64 && item.height === 48));
    await refusal(() => vault.add(MEMBER, { category: "idées", images: [{ name: "a.png", data: red }] }, member), /a\.png \(déjà dans le coffre au n°2\)\.$/);
    assert.equal(readdirSync(path.join(dir, MEMBER)).length, 4);
    assert.equal(vault.categories(MEMBER).length, 1);
  });

  it("refuse ce qui n'est pas une image propre, les textes trop longs et les catégories bizarres", async (t) => {
    const { vault } = openVault(t);
    await refusal(() => vault.add(MEMBER, { category: "Divers", images: [{ name: "faux.png", data: Buffer.from("pas une image") }] }, member), /faux\.png \(ce n'est pas une image lisible\)\.$/);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>');
    await refusal(() => vault.add(MEMBER, { category: "Divers", images: [{ name: "dessin.svg", data: svg }] }, member), /format refusé/);
    await refusal(async () => vault.add(MEMBER, { category: "Divers", images: [{ name: "point.png", data: await picture("#fff", 4, 4) }] }, member), /trop petite/);
    await refusal(() => vault.add(MEMBER, { category: "Divers", text: "x".repeat(2_001) }, member), /Texte trop long/);
    await refusal(() => vault.add(MEMBER, { category: "<script>", text: "x" }, member), /lettres, chiffres/);
    await refusal(() => vault.add(MEMBER, { category: "Divers", text: "  " }, member), /Rien à ranger/);
    await refusal(() => vault.add(MEMBER, { category: "Divers", images: Array.from({ length: 11 }, () => ({ name: "x.png", data: Buffer.alloc(1) })) }, member), /10 images au plus/);
    assert.equal(vault.usage(MEMBER).items, 0);
  });

  it("bloque les mots interdits même déguisés, sauf pour les owners", async (t) => {
    const { vault } = openVault(t, { bannedWords: ["arnaque"] });
    await refusal(() => vault.add(MEMBER, { category: "Divers", text: "une ARNAQUE claire" }, member), /mot interdit/);
    await refusal(() => vault.add(MEMBER, { category: "Divers", text: "une 𝓪𝓻𝓷𝓪𝓺𝓾𝓮 déguisée" }, member), /mot interdit/);
    await refusal(() => vault.add(MEMBER, { category: "Arnaque", text: "texte sage" }, member), /mot interdit/);
    const allowed = await vault.add(MEMBER, { category: "Divers", text: "arnaques en série" }, member);
    assert.equal(allowed.added.length, 1);
    assert.equal((await vault.add(OWNER, { category: "Divers", text: "une arnaque" }, owner)).added.length, 1);
  });

  it("retire les métadonnées des photos (auteur, GPS…)", async (t) => {
    const { vault, dir } = openVault(t);
    const photo = await sharp({ create: { width: 80, height: 60, channels: 3, background: "#884422" } }).jpeg().withExif({ IFD0: { Artist: "Quelqu'un", Copyright: "privé" } }).toBuffer();
    assert.ok((await sharp(photo).metadata()).exif);
    const stored = await vault.add(MEMBER, { category: "Photos", images: [{ name: "photo.jpg", data: photo }] }, member);
    const file = vault.filePath(MEMBER, stored.added[0]);
    const meta = await sharp(readFileSync(file)).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.exif, undefined);
    assert.ok(existsSync(path.join(dir, MEMBER, stored.added[0].mini)));
  });

  it("garde un GIF animé animé, avec une miniature fixe", async (t) => {
    const { vault } = openVault(t);
    const frame = (color) => sharp({ create: { width: 48, height: 48, channels: 4, background: color } }).raw().toBuffer();
    const pixels = Buffer.concat([await frame("#ff0000"), await frame("#00ff00"), await frame("#0000ff")]);
    const gif = await sharp(pixels, { raw: { width: 48, height: 144, channels: 4, pageHeight: 48 } }).gif({ delay: [100, 100, 100], loop: 0 }).toBuffer();
    assert.equal((await sharp(gif).metadata()).pages, 3);
    const { added: [item] } = await vault.add(MEMBER, { category: "Mèmes", images: [{ name: "danse.gif", data: gif }] }, member);
    assert.equal(item.animated, true);
    assert.equal(item.height, 48);
    assert.equal((await sharp(readFileSync(vault.filePath(MEMBER, item)), { pages: -1 }).metadata()).pages, 3);
    assert.equal((await sharp(readFileSync(vault.filePath(MEMBER, item, true))).metadata()).pages ?? 1, 1);
  });

  it("applique les quotas aux membres mais pas aux owners", async (t) => {
    const { vault } = openVault(t, { maxItems: 2, maxMegabytes: 1 });
    await vault.add(MEMBER, { category: "A", text: "un" }, member);
    await vault.add(MEMBER, { category: "A", text: "deux" }, member);
    await refusal(() => vault.add(MEMBER, { category: "A", text: "trois" }, member), /Coffre plein : 2 objets/);
    await vault.add(OWNER, { category: "A", text: "un" }, owner);
    await vault.add(OWNER, { category: "A", text: "deux" }, owner);
    assert.equal((await vault.add(OWNER, { category: "A", text: "trois" }, owner)).added[0].number, 3);
    const big = await sharp({ create: { width: 1400, height: 1400, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 90 } } }).png().toBuffer();
    const { vault: small } = openVault(t, { maxItems: 50, maxMegabytes: 1 });
    await refusal(async () => {
      for (let index = 0; index < 6; index += 1) {
        const noisy = await sharp(big).modulate({ hue: index * 40 }).png().toBuffer();
        await small.add(MEMBER, { category: "Lourd", images: [{ name: `n${index}.png`, data: noisy }] }, member);
      }
    }, /utilisés sur 1 Mo, et cet envoi pèse/);
  });

  it("respecte les verrous : lecture seule pour tous, ou pour tous sauf les owners", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Idées", text: "a" }, member);
    assert.deepEqual(vault.lock(MEMBER, "idees", member), { label: "Idées", locked: LOCK.holder });
    await refusal(() => vault.add(MEMBER, { category: "Idées", text: "b" }, member), /verrouillée : coffre deverrou Idées/);
    await refusal(() => vault.remove(MEMBER, 1, member), /verrouillée/);
    vault.unlock(MEMBER, "Idées", member);
    vault.lock(MEMBER, "Idées", { isOwner: true, asOwner: true });
    assert.equal(vault.categories(MEMBER)[0].locked, LOCK.owner);
    await refusal(() => vault.add(MEMBER, { category: "Idées", text: "c" }, member), /verrouillée par un owner/);
    assert.throws(() => vault.unlock(MEMBER, "Idées", member), /seul un owner/);
    assert.throws(() => vault.lock(MEMBER, "Idées", member), /Déjà verrouillée par un owner/);
    assert.equal((await vault.add(MEMBER, { category: "Idées", text: "d" }, owner)).added.length, 1);
    vault.unlock(MEMBER, "Idées", owner);
    assert.throws(() => vault.unlock(MEMBER, "Idées", owner), /n'est pas verrouillée/);
    assert.throws(() => vault.lock(MEMBER, "Absente", member), /introuvable/);
  });

  it("met à la corbeille, restaure, vide la corbeille et ne réutilise jamais un numéro", async (t) => {
    const { vault, dir } = openVault(t);
    await vault.add(MEMBER, { category: "Photos", images: [{ name: "a.png", data: await picture("#123456") }] }, member);
    await vault.add(MEMBER, { category: "Photos", text: "après" }, member);
    const removed = await vault.remove(MEMBER, 1, member);
    assert.equal(removed.number, 1);
    assert.equal(vault.get(MEMBER, 1), null);
    assert.equal(vault.list(MEMBER).total, 1);
    assert.equal(readdirSync(path.join(dir, MEMBER)).length, 2);
    const trash = vault.trash(MEMBER);
    assert.equal(trash.total, 1);
    assert.ok(trash.items[0].purgeAt - trash.items[0].deletedAt === TRASH_DAYS * 86_400_000);
    assert.equal(vault.usage(MEMBER).trashItems, 1);
    await refusal(() => vault.remove(MEMBER, 1, member), /Rien au n°1/);
    assert.equal((await vault.restore(MEMBER, 1, member)).number, 1);
    assert.equal(vault.trash(MEMBER).total, 0);
    await refusal(() => vault.restore(MEMBER, 1, member), /Rien au n°1 dans la corbeille/);
    await vault.remove(MEMBER, 1, member);
    await vault.remove(MEMBER, 2, member);
    assert.equal((await vault.add(MEMBER, { category: "Photos", text: "nouveau" }, member)).added[0].number, 3);
    await vault.remove(MEMBER, 3, member);
    assert.throws(() => vault.dropEmptyCategory(MEMBER, "Photos"), /encore 3 objets dans la corbeille/);
    const emptied = await vault.emptyTrash(MEMBER);
    assert.equal(emptied.count, 3);
    assert.ok(emptied.bytes > trash.bytes);
    assert.deepEqual(readdirSync(path.join(dir, MEMBER)), []);
    assert.equal(vault.dropEmptyCategory(MEMBER, "photos"), "Photos");
    assert.deepEqual(vault.categories(MEMBER), []);
  });

  it("garde le fichier d'une image remise dans le coffre quand sa copie de corbeille est effacée", async (t) => {
    const { vault, dir } = openVault(t);
    const red = await picture("#aa0000");
    await vault.add(MEMBER, { category: "Photos", images: [{ name: "a.png", data: red }] }, member);
    await vault.remove(MEMBER, 1, member);
    await vault.add(MEMBER, { category: "Photos", images: [{ name: "a.png", data: red }] }, member);
    await refusal(() => vault.restore(MEMBER, 1, member), /déjà dans ton coffre au n°2/);
    await vault.emptyTrash(MEMBER);
    assert.equal(readdirSync(path.join(dir, MEMBER)).length, 2);
    assert.ok(readFileSync(vault.filePath(MEMBER, vault.get(MEMBER, 2))).length > 0);
  });

  it("efface tout seul la corbeille après 30 jours et les objets éphémères à l'heure dite", async (t) => {
    const { db } = temporaryDatabase(t);
    const dir = path.join(temporaryFolder(t), "coffre");
    const vault = new Vault({ db, dir });
    await vault.add(MEMBER, { category: "Codes", text: "wifi : 1234", lifetime: 2 * 3_600_000 }, member);
    await vault.add(MEMBER, { category: "Codes", images: [{ name: "a.png", data: await picture("#00aa00") }], lifetime: 30 * 60_000 }, member);
    await vault.add(MEMBER, { category: "Codes", text: "pour toujours" }, member);
    await vault.add(MEMBER, { category: "Vieux", text: "jeté il y a longtemps" }, member);
    await vault.remove(MEMBER, 4, member);
    const first = vault.get(MEMBER, 1);
    assert.ok(first.expiresAt > Date.now() + 3_500_000 && first.expiresAt <= Date.now() + 7_200_000);
    assert.equal(vault.list(MEMBER).total, 3);
    db.prepare("UPDATE vault_items SET expires_at = ? WHERE owner_id = ? AND number = 2").run(Date.now() - 1, MEMBER);
    assert.equal(vault.get(MEMBER, 2), null);
    assert.equal(vault.list(MEMBER).total, 2);
    assert.equal(vault.usage(MEMBER).items, 2);
    db.prepare("UPDATE vault_items SET deleted_at = ? WHERE owner_id = ? AND number = 4").run(Date.now() - 31 * 86_400_000, MEMBER);
    assert.equal(await vault.sweep(), 2);
    assert.deepEqual(readdirSync(path.join(dir, MEMBER)), []);
    assert.equal(vault.trash(MEMBER).total, 0);
    assert.deepEqual(vault.list(MEMBER).items.map((item) => item.number), [3, 1]);
    assert.equal(await vault.sweep(), 0);
    await refusal(() => vault.add(MEMBER, { category: "Codes", text: "x", lifetime: 60_000 }, member), /entre 5 min et 365 jours/);
    assert.equal(parseLifetime("24h"), 86_400_000);
    assert.equal(parseLifetime("30min"), 1_800_000);
    assert.equal(parseLifetime("7j"), 7 * 86_400_000);
    assert.equal(parseLifetime("idées"), null);
    assert.throws(() => parseLifetime("400j"), /entre 5 min et 365 jours/);
    assert.equal(lifetimeLabel(86_400_000), "1 jour");
  });

  it("libère la corbeille la plus ancienne quand la place manque", async (t) => {
    const { vault } = openVault(t);
    vault.setQuota(MEMBER, 10);
    const noisy = await sharp({ create: { width: 1400, height: 1400, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 90 } } }).png().toBuffer();
    let number = 0;
    for (let index = 0; index < 24; index += 1) {
      const result = await vault.add(MEMBER, { category: "Lourd", images: [{ name: `n${index}.png`, data: await sharp(noisy).modulate({ hue: index * 23 }).png().toBuffer() }] }, member).catch(() => null);
      if (!result) break;
      number = result.added[0].number;
    }
    assert.ok(number >= 2);
    for (let index = 1; index <= number; index += 1) await vault.remove(MEMBER, index, member);
    assert.equal(vault.trash(MEMBER).total, number);
    assert.equal(vault.usage(MEMBER).bytes, 0);
    const fresh = await vault.add(MEMBER, { category: "Lourd", images: [{ name: "neuf.png", data: await sharp(noisy).modulate({ hue: 300 }).png().toBuffer() }] }, member);
    assert.equal(fresh.added.length, 1);
    const left = vault.trash(MEMBER);
    assert.ok(left.total < number);
    assert.ok(left.items.every((item) => item.number > number - left.total));
    assert.ok(vault.usage(MEMBER).bytes + left.bytes <= 10 * 1024 * 1024);
  });

  it("filtre, cherche et pagine chaque coffre séparément", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Paroles", text: "La ville dort, je compte les néons" }, member);
    await vault.add(MEMBER, { category: "Idées", text: "Playlist du dimanche" }, member);
    await vault.add(MEMBER, { category: "Photos", images: [{ name: "a.png", data: await picture("#334455") }] }, member);
    await vault.add(OWNER, { category: "Paroles", text: "secret de l'owner" }, owner);
    assert.equal(vault.list(MEMBER).total, 3);
    assert.equal(vault.list(MEMBER, { kind: "image" }).total, 1);
    assert.equal(vault.list(MEMBER, { category: "paroles" }).total, 1);
    assert.equal(vault.list(MEMBER, { query: "NEONS ville" }).items[0].category, "Paroles");
    assert.equal(vault.list(MEMBER, { query: "idees" }).total, 1);
    assert.equal(vault.list(MEMBER, { query: "owner" }).total, 0);
    assert.equal(vault.list(MEMBER, { since: Date.now() + 60_000 }).total, 0);
    const page = vault.list(MEMBER, { limit: 2, offset: 2 });
    assert.equal(page.total, 3);
    assert.deepEqual(page.items.map((item) => item.number), [1]);
    assert.equal(vault.get(MEMBER, 4), null);
    assert.equal(vault.get(OWNER, 1).text, "secret de l'owner");
    assert.equal(vault.filePath(MEMBER, { file: "../../.env" }), null);
    assert.equal(vault.filePath(MEMBER, { file: "0123456789ABCDEF0123456789abcdef.webp" }), null);
    assert.ok(vault.filePath(MEMBER, { file: "0123456789abcdef0123456789abcdef.webp" }).endsWith(path.join(MEMBER, "0123456789abcdef0123456789abcdef.webp")));
    assert.deepEqual(vault.vaults().map((entry) => entry.ownerId).sort(), [MEMBER, OWNER].sort());
  });

  it("numérote sans collision les ajouts lancés en même temps", async (t) => {
    const { vault } = openVault(t);
    const results = await Promise.all(Array.from({ length: 6 }, (_, index) => vault.add(MEMBER, { category: "Vite", text: `note ${index}` }, member)));
    assert.deepEqual(results.map((result) => result.added[0].number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
  });
});

function fakeCommand({ vault, author = MEMBER, isOwner = false, channelType = "GUILD_TEXT", args = "", attachments = [], roles = {} }) {
  const sent = [];
  const kept = [];
  const notices = [];
  const direct = { type: "DM", id: "dm" };
  const channel = { type: channelType, id: "salon" };
  const messenger = {
    send: async (target, payload) => {
      sent.push({ target, payload, files: [] });
      return {};
    },
    sendWithFiles: async (target, payload, files) => {
      sent.push({ target, payload, files });
      return {};
    },
    sendKept: async (target, payload, files = []) => {
      kept.push({ target, payload, files });
      return {};
    },
  };
  const ctx = {
    app: {
      vault,
      config: { commandPrefix: "yabujin ", vault: { contactId: CONTACT, contactName: "Pawel" } },
      access: { role: (id) => roles[id] ?? (id === OWNER ? "owner" : "member") },
      messenger,
      client: { user: { id: "999999999999999999" }, users: { fetch: async (id) => ({ id, createDM: async () => ({ type: "DM", id: `dm-${id}`, send: async () => ({}) }) }) } },
    },
    message: { channel, author: { id: author, createDM: async () => direct }, attachments: new Map(attachments.map((entry, index) => [String(index), entry])) },
    args,
    argv: args ? args.split(/\s+/) : [],
    isOwner,
    user: { id: author, name: "quelqu'un" },
    reply: async (payload) => notices.push(payload),
    fail: async (text) => notices.push({ fail: text }),
  };
  return { ctx, sent, kept, notices, direct, channel };
}

describe("commande coffre", () => {
  const [command] = vaultCommands;

  it("range un texte multi-lignes avec une catégorie entre guillemets et répond en MP", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent, notices, direct } = fakeCommand({ vault, args: "ajoute « mes idées » ligne un\nligne deux" });
    await command.run(ctx);
    assert.equal(sent[0].target, direct);
    assert.match(sent[0].payload.text, /Rangé dans « mes idées » : texte n°1/);
    assert.match(notices[0].text, /envoyée en MP/);
    assert.equal(vault.get(MEMBER, 1).text, "ligne un\nligne deux");
  });

  it("liste, cherche et ouvre avec les filtres", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Paroles", text: "la ville dort" }, member);
    await vault.add(MEMBER, { category: "Photos", images: [{ name: "a.png", data: await picture("#445566") }] }, member);
    const list = fakeCommand({ vault, args: "liste images 7j" });
    await command.run(list.ctx);
    assert.equal(list.sent[0].payload.card.sections[0].rows.length, 1);
    assert.equal(list.sent[0].files.length, 1);
    const search = fakeCommand({ vault, args: "cherche VILLE" });
    await command.run(search.ctx);
    assert.equal(search.sent[0].payload.card.sections[0].rows[0].badge, "1");
    const show = fakeCommand({ vault, args: "voir n°2" });
    await command.run(show.ctx);
    assert.equal(show.sent[0].files[0].name, "coffre-2.webp");
    const missing = fakeCommand({ vault, args: "voir 9" });
    await command.run(missing.ctx);
    assert.match(missing.sent[0].payload.text, /Rien au n°9/);
  });

  it("garde chaque coffre privé : seul un owner ouvre celui d'un autre", async (t) => {
    const { vault } = openVault(t);
    await vault.add(OWNER, { category: "Secret", text: "à moi" }, owner);
    const peek = fakeCommand({ vault, args: `<@${OWNER}> liste` });
    await command.run(peek.ctx);
    assert.match(peek.notices[0].fail, /Chacun son coffre/);
    assert.equal(peek.sent.length, 0);
    const boss = fakeCommand({ vault, author: OWNER, isOwner: true, args: `<@${MEMBER}> ajoute Notes salut` });
    await command.run(boss.ctx);
    assert.match(boss.sent[0].payload.text, /On ne range que dans son propre coffre/);
    const look = fakeCommand({ vault, author: STRANGER, isOwner: true, args: `${OWNER} liste` });
    await command.run(look.ctx);
    assert.match(look.sent[0].payload.text, new RegExp(`Coffre de <@${OWNER}>`));
  });

  it("prévient dans le salon, sans rien du coffre, quand les MP du membre sont fermés", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Secret", text: "code 1234" }, member);
    const { ctx, sent, notices, direct } = fakeCommand({ vault, args: "liste" });
    ctx.app.messenger.send = async (target, payload) => {
      sent.push({ target, payload, files: [] });
      return target === direct ? null : {};
    };
    await command.run(ctx);
    assert.equal(sent[0].target, direct);
    assert.equal(notices.length, 1);
    assert.doesNotMatch(JSON.stringify(notices[0]), /envoyée en MP/);
    assert.match(JSON.stringify(notices[0]), /MP/);
    assert.doesNotMatch(JSON.stringify(notices[0]), /1234|Secret/);
  });

  it("prévient quand l'export ne peut pas partir en MP, sans bloquer l'essai suivant", async (t) => {
    const { vault } = openVault(t);
    const LONER = "400000000000000004";
    await vault.add(LONER, { category: "Idées", text: "une idée" }, member);
    const closed = fakeCommand({ vault, author: LONER, args: "export" });
    closed.ctx.app.messenger.send = async () => null;
    closed.ctx.app.messenger.sendKept = async () => null;
    await command.run(closed.ctx);
    assert.equal(closed.notices.length, 1);
    assert.match(JSON.stringify(closed.notices[0]), /MP/);
    const retry = fakeCommand({ vault, author: LONER, args: "export" });
    await command.run(retry.ctx);
    assert.doesNotMatch(JSON.stringify(retry.sent), /toutes les 10 minutes/);
    assert.equal(retry.kept.filter((entry) => entry.files.length).length, 1);
    assert.match(JSON.stringify(retry.notices[0] ?? {}), /MP/);
  });

  it("se tape sans préfixe seulement avec une vraie sous-commande, un numéro ou une mention", () => {
    const { accepts } = command.bare;
    assert.deepEqual(command.bare.names, ["vault"]);
    for (const args of ["", "add acheter du lait", "ADD", "12", "n°12", "cherche lait", "aide", "corbeille", "export", `<@${MEMBER}> liste`]) {
      assert.equal(accepts(args), true, args);
    }
    for (const args of ["c'est trop bien", "of glass", "lol", "123abc"]) {
      assert.equal(accepts(args), false, args);
    }
  });

  it("vault add range un texte tout seul dans « Textes », sans catégorie à taper", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent } = fakeCommand({ vault, args: "add acheter du lait\net du pain" });
    await command.run(ctx);
    assert.match(sent[0].payload.text, /Rangé dans « Textes »/);
    const item = vault.get(MEMBER, 1);
    assert.equal(item.kind, "text");
    assert.equal(item.category, "Textes");
    assert.equal(item.text, "acheter du lait\net du pain");
  });

  it("vault add range les images jointes dans « Images », avec le texte en légende", async (t) => {
    const { vault } = openVault(t);
    const data = await picture("#aa2233");
    const original = globalThis.fetch;
    t.after(() => {
      globalThis.fetch = original;
    });
    globalThis.fetch = async () => new Response(data, { status: 200, headers: { "content-type": "image/png" } });
    const { ctx, sent } = fakeCommand({ vault, args: "add mon chat", attachments: [{ name: "chat.png", url: "https://cdn.discordapp.com/attachments/1/2/chat.png", size: data.length, contentType: "image/png" }] });
    await command.run(ctx);
    assert.match(sent[0].payload.text, /Rangé dans « Images »/);
    const item = vault.get(MEMBER, 1);
    assert.equal(item.kind, "image");
    assert.equal(item.category, "Images");
    assert.equal(item.text, "mon chat");
  });

  it("vault add #catégorie range où on veut, et vault add seul explique quoi faire", async (t) => {
    const { vault } = openVault(t);
    const tagged = fakeCommand({ vault, args: "add #idées une playlist du dimanche" });
    await command.run(tagged.ctx);
    assert.equal(vault.get(MEMBER, 1).category, "idées");
    assert.equal(vault.get(MEMBER, 1).text, "une playlist du dimanche");
    const empty = fakeCommand({ vault, args: "add" });
    await command.run(empty.ctx);
    assert.match(empty.sent[0].payload.text, /vault add mon texte/);
    assert.equal(vault.usage(MEMBER).items, 1);
  });

  it("refuse les pièces jointes qui ne viennent pas de Discord sans rien télécharger", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent } = fakeCommand({ vault, args: "add", attachments: [{ name: "x.png", url: "http://127.0.0.1/x.png", size: 10, contentType: "image/png" }] });
    await command.run(ctx);
    assert.match(sent[0].payload.text, /x\.png \(lien refusé\)/);
    assert.equal(vault.usage(MEMBER).items, 0);
  });

  it("répond dans le salon pour le compte lui-même et en MP pour un membre déjà en MP", async (t) => {
    const { vault } = openVault(t);
    const own = fakeCommand({ vault, author: "999999999999999999", isOwner: true, args: "" });
    await command.run(own.ctx);
    assert.equal(own.sent[0].target, own.channel);
    const dm = fakeCommand({ vault, channelType: "DM", args: "" });
    await command.run(dm.ctx);
    assert.equal(dm.sent[0].target, dm.channel);
    assert.equal(dm.notices.length, 0);
  });

  it("range sans le mot ajoute, ouvre une catégorie ou un objet par son numéro", async (t) => {
    const { vault } = openVault(t);
    const quick = fakeCommand({ vault, args: "idées acheter du lait\net du pain" });
    await command.run(quick.ctx);
    assert.match(quick.sent[0].payload.text, /Rangé dans « idées » : texte n°1 · 1 Ko sur 1 Go \(0 %\)/);
    assert.equal(vault.get(MEMBER, 1).text, "acheter du lait\net du pain");
    const open = fakeCommand({ vault, args: "IDÉES" });
    await command.run(open.ctx);
    assert.equal(open.sent[0].payload.card.command, "coffre liste");
    const item = fakeCommand({ vault, args: "1" });
    await command.run(item.ctx);
    assert.match(item.sent[0].payload.text, /n°1 · idées/);
    const empty = fakeCommand({ vault, args: "inconnue" });
    await command.run(empty.ctx);
    assert.match(empty.sent[0].payload.text, /Rien dans « inconnue »/);
    const typo = fakeCommand({ vault, args: "chrche lait" });
    await command.run(typo.ctx);
    assert.match(typo.sent[0].payload.text, /Tu voulais dire yabujin coffre cherche/);
    assert.equal(vault.usage(MEMBER).items, 1);
  });

  it("range le texte du message auquel on répond", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent } = fakeCommand({ vault, args: "citations" });
    ctx.message.reference = { messageId: "123" };
    ctx.message.fetchReference = async () => ({ content: "une phrase à garder", attachments: new Map(), embeds: [] });
    await command.run(ctx);
    assert.match(sent[0].payload.text, /Rangé dans « citations »/);
    assert.equal(vault.get(MEMBER, 1).text, "une phrase à garder");
  });

  it("répond en MP même quand l'erreur arrive en cours de route", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent, notices, direct } = fakeCommand({ vault, args: "liste <script>" });
    await command.run(ctx);
    assert.equal(sent[0].target, direct);
    assert.match(sent[0].payload.text, /lettres, chiffres/);
    assert.equal(notices.some((entry) => entry.fail), false);
  });

it("range pour une durée, met à la corbeille et restaure depuis Discord", async (t) => {
    const { vault } = openVault(t);
    const timed = fakeCommand({ vault, args: "24h codes wifi : 1234" });
    await command.run(timed.ctx);
    assert.match(timed.sent[0].payload.text, /Rangé dans « codes » : texte n°1 · s'efface <t:\d+:R>/);
    assert.ok(vault.get(MEMBER, 1).expiresAt > Date.now());
    assert.equal(vault.get(MEMBER, 1).text, "wifi : 1234");
    const wrong = fakeCommand({ vault, args: "999j codes trop long" });
    await command.run(wrong.ctx);
    assert.match(wrong.sent[0].payload.text, /entre 5 min et 365 jours/);
    const remove = fakeCommand({ vault, args: "supprime 1" });
    await command.run(remove.ctx);
    assert.match(remove.sent[0].payload.text, /n°1 mis à la corbeille pour 30 jours · yabujin coffre restaure 1/);
    const trash = fakeCommand({ vault, args: "corbeille" });
    await command.run(trash.ctx);
    assert.equal(trash.sent[0].payload.card.command, "coffre corbeille");
    assert.equal(trash.sent[0].payload.card.sections[0].rows[0].badge, "1");
    const restore = fakeCommand({ vault, args: "restaure 1" });
    await command.run(restore.ctx);
    assert.match(restore.sent[0].payload.text, /n°1 remis dans « codes »/);
    await vault.remove(MEMBER, 1, member);
    const ask = fakeCommand({ vault, args: "corbeille vide" });
    await command.run(ask.ctx);
    assert.match(ask.sent[0].payload.text, /Pour confirmer : yabujin coffre corbeille vide oui/);
    assert.equal(vault.trash(MEMBER).total, 1);
    const empty = fakeCommand({ vault, args: "corbeille vide oui" });
    await command.run(empty.ctx);
    assert.match(empty.sent[0].payload.text, /Corbeille vidée : 1 objet effacé pour de bon/);
    assert.equal(vault.trash(MEMBER).total, 0);
  });

  it("partage un objet en MP à un membre, jamais à quelqu'un qui n'utilise pas le bot", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Recettes", text: "pâtes au pesto" }, member);
    await vault.add(MEMBER, { category: "Photos", text: "coucher de soleil", images: [{ name: "a.png", data: await picture("#ff8800") }] }, member);
    const text = fakeCommand({ vault, args: `partage 1 <@${OWNER}> <@${STRANGER}>`, roles: { [STRANGER]: "none" } });
    await command.run(text.ctx);
    const toOwner = text.kept.filter((entry) => entry.target.id === `dm-${OWNER}`);
    assert.equal(toOwner.length, 2);
    assert.match(toOwner[0].payload, /te partage le n°1 de son coffre \(« Recettes »\)\. Pour le garder dans ton coffre : réponds au message ci-dessous avec yabujin coffre <catégorie>/);
    assert.equal(toOwner[1].payload, "pâtes au pesto");
    assert.equal(text.kept.some((entry) => entry.target.id === `dm-${STRANGER}`), false);
    assert.match(text.sent[0].payload.text, new RegExp(`n°1 envoyé en MP à <@${OWNER}> · pas envoyé à <@${STRANGER}> \\(n'utilise pas le bot\\)`));
    const image = fakeCommand({ vault, args: `partage 2 <@${OWNER}>` });
    await command.run(image.ctx);
    const sentImage = image.kept.find((entry) => entry.files.length);
    assert.equal(sentImage.files[0].name, "coffre-2.webp");
    assert.equal(sentImage.payload, "coucher de soleil");
    const missing = fakeCommand({ vault, args: `partage 9 <@${OWNER}>` });
    await command.run(missing.ctx);
    assert.match(missing.sent[0].payload.text, /Rien au n°9/);
    const self = fakeCommand({ vault, args: `partage 1 <@${MEMBER}>` });
    await command.run(self.ctx);
    assert.match(self.sent[0].payload.text, /c'est toi/);
  });

  it("exporte le coffre en .zip dans les MP, avec un sommaire, mais pas depuis le compte du bot", async (t) => {
    const { vault } = openVault(t);
    await vault.add(MEMBER, { category: "Idées", text: "acheter du lait" }, member);
    await vault.add(MEMBER, { category: "Photos", text: "la plage", images: [{ name: "a.png", data: await picture("#3366ff", 300, 200) }] }, member);
    await vault.add(MEMBER, { category: "Idées", text: "éphémère", lifetime: 3_600_000 }, member);
    const { ctx, kept, sent, direct } = fakeCommand({ vault, args: "export" });
    await command.run(ctx);
    assert.match(sent[0].payload.text, /Export de ton coffre en cours : 3 objets/);
    const zips = kept.filter((entry) => entry.files.length);
    assert.equal(zips.length, 1);
    assert.equal(zips[0].target, direct);
    const files = readZip(zips[0].files[0].attachment);
    assert.deepEqual([...files.keys()].sort(), ["Idées/0001.txt", "Idées/0003.txt", "Photos/0002.webp", "sommaire.txt"]);
    assert.equal(files.get("Idées/0001.txt").toString("utf8"), "acheter du lait");
    assert.equal((await sharp(files.get("Photos/0002.webp")).metadata()).width, 300);
    const summary = files.get("sommaire.txt").toString("utf8");
    assert.match(summary, /n°2 · Photos · .+ · Photos\/0002\.webp · la plage/);
    assert.match(summary, /n°3 · Idées · .+ · s'efface le /);
    assert.match(kept.at(-1).payload.text, /Export fini : 1 fichier \.zip, 3 objets/);
    const again = fakeCommand({ vault, args: "export" });
    await command.run(again.ctx);
    assert.match(again.sent[0].payload.text, /Un export toutes les 10 minutes/);
    const own = fakeCommand({ vault, author: "999999999999999999", isOwner: true, args: "export" });
    await command.run(own.ctx);
    assert.match(own.sent[0].payload.text, /Tout télécharger/);
  });

  it("exporte une seule catégorie et refuse une catégorie vide", async (t) => {
    const { vault } = openVault(t);
    await vault.add(STRANGER, { category: "Idées", text: "une" }, member);
    await vault.add(STRANGER, { category: "Autres", text: "deux" }, member);
    const only = fakeCommand({ vault, author: STRANGER, args: "export idées" });
    await command.run(only.ctx);
    const files = readZip(only.kept.find((entry) => entry.files.length).files[0].attachment);
    assert.deepEqual([...files.keys()].sort(), ["Idées/0001.txt", "sommaire.txt"]);
    const nothing = fakeCommand({ vault, author: OWNER, isOwner: true, args: "export vide" });
    await command.run(nothing.ctx);
    assert.match(nothing.sent[0].payload.text, /Rien à exporter dans « vide »/);
  });

  it("montre l'aide quand le coffre est vide, avec la place et le contact", async (t) => {
    const { vault } = openVault(t);
    const { ctx, sent } = fakeCommand({ vault, args: "" });
    await command.run(ctx);
    assert.equal(sent[0].payload.card.command, "coffre aide");
    assert.match(sent[0].payload.text, /Ta place : 0 Mo sur 1 Go/);
    assert.match(sent[0].payload.text, new RegExp(`contacte Pawel \\(<@${CONTACT}>\\)`));
  });
});

describe("archive .zip", () => {
  it("écrit une archive lisible : noms accentués, texte compressé, image telle quelle", async () => {
    const { writer, buffer } = memoryZip();
    await writer.add("Idées/0001.txt", Buffer.from("été 日本"), { compress: true });
    await writer.add("Photos/0002.bin", Buffer.from([1, 2, 3]), {});
    await writer.finish();
    const files = readZip(buffer());
    assert.equal(files.get("Idées/0001.txt").toString("utf8"), "été 日本");
    assert.deepEqual([...files.get("Photos/0002.bin")], [1, 2, 3]);
  });

  it("donne aux catégories nommées comme un périphérique Windows un dossier que Windows sait extraire", async (t) => {
    const { vault } = openVault(t);
    for (const category of ["Aux", "con", "NUL", "Lpt1", "Normal"]) {
      await vault.add(MEMBER, { category, text: `dans ${category}` }, member);
    }
    const folders = [];
    for await (const entry of vault.exportEntries(MEMBER, vault.exportItems(MEMBER))) {
      if (entry.name.includes("/")) folders.push(entry.name.split("/")[0]);
    }
    assert.equal(folders.length, 5);
    for (const folder of folders) {
      assert.doesNotMatch(folder, /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i, folder);
    }
    assert.ok(folders.includes("Normal"));
  });
});

describe("place du coffre", () => {
  const [command] = vaultCommands;

  it("refuse l'envoi qui dépasse la place, avec la place utilisée et la limite", async (t) => {
    const { vault } = openVault(t);
    vault.setQuota(MEMBER, 10);
    const noisy = await sharp({ create: { width: 1400, height: 1400, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 90 } } }).png().toBuffer();
    await assert.rejects(async () => {
      for (let index = 0; index < 24; index += 1) {
        await vault.add(MEMBER, { category: "Lourd", images: [{ name: `n${index}.png`, data: await sharp(noisy).modulate({ hue: index * 23 }).png().toBuffer() }] }, member);
      }
    }, (error) => error instanceof VaultFullError && /^Coffre plein : .+ utilisés sur 10 Mo, et cet envoi pèse .+\.$/.test(error.message));
    assert.ok(vault.usage(MEMBER).bytes <= 10 * 1024 * 1024);
    assert.equal((await vault.add(OWNER, { category: "Lourd", images: [{ name: "o.png", data: noisy }] }, owner)).added.length, 1);
  });

  it("dit au membre de contacter Pawel quand son coffre est plein ou presque", async () => {
    const full = {
      categories: () => [],
      usage: () => ({ items: 9, bytes: 1024 ** 3, maxBytes: 1024 ** 3, custom: false, nearlyFull: true }),
      add: async () => {
        throw new VaultFullError("Coffre plein : 1 Go utilisés sur 1 Go, et cet envoi pèse 1 Ko.", { used: 1024 ** 3, limit: 1024 ** 3 });
      },
    };
    const { ctx, sent } = fakeCommand({ vault: full, args: "idées un texte de plus" });
    await command.run(ctx);
    assert.equal(sent[0].payload.text.includes(`Coffre plein : 1 Go utilisés sur 1 Go, et cet envoi pèse 1 Ko. Pour plus de place, contacte Pawel (<@${CONTACT}>).`), true);
    const nearly = view.vaultAdded({ added: [{ number: 4, kind: "text" }], skipped: [], category: "idées", usage: { items: 4, bytes: 950 * 1024 ** 2, maxBytes: 1024 ** 3, nearlyFull: true }, contact: { id: CONTACT, name: "Pawel" } });
    assert.match(nearly.text, new RegExp(`950 Mo sur 1 Go \\(93 %\\) · bientôt plein : contacte Pawel \\(<@${CONTACT}>\\) pour plus de place`));
  });

  it("laisse les owners et Pawel agrandir un coffre, pas les membres", async (t) => {
    const { vault } = openVault(t);
    const show = fakeCommand({ vault, args: "place" });
    await command.run(show.ctx);
    assert.match(show.sent[0].payload.text, /Ton coffre : 0 Mo sur 1 Go \(0 %\) · 0 objet · plus de place : contacte Pawel/);
    const sneaky = fakeCommand({ vault, args: `place <@${MEMBER}> 50go` });
    await command.run(sneaky.ctx);
    assert.match(sneaky.sent[0].payload.text, /Seuls les owners et Pawel peuvent changer la place/);
    const pawel = fakeCommand({ vault, author: CONTACT, args: `place <@${MEMBER}> 5go` });
    await command.run(pawel.ctx);
    assert.match(pawel.sent[0].payload.text, new RegExp(`Coffre de <@${MEMBER}> : 5 Go`));
    assert.equal(vault.usage(MEMBER).maxBytes, 5 * 1024 ** 3);
    assert.equal(vault.usage(MEMBER).custom, true);
    const viaMention = fakeCommand({ vault, author: CONTACT, args: `<@${MEMBER}> place` });
    await command.run(viaMention.ctx);
    assert.match(viaMention.sent[0].payload.text, /5 Go \(0 %\) \(place agrandie\)/);
    const peek = fakeCommand({ vault, author: CONTACT, args: `<@${MEMBER}> liste` });
    await command.run(peek.ctx);
    assert.match(peek.notices[0].fail, /Chacun son coffre/);
    const boss = fakeCommand({ vault, author: OWNER, isOwner: true, args: `place <@${MEMBER}> défaut` });
    await command.run(boss.ctx);
    assert.match(boss.sent[0].payload.text, /1 Go \(place par défaut\)/);
    assert.equal(vault.usage(MEMBER).custom, false);
    const wrong = fakeCommand({ vault, author: OWNER, isOwner: true, args: `place <@${MEMBER}> beaucoup` });
    await command.run(wrong.ctx);
    assert.match(wrong.sent[0].payload.text, /Taille illisible/);
  });

  it("lit les tailles en Go, Mo ou To et les écrit en français", () => {
    assert.equal(parseSize("2go"), 2048);
    assert.equal(parseSize("1,5 Go"), 1536);
    assert.equal(parseSize("500mo"), 500);
    assert.equal(parseSize("défaut"), null);
    assert.throws(() => parseSize("5mo"), /hors limites/);
    assert.throws(() => parseSize("2to"), /hors limites/);
    assert.equal(sizeLabel(0), "0 Mo");
    assert.equal(sizeLabel(1536 * 1024 * 1024), "1,5 Go");
    assert.equal(sizeLabel(1024 ** 4), "1 To");
  });
});

const PORT = 51_000 + Math.floor(Math.random() * 2_000);
const HOST = `127.0.0.1:${PORT}`;

function call({ method = "GET", route = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port: PORT, method, path: route, headers: { host: HOST, ...headers } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks);
        let json = null;
        try {
          json = JSON.parse(raw.toString("utf8"));
        } catch {}
        resolve({ status: response.statusCode, headers: response.headers, json, raw });
      });
    });
    outgoing.on("error", reject);
    if (body !== null) outgoing.write(body);
    outgoing.end();
  });
}

describe("coffre dans le panneau", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "yabujin-coffre-api-"));
  const { db } = openDatabase({ file: path.join(folder, "test.db"), accessFile: path.join(folder, "absent.json") });
  const vault = new Vault({ db, dir: path.join(folder, "coffre"), maxItems: 50, maxMegabytes: 10 });
  const fleet = { workers: [{ index: 0, label: "compte 1", client: { user: { id: OWNER, username: "patron", globalName: "Patron", displayAvatarURL: () => null }, users: { cache: new Map() } } }] };
  const api = createVaultApi({ vault, fleet, holder: () => OWNER });
  let panel;
  let cookie;
  const get = (route) => call({ route, headers: { cookie } });
  const action = (name, payload = {}) => call({ method: "POST", route: "/api/action", headers: { cookie, "content-type": "application/json", "x-yabujin": "1" }, body: JSON.stringify({ name, payload }) });
  const upload = (body, category, headers = {}) => call({ method: "POST", route: `/api/vault/upload?category=${encodeURIComponent(category)}`, headers: { cookie, "content-type": "application/octet-stream", "x-yabujin": "1", "x-file-name": encodeURIComponent("envoi.png"), ...headers }, body });

  before(async () => {
    await vault.add(MEMBER, { category: "Mèmes", images: [{ name: "m.png", data: await picture("#aa3366") }] }, member);
    panel = createDashboard({
      port: PORT,
      keyFile: path.join(folder, "dashboard.key"),
      logoFile: path.join(PROJECT_ROOT, "assets", "logo.png"),
      state: { snapshot: () => ({ now: Date.now(), accounts: [] }) },
      journal: new Journal(),
      vault: api,
      actions: createActions({ fleet: { workers: [] }, access: {}, guard: {}, screen: { event() {} }, maxVolume: 200, vault: api }),
      onError: () => {},
    });
    await panel.start();
    const key = readFileSync(path.join(folder, "dashboard.key"), "utf8").trim();
    const opened = await call({ route: `/?k=${encodeURIComponent(key)}` });
    cookie = opened.headers["set-cookie"][0].split(";")[0];
  });

  after(async () => {
    await panel?.stop();
    db.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("reste fermé sans session", async () => {
    assert.equal((await call({ route: "/api/vault/vaults" })).status, 401);
    assert.equal((await call({ route: `/api/vault/file/${MEMBER}/1` })).status, 401);
  });

  it("liste les coffres, le sien en premier", async () => {
    const response = await get("/api/vault/vaults");
    assert.equal(response.status, 200);
    assert.deepEqual(response.json.vaults.map((entry) => [entry.ownerId, entry.mine]), [[OWNER, true], [MEMBER, false]]);
    assert.equal(response.json.limits.imagesPerDeposit, 10);
  });

  it("reçoit une image seulement avec l'en-tête du panneau et la sert sans exposer les fichiers", async () => {
    const image = await picture("#118844", 320, 200);
    assert.equal((await upload(image, "Captures", { "x-yabujin": "" })).status, 403);
    assert.equal((await call({ method: "POST", route: "/api/vault/upload?category=Captures", headers: { cookie, "content-type": "image/png", "x-yabujin": "1" }, body: image })).status, 415);
    const sent = await upload(image, "Captures", { "x-caption": encodeURIComponent("légende") });
    assert.equal(sent.status, 200);
    assert.match(sent.json.message, /rangée dans « Captures » \(n°1\)/);
    const twice = await upload(image, "Captures");
    assert.equal(twice.status, 400);
    assert.match(twice.json.error, /déjà dans le coffre au n°1/);
    const listed = await get(`/api/vault/items?owner=${OWNER}`);
    assert.equal(listed.json.items[0].text, "légende");
    assert.equal(listed.json.items[0].file, undefined);
    assert.equal(listed.json.items[0].mini, undefined);
    const full = await get(`/api/vault/file/${OWNER}/1`);
    assert.equal(full.status, 200);
    assert.equal(full.headers["content-type"], "image/webp");
    assert.equal((await sharp(full.raw).metadata()).width, 320);
    assert.equal((await get(`/api/vault/file/${OWNER}/1/mini`)).status, 200);
    assert.equal((await get(`/api/vault/file/${OWNER}/9`)).status, 404);
    assert.equal((await get(`/api/vault/file/${OWNER}/..%2F..%2Ftest.db`)).status, 404);
    assert.equal((await call({ method: "POST", route: `/api/vault/file/${OWNER}/1`, headers: { cookie, "x-yabujin": "1" } })).status, 405);
  });

  it("filtre le contenu d'un coffre et refuse un coffre inconnu", async () => {
    assert.equal((await get(`/api/vault/items?owner=${MEMBER}&kind=image`)).json.total, 1);
    assert.equal((await get(`/api/vault/items?owner=${MEMBER}&kind=text`)).json.total, 0);
    assert.equal((await get(`/api/vault/items?owner=${MEMBER}&q=memes`)).json.total, 1);
    const unknown = await get("/api/vault/items?owner=abc");
    assert.equal(unknown.status, 400);
    assert.match(unknown.json.error, /Coffre inconnu/);
    assert.equal((await get(`/api/vault/items?owner=${MEMBER}&category=${encodeURIComponent("<x>")}`)).status, 400);
  });

  it("range, verrouille, déverrouille et supprime depuis le panneau", async () => {
    const added = await action("vault.addText", { category: "Notes", text: "depuis le panneau" });
    assert.equal(added.status, 200);
    assert.match(added.json.message, /Texte rangé dans « Notes » \(n°2\)/);
    assert.equal((await action("vault.lock", { owner: MEMBER, category: "Mèmes" })).status, 200);
    assert.equal(vault.categories(MEMBER)[0].locked, LOCK.owner);
    assert.equal((await action("vault.unlock", { owner: MEMBER, category: "Mèmes" })).status, 200);
    const removed = await action("vault.remove", { owner: MEMBER, number: 1 });
    assert.match(removed.json.message, /mis à la corbeille pour 30 jours/);
    assert.equal(vault.usage(MEMBER).items, 0);
    const trash = await get(`/api/vault/items?owner=${MEMBER}&trash=1`);
    assert.equal(trash.json.trash, true);
    assert.equal(trash.json.items[0].number, 1);
    assert.equal(trash.json.items[0].file, undefined);
    assert.equal((await get(`/api/vault/file/${MEMBER}/1/mini`)).status, 200);
    assert.equal((await action("vault.dropCategory", { owner: MEMBER, category: "Mèmes" })).status, 400);
    assert.match((await action("vault.restore", { owner: MEMBER, number: 1 })).json.message, /n°1 remis dans « Mèmes »/);
    await action("vault.remove", { owner: MEMBER, number: 1 });
    assert.match((await action("vault.emptyTrash", { owner: MEMBER })).json.message, /Corbeille vidée : 1 objet effacé/);
    assert.equal((await action("vault.emptyTrash", { owner: MEMBER })).status, 400);
    assert.equal((await action("vault.dropCategory", { owner: MEMBER, category: "Mèmes" })).status, 200);
    const refused = await action("vault.addText", { category: "Notes", text: "" });
    assert.equal(refused.status, 400);
    const timed = await action("vault.addText", { category: "Notes", text: "éphémère", lifetime: 3_600_000 });
    assert.equal(timed.status, 200);
    assert.ok(vault.get(OWNER, 3).expiresAt > Date.now());
  });

  it("télécharge tout un coffre en .zip, ou une seule catégorie", async () => {
    const whole = await get(`/api/vault/export/${OWNER}`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers["content-type"], "application/zip");
    assert.match(whole.headers["content-disposition"], /^attachment; filename="coffre-\d{4}-\d{2}-\d{2}\.zip"$/);
    const files = readZip(whole.raw);
    assert.ok(files.has("Captures/0001.webp"));
    assert.ok(files.has("Notes/0002.txt"));
    assert.ok(files.has("sommaire.txt"));
    const notes = readZip((await get(`/api/vault/export/${OWNER}?category=Notes`)).raw);
    assert.deepEqual([...notes.keys()].sort(), ["Notes/0002.txt", "Notes/0003.txt", "sommaire.txt"]);
    assert.equal((await get(`/api/vault/export/${MEMBER}`)).status, 404);
    assert.equal((await get(`/api/vault/export/${OWNER}?category=${encodeURIComponent("<x>")}`)).status, 400);
    assert.equal((await call({ route: `/api/vault/export/${OWNER}` })).status, 401);
  });
});
