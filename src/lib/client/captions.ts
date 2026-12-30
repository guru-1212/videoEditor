"use client";
/**
 * Auto captions on the phone: OpenAI's Whisper speech model (MIT licence), run by
 * Transformers.js (Apache-2.0) in WebAssembly, or on the phone's graphics chip (WebGPU) for the big
 * model. The program and the model (~39 MB "Fast", ~73 MB "Better", ~560-760 MB "Best", the large
 * model that understands Hindi, Telugu and other languages well) download once from public CDNs and
 * are kept in the browser cache; the audio never leaves the phone. Gives each word with its time.
 */
import { hearVoice, type HeardVoice } from "@/lib/engine/ai-talk";
import { isCleaned } from "@/lib/engine/clean-voice";
import { sourceSpan, sourceTimeAt } from "@/lib/engine/keyframes";
import { spreadWords, type HeardWord } from "@/lib/engine/captions";
import { talkParts } from "@/lib/engine/talk";
import type { Asset, Clip } from "@/lib/engine/types";
import { fileUrl } from "./api";

const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5/dist/transformers.min.js";
export const CAPTION_MODELS = {
  fast: { id: "onnx-community/whisper-tiny_timestamped", label: "Fast", size: "39 MB" },
  better: { id: "onnx-community/whisper-base_timestamped", label: "Better", size: "73 MB" },
  best: { id: "onnx-community/whisper-large-v3-turbo_timestamped", label: "Best", size: "560-760 MB" },
} as const;
export type CaptionModel = keyof typeof CAPTION_MODELS;

const RATE = 16000;

interface AsrChunk {
  text: string;
  timestamp: [number, number | null];
}
type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: AsrChunk[] }>;

/**
 * The speech model runs in its own background worker, never on the page: listening with the big
 * model takes minutes of hard work, and on the page it would freeze the app (no taps, no Stop).
 * The worker loads Transformers.js and the model, tries the graphics chip first for the big model
 * (falling back to the processor if that fails, even on the first listen), and answers "run"
 * requests one at a time. Stop doesn't end the worker (ending it in the middle of graphics-chip
 * work can stall the screen): the app stops waiting at once and the part being listened to
 * finishes quietly in the background; the next request waits its turn.
 */
const WORKER_SRC = `
let tf = null;
const pipes = new Map();
async function lib(url) {
  if (!tf) {
    tf = await import(url);
    tf.env.allowLocalModels = false;
    tf.env.backends.onnx.wasm.proxy = false;
  }
  return tf;
}
async function gpuOk() {
  try {
    const a = self.navigator.gpu ? await self.navigator.gpu.requestAdapter() : null;
    return !!a && a.features.has("shader-f16");
  } catch (e) {
    return false;
  }
}
async function build(m, useGpu, id) {
  const t = await lib(m.lib);
  const files = new Map();
  const progress_callback = (p) => {
    if (p.status !== "progress" || !p.file || !p.total) return;
    files.set(p.file, [p.loaded || 0, p.total]);
    let a = 0, b = 0;
    for (const [x, y] of files.values()) { a += x; b += y; }
    postMessage({ type: "progress", id, f: b ? a / b : 0 });
  };
  if (useGpu && m.gpu && (await gpuOk())) {
    try {
      const pipe = await t.pipeline("automatic-speech-recognition", m.repo, { dtype: m.gpu, device: "webgpu", progress_callback });
      return { pipe, engine: "gpu", m };
    } catch (e) {
      files.clear();
    }
  }
  const pipe = await t.pipeline("automatic-speech-recognition", m.repo, { dtype: m.cpu, device: "wasm", progress_callback });
  return { pipe, engine: "cpu", m };
}
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === "load") {
      if (!pipes.has(m.model)) pipes.set(m.model, await build(m, true, m.id));
      postMessage({ type: "ready", id: m.id, engine: pipes.get(m.model).engine });
    } else if (m.type === "run") {
      let p = pipes.get(m.model);
      let r;
      try {
        r = await p.pipe(m.audio, m.opts);
      } catch (err) {
        if (p.engine !== "gpu") throw err;
        // The graphics chip failed while listening: carry on with the processor.
        postMessage({ type: "engine", id: m.id, engine: "cpu" });
        p = await build(p.m, false, m.id);
        pipes.set(m.model, p);
        r = await p.pipe(m.audio, m.opts);
      }
      postMessage({ type: "result", id: m.id, result: { text: r.text, chunks: r.chunks } });
    }
  } catch (err) {
    postMessage({ type: "error", id: m.id, message: String((err && err.message) || err) });
  }
};
`;

