/**
 * Phone version of the render job (worker/jobs/render.ts). Frames are drawn by the same
 * compositor as the preview, encoded with the device's H.264 encoder (WebCodecs), the sound is
 * mixed with an OfflineAudioContext and encoded to AAC (or Opus), and both go into an MP4.
 */
import { STEPS_FONT } from "@/lib/engine/beat-steps-draw";
import { load3D, loadSigns, loadToys, uses3D } from "@/lib/client/steps-3d";
import { clipPhotos } from "@/lib/engine/beat-steps-story";
import { loadWater, usesWater } from "@/lib/client/water-gl";
import { makeNoiseTile, resetSurface, SurfacePool } from "@/lib/engine/canvas";
import { projectDuration, renderFrame, visibleMediaAt, type FrameSource, type RenderEnv } from "@/lib/engine/compositor";
import { sourceTimeAt, valueAt } from "@/lib/engine/keyframes";
import { framePair, SMOOTH_BELOW, smoothOn } from "@/lib/engine/speed";
import type { Asset, Clip, ExportSettings, Project } from "@/lib/engine/types";
import { frameSize } from "@/lib/engine/types";
import { browserFactory } from "@/lib/client/preview";
import { loadSegmenter, loadWholeFinder, MaskCache } from "@/lib/client/segmenter";
import { clipNeedsMask, needsWhole, projectNeedsMask } from "@/lib/engine/cutout";
import { levelTimes, quietParts, songLevel } from "@/lib/engine/duck";
import { closeVideo, decodeAudio, openVideo, seekVideo, waitEvent } from "./media";
import { FastVideo, type FastFrame } from "./fast-video";
import { Mp4Writer } from "./mp4";
import { openWritable, prepareUrls, readFile, urlFor } from "./opfs";
import { clipEnlargement, readyCopyFits } from "./ready-copy";
import { followClean, hearsNoise, isCleaned } from "@/lib/engine/clean-voice";
import { makeCleanVoice } from "./voice";

const BITRATE_MBPS = { draft: 5, standard: 8, high: 12, max: 20 } as const;
const AUDIO_RATE = 48000;

/** Where an export's time went, in seconds (shown after the export as "Where the time went"). */
export interface ExportTiming {
  total: number;
  /** Fonts, photos, the person finder. */
  prepare: number;
  /** Decoding the videos' frames. */
  read: number;
  /** Drawing each frame: effects, filters, text. */
  draw: number;
  /** Waiting for the phone's video encoder. */
  encode: number;
  /** Mixing and encoding the sound. */
  audio: number;
  /** Writing the MP4 and checking it plays. */
  write: number;
  frames: number;
  /** Videos read from their 1440p ready copy / from a 4K-or-bigger original / the slower way. */
  readyVideos: number;
  bigVideos: number;
  slowVideos: number;
}

export interface LocalRenderResult {
  file: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  size: number;
  timing: ExportTiming;
}


type Progress = (p: number, msg: string, eta: number | null) => void;

class Cancelled extends Error {
  constructor() {
    super("Cancelled");
  }
}

/** First H.264 profile/level the device can encode at this size. */
export async function videoConfig(width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig> {
  if (typeof VideoEncoder === "undefined") throw new Error("This phone's browser can't encode video (WebCodecs is missing). Update Android System WebView.");
  const codecs = ["avc1.640034", "avc1.4d0034", "avc1.42e034", "avc1.640028", "avc1.4d0028", "avc1.42e028"];
  for (const codec of codecs) {
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
      const cfg: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, hardwareAcceleration, avc: { format: "avc" }, latencyMode: "quality" };
      const r = await VideoEncoder.isConfigSupported(cfg).catch(() => null);
      if (r?.supported) return r.config ?? cfg;
    }
  }
  throw new Error(`This phone can't encode H.264 at ${width}×${height}. Try a lower resolution.`);
}

