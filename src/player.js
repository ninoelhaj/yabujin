import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { playStream, prepareStream } from "@dank074/discord-video-stream";
import { ASSETS } from "./brand.js";
import { Handoff } from "./media/handoff.js";
import { tunePacing } from "./media/pacing.js";
import { spawnSource } from "./media/source.js";
import { renderStreamPreview } from "./media/stream-preview.js";
import { prefetchVisual, prepareVisual } from "./media/visual.js";

const REFRESH_AFTER_MS = 90 * 60_000;
const LIVE_REFRESH_AFTER_MS = 60_000;
const MAX_FAILURES_IN_A_ROW = 3;
const MAX_AVAILABILITY_WAIT_MS = 15_000;
const PREVIEW_DELAYS_MS = [0, 3_000];
const FAST_PROBE = ["-probesize", "65536", "-analyzeduration", "0"];
const MAX_VISUAL_WAIT_MS = 5_000;
const CAMERA_RESIGNAL_DELAYS_MS = [2_000];
const VIDEO_CRF = 24;
const PACING_HEADROOM = 3;
const HARDWARE_TARGET = 0.8;
const JOIN_TIMEOUT_MS = 15_000;
const JOIN_ATTEMPTS = 2;
const GO_LIVE_TIMEOUT_MS = 15_000;
const STALL_MS = 25_000;
const STALL_CHECK_MS = 5_000;
const CROSSFADE_PREPARE_SECONDS = 12;
const CROSSFADE_MIN_SECONDS = 30;
const CROSSFADE_MIN_LEAD_SECONDS = 3;
const CROSSFADE_MARGIN_MS = 300;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function requestKey(request) {
  const value = String(request?.value ?? "");
  return request?.kind === "url" || request?.kind === "file"
    ? `${request.kind}|${value}`
    : `${request?.kind}|${value.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

function within(task, milliseconds, message, signal) {
  let timer;
  let cancel;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
    if (signal) {
      cancel = () => reject(signal.reason);
      if (signal.aborted) cancel();
      else signal.addEventListener("abort", cancel, { once: true });
    }
  });
  return Promise.race([task, expired]).finally(() => {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener("abort", cancel);
  });
}

function forward(signal, controller) {
  if (signal.aborted) controller.abort(signal.reason);
  else signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
}

function safely(action) {
  try {
    return action();
  } catch {
    return undefined;
  }
}

function isSeekable(item) {
  return (item.mode === "music" || item.mode === "video") && !item.track?.isLive;
}

function settleWithin(task, milliseconds, signal) {
  return new Promise((resolve) => {
    const finish = (value) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", expire);
      resolve(value);
    };
    const expire = () => {
      finish(null);
      task.then((late) => late?.dispose(), () => {});
    };
    const timer = setTimeout(expire, milliseconds);
    if (signal?.aborted) expire();
    else signal?.addEventListener("abort", expire, { once: true });
    task.then(finish, () => finish(null));
  });
}

export function joinRefusal(channel) {
  if (!channel?.guild) return null;
  try {
    if (channel.joinable !== false) return null;
    return channel.full ? "Salon vocal plein : je ne peux pas y entrer." : "Je n'ai pas la permission de rejoindre ce salon vocal.";
  } catch {
    return null;
  }
}

export class Player {
  #streamer;
  #resolver;
  #media;
  #limits;
  #hooks;
  #queue = [];
  #feed = null;
  #current = null;
  #startedAt = 0;
  #abort = null;
  #volumeController = null;
  #volume = 1;
  #trackGain = 1;
  #channelId = null;
  #guildId = null;
  #running = false;
  #connecting = null;
  #revision = 0;
  #idleTimer = null;
  #encoder;
  #handoff;
  #held = null;
  #handover = null;
  #handle = null;
  #offset = 0;

  constructor({ streamer, resolver, media, limits, hooks, encoder }) {
    this.#streamer = streamer;
    this.#resolver = resolver;
    this.#media = media;
    this.#limits = limits;
    this.#hooks = hooks;
    this.#volume = limits.defaultVolume / 100;
    this.#encoder = encoder;
    this.#handoff = new Handoff(streamer);
  }

  get current() {
    return this.#current ?? this.#held?.item ?? null;
  }

  get paused() {
    return Boolean(this.#held?.paused);
  }

  get seekable() {
    const item = this.current;
    return Boolean(item) && isSeekable(item);
  }

  get queue() {
    return this.#queue.slice();
  }

  get volumePercent() {
    return Math.round(this.#volume * 100);
  }

  get channelId() {
    return this.#channelId;
  }

  get guildId() {
    return this.#guildId;
  }

  get elapsedSeconds() {
    if (this.#held) return this.#held.startAt;
    if (!this.#current) return 0;
    return this.#offset + (this.#startedAt ? (Date.now() - this.#startedAt) / 1000 : 0);
  }

  get revision() {
    return this.#revision;
  }

  get isBusy() {
    return this.#current !== null || this.#queue.length > 0 || this.#feed !== null || this.#held !== null || this.#handover !== null;
  }

  get feedRequester() {
    return this.#feed?.requester ?? null;
  }

  get feedKind() {
    return this.#feed?.kind ?? null;
  }

  countFor(userId) {
    let count = this.current?.requester.id === userId ? 1 : 0;
    for (const item of this.#queue) {
      if (item.requester.id === userId) {
        count += 1;
      }
    }
    return count;
  }

  async connect(channel) {
    this.#clearIdle();
    if (this.#channelId === channel.id && this.#streamer.voiceConnection) {
      return;
    }
    if (this.isBusy && this.#channelId && this.#channelId !== channel.id) {
      throw new Error("Déjà actif dans un autre salon vocal.");
    }
    const refusal = joinRefusal(channel);
    if (refusal) throw new Error(refusal);
    if (this.#connecting) {
      if (this.#connecting.id === channel.id) return this.#connecting.task;
      throw new Error("Une connexion à un autre salon vocal est déjà en cours.");
    }
    const task = this.#join(channel, this.#revision).finally(() => { this.#connecting = null; });
    this.#connecting = { id: channel.id, task };
    return task;
  }

  async #join(channel, revision) {
    let lastError = null;
    for (let attempt = 1; attempt <= JOIN_ATTEMPTS; attempt += 1) {
      try {
        await within(this.#streamer.joinVoiceChannel(channel), JOIN_TIMEOUT_MS, "le vocal ne répond pas");
        if (this.#revision !== revision) {
          this.#handoff.settle();
          safely(() => this.#streamer.leaveVoice());
          return;
        }
        safely(() => tunePacing(this.#streamer.voiceConnection?.webRtcConn, { floorBps: this.#media.pacingMbps * 1_000_000, headroom: PACING_HEADROOM }));
        this.#channelId = channel.id;
        this.#guildId = channel.guild?.id ?? null;
        safely(() => this.#hooks.onJoin?.(channel));
        return;
      } catch (error) {
        lastError = error;
        this.#handoff.settle();
        safely(() => this.#streamer.leaveVoice());
        if (this.#revision !== revision) return;
        if (attempt < JOIN_ATTEMPTS) {
          await delay(1_500);
        }
      }
    }
    throw new Error(`Impossible de rejoindre le vocal (${lastError?.message ?? "inconnu"}), réessaie dans un instant.`);
  }

  voiceLost() {
    if (!this.#channelId) {
      return;
    }
    this.#clearIdle();
    this.stop();
    this.#channelId = null;
    this.#guildId = null;
    this.#handoff.settle();
    safely(() => this.#streamer.leaveVoice());
    safely(() => this.#hooks.onLeave?.());
  }

  voiceMoved(channelId, guildId) {
    if (this.#channelId && channelId && this.#channelId !== channelId) {
      this.stopFeed();
      this.#channelId = channelId;
      this.#guildId = guildId ?? this.#guildId;
    }
  }

  get room() {
    return Math.max(0, this.#limits.maxQueue - this.#queue.length);
  }

  positionOf(userId, mode, request) {
    const key = requestKey(request);
    const same = (item) => item.requester.id === userId && item.mode === mode && requestKey(item.origin ?? item.request) === key;
    if (this.current && same(this.current)) {
      return 0;
    }
    const index = this.#queue.findIndex(same);
    return index === -1 ? -1 : index + 1;
  }

  enqueue(items, { front = false } = {}) {
    const accepted = items.slice(0, this.room);
    if (accepted.length === 0) {
      throw new Error(`File pleine (${this.#limits.maxQueue} max).`);
    }
    const now = Date.now();
    for (const item of accepted) {
      item.queuedAt ??= now;
    }
    if (front) this.#queue.unshift(...accepted);
    else this.#queue.push(...accepted);
    if (!this.#running) {
      void this.#run();
    } else {
      this.#prefetch();
    }
    const first = accepted[0];
    return { added: accepted.length, position: this.#current === first ? 0 : this.#queue.indexOf(first) + 1 };
  }

  startFeed({ kind = "tiktok", requester, next, onError, onStop = null }) {
    if (this.#feed) return false;
    this.#feed = { kind, requester, next, onError, onStop, pending: null, startedAt: Date.now(), controller: new AbortController() };
    if (!this.#running) void this.#run();
    return true;
  }

  stopFeed() {
    const feed = this.#feed;
    if (!feed) return;
    this.#feed = null;
    feed.controller.abort();
    void feed.pending?.then(({ item }) => item?.dispose?.());
    this.#queue = this.#queue.filter((item) => item.feed !== feed);
    if (this.#current?.feed === feed) this.skip();
    safely(() => feed.onStop?.());
  }

  removeBy(userId) {
    if (this.feedRequester?.id === userId) this.stopFeed();
    const before = this.#queue.length;
    this.#queue = this.#queue.filter((item) => item.requester.id !== userId);
    if (this.#current?.requester.id === userId) {
      this.skip();
    }
    return before - this.#queue.length;
  }

  removeRecentBy(userId, since) {
    if (this.feedRequester?.id === userId && this.#feed.startedAt >= since) this.stopFeed();
    const before = this.#queue.length;
    this.#queue = this.#queue.filter((item) => item.requester.id !== userId || (item.queuedAt ?? 0) < since);
    return before - this.#queue.length;
  }

  skip() {
    const held = this.#held;
    if (held) {
      this.#held = null;
      held.release?.();
      if (this.#current !== held.item) this.#finish(held.item, held.handle);
    }
    const handover = this.#handover;
    if (handover) {
      this.#handover = null;
      this.#discard(handover);
      safely(() => handover.item.dispose?.());
    }
    if (!this.#abort) {
      return Boolean(held || handover);
    }
    this.#abort.abort();
    return true;
  }

  seek(seconds) {
    const position = Number(seconds);
    if (!Number.isFinite(position)) return false;
    if (this.#held?.paused) {
      this.#held.startAt = this.#clampPosition(this.#held.item, position);
      this.#moved(this.#held);
      return true;
    }
    return this.#hold(position, false);
  }

  pause() {
    if (this.#held) return Boolean(this.#held.paused);
    return this.#hold(this.elapsedSeconds, true);
  }

  resume() {
    const held = this.#held;
    if (!held?.paused) return false;
    held.paused = false;
    held.release();
    this.#moved(held);
    if (!this.#running) void this.#run();
    return true;
  }

  #moved(held) {
    safely(() => this.#hooks.onPosition?.(held.item, { position: held.startAt, paused: Boolean(held.paused) }));
  }

  #hold(position, paused) {
    const item = this.#current;
    if (!item || this.#held || !this.#abort || this.#abort.signal.aborted || !isSeekable(item)) return false;
    const held = { item, handle: this.#handle, startAt: this.#clampPosition(item, position), paused, release: null, released: null };
    if (paused) held.released = new Promise((resolve) => { held.release = resolve; });
    this.#held = held;
    this.#abort.abort();
    this.#moved(held);
    return true;
  }

  #clampPosition(item, position) {
    const limit = item.maxSeconds ?? this.#limits.maxTrackMinutes * 60;
    const duration = item.track.durationSeconds > 0 ? Math.min(item.track.durationSeconds, limit) : limit;
    return Math.max(0, Math.min(Math.floor(position), Math.max(0, Math.floor(duration) - 2)));
  }

  #finish(item, handle) {
    if (!this.#queue.includes(item)) safely(() => item.dispose?.());
    const kept = item.visual;
    item.visual = null;
    void kept?.dispose();
    safely(() => this.#hooks.onEnd(item, handle));
  }

  stop() {
    this.#revision += 1;
    this.stopFeed();
    this.#queue.length = 0;
    this.skip();
  }

  leave() {
    this.#clearIdle();
    this.stop();
    if (this.#channelId) {
      this.#channelId = null;
      this.#guildId = null;
      this.#handoff.settle();
      safely(() => this.#streamer.leaveVoice());
      safely(() => this.#hooks.onLeave?.());
    }
  }

  idleSoon() {
    if (!this.isBusy) {
      this.#scheduleIdle();
    }
  }

  async setVolumePercent(percent) {
    this.#volume = percent / 100;
    return this.#volumeController ? this.#volumeController.setVolume(this.#volume / this.#trackGain) : true;
  }

  async #run() {
    this.#running = true;
    this.#clearIdle();
    let failures = 0;
    while (this.#queue.length > 0 || this.#feed || this.#held || this.#handover) {
      if (this.#held?.paused) {
        await this.#held.released;
        continue;
      }
      const held = this.#held;
      this.#held = null;
      const item = held?.item ?? this.#handover?.item ?? this.#queue.shift() ?? await this.#takeFeed();
      if (!item) continue;
      this.#current = item;
      this.#offset = held ? held.startAt : item.startAt ?? 0;
      item.startAt = this.#offset;
      const abort = new AbortController();
      this.#abort = abort;
      let handle = held?.handle ?? null;
      this.#handle = handle;
      try {
        await this.#refresh(item);
        if (abort.signal.aborted) {
          failures = 0;
          continue;
        }
        if (!held) {
          handle = safely(() => this.#hooks.onStart(item));
          this.#handle = handle;
        }
        this.#prefetch();
        await this.#play(item, abort);
        failures = 0;
      } catch (error) {
        if (item.feed && item.feed !== this.#feed) continue;
        if (abort.signal.aborted && !error.stalled) continue;
        if (!item.retried && !error.fatal && this.#channelId) {
          item.retried = true;
          item.forceRefresh = true;
          this.#queue.unshift(item);
          safely(() => this.#hooks.onRetry?.(item, error));
        } else {
          failures += 1;
          const abort = error.fatal || failures >= MAX_FAILURES_IN_A_ROW;
          if (abort) {
            const dropped = item.feed ? 0 : this.#queue.length;
            this.stopFeed();
            if (!item.feed) this.#queue.length = 0;
            safely(() => this.#hooks.onAbort(item, error, dropped));
          } else if (failures === 1) {
            safely(() => this.#hooks.onError(item, error));
          }
        }
      } finally {
        abort.abort();
        this.#abort = null;
        this.#startedAt = 0;
        this.#current = null;
        this.#handle = null;
        if (this.#held?.item !== item) this.#finish(item, handle);
      }
    }
    this.#running = false;
    this.#handoff.settle();
    this.#scheduleIdle();
  }

  #loadFeed(feed) {
    if (!feed.pending) {
      const { signal } = feed.controller;
      feed.pending = new Promise((resolve) => {
        const cancel = () => resolve({ item: null });
        signal.addEventListener("abort", cancel, { once: true });
        Promise.resolve().then(() => feed.next(signal)).then(
          (item) => resolve({ item }),
          (error) => resolve({ error }),
        ).finally(() => signal.removeEventListener("abort", cancel));
      });
    }
    return feed.pending;
  }

  async #takeFeed() {
    const feed = this.#feed;
    if (!feed) return null;
    const { item, error } = await this.#loadFeed(feed);
    if (this.#feed !== feed) return null;
    if (this.#queue.length) return this.#queue.shift();
    feed.pending = null;
    if (error || !item) {
      this.stopFeed();
      if (error) safely(() => feed.onError?.(error));
      return null;
    }
    return { ...item, feed };
  }

  async #refresh(item) {
    if (item.request.kind === "file") {
      return;
    }
    const stale = Date.now() - (item.track.resolvedAt ?? 0) > (item.track.isLive ? LIVE_REFRESH_AFTER_MS : REFRESH_AFTER_MS);
    const force = Boolean(item.forceRefresh);
    if (item.track.inputs && !stale && !force) {
      return;
    }
    item.forceRefresh = false;
    const resolved = await this.#resolver.resolve(item.request, item.mode, force || (Boolean(item.track.inputs) && stale));
    if (item.feed && resolved.isLive) {
      throw new Error("Pour diffuser un live TikTok, utilise tiktoklive.");
    }
    item.track = item.track.matched
      ? { ...resolved, title: item.track.title, url: item.track.url ?? resolved.url, matched: true }
      : resolved;
  }

  #visualOptions() {
    return { lyrics: this.#media.musicLyrics !== false, snow: this.#media.musicSnow !== false, albumCover: true };
  }

  #prefetch() {
    if (this.#feed && this.#queue.length === 0) void this.#loadFeed(this.#feed);
    for (const next of this.#queue.slice(0, this.#media.prefetchAhead ?? 3)) {
      if (!next.track.inputs && next.request.kind !== "file") {
        this.#resolver.resolve(next.request, next.mode).catch(() => {});
      }
      if (next.mode === "music" && this.#media.musicVisualizer && next.track.durationSeconds > 0) {
        prefetchVisual(next.track, this.#visualOptions());
      }
    }
  }

  async #play(item, abort) {
    const adopted = this.#handover?.item === item ? this.#handover : null;
    if (adopted) {
      this.#handover = null;
      forward(abort.signal, adopted.controller);
      return this.#follow(adopted, abort, true);
    }
    const run = await this.#launch(item, abort);
    if (!run) return;
    this.#begin(run, false);
    return this.#follow(run, abort, false);
  }

  async #launch(item, controller, blend = null) {
    const { signal } = controller;
    const reused = item.visual ?? null;
    item.visual = null;
    const visualTask = item.mode === "music" && this.#media.musicVisualizer
      ? reused ? Promise.resolve(reused) : prepareVisual(item.track, this.#visualOptions()).catch(() => null)
      : null;
    const wait = (item.track.availableAt ?? 0) - Date.now();
    if (wait > 0) {
      await sleep(Math.min(wait + 250, MAX_AVAILABILITY_WAIT_MS), null, { signal }).catch(() => null);
    }
    const visual = item.mode === "tiktok" || item.mode === "quran" ? item.scene : visualTask ? await settleWithin(visualTask, MAX_VISUAL_WAIT_MS, signal) : null;
    if (signal.aborted) {
      this.#release(item, visual);
      return null;
    }
    const waited = Date.now();
    const type = item.mode === "music" ? this.#media.musicDisplay : item.mode === "tiktok" || item.mode === "quran" ? "camera" : "go-live";
    const preview = type === "go-live" ? renderStreamPreview(item).catch(() => null) : null;
    const prepared = item.mode === "video" ? await this.#resolver.prepareVideo?.(item.track, signal) : null;
    if (signal.aborted) {
      await prepared?.dispose();
      this.#release(item, visual);
      return null;
    }
    const gain = this.#volume;
    const track = prepared?.track ?? item.track;
    const offset = item.startAt ?? 0;
    const source = spawnSource(
      track,
      item.mode,
      { ffmpegPath: this.#media.ffmpegPath, maxSeconds: item.maxSeconds ?? this.#limits.maxTrackMinutes * 60, visual, gain, startAt: offset, blend },
      signal,
    );
    try {
      const { output, promise, controller: volume } = prepareStream(source.stdout, this.#prepareOptions(item, source.format), signal);
      promise.catch(() => {});
      return { item, track, controller, type, visual, preview, prepared, source, output, promise, volume, gain, offset, waited, link: null, playing: null, startedAt: 0, announced: false };
    } catch (error) {
      safely(() => source.kill());
      this.#release(item, visual);
      await prepared?.dispose();
      if (signal.aborted) return null;
      throw new Error(source.lastErrors() || error.message);
    }
  }

  #begin(run, deferAnnounce) {
    const { type, controller } = run;
    run.link = this.#handoff.open(type, {
      signal: controller.signal,
      onReady: type === "go-live" && !deferAnnounce ? () => this.#announce(run) : () => {},
      createStream: (signal) => within(this.#streamer.createStream(), GO_LIVE_TIMEOUT_MS, "Discord n’a pas ouvert le Go Live à temps.", signal),
    });
    run.startedAt = Date.now();
    run.playing = playStream(run.output, run.link.transport, { type }, controller.signal);
  }

  #announce(run) {
    if (run.announced) return;
    run.announced = true;
    safely(() => this.#hooks.onStream?.(run.item, { visual: Boolean(run.visual), afterMs: Date.now() - run.waited }));
    if (run.preview) void this.#pushPreview(run.preview, run.controller.signal);
  }

  async #follow(run, abort, adopted) {
    const { item, source, controller } = run;
    const { signal } = controller;
    this.#volumeController = run.volume;
    this.#trackGain = run.gain;
    this.#startedAt = run.startedAt;
    if (adopted) {
      this.#announce(run);
    } else if (run.type !== "go-live") {
      void source.started.then(() => {
        if (!signal.aborted) this.#announce(run);
      });
    }
    let stalled = false;
    const watchdog = setInterval(() => {
      if (!signal.aborted && Date.now() - source.lastDataAt() > STALL_MS) {
        stalled = true;
        abort.abort();
      }
    }, STALL_CHECK_MS);
    watchdog.unref?.();
    const crossfade = this.#planCrossfade(run, abort);
    try {
      const cancelled = new Promise((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      void this.#applyVolume(run.volume, signal);
      if (run.type !== "go-live") {
        void this.#keepCameraOn(signal);
      }
      await Promise.race([Promise.all([run.playing, run.promise]), source.failure, cancelled]);
      if (stalled) throw new Error("le flux s'est figé");
    } catch (error) {
      if (stalled) {
        throw Object.assign(new Error("le flux s'est figé"), { stalled: true });
      }
      if (!signal.aborted) {
        throw new Error(source.lastErrors() || error.message);
      }
    } finally {
      clearInterval(watchdog);
      this.#dropPlan(crossfade);
      void run.link?.close();
      safely(() => source.kill());
      if (this.#volumeController === run.volume) this.#volumeController = null;
      await within(source.closed, 3_000, "FFmpeg n’a pas confirmé son arrêt.").catch(() => {});
      this.#release(item, run.visual);
      await run.prepared?.dispose();
    }
  }

  #blendEnd(item) {
    if (item?.mode !== "music" || item.track?.isLive) return null;
    const duration = Number(item.track?.durationSeconds);
    const limit = item.maxSeconds ?? this.#limits.maxTrackMinutes * 60;
    const end = Math.min(duration > 0 ? duration : Infinity, limit);
    return Number.isFinite(end) && end >= CROSSFADE_MIN_SECONDS ? end : null;
  }

  #blendable(next) {
    return Boolean(next) && next.mode === "music" && !next.feed && !(next.startAt > 0) && !next.track?.isLive;
  }

  #planCrossfade(run, abort) {
    const seconds = this.#media.crossfadeSeconds ?? 0;
    const end = this.#blendEnd(run.item);
    const plan = { seconds, switchAt: end === null ? 0 : end - seconds, timer: null, controller: null, pending: null, switched: false, cancelled: false };
    if (!(seconds > 0) || end === null || plan.switchAt - run.offset < CROSSFADE_MIN_LEAD_SECONDS) return plan;
    const elapsedMs = Date.now() - run.startedAt;
    const delayMs = Math.max(0, (plan.switchAt - run.offset - CROSSFADE_PREPARE_SECONDS) * 1000 - elapsedMs);
    plan.timer = setTimeout(() => void this.#prepareCrossfade(run, abort, plan), delayMs);
    plan.timer.unref?.();
    return plan;
  }

  async #prepareCrossfade(run, abort, plan) {
    const next = this.#queue[0];
    if (plan.cancelled || abort.signal.aborted || !this.#blendable(next)) return;
    plan.controller = new AbortController();
    const { signal } = plan.controller;
    try {
      await this.#refresh(next);
      if (signal.aborted || this.#queue[0] !== next || !this.#blendable(next) || this.#blendEnd(next) === null) return;
      const pending = await this.#launch(next, plan.controller, { input: run.track.inputs.at(-1), startAt: plan.switchAt, seconds: plan.seconds });
      if (!pending) return;
      if (plan.cancelled) {
        this.#discard(pending);
        return;
      }
      plan.pending = pending;
      const targetMs = (plan.switchAt - run.offset) * 1000;
      await within(pending.source.started, Math.max(0, targetMs - run.link.sentMs - CROSSFADE_MARGIN_MS), "fondu pas prêt à temps", signal);
      if (plan.cancelled || run.link.sentMs > targetMs - CROSSFADE_MARGIN_MS) {
        this.#dropPlan(plan);
        return;
      }
      run.link.cutAt(targetMs, () => this.#crossfade(run, abort, plan, next));
    } catch {
      this.#dropPlan(plan);
    }
  }

  #crossfade(run, abort, plan, next) {
    if (plan.cancelled || !plan.pending || abort.signal.aborted || this.#held || this.#current !== run.item || this.#queue[0] !== next) {
      this.#dropPlan(plan);
      return false;
    }
    plan.switched = true;
    this.#queue.shift();
    this.#handover = plan.pending;
    queueMicrotask(() => {
      try {
        this.#begin(plan.pending, true);
      } finally {
        abort.abort();
      }
    });
    return true;
  }

  #dropPlan(plan) {
    clearTimeout(plan.timer);
    if (plan.switched || plan.cancelled) return;
    plan.cancelled = true;
    plan.controller?.abort();
    if (plan.pending) this.#discard(plan.pending);
    plan.pending = null;
  }

  #discard(run) {
    run.controller.abort();
    void run.link?.close();
    safely(() => run.source.kill());
    void within(run.source.closed, 3_000, "FFmpeg n’a pas confirmé son arrêt.")
      .catch(() => {})
      .then(() => {
        this.#release(run.item, run.visual);
        return run.prepared?.dispose();
      })
      .catch(() => {});
  }

  #release(item, visual) {
    if (visual && visual !== item.scene && this.#held?.item === item) item.visual = visual;
    else visual?.dispose();
  }

  #prepareOptions(item, format) {
    const common = {
      bitrateAudio: this.#media.audioBitrateKbps,
      customInputOptions: ["-f", format, ...FAST_PROBE],
      logLevel: "error",
    };
    if (item.mode !== "video") {
      return { ...common, noTranscoding: true };
    }
    const ceiling = this.#media.videoBitrateKbps;
    const sourceFps = item.track.fps;
    const encoder = (item.retried && this.#encoder.fallback) || this.#encoder;
    const { hardware } = encoder;
    const { width, height } = item.track;
    const cap = width > 0 && height > width
      ? this.#media.videoPortraitMaxHeight ?? this.#media.videoMaxHeight
      : this.#media.videoMaxHeight;
    const outputHeight = Math.max(2, Math.floor(Math.min(height || cap, cap) / 2) * 2);
    return {
      ...common,
      encoder: encoder.encoder,
      hardwareAcceleratedDecoding: hardware,
      height: outputHeight,
      frameRate: sourceFps > 0 ? Math.min(this.#media.videoFps, sourceFps) : undefined,
      bitrateVideo: hardware ? Math.round(ceiling * HARDWARE_TARGET) : ceiling,
      bitrateVideoMax: ceiling,
      videoCodec: "H264",
      customFfmpegFlags: [
        ...(hardware ? [] : ["-crf", String(VIDEO_CRF)]),
        ...(sourceFps > 0 ? [] : ["-fpsmax", String(this.#media.videoFps)]),
        "-maxrate:v", `${ceiling}k`,
        "-bufsize:v", `${Math.round(ceiling / 2)}k`,
      ],
    };
  }

  async #applyVolume(controller, signal) {
    for (let attempt = 0; attempt < 5 && !signal.aborted; attempt += 1) {
      const ratio = this.#volume / this.#trackGain;
      if (ratio === 1 || (await controller.setVolume(ratio))) {
        return;
      }
      await delay(800);
    }
  }

  async #keepCameraOn(signal) {
    for (const wait of CAMERA_RESIGNAL_DELAYS_MS) {
      await delay(wait);
      if (signal.aborted || !this.#streamer.voiceConnection) {
        return;
      }
      this.#streamer.signalVideo(true);
    }
  }

  async #pushPreview(task, signal) {
    const stream = this.#streamer.voiceConnection?.streamConnection;
    const image = (await task) ?? (await readFile(ASSETS.goLive).catch(() => null));
    if (!image) return;
    for (const wait of PREVIEW_DELAYS_MS) {
      if (wait) await delay(wait);
      if (signal.aborted || this.#streamer.voiceConnection?.streamConnection !== stream) {
        return;
      }
      await this.#streamer.setStreamPreview(image).catch(() => {});
    }
  }

  #scheduleIdle() {
    this.#clearIdle();
    if (!this.#channelId) {
      return;
    }
    this.#idleTimer = setTimeout(() => {
      if (!this.isBusy) {
        this.leave();
      }
    }, this.#limits.idleLeaveSeconds * 1000);
  }

  #clearIdle() {
    if (this.#idleTimer) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
  }
}
