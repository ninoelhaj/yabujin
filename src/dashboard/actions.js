import { isPrivateCall, requestCallState } from "../calls.js";
import { sanitizeQuery } from "../security/sanitize.js";
import { sizeLabel } from "../vault.js";

const SNOWFLAKE = /^\d{15,21}$/;
const SEEK_LIMIT = 24 * 3_600;
const BAN_HOURS = new Set([0, 1, 24, 168]);
const HOUR_MS = 3_600_000;
const CALL_SYNC_MS = 1_500;
const CALL_SYNC_STEP_MS = 150;
const MAX_CALL_PROBES = 10;
const SAFE_DELETE = 1_000;
const INTERNAL_ERRORS = new Set(["TypeError", "ReferenceError", "RangeError", "SyntaxError"]);

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class ActionError extends Error {}

function userFacing(error) {
  if (error instanceof ActionError || INTERNAL_ERRORS.has(error?.name)) return error;
  return new ActionError(String(error?.message ?? error).slice(0, 200));
}

function userId(payload) {
  const id = String(payload?.id ?? "").trim();
  if (!SNOWFLAKE.test(id)) throw new ActionError("ID Discord invalide : 15 à 21 chiffres.");
  return id;
}

function ownerCall(client, ownerIds) {
  for (const id of ownerIds) {
    const channelId = client.voiceStates?.cache?.get(id)?.channelId;
    const channel = channelId ? client.channels?.cache?.get(channelId) : null;
    if (isPrivateCall(channel)) return channel;
  }
  return null;
}

function newestFirst(first, second) {
  const left = BigInt(SNOWFLAKE.test(first.lastMessageId ?? "") ? first.lastMessageId : 0);
  const right = BigInt(SNOWFLAKE.test(second.lastMessageId ?? "") ? second.lastMessageId : 0);
  return left === right ? 0 : left > right ? -1 : 1;
}

function sharedPrivateChannels(client, ownerIds) {
  const owners = new Set(ownerIds);
  return [...(client.channels?.cache?.values?.() ?? [])]
    .filter((channel) => isPrivateCall(channel) && (owners.has(channel.recipient?.id) || [...(channel.recipients?.keys?.() ?? [])].some((id) => owners.has(id))))
    .sort(newestFirst)
    .slice(0, MAX_CALL_PROBES);
}

export async function voiceChannelFor(worker, ownerIds, allowedGuildIds = [], { privateCalls = true, syncMs = CALL_SYNC_MS } = {}) {
  const { client, player } = worker;
  if (player.channelId) {
    const current = client.channels?.cache?.get(player.channelId);
    if (current) return current;
  }
  for (const guild of client.guilds?.cache?.values?.() ?? []) {
    if (allowedGuildIds.length && !allowedGuildIds.includes(guild.id)) continue;
    for (const id of ownerIds) {
      const channel = guild.voiceStates?.cache?.get(id)?.channel;
      if (channel) return channel;
    }
  }
  if (!privateCalls) return null;
  const known = ownerCall(client, ownerIds);
  if (known) return known;
  const candidates = sharedPrivateChannels(client, ownerIds);
  if (candidates.length === 0) return null;
  for (const channel of candidates) requestCallState(client, channel);
  for (let waited = 0; waited < syncMs; waited += CALL_SYNC_STEP_MS) {
    await delay(CALL_SYNC_STEP_MS);
    const found = ownerCall(client, ownerIds);
    if (found) return found;
  }
  return null;
}