type Engine = "gpu" | "cpu";
interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onProgress?: (f: number) => void;
  onEngine?: (e: Engine) => void;
}
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();
const loaded = new Map<string, Promise<{ asr: Asr; engine: Engine }>>();

function failAll(e: Error) {
  for (const p of pending.values()) p.reject(e);
  pending.clear();
}

function speechWorker(): Worker {
  if (worker) return worker;
  const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
  const w = new Worker(url, { type: "module" });
  w.onmessage = (e: MessageEvent<{ type: string; id: number; f?: number; engine?: Engine; result?: unknown; message?: string }>) => {
    const m = e.data;
    if (m.type === "ready" || m.type === "result" || m.type === "error") {
      answered.get(m.id)?.();
      answered.delete(m.id);
    }
    const p = pending.get(m.id);
    if (!p) return; // given up (Stop): the answer is ignored
    if (m.type === "progress") p.onProgress?.(m.f ?? 0);
    else if (m.type === "engine") p.onEngine?.(m.engine!);
    else if (m.type === "ready") {
      pending.delete(m.id);
      p.resolve(m.engine);
    } else if (m.type === "result") {
      pending.delete(m.id);
      p.resolve(m.result);
    } else if (m.type === "error") {
      pending.delete(m.id);
      p.reject(new Error(m.message || "The speech model stopped."));
    }
  };
  w.onerror = () => {
    // The worker crashed (e.g. out of memory): start fresh next time.
    crashed(new Error("The speech model stopped (the phone may be low on memory). Try again, or pick Quick."));
  };
  worker = w;
  return w;
}

/** Requests go to the worker one after another (the model can do one thing at a time). */
let queue: Promise<unknown> = Promise.resolve();

function ask<T>(msg: Record<string, unknown>, more: Omit<Pending, "resolve" | "reject"> = {}): Promise<T> {
  const id = ++seq;
  const w = speechWorker();
  const done = new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, ...more });
  });
  // The worker gets the request when the one before has finished (or was given up).
  const turn = queue.then(() => {
    if (!pending.has(id) || worker !== w) return; // given up before its turn
    const answer = finished(id);
    w.postMessage({ ...msg, id });
    return answer;
  });
  queue = turn.catch(() => undefined);
  return done;
}

/** Resolves when the worker has answered request `id` (even if nobody is waiting for it any more). */
const answered = new Map<number, () => void>();
function finished(id: number): Promise<void> {
  return new Promise<void>((r) => answered.set(id, r));
}

/** Stop: whatever the app is waiting for from the speech model fails at once with StoppedError. */
export function stopSpeech(): void {
  failAll(new StoppedError());
}

/** The worker crashed: start a fresh one next time. */
function crashed(why: Error): void {
  worker?.terminate();
  worker = null;
  loaded.clear();
  failAll(why);
  for (const r of answered.values()) r();
  answered.clear();
}

/** True when the phone's graphics chip can run the big model (WebGPU with 16-bit maths). */
let gpuCheck: Promise<boolean> | null = null;
export function gpuReady(): Promise<boolean> {
  gpuCheck ??= (async () => {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> } }).gpu;
      const a = gpu ? await gpu.requestAdapter() : null;
      return !!a && a.features.has("shader-f16");
    } catch {
      return false;
    }
  })();
  return gpuCheck;
}

