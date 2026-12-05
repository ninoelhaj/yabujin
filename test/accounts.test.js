import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createAccounts, tokenTail } from "../src/dashboard/accounts.js";
import { temporaryFolder } from "./helpers.js";

const MAIN = `${"A".repeat(26)}.AAAAAA.${"A".repeat(30)}`;
const SECOND = `${"B".repeat(26)}.BBBBBB.${"B".repeat(30)}`;
const THIRD = `${"C".repeat(26)}.CCCCCC.${"C".repeat(30)}`;
const REFUSED = `${"R".repeat(26)}.RRRRRR.${"R".repeat(30)}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeUser(id, name, { nitro = false } = {}) {
  const calls = [];
  const user = {
    id,
    username: name.toLowerCase().replace(/\s/g, ""),
    globalName: name,
    avatar: null,
    premiumType: nitro ? 2 : 0,
    displayAvatarURL: () => null,
    calls,
    getProfile: async () => ({ user_profile: { bio: "Bio du modèle", pronouns: "il/lui", banner: null } }),
  };
  for (const method of ["setAvatar", "setBanner", "setGlobalName", "setAboutMe", "setPronouns"]) {
    user[method] = async (value) => {
      calls.push([method, value]);
      if (user.captcha) throw Object.assign(new Error("Captcha required"), { captcha: { captcha_key: ["captcha-required"] } });
      return user;
    };
  }
  return user;
}

function fakeWorker(index, user) {
  return { index, label: `compte ${index + 1}`, client: { user, isReady: () => true, guilds: { cache: new Map([["1", {}]]) } } };
}

function setup(t, { extra = [SECOND], answer = null, connectFails = false } = {}) {
  const folder = temporaryFolder(t);
  const envFile = path.join(folder, ".env");
  writeFileSync(envFile, [`DISCORD_TOKEN=${MAIN}`, ...(extra.length ? [`EXTRA_TOKENS=${extra.join(",")}`] : []), "PREFIX=yabujin", ""].join("\n"));
  const fleet = { workers: [fakeWorker(0, fakeUser("100000000000000001", "Yabujin", { nitro: true })), fakeWorker(1, fakeUser("100000000000000002", "Second"))] };
  const requests = [];
  const accounts = createAccounts({
    fleet,
    envFile,
    backupDir: path.join(folder, "env-backups"),
    gapMs: 30,
    jitterMs: 1,
    fieldGapMs: 1,
    fetchImpl: async (url, options) => {
      requests.push({ url: String(url), authorization: options?.headers?.authorization ?? null });
      if (options?.headers?.authorization === REFUSED) return new Response("{}", { status: 401 });
      return new Response(JSON.stringify(answer ?? { id: "100000000000000003", username: "troisieme", global_name: "Troisième", premium_type: 0 }), { status: 200 });
    },
    connect: async () => {
      if (connectFails) throw new Error("gateway fermée");
      const worker = fakeWorker(2, fakeUser("100000000000000003", "Troisième"));
      fleet.workers.push(worker);
      return worker;
    },
    disconnect: async (worker) => {
      fleet.workers.splice(fleet.workers.indexOf(worker), 1);
    },
  });
  accounts.register(fleet.workers[0], MAIN);
  accounts.register(fleet.workers[1], SECOND);
  const extras = () => (/^EXTRA_TOKENS=(.*)$/m.exec(readFileSync(envFile, "utf8"))?.[1] ?? "").split(",").filter(Boolean);
  return { folder, envFile, fleet, accounts, requests, extras };
}

describe("comptes depuis le dashboard", () => {
  it("ne montre jamais un token, seulement ses 4 derniers caractères", (t) => {
    const { accounts } = setup(t);
    const listed = accounts.list();
    assert.deepEqual(listed.map((account) => account.tail), [tokenTail(MAIN), tokenTail(SECOND)]);
    assert.equal(JSON.stringify(listed).includes(MAIN), false);
    assert.equal(listed[0].main, true);
    assert.equal(listed[0].nitro, true);
  });

  it("teste un token auprès de Discord avant tout", async (t) => {
    const { accounts, requests } = setup(t);
    const user = await accounts.check(`  "${THIRD}" `);
    assert.equal(user.username, "troisieme");
    assert.equal(requests[0].url, "https://discord.com/api/v9/users/@me");
    assert.equal(requests[0].authorization, THIRD);
    await assert.rejects(accounts.check(REFUSED), /refusé par Discord/);
    await assert.rejects(accounts.check("pas-un-token"), /pas un token/);
    await assert.rejects(accounts.check(SECOND), /déjà branché/);
  });

  it("refuse un compte déjà connecté sous un autre token ou un token de bot", async (t) => {
    const already = setup(t, { answer: { id: "100000000000000002", username: "second" } });
    await assert.rejects(already.accounts.check(THIRD), /déjà branché \(compte 2\)/);
    const bot = setup(t, { answer: { id: "100000000000000009", username: "robot", bot: true } });
    await assert.rejects(bot.accounts.check(THIRD), /token d'un bot/);
  });

  it("ajoute le compte au .env avec une sauvegarde, puis le connecte", async (t) => {
    const { accounts, folder, fleet, extras } = setup(t);
    const { worker } = await accounts.add(THIRD);
    assert.equal(worker.label, "compte 3");
    assert.deepEqual(extras(), [SECOND, THIRD]);
    assert.equal(fleet.workers.length, 3);
    assert.equal(readdirSync(path.join(folder, "env-backups")).length, 1);
    assert.equal(accounts.list().at(-1).tail, tokenTail(THIRD));
  });

  it("retire le token du .env si la connexion échoue", async (t) => {
    const { accounts, extras } = setup(t, { connectFails: true });
    await assert.rejects(accounts.add(THIRD), /token retiré du \.env/);
    assert.deepEqual(extras(), [SECOND]);
  });

  it("refuse plus de 8 comptes en plus", async (t) => {
    const many = Array.from({ length: 8 }, (_, index) => `${String.fromCharCode(68 + index).repeat(26)}.XXXXXX.${"X".repeat(30)}`);
    const { accounts } = setup(t, { extra: many });
    await assert.rejects(accounts.add(THIRD), /8 comptes en plus au maximum/);
  });

  it("retire un compte en plus, jamais le principal", async (t) => {
    const { accounts, fleet, envFile } = setup(t);
    await assert.rejects(accounts.remove(0), /compte principal/);
    assert.equal(await accounts.remove(1), "compte 2");
    assert.equal(fleet.workers.length, 1);
    const text = readFileSync(envFile, "utf8");
    assert.equal(/^EXTRA_TOKENS=/m.test(text), false);
    assert.match(text, /^DISCORD_TOKEN=/m);
  });

  it("copie le profil du modèle sur les autres comptes, un par un", async (t) => {
    const { accounts, fleet } = setup(t);
    fleet.workers.push(fakeWorker(2, fakeUser("100000000000000003", "Troisième")));
    const started = await accounts.sync({ from: 0, fields: ["name", "bio", "pronouns", "banner", "inconnu"] });
    assert.equal(started.targets, 2);
    await assert.rejects(accounts.sync({ from: 0, fields: ["name"] }), /déjà en cours/);
    for (let tries = 0; tries < 50 && accounts.syncState().running; tries += 1) await wait(20);
    const state = accounts.syncState();
    assert.equal(state.running, false);
    assert.deepEqual(state.steps.map((step) => step.state), ["en partie", "en partie"]);
    assert.deepEqual(fleet.workers[1].client.user.calls.map(([method]) => method), ["setGlobalName", "setAboutMe", "setPronouns"]);
    assert.deepEqual(fleet.workers[1].client.user.calls.map(([, value]) => value), ["Yabujin", "Bio du modèle", "il/lui"]);
    assert.equal(state.steps[0].failed[0].error, "Nitro demandé");
  });

  it("s'arrête net si Discord demande un captcha", async (t) => {
    const { accounts, fleet } = setup(t);
    fleet.workers.push(fakeWorker(2, fakeUser("100000000000000003", "Troisième")));
    fleet.workers[1].client.user.captcha = true;
    await accounts.sync({ from: 0, fields: ["name", "bio"] });
    for (let tries = 0; tries < 50 && accounts.syncState().running; tries += 1) await wait(20);
    const state = accounts.syncState();
    assert.match(state.stopReason, /captcha pour compte 2/);
    assert.deepEqual(state.steps.map((step) => step.state), ["raté", "annulé"]);
    assert.equal(fleet.workers[2].client.user.calls.length, 0);
  });

  it("demande au moins une chose à copier et un autre compte", async (t) => {
    const { accounts, fleet } = setup(t);
    await assert.rejects(accounts.sync({ from: 0, fields: [] }), /au moins une chose/);
    fleet.workers.splice(1, 1);
    await assert.rejects(accounts.sync({ from: 0, fields: ["name"] }), /Aucun autre compte/);
    assert.throws(() => accounts.stopSync(), /Aucune synchro/);
  });
});