function clock(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function createActions({ fleet, access, guard, screen, maxVolume, restart = null, resolver = null, library = null, limits = null, ownerIds = [], allowedGuildIds = [], privateCalls = true, collect = null, images = null, accounts = null, vault = null }) {
  const log = (action, detail = "") => screen.event("shield", "dashboard", action, detail);
  const requester = { id: ownerIds[0] ?? "dashboard", name: "dashboard", username: "dashboard" };

  function workerOf(payload) {
    const index = Number(payload?.account);
    const worker = Number.isInteger(index) ? fleet.workers.find((entry) => entry.index === index) : null;
    if (!worker) throw new ActionError("Compte introuvable.");
    return worker;
  }

  async function playable(worker) {
    if (!resolver || !limits) throw new ActionError("Lecture depuis le dashboard indisponible.");
    const channel = await voiceChannelFor(worker, ownerIds, allowedGuildIds, { privateCalls });
    if (!channel) throw new ActionError(privateCalls ? "Rejoins un salon vocal ou un appel (MP ou groupe avec le bot) sur Discord : le bot viendra t'y rejoindre." : "Rejoins un salon vocal de serveur sur Discord : les appels privés sont coupés (ALLOW_PRIVATE_CALLS).");
    if (worker.player.room <= 0) throw new ActionError(`File pleine (${limits.maxQueue} max).`);
    return channel;
  }

  async function resolveAndQueue(player, channel, request, mode, now) {
    const expanded = await resolver.expand(request, mode, Math.min(limits.maxPlaylistItems, player.room));
    if (!expanded.items.length) throw new ActionError("Rien trouvé.");
    await player.connect(channel);
    const items = expanded.items.map(({ request: itemRequest, track }) => ({ mode, origin: request, request: itemRequest, track, requester, channel: null }));
    return { expanded, items, ...player.enqueue(items, { front: now }) };
  }

  async function queueRequest(worker, request, mode, now, label) {
    const channel = await playable(worker);
    const { player } = worker;
    const { expanded, items, added, position } = await resolveAndQueue(player, channel, request, mode, now).catch((error) => {
      player.idleSoon();
      throw userFacing(error);
    });
    if (now && player.current && player.current !== items[0]) player.skip();
    const title = expanded.title ?? items[0].track.title ?? label;
    log(`${now ? "lecture" : "ajout"} · ${worker.label}`, `${title}${added > 1 ? ` · ${added} titres` : ""}`);
    if (added > 1) return `${added} titres ${now ? "lancés" : "ajoutés à la file"} : ${title}`;
    if (now || position === 0) return `Lecture : ${title}`;
    return `Ajouté en position ${position} : ${title}`;
  }

  function seekable(worker) {
    const { player } = worker;
    if (!player.current) throw new ActionError("Rien en lecture sur ce compte.");
    if (!player.seekable) throw new ActionError("Impossible de se déplacer dans un direct ou une vidéo TikTok.");
    return player;
  }

  const handlers = {
    "player.skip"(payload) {
      const worker = workerOf(payload);
      const title = worker.player.current?.track?.title ?? "";
      if (!worker.player.skip()) throw new ActionError("Rien en lecture sur ce compte.");
      log(`skip · ${worker.label}`, title);
      return "Titre passé.";
    },
    "player.stop"(payload) {
      const worker = workerOf(payload);
      if (!worker.player.isBusy) throw new ActionError("Rien à arrêter sur ce compte.");
      worker.player.stop();
      log(`stop · ${worker.label}`, "file vidée");
      return "Lecture arrêtée, file vidée.";
    },
    "player.leave"(payload) {
      const worker = workerOf(payload);
      if (!worker.player.channelId) throw new ActionError("Ce compte n'est pas en vocal.");
      worker.player.leave();
      log(`quitte le vocal · ${worker.label}`);
      return "Vocal quitté.";
    },
    async "player.volume"(payload) {
      const worker = workerOf(payload);
      const volume = Number(payload?.volume);
      if (!Number.isInteger(volume) || volume < 0 || volume > maxVolume) {
        throw new ActionError(`Volume entre 0 et ${maxVolume} %.`);
      }
      await worker.player.setVolumePercent(volume);
      log(`volume · ${worker.label}`, `${volume} %`);
      return `Volume à ${volume} %.`;
    },
    async "player.play"(payload) {
      const worker = workerOf(payload);
      const mode = payload.mode === "video" ? "video" : "music";
      const request = sanitizeQuery(String(payload.query ?? ""), { isOwner: true, maxLength: limits?.maxQueryLength ?? 300 });
      if (request.error) throw new ActionError(request.error);
      return queueRequest(worker, request, mode, Boolean(payload.now), request.value);
    },
    async "player.playFile"(payload) {
      if (!library) throw new ActionError("Bibliothèque indisponible.");
      const worker = workerOf(payload);
      const { file, kind, name } = await library.resolve(payload.file);
      const mode = payload.mode === "music" || payload.mode === "video" ? payload.mode : kind;
      return queueRequest(worker, { kind: "file", value: file, trusted: true }, mode, Boolean(payload.now), name);
    },
    "player.seek"(payload) {
      const player = seekable(workerOf(payload));
      const seconds = Number(payload.seconds);
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > SEEK_LIMIT) throw new ActionError("Position invalide.");
      if (!player.seek(seconds)) throw new ActionError("Déplacement impossible pour l'instant, réessaie.");
      return `Lecture à ${clock(seconds)}.`;
    },
    "player.pause"(payload) {
      const worker = workerOf(payload);
      const player = seekable(worker);
      if (player.paused) return "Déjà en pause.";
      if (!player.pause()) throw new ActionError("Pause impossible pour l'instant, réessaie.");
      log(`pause · ${worker.label}`, player.current?.track?.title ?? "");
      return "En pause.";
    },
    "player.resume"(payload) {
      const worker = workerOf(payload);
      if (!worker.player.resume()) throw new ActionError("Rien en pause sur ce compte.");
      log(`reprise · ${worker.label}`, worker.player.current?.track?.title ?? "");
      return "Lecture reprise.";
    },
    async "library.remove"(payload) {
      if (!library) throw new ActionError("Bibliothèque indisponible.");
      const name = await library.remove(payload.file);
      log("fichier supprimé", name);
      return `${name} supprimé.`;
    },
    "access.allow"(payload) {
      const id = userId(payload);
      const role = access.role(id);
      if (role === "owner") throw new ActionError("C'est un owner, il a déjà tous les droits.");
      if (role === "banned") throw new ActionError("Cet ID est blacklisté : débannis-le d'abord.");
      if (role === "member") throw new ActionError("Déjà dans la whitelist.");
      access.allow(id, "dashboard");
      log("whitelist · ajout", id);
      return "Ajouté à la whitelist.";
    },
    "access.disallow"(payload) {
      const id = userId(payload);
      if (!access.disallow(id)) throw new ActionError("Cet ID n'est pas dans la whitelist.");
      log("whitelist · retrait", id);
      return "Retiré de la whitelist.";
    },
    "access.ban"(payload) {
      const id = userId(payload);
      const hours = Number(payload?.hours);
      if (!BAN_HOURS.has(hours)) throw new ActionError("Durée invalide.");
      const reason = String(payload?.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null;
      if (!access.blacklist(id, { by: "dashboard", reason, until: hours ? Date.now() + hours * HOUR_MS : null })) {
        throw new ActionError("Impossible de blacklister un owner.");
      }
      let removed = 0;
      for (const worker of fleet.workers) {
        try {
          removed += worker.player.removeBy(id);
        } catch {}
      }
      log("blacklist · ajout", `${id} · ${hours ? `${hours} h` : "définitif"}${removed ? ` · ${removed} retirés de la file` : ""}`);
      return removed ? `Blacklisté, ${removed} titre${removed > 1 ? "s" : ""} retiré${removed > 1 ? "s" : ""} de la file.` : "Blacklisté.";
    },
    "access.unban"(payload) {
      const id = userId(payload);
      if (!access.unblacklist(id)) throw new ActionError("Cet ID n'est pas dans la blacklist.");
      log("blacklist · retrait", id);
      return "Retiré de la blacklist.";
    },
    "access.unmute"(payload) {
      const id = userId(payload);
      if (!guard.isMuted(id)) throw new ActionError("Cet ID n'est pas réduit au silence.");
      guard.reset(id);
      log("silence levé", id);
      return "Silence levé.";
    },
    async "collect.scan"() {
      if (!collect?.collection) throw new ActionError("Collecte indisponible.");
      const started = Date.now();
      const written = await collect.collection.scanAll("manuel · dashboard");
      const seconds = ((Date.now() - started) / 1000).toFixed(1).replace(".", ",");
      log("scan de la collecte", `${written} profils écrits · ${seconds} s`);
      return written ? `Scan fini en ${seconds} s : ${written} profil${written > 1 ? "s" : ""} mis à jour.` : `Scan fini en ${seconds} s : rien de neuf, tout était déjà relevé.`;
    },
    async "collect.backup"() {
      if (!collect?.backups) throw new ActionError("Sauvegarde indisponible.");
      const done = await collect.backups.run();
      if (!done) throw new ActionError("Sauvegarde ratée, détail dans la console.");
      log("sauvegarde de la base", done.file);
      return `Sauvegarde faite : ${done.file}.`;
    },
    "collect.forget"(payload) {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      const id = userId(payload);
      const removed = collect.names.clear(id);
      if (!removed) throw new ActionError("Aucun nom relevé pour cet ID.");
      log("noms oubliés", `${id} · ${removed}`);
      return `${removed} nom${removed > 1 ? "s" : ""} oublié${removed > 1 ? "s" : ""}.`;
    },
    "collect.removeEntries"(payload) {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      try {
        const removed = collect.names.removeEntries(payload?.entries);
        log("noms supprimés", `${removed} sélectionné${removed > 1 ? "s" : ""}`);
        return `${removed} nom${removed > 1 ? "s" : ""} supprimé${removed > 1 ? "s" : ""}.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    async "collect.removeMatching"(payload) {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      const filters = payload?.filters && typeof payload.filters === "object" ? payload.filters : {};
      const all = payload?.all === true;
      try {
        if (collect.names.countMatching(filters) > SAFE_DELETE && collect.backups) {
          const saved = await collect.backups.run();
          if (!saved) throw new ActionError("Sauvegarde de sécurité ratée : rien n'a été supprimé.");
          log("sauvegarde avant suppression", saved.file);
        }
        const removed = collect.names.removeMatching(filters, { expected: payload?.expected, all });
        log(all ? "collecte vidée" : "résultats supprimés", `${removed} nom${removed > 1 ? "s" : ""}`);
        return `${removed} nom${removed > 1 ? "s" : ""} supprimé${removed > 1 ? "s" : ""}.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "collect.undo"() {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      try {
        const restored = collect.names.undo();
        log("suppression annulée", `${restored} nom${restored > 1 ? "s" : ""} remis`);
        return `${restored} nom${restored > 1 ? "s" : ""} remis.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "collect.ignore"(payload) {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      const id = userId(payload);
      const removed = collect.names.ignore(id);
      log("ne plus relever", `${id} · ${removed} nom${removed > 1 ? "s" : ""} oublié${removed > 1 ? "s" : ""}`);
      return `Plus jamais relevé${removed ? ` · ${removed} nom${removed > 1 ? "s" : ""} oublié${removed > 1 ? "s" : ""}` : ""}.`;
    },
    "collect.unignore"(payload) {
      if (!collect?.names) throw new ActionError("Collecte indisponible.");
      const id = userId(payload);
      if (!collect.names.unignore(id)) throw new ActionError("Cette personne n'était pas ignorée.");
      log("relevé de nouveau", id);
      return "Ses noms seront de nouveau relevés.";
    },
    async "images.restore"(payload) {
      if (!images) throw new ActionError("Gestion des images indisponible.");
      try {
        const restored = await images.restore(String(payload?.id ?? ""));
        log("image remise", restored.label);
        return `${restored.label} : version précédente remise.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    async "accounts.check"(payload) {
      if (!accounts) throw new ActionError("Gestion des comptes indisponible.");
      const user = await accounts.check(payload?.token);
      return `Token valide : ${user.name ?? user.username ?? user.id}${user.username ? ` (@${user.username})` : ""}${user.nitro ? " · Nitro" : ""}.`;
    },
    async "accounts.add"(payload) {
      if (!accounts) throw new ActionError("Gestion des comptes indisponible.");
      const { worker, user } = await accounts.add(payload?.token);
      return `${user.name ?? user.username ?? "Compte"} branché en ${worker.label} et ajouté au .env.`;
    },
    async "accounts.remove"(payload) {
      if (!accounts) throw new ActionError("Gestion des comptes indisponible.");
      const label = await accounts.remove(payload?.account);
      return `${label} déconnecté et retiré du .env.`;
    },
    async "accounts.sync"(payload) {
      if (!accounts) throw new ActionError("Gestion des comptes indisponible.");
      const { targets, minutes } = await accounts.sync({ from: payload?.from, to: payload?.to ?? "all", fields: payload?.fields });
      return targets > 1 ? `Synchro lancée sur ${targets} comptes, un toutes les 45 s à 1 min (environ ${minutes} min).` : "Synchro lancée sur 1 compte.";
    },
    "accounts.syncStop"() {
      if (!accounts) throw new ActionError("Gestion des comptes indisponible.");
      accounts.stopSync();
      return "Synchro arrêtée après le compte en cours.";
    },
    async "vault.addText"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = vault.holder();
      if (!ownerId) throw new ActionError("Aucun owner pour ce coffre : renseigne OWNER_IDS.");
      try {
        const lifetime = Number(payload?.lifetime) || null;
        const result = await vault.store.add(ownerId, { category: payload?.category, text: payload?.text, lifetime }, { isOwner: true });
        log("coffre · texte rangé", result.category);
        return `Texte rangé dans « ${result.category} » (n°${result.added[0].number}).`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    async "vault.remove"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const removed = await vault.store.remove(ownerId, Number(payload?.number), { isOwner: true });
        log("coffre · corbeille", `n°${removed.number} · ${removed.category}`);
        return `n°${removed.number} mis à la corbeille pour 30 jours.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    async "vault.restore"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const item = await vault.store.restore(ownerId, Number(payload?.number), { isOwner: true });
        log("coffre · restauré", `n°${item.number} · ${item.category}`);
        return `n°${item.number} remis dans « ${item.category} ».`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    async "vault.emptyTrash"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const done = await vault.store.emptyTrash(ownerId);
        if (!done.count) throw new ActionError("La corbeille est déjà vide.");
        log("coffre · corbeille vidée", `${ownerId} · ${done.count}`);
        return `Corbeille vidée : ${done.count} objet${done.count > 1 ? "s" : ""} effacé${done.count > 1 ? "s" : ""}, ${sizeLabel(done.bytes)} libérés.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "vault.lock"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const done = vault.store.lock(ownerId, String(payload?.category ?? ""), { isOwner: true, asOwner: ownerId !== vault.holder() || Boolean(payload?.asOwner) });
        log("coffre · verrou", done.label);
        return `« ${done.label} » verrouillée${done.locked === 2 ? " par un owner" : ""}.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "vault.unlock"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const done = vault.store.unlock(ownerId, String(payload?.category ?? ""), { isOwner: true });
        log("coffre · déverrou", done.label);
        return `« ${done.label} » déverrouillée.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "vault.setQuota"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      const megabytes = payload?.megabytes === null || payload?.megabytes === undefined || payload?.megabytes === "" ? null : Number(payload.megabytes);
      try {
        const usage = vault.store.setQuota(ownerId, megabytes, "dashboard");
        const size = sizeLabel(usage.maxBytes);
        log("coffre · place", `${ownerId} · ${size}`);
        return `Place du coffre : ${size}${megabytes === null ? " (par défaut)" : ""}.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "vault.dropCategory"(payload) {
      if (!vault) throw new ActionError("Coffre coupé.");
      const ownerId = userId({ id: payload?.owner });
      try {
        const label = vault.store.dropEmptyCategory(ownerId, String(payload?.category ?? ""));
        return `Catégorie « ${label} » retirée.`;
      } catch (error) {
        throw userFacing(error);
      }
    },
    "system.restart"() {
      if (!restart) throw new ActionError("Relance impossible d'ici : lance le bot avec Yabujin.bat.");
      log("redémarrage demandé", "relance immédiate par Yabujin.bat");
      restart();
      return "Redémarrage du bot…";
    },
  };

  return {
    async run(name, payload) {
      const handler = typeof name === "string" && Object.hasOwn(handlers, name) ? handlers[name] : null;
      if (!handler) throw new ActionError("Action inconnue.");
      return handler(payload && typeof payload === "object" ? payload : {});
    },
  };
}
