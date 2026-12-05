import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { DailyBackup } from "../src/backup.js";
import { createCollection, knownProfiles, mergeProfiles, scanInBatches } from "../src/collect.js";
import { collectReport } from "../src/dashboard/web/pages/system.js";
import { NameBook } from "../src/names.js";
import { MEMBER, OWNER, STRANGER, temporaryDatabase, temporaryFolder } from "./helpers.js";

const user = (id, username, globalName = null) => ({ id, username, globalName, bot: false });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cacheOf(list) {
  return { cache: new Map(list.map((entry) => [entry.id ?? entry.user.id, entry])) };
}

function fakeClient({ guilds = [], users = [] } = {}) {
  const client = new EventEmitter();
  client.guilds = cacheOf(guilds);
  client.users = cacheOf(users);
  return client;
}

function guildWith(id, name, people) {
  const guild = { id, name, members: { cache: new Map() } };
  for (const [person, nickname] of people) {
    guild.members.cache.set(person.id, { user: person, guild, nickname });
  }
  return guild;
}

describe("collecte des pseudos", () => {
  it("note d'où vient chaque relevé", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "vocalise"), null, "voice");
    names.record(user(OWNER, "lecteur"), null, "lookup");
    names.record(user(STRANGER, "inconnu"), null, "nimporte");
    assert.equal(names.history(MEMBER)[0].source, "voice");
    assert.equal(names.history(OWNER)[0].source, "lookup");
    assert.equal(names.history(STRANGER)[0].source, "message");
    const health = names.health();
    assert.equal(health.written, 3);
    assert.deepEqual(health.bySource, { voice: 1, lookup: 1, message: 1 });
  });

  it("garde la première source quand le pseudo est revu", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "fidele"), null, "join");
    names.clear("000000000000000000");
    names.record(user(MEMBER, "fidele"), null, "message");
    assert.equal(names.history(MEMBER)[0].source, "join");
  });

  it("ne perd rien si la base refuse d'écrire, puis réessaie", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    db.exec("ALTER TABLE names RENAME TO names_pause");
    assert.equal(names.record(user(MEMBER, "patient")), false);
    assert.equal(names.recordMany([[user(OWNER, "groupe"), null]]), 0);
    assert.equal(names.pendingCount, 2);
    assert.match(names.health().lastError, /names/);
    db.exec("ALTER TABLE names_pause RENAME TO names");
    assert.equal(names.retryPending(), true);
    assert.equal(names.pendingCount, 0);
    assert.equal(names.history(MEMBER)[0].value, "patient");
    assert.equal(names.history(OWNER)[0].value, "groupe");
  });

  it("garde les relevés en attente dans un fichier à l'arrêt et les reprend", (t) => {
    const { db, folder } = temporaryDatabase(t);
    const pendingFile = path.join(folder, "attente.json");
    const first = new NameBook({ db, pendingFile });
    db.exec("ALTER TABLE names RENAME TO names_pause");
    first.record(user(MEMBER, "rescape"), null, "voice");
    assert.equal(first.close(), 1);
    assert.equal(existsSync(pendingFile), true);
    db.exec("ALTER TABLE names_pause RENAME TO names");
    const second = new NameBook({ db, pendingFile });
    assert.equal(existsSync(pendingFile), false);
    assert.equal(second.health().restored, 1);
    assert.equal(second.history(MEMBER)[0].value, "rescape");
    assert.equal(second.history(MEMBER)[0].source, "voice");
  });

  it("met de côté un fichier d'attente illisible", (t) => {
    const { db, folder } = temporaryDatabase(t);
    const pendingFile = path.join(folder, "attente.json");
    writeFileSync(pendingFile, "{pas du json");
    const names = new NameBook({ db, pendingFile });
    assert.equal(names.pendingCount, 0);
    assert.equal(existsSync(`${pendingFile}.illisible`), true);
  });

  it("garde le fichier d'attente tant que la base refuse encore d'écrire", (t) => {
    const { db, folder } = temporaryDatabase(t);
    const pendingFile = path.join(folder, "attente.json");
    const first = new NameBook({ db, pendingFile });
    db.exec("CREATE TEMP TRIGGER refuse BEFORE INSERT ON names BEGIN SELECT RAISE(ABORT, 'base occupée'); END");
    first.record(user(MEMBER, "tenace"), null, "voice");
    assert.equal(first.close(), 1);
    const second = new NameBook({ db, pendingFile });
    assert.equal(existsSync(pendingFile), true);
    assert.equal(second.pendingCount, 1);
    db.exec("DROP TRIGGER refuse");
    assert.equal(second.retryPending(), true);
    assert.equal(existsSync(pendingFile), false);
    assert.equal(second.history(MEMBER)[0].value, "tenace");
  });

  it("garde la corbeille dans la base, même après un redémarrage", (t) => {
    const { db } = temporaryDatabase(t);
    const first = new NameBook({ db });
    first.record(user(MEMBER, "efface", "Effacé"), null, "voice");
    assert.equal(first.clear(MEMBER), 2);
    const second = new NameBook({ db });
    assert.equal(second.trash.count, 2);
    assert.equal(second.undo(), 2);
    assert.deepEqual(second.history(MEMBER).map((entry) => [entry.value, entry.source]).sort(), [["Effacé", "voice"], ["efface", "voice"]]);
    assert.equal(second.trash, null);
    assert.equal(new NameBook({ db }).trash, null);
  });

  it("garde l'ancienne corbeille quand une suppression ne trouve rien", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "premier"), null, "message");
    names.clear(MEMBER);
    assert.equal(names.clear(OWNER), 0);
    assert.throws(() => names.removeMatching({ q: "introuvable" }), /Plus rien ne correspond/);
    assert.throws(() => names.removeEntries([{ id: 99, userId: OWNER }]), /déjà été supprimés/);
    assert.equal(names.trash.count, 1);
  });

  it("supprime par filtre sans nombre attendu et refuse un tri inconnu sans planter", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    for (let index = 0; index < 40; index += 1) names.record(user(`7000000000000000${String(index).padStart(2, "0")}`, `lot${index}`), null, "typing");
    assert.equal(names.explore({}, { sort: "nimporte; DROP TABLE names" }).total, 40);
    assert.equal(names.removeMatching({ source: "typing" }), 40);
    assert.equal(names.explore({}).total, 0);
    assert.equal(names.undo(), 40);
  });

  it("annuler l'oubli d'une personne ignorée la relâche aussi", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "discret"), null, "message");
    assert.equal(names.ignore(MEMBER), 1);
    assert.equal(names.record(user(MEMBER, "revenu"), null, "message"), false);
    assert.equal(names.isIgnored(MEMBER), true);
    assert.equal(names.undo(), 1);
    assert.equal(names.isIgnored(MEMBER), false);
    assert.equal(names.record(user(MEMBER, "revenu"), null, "message"), true);
  });

  it("n'écrit pas les relevés en attente d'une personne ignorée", (t) => {
    const { db, folder } = temporaryDatabase(t);
    const pendingFile = path.join(folder, "attente.json");
    const names = new NameBook({ db, pendingFile });
    db.exec("CREATE TEMP TRIGGER refuse BEFORE INSERT ON names BEGIN SELECT RAISE(ABORT, 'base occupée'); END");
    names.record(user(MEMBER, "attend"), null, "message");
    names.record(user(OWNER, "aussi"), null, "message");
    db.exec("DROP TRIGGER refuse");
    names.ignore(MEMBER);
    assert.equal(names.retryPending(), true);
    assert.deepEqual(names.history(MEMBER), []);
    assert.equal(names.history(OWNER)[0].value, "aussi");
  });

  it("scanne par lots et retient le dernier scan", async (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const people = Array.from({ length: 4_500 }, (_, index) => [user(String(500000000000000000n + BigInt(index)), `membre_${index}`), null]);
    assert.equal(await scanInBatches(names, people, "test"), 4_500);
    assert.equal(names.peopleCount, 4_500);
    const scan = names.health().lastScan;
    assert.equal(scan.reason, "test");
    assert.equal(scan.seen, 4_500);
    assert.equal(scan.written, 4_500);
    assert.equal(await scanInBatches(names, people, "encore"), 0);
  });

  it("relève les membres des serveurs et les comptes hors serveur", () => {
    const alone = user(STRANGER, "seul");
    const guild = guildWith("900000000000000009", "Salon", [[user(MEMBER, "membre"), "surnom"]]);
    const pairs = knownProfiles(fakeClient({ guilds: [guild], users: [alone, user(MEMBER, "membre")] }));
    assert.equal(pairs.length, 2);
    assert.equal(pairs[0][1].nickname, "surnom");
    assert.equal(pairs[1][0].id, STRANGER);
  });

  it("écoute messages, réactions, frappe, vocal et arrivées", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names, onError: (error) => assert.fail(error) });
    t.after(() => collection.stop());
    const client = fakeClient();
    collection.attach(client, "compte 1");
    const guild = guildWith("900000000000000009", "Salon", []);
    client.emit("messageCreate", { author: user("600000000000000001", "parleur"), member: null });
    client.emit("messageCreate", { author: user("600000000000000002", "crochet"), webhookId: "1" });
    client.emit("messageReactionAdd", { message: { guild } }, user("600000000000000003", "reacteur"));
    client.emit("typingStart", { user: user("600000000000000004", "tapeur"), member: null });
    client.emit("voiceStateUpdate", null, { member: { user: user("600000000000000005", "vocal"), guild, nickname: "micro" } });
    client.emit("guildMemberAdd", { user: user("600000000000000006", "arrivant"), guild, nickname: null });
    client.emit("messageUpdate", null, { author: user("600000000000000007", "editeur"), member: null });
    const sources = Object.fromEntries(["1", "3", "4", "5", "6", "7"].map((end) => [end, names.history(`60000000000000000${end}`)[0]?.source]));
    assert.deepEqual(sources, { 1: "message", 3: "reaction", 4: "typing", 5: "voice", 6: "join", 7: "message" });
    assert.deepEqual(names.history("600000000000000002"), []);
    assert.equal(names.history("600000000000000005").find((entry) => entry.kind === "nickname").value, "micro");
  });

  it("rescanne après une reconnexion, pas au premier démarrage", async (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names, settleMs: 5 });
    t.after(() => collection.stop());
    const client = fakeClient({ users: [user(MEMBER, "retour")] });
    collection.attach(client, "compte 1");
    client.emit("shardReady", 0);
    await wait(30);
    assert.equal(names.health().lastScan, null);
    client.emit("ready");
    client.emit("shardReady", 0);
    await wait(30);
    assert.equal(names.health().lastScan.reason, "reconnexion · compte 1");
    assert.equal(names.history(MEMBER)[0].source, "scan");
  });

  it("scanne un serveur dès que le compte le rejoint", async (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const client = fakeClient();
    collection.attach(client, "compte 2");
    client.emit("guildCreate", guildWith("900000000000000009", "Nouveau", [[user(MEMBER, "deja_la"), "ancien"], [user(OWNER, "aussi"), null]]));
    await wait(20);
    const scan = names.health().lastScan;
    assert.equal(scan.reason, "nouveau serveur · compte 2");
    assert.equal(scan.seen, 2);
    assert.equal(names.history(MEMBER).find((entry) => entry.kind === "nickname").scopeName, "Nouveau");
  });
});

