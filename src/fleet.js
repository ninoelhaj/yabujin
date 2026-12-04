import { isPrivateCall } from "./calls.js";

const CLAIM_MS = 120_000;

export class Fleet {
  workers = [];
  #claims = new Map();

  add(worker) {
    this.workers.push(worker);
  }

  get size() {
    return this.workers.length;
  }

  get primary() {
    return this.workers[0] ?? null;
  }

  claim(id) {
    if (this.workers.length < 2) {
      return true;
    }
    const now = Date.now();
    for (const [key, until] of this.#claims) {
      if (until > now) {
        break;
      }
      this.#claims.delete(key);
    }
    if (this.#claims.has(id)) {
      return false;
    }
    this.#claims.set(id, now + CLAIM_MS);
    return true;
  }

  isAccount(userId) {
    return this.workers.some((worker) => worker.client.user?.id === userId);
  }

  voiceOf(message) {
    if (message.guildId) {
      return message.member?.voice?.channelId ?? message.guild?.voiceStates?.cache.get(message.author.id)?.channelId ?? null;
    }
    return isPrivateCall(message.channel) ? message.channelId : null;
  }

  #reaches(worker, message, voiceId) {
    const channels = worker.client.channels?.cache;
    if (!worker.client.user || !channels?.has(message.channelId)) {
      return false;
    }
    return !voiceId || channels.has(voiceId);
  }

  pick(message) {
    const voiceId = this.voiceOf(message);
    const reachable = this.workers.filter((worker) => this.#reaches(worker, message, voiceId));
    if (reachable.length === 0) {
      return this.workers.find((worker) => worker.client.channels?.cache.has(message.channelId)) ?? null;
    }
    if (voiceId) {
      const inside = reachable.find((worker) => worker.player.channelId === voiceId);
      if (inside) {
        return inside;
      }
      const free = reachable.find((worker) => !worker.player.channelId);
      if (free) {
        return free;
      }
    }
    if (message.guildId) {
      const active = reachable.find((worker) => worker.player.guildId === message.guildId);
      if (active) {
        return active;
      }
    }
    return reachable[0];
  }
}
