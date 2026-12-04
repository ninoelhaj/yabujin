import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { PassThrough } from "node:stream";
import { ASSETS, PALETTE } from "../brand.js";
import { CANVAS, LAYOUT } from "./visual.js";

const ignore = () => {};

class GuardedStream extends PassThrough {
  pipe(destination, options) {
    destination.on("error", ignore);
    return super.pipe(destination, options);
  }
}

const NETWORK_PROTOCOLS = "http,https,tcp,tls,crypto,httpproxy";
const NETWORK_TIMEOUT_US = "12000000";
const STREAM_RECONNECT = Object.freeze(["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5"]);
const PLAYLIST_RECONNECT = Object.freeze(["-reconnect", "1", "-reconnect_delay_max", "5"]);
const SCENE_FPS = "15";
const LINE_BREAK = /[\r\n]/;

const hasReverb = existsSync(ASSETS.reverb);
const hasScene = existsSync(ASSETS.musicScene);

const STEREO_INPUT = "aresample=48000,aformat=channel_layouts=stereo";
export const VOICEMEETER = Object.freeze({
  presence: Object.freeze({ frequency: 3200, gain: 1.5 }),
  brightness: Object.freeze({ frequency: 6500, gain: 3.5 }),
  chorus: Object.freeze({
    left: "0.8:0.9:22|31:0.34|0.28:0.31|0.47:1.9|2.3",
    right: "0.8:0.9:24|29:0.34|0.28:0.43|0.29:1.9|2.3",
  }),
  room: 0.14,
});

export const FADE_IN_SECONDS = 0.3;
const FADE_OUT_SECONDS = 1.5;
const MIN_FADED_SECONDS = 20;
const BLEND_WARMUP_SECONDS = 1;

export function outputLevel(gain, fadeOutAt = null, { fadeIn = true } = {}) {
  const chain = [
    "acompressor=threshold=0.125:ratio=3:attack=12:release=240:makeup=1.6",
    `volume=${gain.toFixed(3)}`,
    "alimiter=limit=0.89:attack=4:release=60:level=false",
  ];
  if (fadeIn) {
    chain.push(`afade=t=in:st=0:d=${FADE_IN_SECONDS}`);
  }
  if (fadeOutAt > 0) {
    chain.push(`afade=t=out:st=${fadeOutAt.toFixed(2)}:d=${FADE_OUT_SECONDS}`);
  }
  return chain.join(",");
}

export function musicFadeOutAt(track, maxSeconds) {
  if (track?.isLive) return null;
  const duration = Number(track?.durationSeconds);
  const end = Math.min(duration > 0 ? duration : Infinity, maxSeconds > 0 ? maxSeconds : Infinity);
  if (!Number.isFinite(end) || end < MIN_FADED_SECONDS) return null;
  return end - FADE_OUT_SECONDS;
}

function soundGraph(input, output, level, reverbInput) {
  const { presence, brightness, chorus, room } = VOICEMEETER;
  const graph = [
    `[${input}]equalizer=f=${presence.frequency}:t=q:w=0.9:g=${presence.gain},treble=g=${brightness.gain}:f=${brightness.frequency}:t=s:w=0.6,channelsplit=channel_layout=stereo[vml][vmr]`,
    `[vml]chorus=${chorus.left}[vmcl]`,
    `[vmr]chorus=${chorus.right}[vmcr]`,
  ];
  if (reverbInput === null) {
    graph.push(`[vmcl][vmcr]join=inputs=2:channel_layout=stereo,aecho=0.9:0.9:38|61:0.08|0.05,${level}[${output}]`);
    return graph;
  }
  graph.push(
    "[vmcl][vmcr]join=inputs=2:channel_layout=stereo,asplit=2[vmdry][vmsend]",
    "[vmsend]highpass=f=220,lowpass=f=9000[vmtone]",
    `[vmtone][${reverbInput}:a]afir=irnorm=-1:minp=256:maxp=8192[vmwet]`,
    `[vmdry][vmwet]amix=inputs=2:weights='1 ${room}':normalize=0:duration=first,${level}[${output}]`,
  );
  return graph;
}