/** The big model's one-time download on this phone (`gpu` false: the processor's files). */
export async function bestModelSize(gpu = true): Promise<string> {
  return gpu && (await gpuReady()) ? "about 560 MB" : "about 760 MB";
}

/**
 * Load the speech model in the worker (download on first use). onProgress: 0..1. `gpu`: false
 * keeps the big model on the processor (slower, but the screen stays smooth).
 */
function loadModel(model: CaptionModel, onProgress: (f: number) => void, onEngine?: (e: Engine) => void, gpu = true): Promise<{ asr: Asr; engine: Engine }> {
  const key = model === "best" && !gpu ? `${model}:cpu` : model;
  let p = loaded.get(key);
  if (p) return p;
  const repo = CAPTION_MODELS[model].id;
  // The big model: on the graphics chip when the phone has one that can (much faster),
  // otherwise on the processor in 4-bit form.
  const cfg =
    model === "best"
      ? { gpu: gpu ? { encoder_model: "q4f16", decoder_model_merged: "q4f16" } : null, cpu: { encoder_model: "q4", decoder_model_merged: "q4" } }
      : { gpu: null, cpu: { encoder_model: "q8", decoder_model_merged: "q8" } };
  p = ask<Engine>({ type: "load", model: key, repo, lib: LIB, ...cfg }, { onProgress }).then((engine) => ({
    engine,
    asr: (audio: Float32Array, opts: Record<string, unknown>) => ask<{ text: string; chunks?: AsrChunk[] }>({ type: "run", model: key, audio, opts }, { onEngine }),
  }));
  p.catch(() => loaded.delete(key));
  loaded.set(key, p);
  return p;
}

const decoded = new Map<string, Promise<Float32Array>>();

/**
 * An asset's sound as 16 kHz mono. `voice`: the singing made clearer against the music (the
 * bass and drums turned down, the voice's range a little louder).
 */
function audioOf(asset: Asset, voice = false, from = asset.files.original): Promise<Float32Array> {
  const k = `${asset.id}${voice ? ":voice" : ""}`;
  let p = decoded.get(k);
  if (p) return p;
  p = (async () => {
    const res = await fetch(fileUrl(from));
    if (!res.ok) throw new Error(`Couldn't read ${asset.name}`);
    const bytes = await res.arrayBuffer();
    const tmp = new OfflineAudioContext(1, 1, RATE);
    const buf = await tmp.decodeAudioData(bytes);
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * RATE)), RATE);
    const src = off.createBufferSource();
    src.buffer = buf;
    if (voice) {
      const low = off.createBiquadFilter();
      low.type = "highpass";
      low.frequency.value = 120;
      const mid = off.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 2500;
      mid.Q.value = 0.8;
      mid.gain.value = 4;
      src.connect(low);
      low.connect(mid);
      mid.connect(off.destination);
    } else src.connect(off.destination);
    src.start();
    return (await off.startRendering()).getChannelData(0);
  })();
  p.catch(() => decoded.delete(k));
  decoded.set(k, p);
  return p;
}

/** Listen to a recording of an "AI Talk" reel: how loud it is and who talks when. */
export async function hearRecording(asset: Asset): Promise<HeardVoice> {
  if (isCleaned(asset) && asset.voiceHeard) return asset.voiceHeard;
  const samples = await audioOf(asset, false, asset.files.voice ?? asset.files.original);
  decoded.delete(asset.id);
  return hearVoice(samples, RATE);
}

/** How loud a file is along its length (0..1, 25 values a second), to draw it. */
export async function decodedPeaks(asset: Asset, from: string): Promise<number[]> {
  const samples = await audioOf(asset, false, from);
  decoded.delete(asset.id);
  const step = RATE / 25;
  const out = Array.from({ length: Math.ceil(samples.length / step) }, (_, i) => {
    let m = 0;
    for (let k = Math.round(i * step), e = Math.min(samples.length, Math.round((i + 1) * step)); k < e; k++) m = Math.max(m, Math.abs(samples[k]));
    return m;
  });
  const top = Math.max(1e-6, ...out);
  return out.map((v) => v / top);
}

