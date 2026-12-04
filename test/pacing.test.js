import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { advanceTimestamp, tunePacing } from "../src/media/pacing.js";

function fakeWrapperClass() {
  return class FakeWrapper {
    created = 0;
    mediaConnection = { webRtcParams: { audioSsrc: 11, videoSsrc: 12 } };
    setPacketizer() {
      this.created += 1;
      this._audioPacketizer = { rtpConfig: { timestamp: 1000, clockRate: 48000 } };
      this._videoPacketizer = { rtpConfig: { timestamp: 5000, clockRate: 90000 } };
    }
    _setMediaHandler() {}
    sendAudioFrame(_frame, frametime) {
      this._audioPacketizer.rtpConfig.timestamp += (frametime * 48000) / 1000;
    }
    sendVideoFrame(_frame, frametime) {
      this._videoPacketizer.rtpConfig.timestamp += (frametime * 90000) / 1000;
    }
  };
}

describe("rythme RTP entre deux pistes", () => {
  it("garde le même packetizer et avance l'horloge du temps de la coupure", () => {
    const Wrapper = fakeWrapperClass();
    const wrapper = new Wrapper();
    let now = 1_000;
    assert.equal(tunePacing(wrapper, { floorBps: 1, headroom: 1 }, () => now), true);
    wrapper.setPacketizer("H264");
    wrapper.sendAudioFrame(Buffer.alloc(1), 20);
    wrapper.sendVideoFrame(Buffer.alloc(1), 1000 / 30);
    const audioBefore = wrapper._audioPacketizer.rtpConfig.timestamp;
    const videoBefore = wrapper._videoPacketizer.rtpConfig.timestamp;
    now = 3_000;
    wrapper.setPacketizer("h264");
    assert.equal(wrapper.created, 1);
    assert.equal(wrapper._audioPacketizer.rtpConfig.timestamp, audioBefore + 96_000);
    assert.equal(wrapper._videoPacketizer.rtpConfig.timestamp, videoBefore + 180_000);
  });

  it("repart de zéro avec un nouveau codec", () => {
    const Wrapper = fakeWrapperClass();
    const wrapper = new Wrapper();
    let now = 1_000;
    tunePacing(wrapper, { floorBps: 1, headroom: 1 }, () => now);
    wrapper.setPacketizer("H264");
    wrapper.sendAudioFrame(Buffer.alloc(1), 20);
    now = 5_000;
    wrapper.setPacketizer("VP8");
    assert.equal(wrapper.created, 2);
    assert.equal(wrapper._audioPacketizer.rtpConfig.timestamp, 1000);
  });

  it("ne patche le prototype qu'une fois", () => {
    const Wrapper = fakeWrapperClass();
    assert.equal(tunePacing(new Wrapper(), { floorBps: 1, headroom: 1 }), true);
    assert.equal(tunePacing(new Wrapper(), { floorBps: 1, headroom: 1 }), false);
  });

  it("reste sur 32 bits", () => {
    const packetizer = { rtpConfig: { timestamp: 2 ** 32 - 10, clockRate: 48000 } };
    assert.equal(advanceTimestamp(packetizer, 100, 101), true);
    assert.equal(packetizer.rtpConfig.timestamp, 38);
  });

  it("ignore une horloge absente ou qui recule", () => {
    const packetizer = { rtpConfig: { timestamp: 7, clockRate: 48000 } };
    assert.equal(advanceTimestamp(packetizer, undefined, 100), false);
    assert.equal(advanceTimestamp(packetizer, 200, 100), false);
    assert.equal(advanceTimestamp(null, 1, 2), false);
    assert.equal(packetizer.rtpConfig.timestamp, 7);
  });
});