function musicSound(raw, level, reverbInput, blend) {
  if (!blend) {
    return soundGraph(raw, "aout", level, reverbInput);
  }
  const seconds = blend.seconds.toFixed(3);
  const warm = blend.warmup.toFixed(3);
  const tailEnd = (blend.warmup + blend.seconds).toFixed(3);
  return [
    `[${raw}]adelay=delays=${Math.round(blend.warmup * 1000)}:all=1,afade=t=in:st=${warm}:d=${seconds}:curve=qsin[xhead]`,
    `[${blend.index}:a:0]${STEREO_INPUT},atrim=end=${tailEnd},asetpts=PTS-STARTPTS,afade=t=out:st=${warm}:d=${seconds}:curve=qsin[xtail]`,
    "[xtail][xhead]amix=inputs=2:normalize=0:duration=longest[xmix]",
    ...soundGraph("xmix", "xout", level, reverbInput),
    `[xout]atrim=start=${warm},asetpts=PTS-STARTPTS[aout]`,
  ];
}

function blendWarmup(blend) {
  return blend ? Math.min(BLEND_WARMUP_SECONDS, Math.max(0, blend.startAt)) : 0;
}

function reverbArgs() {
  return hasReverb ? ["-protocol_whitelist", "file", "-i", ASSETS.reverb] : [];
}

function waveOnlyGraph(level, reverbInput, blend) {
  return [
    `[0:a:0]${STEREO_INPUT},asplit=2[araw][wave]`,
    ...musicSound("araw", level, reverbInput, blend),
    `[wave]showwaves=s=640x360:mode=cline:rate=${SCENE_FPS}:scale=cbrt:draw=full:colors=${PALETTE.waveform},format=yuv420p[vout]`,
  ].join(";");
}

function sceneGraph(level, reverbInput, blend) {
  return [
    `[0:a:0]${STEREO_INPUT},asplit=2[araw][wave]`,
    ...musicSound("araw", level, reverbInput, blend),
    "[1:v]scale=640:360,setsar=1,format=rgba[scene]",
    `[wave]showwaves=s=640x130:mode=cline:rate=${SCENE_FPS}:scale=cbrt:draw=full:colors=${PALETTE.waveform}[band]`,
    "[scene][band]overlay=0:H-h-12:shortest=1,format=yuv420p[vout]",
  ].join(";");
}

function seekArgs(startAt) {
  return startAt > 0 ? ["-ss", startAt.toFixed(3)] : [];
}

function inputArgs(input, startAt = 0) {
  if (input.local) {
    return ["-protocol_whitelist", "file", ...seekArgs(startAt), "-i", input.url];
  }
  const args = ["-protocol_whitelist", NETWORK_PROTOCOLS];
  let headers = "";
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    if (LINE_BREAK.test(name) || LINE_BREAK.test(String(value))) continue;
    headers += `${name}: ${value}\r\n`;
  }
  if (headers) {
    args.push("-headers", headers);
  }
  const reconnect = input.playlist ? PLAYLIST_RECONNECT : STREAM_RECONNECT;
  args.push("-rw_timeout", NETWORK_TIMEOUT_US, ...reconnect, ...seekArgs(startAt), "-i", input.url);
  return args;
}

function videoArgs(track, maxSeconds, gain, startAt) {
  const [video, audio] = track.inputs;
  return [
    ...inputArgs(video, startAt),
    ...(audio ? inputArgs(audio, startAt) : []),
    "-map", "0:v:0",
    "-map", audio ? "1:a:0" : "0:a:0?",
    "-c:v", "copy",
    "-af", `${STEREO_INPUT},${outputLevel(gain)}`,
    "-c:a", "pcm_s16le",
    "-t", String(remaining(maxSeconds, startAt)),
    "-f", "matroska",
    "pipe:1",
  ];
}

