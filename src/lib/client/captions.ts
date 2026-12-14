"use client";
/**
 * Auto captions on the phone: OpenAI's Whisper speech model (MIT licence), run by
 * Transformers.js (Apache-2.0) in WebAssembly, or on the phone's graphics chip (WebGPU) for the big
 * model. The program and the model (~39 MB "Fast", ~73 MB "Better", ~560-760 MB "Best", the large
 * model that understands Hindi, Telugu and other languages well) download once from public CDNs and
 * are kept in the browser cache; the audio never leaves the phone. Gives each word with its time.
 */
import { sourceSpan, sourceTimeAt } from "@/lib/engine/keyframes";
import { spreadWords, type HeardWord } from "@/lib/engine/captions";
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

const loaded = new Map<CaptionModel, Promise<Asr>>();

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

/** The big model's one-time download on this phone. */
export async function bestModelSize(): Promise<string> {
  return (await gpuReady()) ? "about 560 MB" : "about 760 MB";
}

/** Load the speech model (download on first use). onProgress: 0..1. */
function loadModel(model: CaptionModel, onProgress: (f: number) => void): Promise<Asr> {
  let p = loaded.get(model);
  if (p) return p;
  p = (async () => {
    const load = new Function("u", "return import(u)") as (u: string) => Promise<{
      pipeline: (task: string, model: string, opts: Record<string, unknown>) => Promise<Asr>;
      env: { allowLocalModels: boolean; backends: { onnx: { wasm: { proxy?: boolean } } } };
    }>;
    const tf = await load(LIB);
    tf.env.allowLocalModels = false;
    // Run the model off the main thread so the editor stays responsive.
    tf.env.backends.onnx.wasm.proxy = true;
    const files = new Map<string, { loaded: number; total: number }>();
    const progress_callback = (e: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (e.status !== "progress" || !e.file || !e.total) return;
        files.set(e.file, { loaded: e.loaded ?? 0, total: e.total });
        let a = 0;
        let b = 0;
        for (const f of files.values()) {
          a += f.loaded;
          b += f.total;
        }
        onProgress(b ? a / b : 0);
    };
    const id = CAPTION_MODELS[model].id;
    if (model === "best") {
      // The big model: on the graphics chip when the phone has one that can (much faster),
      // otherwise on the processor in 4-bit form.
      if (await gpuReady()) {
        try {
          return await tf.pipeline("automatic-speech-recognition", id, { dtype: { encoder_model: "q4f16", decoder_model_merged: "q4f16" }, device: "webgpu", progress_callback });
        } catch {
          files.clear();
        }
      }
      return tf.pipeline("automatic-speech-recognition", id, { dtype: { encoder_model: "q4", decoder_model_merged: "q4" }, device: "wasm", progress_callback });
    }
    return tf.pipeline("automatic-speech-recognition", id, { dtype: { encoder_model: "q8", decoder_model_merged: "q8" }, device: "wasm", progress_callback });
  })();
  p.catch(() => loaded.delete(model));
  loaded.set(model, p);
  return p;
}

const decoded = new Map<string, Promise<Float32Array>>();

/**
 * An asset's sound as 16 kHz mono. `voice`: the singing made clearer against the music (the
 * bass and drums turned down, the voice's range a little louder).
 */
function audioOf(asset: Asset, voice = false): Promise<Float32Array> {
  const k = `${asset.id}${voice ? ":voice" : ""}`;
  let p = decoded.get(k);
  if (p) return p;
  p = (async () => {
    const res = await fetch(fileUrl(asset.files.original));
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
}

/** Thrown when the user stops listening. */
export class StoppedError extends Error {
  constructor() {
    super("Stopped.");
  }
}

/**
 * Words heard in these clips (videos with sound, music or voice clips), in timeline seconds.
 * Throws a user-readable Error.
 */
export async function hearWords(clips: Clip[], assets: Record<string, Asset>, opts: { model: CaptionModel; language: string }, onProgress: (p: CaptionProgress) => void): Promise<HeardWord[]> {
  onProgress({ phase: "download", progress: 0 });
  let asr: Asr;
  try {
    asr = await loadModel(opts.model, (f) => onProgress({ phase: "download", progress: f }));
  } catch {
    throw new Error("Couldn't download the speech model. Connect to the internet once and try again.");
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
    } catch {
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
  opts: { model: CaptionModel; language: string; from?: number; to?: number },
  onProgress: (p: CaptionProgress) => void,
  stopped: () => boolean = () => false,
): Promise<HeardWord[]> {
  onProgress({ phase: "download", progress: 0 });
  let asr: Asr;
  try {
    asr = await loadModel(opts.model, (f) => onProgress({ phase: "download", progress: f }));
  } catch {
    throw new Error("Couldn't download the speech model. Connect to the internet once and try again.");
  }
  if (stopped()) throw new StoppedError();
  onProgress({ phase: "listen", progress: 0 });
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
    } catch {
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
    onProgress({ phase: "listen", progress: done / parts, left: Math.round(per * (parts - done)) });
    if (done < parts && stopped()) throw new StoppedError();
  }
  return out.sort((x, y) => x.start - y.start);
}
