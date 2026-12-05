import { scopedCard } from "./verre-noir/scope.js";

const ALLOWED_MENTIONS = () => ({ parse: [], repliedUser: false });
const BLOCKED_CODES = new Set([50013, 50001, 40005]);
const DM_CLOSED_CODES = new Set([50007]);
const MESSAGE_LIMIT = 2000;
const DM_WINDOW_MS = 60_000;
const DM_PER_USER = 6;
const DM_TOTAL = 20;
const DM_MIN_TTL_SECONDS = 60;
const DM_CLOSED_MS = 30 * 60_000;
const DM_PAUSE_MS = 15 * 60_000;
const NOTICE_COOLDOWN_MS = 10 * 60_000;
const HINT_COOLDOWN_MS = 60_000;
const HINT_TTL_SECONDS = 6;
const MEMORY_LIMIT = 500;
const QUEUE_WAIT_MS = 15_000;
const FRIEND_REASONS = new Set(["none", "pending", "outgoing"]);

function outgoing(content, files = []) {
  const options = { files, allowedMentions: ALLOWED_MENTIONS() };
  if (typeof content === "string" && content.trim()) {
    options.content = content;
  }
  return options;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export function imageExtension(image) {
  return Buffer.isBuffer(image) && image.subarray(0, 4).equals(PNG_SIGNATURE) ? "png" : "webp";
}

function isEmpty(message) {
  return !message.content && !message.files?.length;
}

function normalize(payload) {
  return typeof payload === "string" ? { text: payload, card: null, caption: null } : payload;
}

function isCaptcha(error) {
  return /captcha/i.test(`${error?.message} ${error?.code} ${JSON.stringify(error?.captcha ?? "")}`);
}

function prune(map, now) {
  if (map.size > MEMORY_LIMIT) {
    for (const [key, until] of map) {
      if (until <= now) {
        map.delete(key);
      }
    }
  }
}

export class Messenger {
  #capacity;
  #tokens;
  #refillMs;
  #lastRefill = Date.now();
  #pending = new Set();
  #onError;
  #onRoute;
  #style;
  #render;
  #textRender;
  #direct;
  #notices;
  #dmLog = [];
  #dmClosed = new Map();
  #dmPausedUntil = 0;
  #noticeUntil = new Map();
  #hintUntil = new Map();

  constructor({ perFiveSeconds, onError, onRoute = null, style = "text", render = null, textRender = null, direct = null, notices = null }) {
    this.#capacity = perFiveSeconds;
    this.#tokens = perFiveSeconds;
    this.#refillMs = 5000 / perFiveSeconds;
    this.#onError = onError;
    this.#onRoute = onRoute;
    this.#style = style;
    this.#render = render;
    this.#textRender = textRender;
    this.#direct = direct;
    this.#notices = notices;
  }

  #take(priority) {
    const now = Date.now();
    this.#tokens = Math.min(this.#capacity, this.#tokens + (now - this.#lastRefill) / this.#refillMs);
    this.#lastRefill = now;
    if (this.#tokens >= 1 || (priority && this.#tokens > -this.#capacity)) {
      this.#tokens -= 1;
      return true;
    }
    return false;
  }

  #textOf(payload) {
    const { text, card, caption } = normalize(payload);
    if (!card || !this.#textRender) {
      return text;
    }
    try {
      const rendered = this.#textRender(card);
      if (!rendered) {
        return text;
      }
      const withCaption = caption ? `${rendered}\n${caption}` : rendered;
      if (withCaption.length <= MESSAGE_LIMIT) return withCaption;
      return caption && text?.length <= MESSAGE_LIMIT ? text : rendered;
    } catch (error) {
      this.#onError?.(new Error(`texte NFO impossible, ancien texte utilisé : ${error.message}`));
      return text;
    }
  }

  async #acquire(priority) {
    const deadline = Date.now() + QUEUE_WAIT_MS;
    while (!this.#take(priority)) {
      if (Date.now() >= deadline) {
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(50, this.#refillMs)));
    }
    return true;
  }

  async #compose(payload, files) {
    const { card: original, caption } = normalize(payload);
    const attachments = files.map((file, index) => (file?.attachment ? file : { attachment: file, name: `image-${index + 1}.webp` }));
    const text = this.#textOf(payload);
    const plain = outgoing(text);
    const card = this.#style === "image" ? scopedCard(original, text, attachments) : original;
    if (this.#style === "image" && card && this.#render && attachments.length < 10) {
      try {
        const image = await this.#render(card);
        return { rich: outgoing(caption, [{ attachment: image, name: `yabujin.${imageExtension(image)}` }, ...attachments]), plain };
      } catch (error) {
        this.#onError?.(new Error(`carte image impossible, envoi en texte : ${error.message}`));
      }
    }
    return { rich: outgoing(text, attachments), plain };
  }

  #canAttach(channel) {
    try {
      return this.#direct?.canAttach ? this.#direct.canAttach(channel) !== false : true;
    } catch {
      return true;
    }
  }

  #canSpeak(channel) {
    try {
      return this.#direct?.canSpeak ? this.#direct.canSpeak(channel) !== false : true;
    } catch {
      return true;
    }
  }

  #dmBudget(recipient, now) {
    this.#dmLog = this.#dmLog.filter(([, at]) => at > now - DM_WINDOW_MS);
    if (this.#dmLog.length >= DM_TOTAL || this.#dmLog.filter(([id]) => id === recipient).length >= DM_PER_USER) {
      return false;
    }
    this.#dmLog.push([recipient, now]);
    return true;
  }

  #relation(recipient) {
    try {
      return this.#direct?.relationOf?.(recipient) ?? "none";
    } catch {
      return "none";
    }
  }

  async #directMessage(recipient, rich, ttlSeconds) {
    const now = Date.now();
    if (!recipient || !this.#direct?.openDm || recipient === this.#direct.selfId?.()) {
      return { reason: "skip" };
    }
    const relation = this.#relation(recipient);
    if (relation !== "friend") {
      return { reason: relation };
    }
    if ((this.#dmClosed.get(recipient) ?? 0) > now) {
      return { reason: "closed" };
    }
    if (now < this.#dmPausedUntil || !this.#dmBudget(recipient, now)) {
      return { reason: "busy" };
    }
    try {
      const channel = await this.#direct.openDm(recipient);
      if (!channel?.send) {
        return { reason: "skip" };
      }
      const message = await channel.send(rich);
      this.#onRoute?.("mp", recipient);
      return { entry: this.expire(message, Math.max(ttlSeconds, DM_MIN_TTL_SECONDS)) };
    } catch (error) {
      this.#onError?.(new Error(`MP impossible : ${error?.message ?? error}`));
      if (isCaptcha(error)) {
        this.#dmPausedUntil = now + DM_PAUSE_MS;
        return { reason: "busy" };
      }
      if (DM_CLOSED_CODES.has(error?.code)) {
        prune(this.#dmClosed, now);
        this.#dmClosed.set(recipient, now + DM_CLOSED_MS);
        return { reason: "closed" };
      }
      return { reason: "busy" };
    }
  }

  #cooldown(map, recipient, ms) {
    const now = Date.now();
    if ((map.get(recipient) ?? 0) > now) {
      return false;
    }
    prune(map, now);
    map.set(recipient, now + ms);
    return true;
  }

  #noticeFor(recipient, reason) {
    const text = FRIEND_REASONS.has(reason) ? this.#notices?.friend?.(recipient, reason) : reason === "closed" ? this.#notices?.closed?.(recipient) : null;
    if (!text || !this.#cooldown(this.#noticeUntil, recipient, NOTICE_COOLDOWN_MS)) {
      return null;
    }
    return text;
  }

  async #post(channel, message, ttlSeconds) {
    if (isEmpty(message)) {
      this.#onError?.(new Error("réponse vide, rien à envoyer"));
      return null;
    }
    try {
      return this.expire(await channel.send(message), ttlSeconds);
    } catch (error) {
      this.#onError?.(error);
      return null;
    }
  }

  async #divert(channel, composed, ttlSeconds, recipient) {
    const direct = await this.#directMessage(recipient, composed.rich, ttlSeconds);
    if (direct.entry) {
      if (this.#notices?.sent && this.#canSpeak(channel) && this.#cooldown(this.#hintUntil, recipient, HINT_COOLDOWN_MS)) {
        void this.#post(channel, outgoing(this.#notices.sent(recipient)), HINT_TTL_SECONDS);
      }
      return direct.entry;
    }
    if (!this.#canSpeak(channel)) {
      this.#onError?.(new Error("pas le droit d'écrire dans ce salon, réponse abandonnée"));
      return null;
    }
    const notice = this.#noticeFor(recipient, direct.reason);
    this.#onRoute?.(notice ? "avertissement" : "texte", recipient);
    const content = composed.plain.content ?? "";
    if (!notice) {
      return this.#post(channel, composed.plain, ttlSeconds);
    }
    const mentions = { parse: [], users: [recipient], repliedUser: false };
    if (notice.length + 1 + content.length <= MESSAGE_LIMIT) {
      return this.#post(channel, { content: content ? `${notice}\n${content}` : notice, allowedMentions: mentions }, ttlSeconds);
    }
    void this.#post(channel, { content: notice, allowedMentions: mentions }, ttlSeconds);
    return this.#post(channel, composed.plain, ttlSeconds);
  }

  async #deliver(channel, payload, files, ttlSeconds, priority, recipient) {
    if (!channel?.send) {
      this.#onError?.(new Error("salon introuvable ou non textuel"));
      return null;
    }
    if (!(await this.#acquire(priority))) {
      this.#onError?.(new Error("trop de messages en attente depuis 15 s (OUTGOING_PER_5S)"));
      return null;
    }
    const composed = await this.#compose(payload, files);
    if (isEmpty(composed.rich)) {
      this.#onError?.(new Error("réponse vide, rien à envoyer"));
      return null;
    }
    const needsFiles = composed.rich.files.length > 0;
    if (!needsFiles || this.#canAttach(channel)) {
      try {
        return this.expire(await channel.send(composed.rich), ttlSeconds);
      } catch (error) {
        if (!needsFiles || !BLOCKED_CODES.has(error?.code)) {
          this.#onError?.(error);
          return null;
        }
      }
    }
    return this.#divert(channel, composed, ttlSeconds, recipient);
  }

  send(channel, payload, ttlSeconds, priority = false, recipient = null) {
    return this.#deliver(channel, payload, [], ttlSeconds, priority, recipient);
  }

  sendWithFiles(channel, payload, files, ttlSeconds, recipient = null) {
    return this.#deliver(channel, payload, files, ttlSeconds, false, recipient);
  }

  sendKept(channel, payload, files = [], recipient = null) {
    return this.#deliver(channel, payload, files, 0, false, recipient);
  }

  expire(message, seconds) {
    const entry = { message, timer: null };
    if (!(seconds > 0)) {
      return entry;
    }
    entry.timer = setTimeout(() => {
      this.#pending.delete(entry);
      message.delete().catch(() => {});
    }, seconds * 1000);
    this.#pending.add(entry);
    return entry;
  }

  discard(entry) {
    if (!entry || !this.#pending.delete(entry)) {
      return;
    }
    clearTimeout(entry.timer);
    entry.message.delete().catch(() => {});
  }

  remove(message) {
    if (message?.deletable) {
      message.delete().catch(() => {});
    }
  }

  async flush() {
    const entries = [...this.#pending];
    this.#pending.clear();
    await Promise.allSettled(
      entries.map((entry) => {
        clearTimeout(entry.timer);
        return entry.message.delete();
      }),
    );
  }
}