const ENVELOPE_RATE = 480;

function envelope(input, output, prefilter, speed, gain, curve) {
  const smooth = (frequency) => `lowpass=f=${frequency}:precision=f64,lowpass=f=${frequency}:precision=f64`;
  return [
    `[${input}]${prefilter}pan=mono|c0=0.5*c0+0.5*c1,aresample=12000,aeval=abs(val(0)):c=same,${smooth(speed)},aresample=${ENVELOPE_RATE},asplit=2[${output}f][${output}s]`,
    `[${output}s]${smooth(0.3)}[${output}l]`,
    `[${output}f][${output}l]join=inputs=2:channel_layout=stereo,aeval='min(max(pow(val(0)/(max(val(1),0.06)*${gain}),${curve}),0),1)':c=mono[${output}]`,
  ];
}

function filterPath(file) {
  return `'${String(file).replace(/\\/g, "/").replace(/'/g, "").replace(/:/g, "\\:")}'`;
}

function clockText(offset) {
  const time = offset > 0 ? `(t+${offset.toFixed(3)})` : "t";
  return `'%{eif\\:trunc(${time}/60)\\:d}\\:%{eif\\:mod(trunc(${time})\\,60)\\:d\\:2}'`;
}

function spectrumGraph(input, output, spectrum, rows) {
  const { fps } = CANVAS;
  const { bars, width, pad } = spectrum;
  return [
    `[${input}]treble=g=12:f=1000:w=0.5,showcqt=s=576x64:fps=${fps}:sono_h=0:bar_h=64:axis=0:bar_v=9:bar_g=3:basefreq=40:endfreq=7000:cscheme=1|1|1|1|1|1:attack=0.03:tc=0.15,format=gray,scale=${bars}:1:flags=area,split[sla][slb]`,
    "[slb]lagfun=decay=0.996[spk]",
    `[sla][spk]blend=all_expr='min(255,A*(0.35+0.65*230/max(B,14)))':shortest=1,lagfun=decay=0.8,scale=${bars}:${rows}:flags=neighbor[slv]`,
    `color=c=black:s=${bars}x${rows}:r=${fps},format=gray,geq=lum='255*(1-(Y+0.5)/H)'[srp]`,
    `[slv][srp]blend=all_expr='if(gt(A,B),255,0)':shortest=1,scale=${width}:${rows}:flags=neighbor,split[su][sd]`,
    "[sd]vflip[sf]",
    `[su][sf]vstack,pad=${width + pad * 2}:${rows * 2 + pad * 2}:${pad}:${pad}:black[${output}]`,
  ];
}

