const TUNED = Symbol("yabujin.pacing");
const PACKETIZER = Symbol("yabujin.packetizer");
const AUDIO_SENT_AT = Symbol("yabujin.audioSentAt");
const VIDEO_SENT_AT = Symbol("yabujin.videoSentAt");
const LIBRARY_HEADROOM = 1.25;
const RTP_RANGE = 2 ** 32;

function tunePacer(pacer, { floorBps, headroom }) {
  if (!pacer || pacer[TUNED] || typeof pacer.setBitrate !== "function") {
    return;
  }
  const setBitrate = pacer.setBitrate.bind(pacer);
  Object.defineProperty(pacer, "setBitrate", {
    value: (bitsPerSecond) => setBitrate(Math.max(floorBps, (bitsPerSecond / LIBRARY_HEADROOM) * headroom)),
    configurable: true,
  });
  Object.defineProperty(pacer, TUNED, { value: true });
  setBitrate(floorBps);
}

function packetizerKey(wrapper, videoCodec) {
  const params = wrapper.mediaConnection?.webRtcParams;
  if (!params) {
    return null;
  }
  return `${params.audioSsrc}:${params.videoSsrc}:${String(videoCodec ?? "").toUpperCase()}`;
}

export function advanceTimestamp(packetizer, sentAt, now) {
  const config = packetizer?.rtpConfig;
  if (!config || !(sentAt > 0) || !(now > sentAt)) {
    return false;
  }
  const ticks = Math.round(((now - sentAt) * config.clockRate) / 1000);
  if (ticks <= 0) {
    return false;
  }
  config.timestamp = (config.timestamp + ticks) % RTP_RANGE;
  return true;
}

function recordSending(prototype, method, mark, clock) {
  const send = prototype[method];
  if (typeof send !== "function") {
    return;
  }
  prototype[method] = function sendAndRecord(...args) {
    const result = send.apply(this, args);
    this[mark] = clock();
    return result;
  };
}

export function tunePacing(wrapper, settings, clock = () => performance.now()) {
  const prototype = wrapper && Object.getPrototypeOf(wrapper);
  if (!prototype || prototype[TUNED] || typeof prototype.setPacketizer !== "function") {
    return false;
  }
  const setPacketizer = prototype.setPacketizer;
  prototype.setPacketizer = function setPacketizerKeepingSequence(videoCodec, ...rest) {
    const key = packetizerKey(this, videoCodec);
    if (key && this[PACKETIZER] === key && this._audioPacketizer && this._videoPacketizer) {
      const now = clock();
      advanceTimestamp(this._audioPacketizer, this[AUDIO_SENT_AT], now);
      advanceTimestamp(this._videoPacketizer, this[VIDEO_SENT_AT], now);
      this._setMediaHandler?.();
      return undefined;
    }
    const result = setPacketizer.call(this, videoCodec, ...rest);
    this[PACKETIZER] = key;
    this[AUDIO_SENT_AT] = this[VIDEO_SENT_AT] = undefined;
    try {
      tunePacer(this._videoPacer, settings);
    } catch {}
    return result;
  };
  recordSending(prototype, "sendAudioFrame", AUDIO_SENT_AT, clock);
  recordSending(prototype, "sendVideoFrame", VIDEO_SENT_AT, clock);
  prototype[TUNED] = true;
  return true;
}