/** Where someone talks in a video, in its own seconds. Needs no speech model: it only listens for loudness. */
export async function hearTalk(asset: Asset): Promise<[number, number][]> {
  // With the room's noise gone the pauses are easier to hear.
  const samples = await audioOf(asset, false, asset.files.voice ?? asset.files.original);
  decoded.delete(asset.id); // not kept: a minute of talk is 4 MB of samples
  return talkParts(samples, RATE);
}

/** Timeline time of a source time inside a clip (speed ramps included). */
function timelineOf(c: Clip, src: number): number {
  if (!c.keyframes.speed?.length) return c.start + (src - c.sourceIn) / Math.max(0.01, c.speed);
  let lo = 0;
  let hi = c.duration;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (sourceTimeAt(c, mid) < src) lo = mid;
    else hi = mid;
  }
  return c.start + (lo + hi) / 2;
}

export interface CaptionProgress {
  phase: "download" | "listen";
  progress: number;
  /** Seconds still to go while listening (known after the first part). */
  left?: number;
  /** Where the model runs: the graphics chip or the processor. */
  engine?: Engine;
  /** When listening started (ms, Date.now()). */
  since?: number;
}

/** Thrown when the user stops listening. */
export class StoppedError extends Error {
  constructor() {
    super("Stopped.");
  }
}

/** Why the model didn't load, in words the user can act on. */
function loadProblem(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/memory|alloc|bad_alloc|RangeError|Aborted|stopped/i.test(m)) return "This phone doesn't have enough memory for this speech model. Pick a smaller one, or get the song's words by searching its name.";
  if (/fetch|network|load failed|import/i.test(m) || !navigator.onLine) return "Couldn't download the speech model. Connect to the internet once and try again.";
  return `The speech model didn't start on this phone (${m.slice(0, 120)}).`;
}

/**
 * Words heard in these clips (videos with sound, music or voice clips), in timeline seconds.
 * Throws a user-readable Error.
 */
export async function hearWords(clips: Clip[], assets: Record<string, Asset>, opts: { model: CaptionModel; language: string }, onProgress: (p: CaptionProgress) => void): Promise<HeardWord[]> {
  onProgress({ phase: "download", progress: 0 });
  let asr: Asr;
  try {
    asr = (await loadModel(opts.model, (f) => onProgress({ phase: "download", progress: f }))).asr;
  } catch (e) {
    if (e instanceof StoppedError) throw e;
    throw new Error(loadProblem(e));
  }
  const out: HeardWord[] = [];
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const asset = c.assetId ? assets[c.assetId] : undefined;
    if (!asset) continue;
    onProgress({ phase: "listen", progress: i / clips.length });
    const all = await audioOf(asset);
    const a = Math.max(0, Math.floor(c.sourceIn * RATE));
    const b = Math.min(all.length, Math.ceil((c.sourceIn + sourceSpan(c)) * RATE));
    if (b - a < RATE * 0.3) continue;
    const part = all.slice(a, b);
    const base = { chunk_length_s: 30, stride_length_s: 5, task: "transcribe", ...(opts.language !== "auto" ? { language: opts.language } : {}) };
    let res: { chunks?: AsrChunk[] };
    let wordLevel = true;
    try {
      res = await asr(part, { ...base, return_timestamps: "word" });
    } catch (e) {
      if (e instanceof StoppedError || !worker) throw e; // stopped or crashed
      // Older/other models: phrase times only; the words share them.
      wordLevel = false;
      res = await asr(part, { ...base, return_timestamps: true });
    }
    const chunks = (res.chunks ?? []).map((k) => {
      const s = k.timestamp[0] ?? 0;
      const e = k.timestamp[1] ?? s + 0.3;
      return { text: k.text, start: s, end: Math.max(s, e) };
    });
    const words = wordLevel ? chunks : spreadWords(chunks);
    for (const w of words) {
      const s = c.sourceIn + w.start;
      const e = c.sourceIn + w.end;
      const ts = timelineOf(c, s);
      if (ts >= c.start + c.duration) continue;
      out.push({ text: w.text, start: ts, end: Math.min(c.start + c.duration, Math.max(ts + 0.05, timelineOf(c, e))) });
    }
  }
  onProgress({ phase: "listen", progress: 1 });
  return out.sort((x, y) => x.start - y.start);
}