function visualGraph(visual, level, inputs, offset = 0, blend = null) {
  const { fps } = CANVAS;
  const { cover, halo } = LAYOUT;
  const spectrum = visual.spectrum;
  const { pad } = spectrum;
  const half = Math.round(spectrum.height / 2);
  const haloX = Math.round(cover.x + cover.size / 2 - halo.size / 2);
  const haloY = Math.round(cover.y + cover.size / 2 - halo.size / 2);
  const columns = Math.max(1, Math.round(ENVELOPE_RATE / (2 * fps)));
  const graph = [
    ...inputs.stills.map(([index, label]) => `[${index}:v]loop=loop=-1:size=1:start=0[${label}]`),
    `[0:a:0]${STEREO_INPUT},asplit=3[araw][bass][spec]`,
    ...musicSound("araw", level, inputs.reverb, blend),
    ...envelope("bass", "be", "lowpass=f=150,lowpass=f=150,", 8, 1.7, 1.5),
    `[be]showwaves=s=${columns}x64:mode=cline:n=2:draw=full:scale=lin:colors=white,format=gray,scale=1:1:flags=area,lut=y='34+val*0.74',scale=${halo.size}:${halo.size}:flags=neighbor[lvl]`,
    `[${inputs.halo}]format=gray[hm]`,
    `[lvl][hm]blend=all_mode=multiply:shortest=1[ha]`,
    `color=c=${visual.glow}:s=${halo.size}x${halo.size}:r=${fps},format=rgb24[hc]`,
    `[hc][ha]alphamerge=shortest=1[halo]`,
    ...spectrumGraph("spec", "sp", spectrum, half),
    `[${inputs.comb}]format=gray[cm]`,
    "[sp][cm]blend=all_mode=multiply:shortest=1[sa]",
    `[${inputs.bars}]format=rgb24[sg]`,
    "[sg][sa]alphamerge=shortest=1,split[bars][bsrc]",
    "[bsrc]gblur=sigma=9,colorchannelmixer=aa=0.8[bglow]",
    `[${inputs.base}][halo]overlay=x=${haloX}:y=${haloY}:shortest=1[l0]`,
    ...snowGraph("l0", "l1", visual, inputs),
    `[l1][bglow]overlay=x=${spectrum.x - pad}:y=${spectrum.y - pad}:shortest=1[l2]`,
    `[l2][bars]overlay=x=${spectrum.x - pad}:y=${spectrum.y - pad}:shortest=1[l3]`,
    ...lyricsGraph("l3", "l4", visual, inputs, offset),
  ];
  graph.push(...progressGraph("l4", "vout", visual, inputs, offset));
  return graph.join(";");
}

function since(start) {
  const value = Number(start.toFixed(2));
  if (value === 0) return "t";
  return value > 0 ? `t-${value}` : `t+${-value}`;
}

export function lyricsExpressions(lines, offset = 0, { scroll, width } = LAYOUT.lyrics) {
  const shifted = lines.map((line) => ({ ...line, start: line.time - offset }));
  let passed = 0;
  const steps = [];
  for (const line of shifted) {
    if (line.start + scroll <= 0) passed += 1;
    else steps.push(`clip((${since(line.start)})/${scroll},0,1)`);
  }
  const index = `(${[String(passed), ...steps].join("+")})`;
  const sweeps = [];
  shifted.forEach((line, position) => {
    const end = shifted[position + 1]?.start ?? Infinity;
    if (end <= 0) return;
    const gates = [line.start > 0 ? `gte(t,${Number(line.start.toFixed(2))})` : null, Number.isFinite(end) ? `lt(t,${Number(end.toFixed(2))})` : null].filter(Boolean);
    const sweep = `(${line.left}+${line.width}*clip((${since(line.start)})/${Number(line.seconds.toFixed(2))},0,1))`;
    sweeps.push([...gates, sweep].join("*"));
  });
  const wipe = `clip(${sweeps.length ? sweeps.join("+") : "0"},0,${width})`;
  return { index, wipe };
}

function lyricsGraph(input, output, visual, inputs, offset = 0) {
  if (!visual.lyrics) return [`[${input}]null[${output}]`];
  const { fps } = CANVAS;
  const { x, y, width, pitch } = LAYOUT.lyrics;
  const { index, wipe } = lyricsExpressions(visual.lyrics.lines, offset);
  return [
    `[${inputs.lyricsDim}]crop=w=${width}:h=${pitch * 2}:x=0:y='${pitch}*${index}'[lyd]`,
    "[lyd]split[lydc][lyda]",
    "[lyda]alphaextract[lydal]",
    `[${inputs.lyricsFade}]format=gray[lyf]`,
    "[lydal][lyf]blend=all_mode=multiply[lydm]",
    "[lydc][lydm]alphamerge[lydw]",
    `[${inputs.lyricsLit}]crop=w=${width}:h=${pitch}:x=0:y='${pitch}*${index}'[lyl]`,
    "[lyl]split[lylc][lyla]",
    "[lyla]alphaextract[lylal]",
    `color=c=black:s=${width}x${pitch}:r=${fps},format=gray[lywb]`,
    `[lywb][${inputs.lyricsEdge}]overlay=x='${wipe}-${width}':y=0,format=gray[lywm]`,
    "[lylal][lywm]blend=all_mode=multiply[lylm]",
    "[lylc][lylm]alphamerge[lylw]",
    `[${input}][lydw]overlay=x=${x}:y=${y}:shortest=1[ly1]`,
    `[ly1][lylw]overlay=x=${x}:y=${y}:shortest=1[${output}]`,
  ];
}

