import { execFile } from "node:child_process";
import { Encoders } from "@dank074/discord-video-stream";

const PROBE_TIMEOUT_MS = 10_000;
const AUTO_ORDER = ["amf", "nvenc", "qsv"];

const HARDWARE = Object.freeze({
  amf: {
    codec: "h264_amf",
    label: "AMD AMF · carte graphique",
    options: ["-usage lowlatency_high_quality", "-quality quality", "-profile:v constrained_baseline", "-rc vbr_peak", "-bf 0", "-forced_idr 1"],
  },
  nvenc: {
    codec: "h264_nvenc",
    label: "NVIDIA NVENC · carte graphique",
    options: ["-preset p5", "-tune ll", "-profile:v baseline", "-rc vbr", "-bf 0", "-forced-idr 1"],
  },
  qsv: {
    codec: "h264_qsv",
    label: "Intel Quick Sync · carte graphique",
    options: ["-preset medium", "-profile:v baseline", "-bf 0", "-forced_idr 1"],
  },
});

function probe(ffmpegPath, { codec, options }) {
  return new Promise((resolve) => {
    execFile(
      ffmpegPath,
      ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=60:d=0.2",
        "-c:v", codec, "-pix_fmt", "yuv420p", "-b:v", "3600k", "-maxrate", "4500k", "-bufsize", "2250k",
        ...options.flatMap((option) => option.split(" ")), "-f", "null", "-"],
      { timeout: PROBE_TIMEOUT_MS, windowsHide: true },
      (error) => resolve(!error),
    );
  });
}

function hardwareEncoder({ codec, options }) {
  return () => ({ H264: { name: codec, options } });
}

function softwareEncoder(preset) {
  const base = Encoders.software({ x264: { preset } });
  return (bitrate, bitrateMax) => {
    const settings = base(bitrate, bitrateMax);
    return { ...settings, H264: { ...settings.H264, options: [...settings.H264.options, "-profile:v baseline"] } };
  };
}

export async function chooseEncoder({ ffmpegPath, preference, preset }) {
  const software = {
    kind: "software",
    hardware: false,
    label: `x264 ${preset} · processeur`,
    encoder: softwareEncoder(preset),
  };
  const candidates = preference === "auto" ? AUTO_ORDER : preference === "software" ? [] : [preference];
  for (const kind of candidates) {
    const hardware = HARDWARE[kind];
    if (hardware && (await probe(ffmpegPath, hardware))) {
      return { kind, hardware: true, label: hardware.label, encoder: hardwareEncoder(hardware), fallback: software };
    }
  }
  const fellBack = preference !== "auto" && preference !== "software";
  return {
    ...software,
    label: software.label + (fellBack ? ` (${preference} indisponible)` : ""),
  };
}