/**
 * Every word sung in a song, in song seconds (for lyrics). Listens to [from, to) (default: the
 * whole song) in 30-second parts that overlap by 2 s (a word cut at a border is heard whole in one
 * of them), with the voice made clearer, reporting progress and the time left per part.
 * `stopped()` is checked between parts: true ends with StoppedError.
 */
export async function hearSong(
  asset: Asset,
  opts: { model: CaptionModel; language: string; from?: number; to?: number; gpu?: boolean },
  onProgress: (p: CaptionProgress) => void,
  stopped: () => boolean = () => false,
): Promise<HeardWord[]> {
  onProgress({ phase: "download", progress: 0 });
  let asr: Asr;
  let engine: Engine = "cpu";
  try {
    const m = await loadModel(
      opts.model,
      (f) => onProgress({ phase: "download", progress: f }),
      (e) => (engine = e),
      opts.gpu !== false,
    );
    asr = m.asr;
    engine = m.engine;
  } catch (e) {
    if (e instanceof StoppedError) throw e;
    throw new Error(loadProblem(e));
  }
  if (stopped()) throw new StoppedError();
  const since = Date.now();
  onProgress({ phase: "listen", progress: 0, engine, since });
  const all = await audioOf(asset, true);
  const total = all.length / RATE;
  const from0 = Math.max(0, Math.min(total, opts.from ?? 0));
  const to = Math.max(from0, Math.min(total, opts.to ?? total));
  const STEP = 28;
  const LEN = 30;
  const parts = Math.max(1, Math.ceil(Math.max(0, to - from0 - 2) / STEP));
  const out: HeardWord[] = [];
  const t0 = performance.now();
  for (let i = 0; i < parts; i++) {
    const from = from0 + i * STEP;
    const a = Math.floor(from * RATE);
    const b = Math.min(all.length, Math.ceil(Math.min(to, from + LEN) * RATE));
    if (b - a < RATE * 0.5) break;
    const base = { task: "transcribe", ...(opts.language !== "auto" ? { language: opts.language } : {}) };
    let res: { chunks?: AsrChunk[] };
    let wordLevel = true;
    try {
      res = await asr(all.slice(a, b), { ...base, return_timestamps: "word" });
    } catch (e) {
      if (e instanceof StoppedError || !worker) throw e; // stopped or crashed
      wordLevel = false;
      res = await asr(all.slice(a, b), { ...base, return_timestamps: true });
    }
    const chunks = (res.chunks ?? []).map((k) => {
      const s = k.timestamp[0] ?? 0;
      const e = k.timestamp[1] ?? s + 0.3;
      return { text: k.text, start: s, end: Math.max(s, e) };
    });
    // Keep each word from the part where it's away from the border: [from + 1, from + STEP + 1).
    const lo = i === 0 ? -Infinity : from + 1;
    const hi = i === parts - 1 ? Infinity : from + STEP + 1;
    for (const w of wordLevel ? chunks : spreadWords(chunks)) {
      const s = from + w.start;
      if (s < lo || s >= hi) continue;
      out.push({ text: w.text, start: s, end: from + w.end });
    }
    const done = i + 1;
    const per = (performance.now() - t0) / 1000 / done;
    onProgress({ phase: "listen", progress: done / parts, left: Math.round(per * (parts - done)), engine, since });
    if (done < parts && stopped()) throw new StoppedError();
  }
  return out.sort((x, y) => x.start - y.start);
}
