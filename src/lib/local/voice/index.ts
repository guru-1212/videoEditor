/**
 * The cleaned sound of a recording or a talking video (phone build): noise away, clearer words, even
 * loudness. Kept next to the file; the file itself isn't touched, so turning the cleaning off is
 * instant and always possible.
 */
import { encodeWav } from "@/lib/client/extract-audio";
import type { Asset } from "@/lib/engine/types";
import { isCleaned } from "@/lib/engine/clean-voice";
import { decodeAudio, monoOf } from "../media";
import { prepareUrls, readFile, readJson, remove, writeFile, writeJson } from "../opfs";
import { DF_RATE, joinParts, liftQuiet, loudParts, nothingLeft, splitParts } from "./deepfilter";
import { finishVoice, type Finished } from "./finish";
import type { VoiceAnswer, VoiceJob } from "./voice.worker";

const RATE = DF_RATE;
const MAX_BYTES = 600 * 1024 * 1024;
const WASM = "/models/voice/deepfilternet3.wasm";
const MODEL = "/models/voice/deepfilternet3.bin";

export interface CleanOptions {
  onProgress?: (f: number) => void;
}

/** The file was deleted or replaced by another one meanwhile. */
export class FileChanged extends Error {
  constructor() {
    super("the file was changed or deleted");
  }
}

/** Being cleaned now: a second caller waits for the same work. */
const running = new Map<string, { done: Promise<Asset>; listeners: CleanOptions[] }>();

/** Makes the cleaned sound (once) and returns the asset with it. */
export async function makeCleanVoice({ id }: Pick<Asset, "id">, options: CleanOptions = {}): Promise<Asset> {
  const asset = await record(id);
  if (!asset) throw new FileChanged();
  const key = asset.files.original;
  const now = running.get(key);
  if (now) {
    now.listeners.push(options);
    return now.done;
  }
  const listeners = [options];
  const done = work(asset, (f) => listeners.forEach((l) => l.onProgress?.(f))).finally(() => running.delete(key));
  running.set(key, { done, listeners });
  return done;
}

const record = (id: string) => readJson<Asset>(`assets/${id}/asset.json`);

async function work(asset: Asset, onProgress: (f: number) => void): Promise<Asset> {
  if (isCleaned(asset) && (await readFile(asset.files.voice!))) {
    await prepareUrls([asset.files.voice!]);
    return asset;
  }
  /** Its record as it is now (its name or its thumbnail may have changed), as long as it is the same file. */
  const current = async () => {
    const a = await record(asset.id);
    if (!a || a.files.original !== asset.files.original) throw new FileChanged();
    return a;
  };
  const file = await readFile(asset.files.original);
  if (!file) throw new Error("the file is missing");
  if (file.size > MAX_BYTES) throw new Error("the file is too big for this phone");
  // Ten minutes are 115 MB of samples: they are changed in place and handed over, not copied.
  let samples = monoOf(await decodeAudio(file, RATE, 1));
  liftQuiet(samples);
  const loud = loudParts(samples);
  onProgress(0.03);
  let denoised = false;
  try {
    samples = await removeNoise(samples, (f) => onProgress(0.03 + f * 0.85));
    denoised = true;
  } catch (e) {
    // A phone whose WebView is too old for the network: the simpler way still helps with steady noise.
    console.warn("Clean voice: the noise remover didn't run", e);
  }
  if (denoised && nothingLeft(loud, samples)) {
    await writeJson(`assets/${asset.id}/asset.json`, { ...(await current()), voiceFailed: true });
    throw new Error("no talking was found in it");
  }
  const { out, heard } = await finish(samples, denoised, (f) => onProgress(denoised ? 0.88 + f * 0.12 : 0.03 + f * 0.97));
  await current();
  // A new name each time: what plays the one before changes over to it.
  const key = `assets/${asset.id}/voice-${Date.now().toString(36)}.wav`;
  await writeFile(key, encodeWav({ numberOfChannels: 1, sampleRate: RATE, length: out.length, getChannelData: () => out }));
  let fresh: Asset;
  try {
    fresh = await current();
  } catch (e) {
    // Deleted while it was written: writing made its folder again.
    await remove((await record(asset.id)) ? key : `assets/${asset.id}`);
    throw e;
  }
  const next: Asset = { ...fresh, files: { ...fresh.files, voice: key }, voiceMade: denoised ? "net" : "simple", voiceHeard: heard, voiceFailed: undefined };
  await writeJson(`assets/${asset.id}/asset.json`, next);
  await prepareUrls([key]);
  if (fresh.files.voice && fresh.files.voice !== key) await remove(fresh.files.voice).catch(() => {});
  return next;
}

/* ------------------------------------------------------------------ */
/* Workers                                                             */
/* ------------------------------------------------------------------ */

const newWorker = () => new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });

function run(job: VoiceJob, onProgress: (f: number) => void, { stop, handOver = [] }: { stop?: AbortSignal; handOver?: Transferable[] } = {}): Promise<Partial<Finished> & { out: Float32Array }> {
  const w = newWorker();
  return new Promise<Partial<Finished> & { out: Float32Array }>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<VoiceAnswer>) => {
      const m = e.data;
      if (m.type === "progress") onProgress(m.f);
      else if (m.type === "done") resolve(m);
      else reject(new Error(m.error));
    };
    w.onerror = (e) => {
      e.preventDefault();
      reject(new Error(e.message || "the worker stopped"));
    };
    stop?.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
    w.postMessage(job, handOver);
  }).finally(() => w.terminate());
}

let files: Promise<{ module: WebAssembly.Module; model: Uint8Array }> | null = null;
const load = () =>
  (files ??= (async () => {
    const [code, model] = await Promise.all(
      [WASM, MODEL].map(async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return r.arrayBuffer();
      }),
    );
    return { module: await WebAssembly.compile(code), model: new Uint8Array(model) };
  })().catch((e) => {
    files = null;
    throw e;
  }));

/** Longer recordings are shared between up to three workers. */
function workersFor(seconds: number): number {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  return Math.max(1, Math.min(memory < 4 ? 1 : 3, Math.floor((navigator.hardwareConcurrency || 4) / 2), Math.floor(seconds / 10)));
}

async function removeNoise(samples: Float32Array, onProgress: (f: number) => void): Promise<Float32Array> {
  if (!samples.length) return samples;
  const { module, model } = await load();
  const parts = splitParts(samples.length, workersFor(samples.length / RATE));
  const at = parts.map(() => 0);
  const stop = new AbortController();
  try {
    const done = await Promise.all(
      parts.map((p, i) => {
        const part = samples.slice(p.from, p.to);
        return run(
          { type: "denoise", samples: part, module, model },
          (f) => {
            at[i] = f;
            onProgress(at.reduce((s, v) => s + v, 0) / at.length);
          },
          { stop: stop.signal, handOver: [part.buffer] },
        );
      }),
    );
    return joinParts(samples.length, parts, done.map((d) => d.out));
  } finally {
    stop.abort(); // one failed: the others needn't go on
  }
}

/** Tone and loudness. In a worker, so the screen doesn't freeze; in the page when there is none. */
async function finish(samples: Float32Array, denoised: boolean, onProgress: (f: number) => void): Promise<Finished> {
  try {
    const { out, heard } = await run({ type: "finish", samples, rate: RATE, denoised }, onProgress);
    if (heard) return { out, heard };
  } catch (e) {
    console.warn("Clean voice: no worker for the last step", e);
  }
  return finishVoice(samples, RATE, denoised, onProgress);
}