function snowGraph(input, output, visual, inputs) {
  if (!visual.snow) return [`[${input}]null[${output}]`];
  const { width, height, fps } = CANVAS;
  return [
    `[${inputs.snowVideo}]format=gray,scale=${width}:${height}:flags=bilinear[snr]`,
    `[${inputs.snowMask}]format=gray[snm]`,
    "[snr][snm]blend=all_mode=multiply[sna]",
    `color=c=white:s=${width}x${height}:r=${fps},format=rgb24[snc]`,
    "[snc][sna]alphamerge[snw]",
    `[${input}][snw]overlay=x=0:y=0:shortest=1[${output}]`,
  ];
}

function progressGraph(input, output, visual, inputs, offset = 0) {
  const { fps } = CANVAS;
  const { progress, clock } = visual.layout ?? LAYOUT;
  const graph = [];
  let last = input;
  if (visual.progress > 0) {
    const end = visual.progress.toFixed(2);
    const time = offset > 0 ? `(t+${offset.toFixed(3)})` : "t";
    graph.push(
      `color=c=black@0:s=${progress.width}x${progress.height}:r=${fps},format=rgba[pc]`,
      `[pc][${inputs.fill}]overlay=x='-w+W*min(${time}/${end},1)':y=0[pf]`,
      `[${last}][pf]overlay=x=${progress.x}:y=${progress.y}:shortest=1[pg1]`,
      `[pg1][${inputs.knob}]overlay=x='${progress.x}+${progress.width}*min(${time}/${end},1)-${progress.knob / 2}':y=${progress.y + progress.height / 2 - progress.knob / 2}:shortest=1[pg2]`,
    );
    last = "pg2";
  }
  if (visual.clockFont) {
    graph.push(`[${last}]drawtext=fontfile=${filterPath(visual.clockFont)}:text=${clockText(offset)}:fontsize=${clock.size}:fontcolor=white@0.85:x=${progress.x}:y=${clock.y}[pg3]`);
    last = "pg3";
  }
  graph.push(`[${last}]fade=t=in:st=0:d=${FADE_IN_SECONDS},format=yuv420p[${output}]`);
  return graph;
}

function stillInputs(args, startIndex) {
  const fps = String(CANVAS.fps);
  const inputs = { reverb: null, stills: [] };
  let next = startIndex;
  return {
    inputs,
    add(name, file) {
      args.push("-framerate", fps, "-protocol_whitelist", "file", "-i", file);
      inputs[name] = `still${next}`;
      inputs.stills.push([next, inputs[name]]);
      next += 1;
    },
    addVideo(name, file) {
      args.push("-stream_loop", "-1", "-protocol_whitelist", "file", "-i", file);
      inputs[name] = `${next}:v`;
      next += 1;
    },
    get next() {
      return next;
    },
  };
}

function remaining(maxSeconds, startAt) {
  return Math.max(1, maxSeconds - (startAt > 0 ? startAt : 0));
}

function cameraEncoding(maxSeconds, crf = "22") {
  const fps = String(CANVAS.fps);
  return [
    "-c:v", "libx264",
    "-preset", "superfast",
    "-threads", "3",
    "-tune", "zerolatency",
    "-profile:v", "baseline",
    "-crf", crf,
    "-maxrate", "2800k",
    "-bufsize", "1400k",
    "-bf", "0",
    "-g", fps,
    "-keyint_min", fps,
    "-sc_threshold", "0",
    "-pix_fmt", "yuv420p",
    "-c:a", "pcm_s16le",
    "-ac", "2",
    "-t", String(maxSeconds),
    "-shortest",
    "-f", "nut",
    "pipe:1",
  ];
}