describe("collecte synchronisée entre comptes", () => {
  it("n'écrit qu'une fois un même relevé capté par deux comptes en même temps", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const first = fakeClient();
    const second = fakeClient();
    collection.attach(first, "compte 1");
    collection.attach(second, "compte 2");
    const guild = guildWith("900000000000000009", "Commun", []);
    const member = { user: user(MEMBER, "double", "Double"), guild, nickname: "le double" };
    first.emit("voiceStateUpdate", null, { member });
    second.emit("voiceStateUpdate", null, { member });
    assert.equal(names.history(MEMBER).length, 3);
    assert.equal(names.health().written, 1);
    assert.equal(names.health().duplicates, 1);
    const [one, two] = collection.status().accounts;
    assert.deepEqual([one.received, one.written, two.received, two.written], [1, 1, 1, 0]);
  });

  it("garde le relevé propre à chaque compte quand les serveurs diffèrent", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const first = fakeClient();
    const second = fakeClient();
    collection.attach(first, "compte 1");
    collection.attach(second, "compte 2");
    const guildA = guildWith("900000000000000001", "Serveur A", []);
    const guildB = guildWith("900000000000000002", "Serveur B", []);
    first.emit("guildMemberAdd", { user: user(MEMBER, "nomade"), guild: guildA, nickname: "chez A" });
    second.emit("guildMemberAdd", { user: user(MEMBER, "nomade"), guild: guildB, nickname: "chez B" });
    const nicknames = names.history(MEMBER).filter((entry) => entry.kind === "nickname").map((entry) => entry.scopeName).sort();
    assert.deepEqual(nicknames, ["Serveur A", "Serveur B"]);
    const [one, two] = collection.status().accounts;
    assert.deepEqual([one.written, two.written], [1, 1]);
  });

  it("fusionne les caches de tous les comptes en un seul scan sans doublon", async (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const shared = { id: "900000000000000009", name: "Commun" };
    const alone = user(STRANGER, "solitaire");
    const both = user(MEMBER, "partout");
    const guildFor = () => guildWith(shared.id, shared.name, [[both, "surnom commun"]]);
    const first = fakeClient({ guilds: [guildFor()], users: [both, alone] });
    const second = fakeClient({ guilds: [guildFor(), guildWith("900000000000000008", "Privé", [[user(OWNER, "proprio"), null]])], users: [both, alone] });
    collection.attach(first, "compte 1");
    collection.attach(second, "compte 2");
    assert.equal(await collection.scanAll("test"), 3);
    assert.deepEqual(names.health().lastScan, { ...names.health().lastScan, reason: "test", seen: 3, written: 3 });
    assert.deepEqual(collection.status().coverage, { servers: 2, shared: 1, single: 1 });
  });

  it("garde un seul exemplaire par personne et par serveur en fusionnant", () => {
    const guild = { id: "900000000000000009" };
    const person = user(MEMBER, "x");
    const merged = mergeProfiles([[[person, { guild }], [user(STRANGER, "y"), null]], [[person, { guild }], [person, null], [user(STRANGER, "y"), null]]]);
    assert.equal(merged.length, 2);
    assert.equal(merged.find(([entry]) => entry.id === MEMBER)[1].guild.id, guild.id);
  });

  it("n'avance pas un ancien nom resté dans le cache d'un autre compte", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const fresh = fakeClient();
    collection.attach(fresh, "compte 1");
    names.record(user(MEMBER, "ancien"), null, "message");
    db.prepare("UPDATE names SET first_seen = first_seen - 60000, last_seen = last_seen - 60000").run();
    fresh.emit("userUpdate", null, user(MEMBER, "nouveau"));
    names.recordMany([[user(MEMBER, "ancien"), null]]);
    const latest = names.history(MEMBER).filter((entry) => entry.kind === "username")[0];
    assert.equal(latest.value, "nouveau");
    db.prepare("UPDATE names SET last_seen = last_seen - 1000 WHERE value = 'nouveau'").run();
    names.record(user(MEMBER, "ancien"), null, "message");
    assert.equal(names.history(MEMBER).filter((entry) => entry.kind === "username")[0].value, "ancien");
  });

  it("oublie un compte qui n'a pas pu se connecter", (t) => {
    const { db } = temporaryDatabase(t);
    const collection = createCollection({ names: new NameBook({ db }) });
    t.after(() => collection.stop());
    const client = fakeClient();
    collection.attach(client, "compte 3");
    collection.detach(client);
    assert.deepEqual(collection.status().accounts, []);
  });

  it("débranche ses écouteurs avec le compte et ne s'attache jamais deux fois", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    const collection = createCollection({ names });
    t.after(() => collection.stop());
    const client = fakeClient();
    const account = collection.attach(client, "compte 1");
    assert.equal(collection.attach(client, "compte 1 bis"), account);
    assert.equal(client.listenerCount("messageCreate"), 1);
    client.emit("messageCreate", { author: user(MEMBER, "compte") });
    assert.equal(collection.status().accounts[0].received, 1);
    collection.detach(client);
    assert.deepEqual(client.eventNames(), []);
    client.emit("messageCreate", { author: user(OWNER, "apres") });
    assert.deepEqual(names.history(OWNER), []);
  });

  it("compte un lot de membres reçu de Discord comme un événement", (t) => {
    const { db } = temporaryDatabase(t);
    const collection = createCollection({ names: new NameBook({ db }) });
    t.after(() => collection.stop());
    const client = fakeClient();
    collection.attach(client, "compte 1");
    const guild = guildWith("900000000000000001", "Dojo", [[user(MEMBER, "lot"), null]]);
    client.emit("guildMembersChunk", guild.members.cache);
    client.emit("guildMembersChunk", new Map());
    const [account] = collection.status().accounts;
    assert.equal(account.received, 1);
    assert.equal(account.written, 1);
    assert.ok(account.lastEventAt > 0);
  });
});