async function audioConfig(): Promise<{ cfg: AudioEncoderConfig; kind: "aac" | "opus" }> {
  if (typeof AudioEncoder === "undefined") throw new Error("This phone's browser can't encode audio (WebCodecs is missing). Update Android System WebView.");
  const aac: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate: AUDIO_RATE, numberOfChannels: 2, bitrate: 192_000 };
  if ((await AudioEncoder.isConfigSupported(aac).catch(() => null))?.supported) return { cfg: aac, kind: "aac" };
  const opus: AudioEncoderConfig = { codec: "opus", sampleRate: AUDIO_RATE, numberOfChannels: 2, bitrate: 160_000 };
  if ((await AudioEncoder.isConfigSupported(opus).catch(() => null))?.supported) return { cfg: opus, kind: "opus" };
  throw new Error("This phone can't encode audio (no AAC or Opus encoder).");
}

function trackOk(project: Project, id: string) {
  const audioTracks = project.tracks.filter((t) => t.kind === "audio");
  const soloAudio = audioTracks.some((t) => t.solo);
  const tr = project.tracks.find((t) => t.id === id);
  if (!tr || tr.muted) return false;
  if (tr.kind === "audio" && soloAudio && !tr.solo) return false;
  return true;
}

/** Same mix as buildAudioGraph on the server: trims, speed, volume, fades and delays. */
async function mixAudio(project: Project, assets: Record<string, Asset>, total: number, master: number, signal: AbortSignal): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * AUDIO_RATE)), AUDIO_RATE);
  const decoded = new Map<string, AudioBuffer | null>();
  const quiet = quietParts(project.clips);
  for (const c of project.clips) {
    if (signal.aborted) throw new Cancelled();
    if (!c.assetId || !trackOk(project, c.trackId) || c.volume <= 0.001 || c.start >= total) continue;
    const a = assets[c.assetId];
    if (!a) continue;
    const isMusic = c.type === "audio" && a.kind === "audio";
    const isVideoSound = c.type === "media" && a.kind === "video" && a.hasAudio;
    if (!isMusic && !isVideoSound) continue;
    // A voice with its cleaned sound; the file's own when that one is missing.
    const voice = c.voice ? a.files.voice : undefined;
    const from = voice ?? a.files.original;
    if (!decoded.has(from)) {
      const f = (await readFile(from)) ?? (voice ? await readFile(a.files.original) : null);
      decoded.set(from, f ? await decodeAudio(f, AUDIO_RATE).catch(() => null) : null);
    }
    const buf = decoded.get(from);
    if (!buf) continue;
    const dur = Math.min(c.duration, total - c.start);
    const srcDur = Math.max(0.01, sourceTimeAt(c, dur) - c.sourceIn);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = c.speed;
    const g = ctx.createGain();
    const vol = c.volume * master;
    const turns = isMusic ? levelTimes(quiet, c.start, c.start + dur) : [];
    if (turns.length) {
      // The song under a clip that lowers it: its fades and that, from point to point.
      const fade = (t: number) => Math.min(1, c.fadeIn > 0 ? (t - c.start) / c.fadeIn : 1, c.fadeOut > 0 ? (c.start + dur - t) / c.fadeOut : 1);
      const at = (t: number) => vol * Math.max(0, fade(t)) * songLevel(quiet, t);
      const points = [...turns, ...(c.fadeIn > 0 ? [c.start + c.fadeIn] : []), ...(c.fadeOut > 0 ? [c.start + dur - c.fadeOut] : []), c.start + dur];
      g.gain.setValueAtTime(at(c.start), c.start);
      for (const t of points.filter((t) => t > c.start).sort((x, y) => x - y)) g.gain.linearRampToValueAtTime(at(t), t);
    } else {
      g.gain.setValueAtTime(c.fadeIn > 0 ? 0 : vol, c.start);
      if (c.fadeIn > 0) g.gain.linearRampToValueAtTime(vol, c.start + c.fadeIn);
      if (c.fadeOut > 0) {
        g.gain.setValueAtTime(vol, Math.max(c.start, c.start + dur - c.fadeOut));
        g.gain.linearRampToValueAtTime(0, c.start + dur);
      }
    }
    src.connect(g).connect(ctx.destination);
    src.start(c.start, c.sourceIn, srcDur);
  }
  return ctx.startRendering();
}