function tiktokGraph(scene, gain, inputs) {
  const { width, height, fps } = CANVAS;
  const { fit } = scene;
  const fadeAt = scene.fadeOutAt > 0 ? scene.fadeOutAt.toFixed(2) : null;
  const audioFade = fadeAt ? `,afade=t=out:st=${fadeAt}:d=0.6` : "";
  const videoFade = fadeAt ? `,fade=t=out:st=${fadeAt}:d=0.6` : "";
  return [
    ...inputs.stills.map(([index, label]) => `[${index}:v]loop=loop=-1:size=1:start=0[${label}]`),
    `[0:a:0]${STEREO_INPUT},${outputLevel(gain)}${audioFade}[aout]`,
    `[0:v:0]fps=${fps},setsar=1,split=2[tbg][tfg]`,
    `[tbg]scale=320:180:force_original_aspect_ratio=increase,crop=320:180,boxblur=10:2,eq=brightness=-0.14:saturation=1.3,scale=${width}:${height}:flags=bilinear[tb]`,
    `[tfg]scale=${fit.width}:${fit.height}:flags=bicubic,format=yuva420p[tfs]`,
    `[${inputs.mask}]format=gray[tm]`,
    "[tfs][tm]alphamerge=shortest=1[tclip]",
    `[tb][${inputs.overlay}]overlay=x=0:y=0:shortest=1[t1]`,
    `[t1][tclip]overlay=x=${fit.x}:y=${fit.y}:shortest=1${videoFade}[t2]`,
    ...progressGraph("t2", "vout", scene, inputs),
  ].join(";");
}

function tiktokArgs(track, maxSeconds, scene, gain) {
  const args = [...inputArgs(track.inputs[0])];
  const stills = stillInputs(args, 1);
  stills.add("overlay", scene.overlay);
  stills.add("mask", scene.mask);
  if (scene.progress > 0) {
    stills.add("fill", scene.fill);
    stills.add("knob", scene.knob);
  }
  return [
    ...args,
    "-filter_complex_threads", "2",
    "-filter_complex", tiktokGraph(scene, gain, stills.inputs),
    "-map", "[vout]",
    "-map", "[aout]",
    ...cameraEncoding(maxSeconds, "23"),
  ];
}

function quranGraph(scene, gain, inputs, audioIndex) {
  const { width, height, fps } = CANVAS;
  const fadeAt = scene.fadeOutAt > 0 ? scene.fadeOutAt.toFixed(2) : null;
  const videoFade = fadeAt ? `,fade=t=out:st=${fadeAt}:d=${FADE_OUT_SECONDS}` : "";
  return [
    ...inputs.stills.map(([index, label]) => `[${index}:v]loop=loop=-1:size=1:start=0[${label}]`),
    `[${audioIndex}:a:0]${STEREO_INPUT},${outputLevel(gain, scene.fadeOutAt)}[aout]`,
    `[0:v:0]fps=${fps},setsar=1,split=2[qbg][qfg]`,
    `[qbg]scale=320:180:force_original_aspect_ratio=increase,crop=320:180,boxblur=10:2,eq=brightness=-0.2:saturation=1.1,scale=${width}:${height}:flags=bilinear[qb]`,
    `[qfg]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=bicubic[qf]`,
    "[qb][qf]overlay=x=(W-w)/2:y=(H-h)/2:shortest=1[q1]",
    `[q1][${inputs.overlay}]overlay=x=0:y=0:shortest=1${videoFade}[q2]`,
    ...progressGraph("q2", "vout", scene, inputs),
  ].join(";");
}

