const SCAN_EVERY_MS = 2 * 60 * 60_000;
const SETTLE_MS = 5_000;
const SCAN_BATCH = 2_000;

function guildProfiles(guild) {
  const pairs = [];
  for (const member of guild?.members?.cache?.values?.() ?? []) {
    if (member?.user) {
      pairs.push([member.user, member]);
    }
  }
  return pairs;
}

export function knownProfiles(client) {
  const pairs = [];
  const covered = new Set();
  for (const guild of client.guilds?.cache?.values?.() ?? []) {
    for (const pair of guildProfiles(guild)) {
      pairs.push(pair);
      covered.add(pair[0].id);
    }
  }
  for (const user of client.users?.cache?.values?.() ?? []) {
    if (!covered.has(user.id)) {
      pairs.push([user, null]);
    }
  }
  return pairs;
}

export function mergeProfiles(lists) {
  const merged = new Map();
  const withGuild = new Set();
  for (const pairs of lists) {
    for (const pair of pairs) {
      const [user, member] = pair;
      if (!user?.id) continue;
      const guildId = member?.guild?.id ?? "";
      if (guildId) {
        withGuild.add(user.id);
      }
      const key = `${user.id}|${guildId}`;
      if (!merged.has(key)) {
        merged.set(key, pair);
      }
    }
  }
  return [...merged].filter(([key, pair]) => pair[1] || !withGuild.has(key.slice(0, key.indexOf("|")))).map(([, pair]) => pair);
}

function pause() {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function scanInBatches(names, pairs, reason) {
  let written = 0;
  for (let start = 0; start < pairs.length; start += SCAN_BATCH) {
    written += names.recordMany(pairs.slice(start, start + SCAN_BATCH));
    if (start + SCAN_BATCH < pairs.length) {
      await pause();
    }
  }
  names.noteScan(reason, pairs.length, written);
  return written;
}

function memberOf(guild, userId) {
  return userId ? guild?.members?.cache?.get?.(userId) ?? null : null;
}

export function createCollection({ names, onError = () => {}, everyMs = SCAN_EVERY_MS, settleMs = SETTLE_MS }) {
  const accounts = new Map();
  let queue = Promise.resolve();
  let timer = null;

  const guarded = (work) => (...args) => {
    try {
      work(...args);
    } catch (error) {
      onError(error);
    }
  };

  function enqueue(reason, collect) {
    const work = queue.then(() => scanInBatches(names, collect(), reason)).catch((error) => {
      onError(error);
      return 0;
    });
    queue = work;
    return work;
  }

  function scanAll(reason) {
    return enqueue(reason, () => mergeProfiles([...accounts.keys()].map((client) => knownProfiles(client))));
  }

  function scanClient(client, reason) {
    return enqueue(reason, () => knownProfiles(client));
  }

  function attach(client, label = `compte ${accounts.size + 1}`) {
    if (accounts.has(client)) {
      return accounts.get(client);
    }
    const account = { label, received: 0, written: 0, lastEventAt: null, wasReady: false, settle: null, listeners: [] };
    accounts.set(client, account);
    const on = (event, handler) => {
      client.on(event, handler);
      account.listeners.push([event, handler]);
    };
    const record = (user, member, source) => {
      if (!user) return;
      account.received += 1;
      account.lastEventAt = Date.now();
      if (names.record(user, member ?? null, source)) {
        account.written += 1;
      }
    };
    const scanSoon = (reason) => {
      clearTimeout(account.settle);
      account.settle = setTimeout(() => void scanClient(client, reason), settleMs);
      account.settle.unref?.();
    };

    on("ready", () => {
      account.wasReady = true;
    });
    on("shardReady", () => {
      if (account.wasReady) scanSoon(`reconnexion · ${label}`);
    });
    on("shardResume", () => scanSoon(`reprise · ${label}`));
    on("guildCreate", guarded((guild) => void enqueue(`nouveau serveur · ${label}`, () => guildProfiles(guild))));
    on("guildMembersChunk", guarded((members) => {
      const pairs = [...(members?.values?.() ?? [])].filter((member) => member?.user).map((member) => [member.user, member]);
      if (!pairs.length) return;
      account.received += pairs.length;
      account.lastEventAt = Date.now();
      account.written += names.recordMany(pairs, { source: "member" });
    }));
    on("messageCreate", guarded((message) => {
      if (!message?.webhookId) record(message?.author, message?.member, "message");
    }));
    on("messageUpdate", guarded((_before, after) => {
      if (!after?.webhookId) record(after?.author, after?.member, "message");
    }));
    on("userUpdate", guarded((before, after) => {
      if (before && !before.partial) record(before, null, "user");
      record(after, null, "user");
    }));
    on("guildMemberUpdate", guarded((before, after) => {
      if (before?.user && !before.partial) record(before.user, before, "member");
      record(after?.user, after, "member");
    }));
    on("guildMemberAdd", guarded((member) => record(member?.user, member, "join")));
    on("voiceStateUpdate", guarded((_before, after) => record(after?.member?.user, after?.member, "voice")));
    on("messageReactionAdd", guarded((reaction, user) => record(user, memberOf(reaction?.message?.guild, user?.id), "reaction")));
    on("typingStart", guarded((typing) => record(typing?.user, typing?.member, "typing")));

    if (!timer) {
      timer = setInterval(() => void scanAll("régulier"), everyMs);
      timer.unref?.();
    }
    return account;
  }

  function coverage() {
    const seenBy = new Map();
    for (const client of accounts.keys()) {
      for (const guildId of client.guilds?.cache?.keys?.() ?? []) {
        seenBy.set(guildId, (seenBy.get(guildId) ?? 0) + 1);
      }
    }
    let shared = 0;
    for (const count of seenBy.values()) {
      if (count > 1) shared += 1;
    }
    return { servers: seenBy.size, shared, single: seenBy.size - shared };
  }

  function status() {
    return {
      accounts: [...accounts].map(([client, account]) => ({
        label: account.label,
        servers: client.guilds?.cache?.size ?? 0,
        received: account.received,
        written: account.written,
        lastEventAt: account.lastEventAt,
      })),
      coverage: coverage(),
    };
  }

  function detach(client) {
    const account = accounts.get(client);
    if (account) {
      clearTimeout(account.settle);
      for (const [event, handler] of account.listeners) {
        client.removeListener?.(event, handler);
      }
    }
    accounts.delete(client);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    for (const account of accounts.values()) {
      clearTimeout(account.settle);
    }
  }

  return { attach, detach, scanAll, scanClient, status, stop };
}