export async function renderLocal(project: Project, settings: ExportSettings, assets: Record<string, Asset>, outKey: string, progress: Progress, signal: AbortSignal): Promise<LocalRenderResult> {
  const total = projectDuration(project);
  if (total <= 0.05) throw new Error("The timeline is empty — generate or add clips before exporting.");
  const missing = project.clips.filter((c) => (c.type === "media" || c.type === "audio") && c.assetId && !assets[c.assetId]);
  if (missing.length) throw new Error(`${missing.length} clip(s) reference media that no longer exists. Replace or remove them before exporting.`);
  const { width: W, height: H } = frameSize(settings.aspectRatio, settings.resolution);
  const fps = settings.fps;
  const frames = Math.max(1, Math.round(total * fps));
  const renderable: Project = { ...project, settings: { ...project.settings, aspectRatio: settings.aspectRatio } };
  const bitrate = settings.bitrate
    ? settings.bitrate * 1000
    : Math.round(BITRATE_MBPS[settings.quality] * 1e6 * ((W * H) / (1080 * 1920)) * Math.sqrt(fps / 30));

  const tStart = performance.now();
  const timing: ExportTiming = { total: 0, prepare: 0, read: 0, draw: 0, encode: 0, audio: 0, write: 0, frames, readyVideos: 0, bigVideos: 0, slowVideos: 0 };
  const since = (t: number) => (performance.now() - t) / 1000;
  progress(0.01, "Preparing media", null);
  await prepareUrls(Object.values(assets).flatMap((a) => [a.files.original, a.files.preview, a.files.master]));
  await loadFonts(project);
  // "Clean voice" that isn't finished yet (or was lost): made now.
  for (const id of new Set(project.clips.flatMap((c) => (c.voice && c.volume > 0.001 && c.assetId && !isCleaned(assets[c.assetId]) && !assets[c.assetId]?.voiceFailed ? [c.assetId] : [])))) {
    if (signal.aborted) throw new Cancelled();
    if (!assets[id]) continue;
    const say = (f: number) => !signal.aborted && progress(0.01, `Cleaning the voice: ${Math.round(f * 100)}%`, null);
    say(0);
    // Cancelled: the export ends at once; the cleaning goes on for the next time.
    const cancelled = new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Cancelled()), { once: true }));
    const made = await Promise.race([makeCleanVoice(assets[id], { onProgress: say }).catch(() => null), cancelled]);
    if (made) assets = { ...assets, [id]: { ...assets[id], files: { ...assets[id].files, voice: made.files.voice }, voiceMade: made.voiceMade, voiceHeard: made.voiceHeard } };
  }
  if (hearsNoise(project, assets)) followClean(project, assets);
  const cutouts = projectNeedsMask(project.clips);
  if (cutouts) {
    progress(0.015, "Preparing the person cut-out", null);
    if (!(await loadSegmenter()))
      throw new Error("The person cut-out needs a one-time download of the free person finder. Connect to the internet once and export again, or turn the cut-out off.");
    if (project.clips.some(needsWhole)) await loadWholeFinder();
  }
  const masks = new MaskCache(browserFactory, 4);

  // Images: decode once.
  const images = new Map<string, FrameSource>();
  for (const id of new Set(project.clips.filter((c) => c.type === "media" || c.type === "fx").flatMap(clipPhotos))) {
    const a = assets[id];
    if (a?.kind !== "image") continue;
    const img = new Image();
    img.decoding = "async";
    const ok = waitEvent(img, "load", 60_000, `Loading ${a.name}`);
    img.src = urlFor(a.files.master ?? a.files.preview ?? a.files.original);
    await ok;
    images.set(id, { image: img, width: img.naturalWidth, height: img.naturalHeight });
  }

  // One <video> per clip, seeked to each frame's source time.
  const videos = new Map<string, HTMLVideoElement>();
  const videoFor = async (clip: Clip, a: Asset) => {
    let v = videos.get(clip.id);
    if (!v) {
      v = await openVideo(urlFor(a.files.original));
      videos.set(clip.id, v);
    }
    return v;
  };
  // Smooth slow motion: a second <video> per clip on the next real frame, and how much of it to blend.
  const nextVideos = new Map<string, HTMLVideoElement>();
  const blend = new Map<string, number>();
  const nextVideoFor = async (clip: Clip, a: Asset) => {
    let v = nextVideos.get(clip.id);
    if (!v) {
      v = await openVideo(urlFor(a.files.original));
      nextVideos.set(clip.id, v);
    }
    return v;
  };
  // Fast way: the phone's video decoder reads each clip's video once, in order (see fast-video.ts).
  // A clip it can't read (or a slow-motion blend, or a person cut-out) uses the <video> above.
  const fast = new Map<string, FastVideo | null>();
  const fastFrames = new Map<string, FastFrame>();
  const files = new Map<string, Promise<File | null>>();
  const slowAssets = new Set<string>();
  let fastUsed = 0;
  // Ready copies (ready-copy.ts): the 1440p copy of a 4K video is read instead, for each clip it's sharp enough for.
  const readyAssets = new Set<string>();
  const bigAssets = new Set<string>();
  const openFast = async (key: string) => {
    if (!files.has(key)) files.set(key, readFile(key).catch(() => null));
    const file = await files.get(key)!;
    return file ? await FastVideo.open(file).catch(() => null) : null;
  };
  const fastFrame = async (clip: Clip, a: Asset, srcT: number): Promise<boolean> => {
    if (slowAssets.has(a.id) || clipNeedsMask(clip)) return false;
    let fv = fast.get(clip.id);
    if (fv === undefined) {
      fv = null;
      if (a.files.ready && a.ready && readyCopyFits(clipEnlargement(clip, a, a.ready.width, a.ready.height, W, H))) {
        fv = await openFast(a.files.ready);
        if (fv) readyAssets.add(a.id);
      }
      if (!fv) {
        fv = await openFast(a.files.original);
        if (Math.min(a.width ?? 0, a.height ?? 0) > 1456) bigAssets.add(a.id);
      }
      fast.set(clip.id, fv);
      if (!fv) slowAssets.add(a.id);
    }
    if (!fv) return false;
    try {
      const f = await fv.frameAt(srcT);
      if (!f) throw new Error("no frame");
      fastFrames.set(clip.id, f);
      fastUsed++;
      return true;
    } catch (e) {
      console.warn("[export] fast video reading stopped, using the slower way:", a.name, e);
      fv.close();
      fast.set(clip.id, null);
      fastFrames.delete(clip.id);
      slowAssets.add(a.id);
      return false;
    }
  };

  const seekClip = async (clip: Clip, a: Asset, lt: number) => {
    const srcT = sourceTimeAt(clip, lt);
    const slow = smoothOn(clip) && valueAt(clip, "speed", lt) < SMOOTH_BELOW;
    if (!slow && (await fastFrame(clip, a, srcT))) {
      blend.delete(clip.id);
      return;
    }
    fastFrames.delete(clip.id);
    if (!slow) {
      blend.delete(clip.id);
      await seekVideo(await videoFor(clip, a), srcT);
      return;
    }
    const p = framePair(srcT, a.fps, a.duration);
    await seekVideo(await videoFor(clip, a), p.a);
    if (p.w > 0.02) {
      await seekVideo(await nextVideoFor(clip, a), p.b);
      blend.set(clip.id, p.w);
    } else blend.delete(clip.id);
  };

  const env: RenderEnv = {
    pool: new SurfacePool(browserFactory, W, H),
    factory: browserFactory,
    assets,
    quality: "export",
    noise: makeNoiseTile(browserFactory, 128, 7),
    getFrame(clip, asset) {
      if (asset.kind === "image") return images.get(asset.id) ?? null;
      const ff = fastFrames.get(clip.id);
      if (ff) return { image: ff.image, width: ff.width, height: ff.height, time: ff.time };
      const v = videos.get(clip.id);
      if (!v || v.readyState < 2) return null;
      const w = blend.get(clip.id) ?? 0;
      const nv = w > 0 ? nextVideos.get(clip.id) : undefined;
      const next = nv && nv.readyState >= 2 ? { image: nv, w } : null;
      return { image: v, width: v.videoWidth, height: v.videoHeight, next };
    },
    getMask: cutouts
      ? (clip, asset, srcT, src, whole) => {
          const size = whole ? { width: src.width, height: src.height, side: asset.kind === "image" ? 1600 : 960 } : undefined;
          return (asset.kind === "image" ? masks.photo(asset.id, src.image, size) : masks.frame(`${clip.id}:${Math.round((src.time ?? srcT) * 1000)}`, src.image, size))?.canvas ?? null;
        }
      : undefined,
  };

  timing.prepare = since(tStart);
  const vcfg = await videoConfig(W, H, fps, bitrate);
  const { cfg: acfg, kind: audioKind } = await audioConfig();
  const mux = new Mp4Writer();
  let encError: Error | null = null;
  let videoReady = false;
  const venc = new VideoEncoder({
    output: (chunk, meta) => {
      if (!videoReady) {
        const desc = meta?.decoderConfig?.description;
        if (!desc) {
          encError = new Error("The video encoder gave no H.264 configuration");
          return;
        }
        mux.addVideo(W, H, fps, toBytes(desc));
        videoReady = true;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      mux.addVideoChunk(data, chunk.timestamp, chunk.duration ?? 1e6 / fps, chunk.type === "key");
    },
    error: (e) => (encError = e instanceof Error ? e : new Error(String(e))),
  });
  venc.configure(vcfg);

  const target = browserFactory(W, H);
  const t0 = performance.now();
  try {
    for (let n = 0; n < frames; n++) {
      if (signal.aborted) throw new Cancelled();
      if (encError) throw encError;
      const t = n / fps;
      const tRead = performance.now();
      for (const { clip, lt } of visibleMediaAt(renderable, t)) {
        const a = clip.assetId ? assets[clip.assetId] : undefined;
        if (a?.kind === "video") await seekClip(clip, a, Math.max(0, lt));
      }
      timing.read += since(tRead);
      for (const map of [videos, nextVideos]) {
        for (const [id, v] of map) {
          const c = project.clips.find((x) => x.id === id);
          if (!c || t > c.start + c.duration + 2) {
            closeVideo(v);
            map.delete(id);
          }
        }
      }
      for (const [id, fv] of fast) {
        const c = project.clips.find((x) => x.id === id);
        if (fv && (!c || t > c.start + c.duration + 2)) {
          fv.close();
          fast.set(id, null);
          fastFrames.delete(id);
        }
      }
      const tDraw = performance.now();
      resetSurface(target);
      renderFrame(target, renderable, t, env);
      const frame = new VideoFrame(target.canvas as HTMLCanvasElement, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: n % (fps * 2) === 0 });
      frame.close();
      timing.draw += since(tDraw);
      const tEnc = performance.now();
      while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
      timing.encode += since(tEnc);
      if (n % 5 === 4 || n === frames - 1) {
        const frac = (n + 1) / frames;
        const elapsed = (performance.now() - t0) / 1000;
        progress(0.02 + frac * 0.88, `Rendering frame ${n + 1} of ${frames}`, frac > 0.03 ? (elapsed / frac) * (1 - frac) + 3 : null);
      }
    }
    const tFlush = performance.now();
    await venc.flush();
    timing.encode += since(tFlush);
    if (encError) throw encError;
  } finally {
    for (const v of videos.values()) closeVideo(v);
    for (const v of nextVideos.values()) closeVideo(v);
    for (const fv of fast.values()) fv?.close();
    fastFrames.clear();
    if (venc.state !== "closed") venc.close();
    console.info(`[export] ${fastUsed} video frames read the fast way; slower way for: ${[...slowAssets].map((id) => assets[id]?.name ?? id).join(", ") || "none"}`);
  }
  timing.readyVideos = readyAssets.size;
  timing.bigVideos = [...bigAssets].filter((id) => !readyAssets.has(id)).length;
  timing.slowVideos = slowAssets.size;

  const tAudio = performance.now();
  progress(0.91, "Mixing audio", 3);
  const mix = await mixAudio(project, assets, total, settings.audioVolume, signal);
  progress(0.95, "Encoding audio", 2);
  await encodeAudio(mix, acfg, audioKind, mux);

  timing.audio = since(tAudio);
  const tWrite = performance.now();
  progress(0.98, "Writing the MP4", 1);
  const out = await openWritable(outKey);
  let size = 0;
  try {
    size = await mux.finish({ write: (d) => out.write(d as Uint8Array<ArrayBuffer>) });
    await out.close();
  } catch (e) {
    await out.abort().catch(() => undefined);
    throw e;
  }

  // Check the file really plays: size and duration.
  await prepareUrls([outKey]);
  const check = document.createElement("video");
  check.preload = "metadata";
  check.muted = true;
  const ok = waitEvent(check, "loadedmetadata", 30_000, "Checking the export");
  check.src = urlFor(outKey);
  await ok;
  const duration = check.duration;
  if (check.videoWidth !== W || check.videoHeight !== H) throw new Error(`Export check failed: expected ${W}x${H}, got ${check.videoWidth}x${check.videoHeight}.`);
  if (!(Math.abs(duration - total) <= Math.max(0.25, 2 / fps))) throw new Error(`Export check failed: duration ${duration.toFixed(2)}s, expected ${total.toFixed(2)}s.`);
  check.removeAttribute("src");
  timing.write = since(tWrite);
  timing.total = since(tStart);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  for (const k of ["total", "prepare", "read", "draw", "encode", "audio", "write"] as const) timing[k] = r1(timing[k]);
  console.info("[export] where the time went (s):", JSON.stringify(timing));
  return { file: outKey, width: W, height: H, fps, duration: Math.round(duration * 1000) / 1000, size, timing };
}