function quranAudioGraph(scene, gain, inputs) {
  const { fps } = CANVAS;
  const { wave } = scene;
  return [
    ...inputs.stills.map(([index, label]) => `[${index}:v]loop=loop=-1:size=1:start=0[${label}]`),
    `[0:a:0]${STEREO_INPUT},asplit=2[qa][qs]`,
    `[qa]${outputLevel(gain, scene.fadeOutAt)}[aout]`,
    `[qs]showwaves=s=${wave.width}x${wave.height}:mode=cline:rate=${fps}:scale=sqrt:draw=full:colors=${scene.waveColor},format=rgba,colorchannelmixer=aa=${wave.alpha}[qw]`,
    `[${inputs.background}][qw]overlay=x=${wave.x}:y=${wave.y}:shortest=1[q1]`,
    `[q1][${inputs.overlay}]overlay=x=0:y=0:shortest=1[q2]`,
    ...progressGraph("q2", "vout", scene, inputs),
  ].join(";");
}

function quranAudioArgs(track, maxSeconds, scene, gain) {
  const { clip } = track;
  const args = [...inputArgs(track.inputs[0], clip?.start ?? 0)];
  const stills = stillInputs(args, 1);
  stills.add("background", scene.background);
  stills.add("overlay", scene.overlay);
  if (scene.progress > 0) {
    stills.add("fill", scene.fill);
    stills.add("knob", scene.knob);
  }
  return [
    ...args,
    "-filter_complex_threads", "2",
    "-filter_complex", quranAudioGraph(scene, gain, stills.inputs),
    "-map", "[vout]",
    "-map", "[aout]",
    ...cameraEncoding(clip?.length > 0 ? Math.min(maxSeconds, clip.length) : maxSeconds, "23"),
  ];
}

function quranArgs(track, maxSeconds, scene, gain) {
  if (scene.background) return quranAudioArgs(track, maxSeconds, scene, gain);
  const [video, audio] = track.inputs;
  const args = [...inputArgs(video), ...(audio ? inputArgs(audio) : [])];
  const stills = stillInputs(args, audio ? 2 : 1);
  stills.add("overlay", scene.overlay);
  if (scene.progress > 0) {
    stills.add("fill", scene.fill);
    stills.add("knob", scene.knob);
  }
  return [
    ...args,
    "-filter_complex_threads", "2",
    "-filter_complex", quranGraph(scene, gain, stills.inputs, audio ? 1 : 0),
    "-map", "[vout]",
    "-map", "[aout]",
    ...cameraEncoding(maxSeconds, "23"),
  ];
}

function visualArgs(track, maxSeconds, visual, level, startAt, blend) {
  const args = [...inputArgs(track.inputs.at(-1), startAt)];
  const stills = stillInputs(args, 1);
  stills.add("base", visual.base);
  stills.add("halo", visual.halo);
  stills.add("bars", visual.bars);
  stills.add("comb", visual.comb);
  if (visual.progress > 0) {
    stills.add("fill", visual.fill);
    stills.add("knob", visual.knob);
  }
  if (visual.lyrics) {
    stills.add("lyricsDim", visual.lyrics.dim);
    stills.add("lyricsLit", visual.lyrics.lit);
    stills.add("lyricsFade", visual.lyrics.fade);
    stills.add("lyricsEdge", visual.lyrics.edge);
  }
  if (visual.snow) {
    stills.add("snowMask", visual.snow.mask);
    stills.addVideo("snowVideo", visual.snow.video);
  }
  if (hasReverb) {
    args.push(...reverbArgs());
    stills.inputs.reverb = stills.next;
  }
  const mix = blendInput(args, blend, stills.next + (hasReverb ? 1 : 0));
  return [
    ...args,
    "-filter_complex_threads", "2",
    "-filter_complex", visualGraph(visual, level, stills.inputs, startAt, mix),
    "-map", "[vout]",
    "-map", "[aout]",
    ...cameraEncoding(remaining(maxSeconds, startAt)),
  ];
}

function blendInput(args, blend, index) {
  if (!blend) return null;
  const warmup = blendWarmup(blend);
  args.push(...inputArgs(blend.input, blend.startAt - warmup));
  return { index, seconds: blend.seconds, warmup };
}

