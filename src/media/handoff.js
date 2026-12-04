export const OPUS_SILENCE = Buffer.from([0xf8, 0xff, 0xfe]);

const SILENCE_FRAMES = 5;
const FRAME_MS = 20;

function attempt(action) {
  try {
    return action();
  } catch {
    return undefined;
  }
}

function view(target, members) {
  return new Proxy(target, {
    get(object, key) {
      if (Object.hasOwn(members, key)) return members[key];
      const value = Reflect.get(object, key, object);
      return typeof value === "function" ? value.bind(object) : value;
    },
  });
}

function sameAttributes(left, right) {
  return Boolean(left && right)
    && left.width === right.width
    && left.height === right.height
    && left.fps === right.fps;
}

class Gate {
  #open = true;
  #conn = null;
  #wrapped = null;
  #handoff;
  #scope;
  #wait;
  #sentMs = 0;
  #cut = null;

  constructor(handoff, scope, wait) {
    this.#handoff = handoff;
    this.#scope = scope;
    this.#wait = wait;
  }

  get open() {
    return this.#open;
  }

  get sentMs() {
    return this.#sentMs;
  }

  cutAt(atMs, decide) {
    this.#cut = { atMs, decide };
  }

  wrap(conn) {
    if (!conn) return conn;
    if (this.#conn === conn) return this.#wrapped;
    this.#conn = conn;
    const gate = this;
    this.#wrapped = view(conn, {
      sendAudioFrame: (frame, frametime) => gate.#audio(conn, frame, frametime),
      sendVideoFrame: (frame, frametime) => (gate.#open ? conn.sendVideoFrame(frame, frametime) : undefined),
      get mediaConnection() {
        return gate.#handoff.media(conn.mediaConnection, gate.#scope);
      },
    });
    return this.#wrapped;
  }

  #audio(conn, frame, frametime) {
    if (!this.#open) return undefined;
    const sent = conn.sendAudioFrame(frame, frametime);
    this.#sentMs += Number(frametime) || 0;
    const cut = this.#cut;
    if (cut && this.#sentMs >= cut.atMs) {
      this.#cut = null;
      if (attempt(cut.decide) === true) this.#open = false;
    }
    return sent;
  }

  close() {
    if (!this.#open) return Promise.resolve();
    this.#open = false;
    const conn = this.#conn;
    return conn ? this.#silence(conn) : Promise.resolve();
  }

  async #silence(conn) {
    for (let frame = 0; frame < SILENCE_FRAMES; frame += 1) {
      attempt(() => conn.sendAudioFrame(OPUS_SILENCE, FRAME_MS));
      await this.#wait(FRAME_MS);
    }
  }
}

export class Handoff {
  #streamer;
  #graceMs;
  #timers;
  #wait;
  #pending = new Map();
  #timer = null;
  #mediaIds = new WeakMap();
  #nextMediaId = 1;
  #attributes = new WeakMap();
  #views = new WeakMap();

  constructor(streamer, {
    graceMs = 8_000,
    timers = { set: setTimeout, clear: clearTimeout },
    wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  } = {}) {
    this.#streamer = streamer;
    this.#graceMs = graceMs;
    this.#timers = timers;
    this.#wait = wait;
  }

  get pending() {
    return [...this.#pending.keys()];
  }

  open(type, { signal, onReady = () => {}, createStream = () => this.#streamer.createStream() } = {}) {
    const scope = type === "go-live" ? "stream" : "voice";
    this.#settleWhere((key) => !key.startsWith(`${scope}:`));
    const gate = new Gate(this, scope, this.#wait);
    const transport = scope === "stream"
      ? this.#liveTransport(gate, signal, onReady, createStream)
      : this.#cameraTransport(gate);
    return {
      transport,
      close: () => gate.close(),
      cutAt: (atMs, decide) => gate.cutAt(atMs, decide),
      get sentMs() {
        return gate.sentMs;
      },
    };
  }

  settle() {
    this.#settleWhere(() => true);
  }

  media(media, scope) {
    if (!media) return media;
    const cached = this.#views.get(media);
    if (cached) return cached;
    const id = this.#mediaIds.get(media) ?? this.#nextMediaId++;
    this.#mediaIds.set(media, id);
    const key = (name) => `${scope}:${name}:${id}`;
    const mediaView = view(media, {
      setSpeaking: (speaking) => {
        if (speaking) {
          if (!this.#cancel(key("speaking"))) media.setSpeaking(true);
          return;
        }
        this.#defer(key("speaking"), () => media.setSpeaking(false));
      },
      setVideoAttributes: (enabled, attributes) => {
        if (enabled) {
          const resumed = this.#cancel(key("attributes"));
          if (!resumed || !sameAttributes(this.#attributes.get(media), attributes)) {
            media.setVideoAttributes(true, attributes);
          }
          this.#attributes.set(media, attributes);
          return;
        }
        this.#defer(key("attributes"), () => {
          this.#attributes.delete(media);
          media.setVideoAttributes(false);
        });
      },
    });
    this.#views.set(media, mediaView);
    return mediaView;
  }

  #cameraTransport(gate) {
    const streamer = this.#streamer;
    const handoff = this;
    return {
      get voiceConnection() {
        const voice = streamer.voiceConnection;
        if (!voice) return voice;
        return view(voice, {
          get webRtcConn() {
            return gate.wrap(voice.webRtcConn);
          },
        });
      },
      signalVideo(enabled) {
        if (enabled) {
          if (!handoff.#cancel("voice:camera")) streamer.signalVideo(true);
          return;
        }
        handoff.#defer("voice:camera", () => streamer.signalVideo(false));
      },
    };
  }

  #liveTransport(gate, signal, onReady, createStream) {
    const streamer = this.#streamer;
    const handoff = this;
    return {
      get voiceConnection() {
        return streamer.voiceConnection;
      },
      async createStream() {
        signal?.throwIfAborted();
        const running = streamer.voiceConnection?.streamConnection?.webRtcConn;
        if (handoff.#pending.has("stream:stop") && running?.ready) {
          handoff.#cancel("stream:stop");
          onReady();
          return gate.wrap(running);
        }
        handoff.#settleWhere((key) => key.startsWith("stream:"));
        try {
          const conn = await createStream(signal);
          signal?.throwIfAborted();
          onReady();
          return gate.wrap(conn);
        } catch (error) {
          attempt(() => streamer.stopStream());
          throw error;
        }
      },
      stopStream() {
        handoff.#defer("stream:stop", () => streamer.stopStream());
      },
    };
  }

  #defer(key, action) {
    this.#pending.delete(key);
    this.#pending.set(key, action);
    if (!this.#timer) {
      this.#timer = this.#timers.set(() => {
        this.#timer = null;
        this.settle();
      }, this.#graceMs);
      this.#timer?.unref?.();
    }
  }

  #cancel(key) {
    const had = this.#pending.delete(key);
    if (this.#pending.size === 0) this.#stopTimer();
    return had;
  }

  #settleWhere(matches) {
    for (const [key, action] of [...this.#pending]) {
      if (!matches(key)) continue;
      this.#pending.delete(key);
      attempt(action);
    }
    if (this.#pending.size === 0) this.#stopTimer();
  }

  #stopTimer() {
    if (this.#timer) {
      this.#timers.clear(this.#timer);
      this.#timer = null;
    }
  }
}