describe("statistiques de la collecte", () => {
  it("donne les totaux, les derniers relevés et les nouveaux par jour", (t) => {
    const { db } = temporaryDatabase(t);
    const names = new NameBook({ db });
    names.record(user(MEMBER, "un", "Un"), null, "voice");
    names.record(user(OWNER, "deux"), null, "message");
    const totals = names.totals();
    assert.deepEqual(totals, { people: 2, names: 3, byKind: { display: 1, username: 2 }, bySource: { voice: 2, message: 1 } });
    const recent = names.recent(2);
    assert.equal(recent.length, 2);
    assert.ok(recent.every((row) => row.firstSeen > 0 && row.source));
    const days = names.daily(7);
    assert.equal(days.length, 7);
    assert.deepEqual([days.at(-1).people, days.at(-1).names], [2, 3]);
    assert.equal(days.slice(0, -1).every((slot) => slot.people === 0 && slot.names === 0), true);
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    assert.equal(days.at(-1).day, midnight.getTime());
  });
});

describe("sauvegarde quotidienne", () => {
  it("copie la base, vérifie la copie et n'en garde que 7", async (t) => {
    const { db } = temporaryDatabase(t);
    const dir = temporaryFolder(t);
    new NameBook({ db }).record(user(MEMBER, "sauve"));
    for (let day = 1; day <= 8; day += 1) {
      writeFileSync(path.join(dir, `yabujin-2020-01-0${day}.db`), "ancienne");
    }
    writeFileSync(path.join(dir, "autre-fichier.zip"), "garde-moi");
    const backups = new DailyBackup({ db, dir });
    const done = await backups.run(new Date(2030, 0, 15).getTime());
    assert.equal(done.file, "yabujin-2030-01-15.db");
    const files = readdirSync(dir).sort();
    assert.deepEqual(files.filter((name) => name.startsWith("yabujin-")).length, 7, files.join(" "));
    assert.equal(files.some((name) => name.includes(".tmp")), false);
    assert.ok(files.includes("autre-fichier.zip"));
    assert.ok(files.includes("yabujin-2030-01-15.db"));
    const copy = new DatabaseSync(path.join(dir, "yabujin-2030-01-15.db"), { readOnly: true });
    assert.equal(copy.prepare("SELECT value FROM names WHERE user_id = ?").get(MEMBER).value, "sauve");
    copy.close();
    assert.equal(backups.status().kept, 7);
  });

  it("ne refait pas la sauvegarde du jour", async (t) => {
    const { db } = temporaryDatabase(t);
    const dir = temporaryFolder(t);
    const backups = new DailyBackup({ db, dir });
    const now = new Date(2030, 5, 2).getTime();
    assert.ok(await backups.runIfDue(now));
    assert.equal(await backups.runIfDue(now), null);
    assert.equal(backups.status().last.file, "yabujin-2030-06-02.db");
  });
});

describe("carte Collecte du dashboard", () => {
  const now = Date.now();
  const base = { written: 12, bySource: { message: 10, voice: 2 }, lastEventAt: now - 60_000, lastScan: null, pending: 0, dropped: 0, restored: 0, lastError: null, backup: null };

  it("dit que la collecte tourne", () => {
    const report = collectReport(base, now);
    assert.equal(report.tone, "green");
    assert.equal(report.rows.find(([label]) => label === "Par source")[1], "messages 10 · vocal 2");
  });

  it("signale l'attente d'écriture, une sauvegarde ratée ou le calme", () => {
    assert.equal(collectReport({ ...base, pending: 3 }, now).tone, "rose");
    assert.equal(collectReport({ ...base, backup: { error: { at: now, message: "disque plein" }, last: null, kept: 0, keep: 7 } }, now).label, "Sauvegarde ratée");
    assert.match(collectReport({ ...base, lastEventAt: now - 40 * 60_000 }, now).label, /^Calme depuis/);
    assert.equal(collectReport(null, now).tone, "orange");
  });
});