function musicArgs(track, maxSeconds, visual, gain, startAt, blend) {
  const fadeAt = musicFadeOutAt(track, maxSeconds);
  const level = outputLevel(gain, fadeAt === null ? null : fadeAt - startAt + blendWarmup(blend), { fadeIn: !blend });
  if (visual) {
    return visualArgs(track, maxSeconds, visual, level, startAt, blend);
  }
  const audio = track.inputs.at(-1);
  const scene = hasScene ? ["-loop", "1", "-framerate", SCENE_FPS, "-protocol_whitelist", "file", "-i", ASSETS.musicScene] : [];
  const reverbInput = hasReverb ? (hasScene ? 2 : 1) : null;
  const args = [...inputArgs(audio, startAt), ...scene, ...reverbArgs()];
  const mix = blendInput(args, blend, 1 + (hasScene ? 1 : 0) + (hasReverb ? 1 : 0));
  return [
    ...args,
    "-filter_complex", hasScene ? sceneGraph(level, reverbInput, mix) : waveOnlyGraph(level, reverbInput, mix),
    "-map", "[vout]",
    "-map", "[aout]",
    "-c:v", "libx264",
    "-preset", "ultrafast",
    "-tune", "zerolatency",
    "-b:v", "450k",
    "-bf", "0",
    "-g", SCENE_FPS,
    "-keyint_min", SCENE_FPS,
    "-pix_fmt", "yuv420p",
    "-c:a", "pcm_s16le",
    "-ac", "2",
    "-t", String(remaining(maxSeconds, startAt)),
    "-f", "nut",
    "pipe:1",
  ];
}

function sourceArgs(track, mode, maxSeconds, visual, gain, startAt, blend) {
  if (mode === "video") return videoArgs(track, maxSeconds, gain, startAt);
  if (mode === "tiktok") return tiktokArgs(track, maxSeconds, visual, gain);
  if (mode === "quran") return quranArgs(track, maxSeconds, visual, gain);
  return musicArgs(track, maxSeconds, visual, gain, startAt, blend);
}

export function spawnSource(track, mode, { ffmpegPath, maxSeconds, visual = null, gain = 1, startAt = 0, blend = null }, signal) {
  const offset = mode === "tiktok" || mode === "quran" || track.isLive || !(startAt > 0) ? 0 : startAt;
  const isVideo = mode === "video";
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-nostdin",
    ...sourceArgs(track, mode, maxSeconds, visual, gain, offset, mode === "music" ? blend : null),
  ];
  const child = spawn(ffmpegPath, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });

  let errors = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk).slice(-1200);
  });
  const lastErrors = () => errors.trim().split(/\r?\n/).slice(-4).join("\n").replace(/https?:\/\/\S+/g, "[URL]");
  const failure = new Promise((_, reject) => {
    child.once("error", (error) => {
      errors += `\n${error.message}`;
      if (!signal.aborted) reject(error);
    });
    child.once("close", (code) => {
      if (code !== 0 && !signal.aborted) {
        reject(new Error(lastErrors() || `FFmpeg a arrêté la lecture de la source (${code ?? "arrêt"}).`));
      }
    });
  });
  failure.catch(ignore);

  const stream = new GuardedStream({ highWaterMark: 1 << 20 });
  stream.on("error", ignore);
  child.stdout.on("error", ignore);
  let lastData = Date.now();
  const started = new Promise((resolve) => child.stdout.once("data", resolve));
  const closed = new Promise((resolve) => child.once("close", resolve));
  child.stdout.on("data", () => { lastData = Date.now(); });
  child.stdout.pipe(stream);

  const kill = () => {
    child.stdout.unpipe(stream);
    stream.destroy();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  };
  signal.addEventListener("abort", kill, { once: true });

  return {
    stdout: stream,
    format: isVideo ? "matroska" : "nut",
    kill,
    closed,
    started,
    lastDataAt: () => lastData,
    failure,
    lastErrors,
  };
}