async function encodeAudio(mix: AudioBuffer, cfg: AudioEncoderConfig, kind: "aac" | "opus", mux: Mp4Writer) {
  let err: Error | null = null;
  let ready = false;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      if (!ready) {
        const desc = meta?.decoderConfig?.description;
        mux.addAudio(kind, AUDIO_RATE, 2, desc ? toBytes(desc) : null);
        ready = true;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      mux.addAudioChunk(data, chunk.duration ?? (1024 / AUDIO_RATE) * 1e6);
    },
    error: (e) => (err = e instanceof Error ? e : new Error(String(e))),
  });
  enc.configure(cfg);
  const L = mix.getChannelData(0);
  const R = mix.numberOfChannels > 1 ? mix.getChannelData(1) : L;
  const block = 4800;
  for (let i = 0; i < mix.length; i += block) {
    const n = Math.min(block, mix.length - i);
    const planar = new Float32Array(n * 2);
    planar.set(L.subarray(i, i + n), 0);
    planar.set(R.subarray(i, i + n), n);
    const data = new AudioData({ format: "f32-planar", sampleRate: AUDIO_RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / AUDIO_RATE) * 1e6), data: planar });
    enc.encode(data);
    data.close();
    if (err) break;
    while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
}

function toBytes(d: AllowSharedBufferSource): Uint8Array {
  if (d instanceof Uint8Array) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
  return new Uint8Array(d.slice(0));
}

/** Make sure the fonts used by text clips are loaded before drawing. */
async function loadFonts(project: Project) {
  if (typeof document === "undefined" || !document.fonts) return;
  const wanted = new Set<string>();
  for (const c of project.clips) if (c.text) wanted.add(`${c.text.weight} 48px "${c.text.font}"`);
    else if (c.fx?.kind === "beatSteps") wanted.add(STEPS_FONT);
  await Promise.all([...wanted].map((f) => document.fonts.load(f).catch(() => undefined)));
  await document.fonts.ready;
  if (uses3D(project.clips)) await Promise.all([load3D(), loadSigns(project.clips), loadToys(project.clips)]);
  if (usesWater(project.clips)) loadWater();
}

export { Cancelled as LocalCancelled };
