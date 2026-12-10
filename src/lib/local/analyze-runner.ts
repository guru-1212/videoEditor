/**
 * Runs the beat analyzer in a Web Worker so the screen stays responsive (a phone needs several
 * seconds for a song). Falls back to running it in the page if workers aren't available.
 */
import type { BeatAnalysis } from "@/lib/engine/types";

type Opts = { sensitivity: number; manualBpm: number | null };
type Progress = (fraction: number, message: string) => void;

export async function analyzeInBackground(samples: Float32Array, sampleRate: number, opts: Opts, onProgress: Progress, signal: AbortSignal): Promise<BeatAnalysis> {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL("./analyze.worker.ts", import.meta.url), { type: "module" });
  } catch (err) {
    console.warn("[local] analysis worker unavailable; analyzing in the page", err);
    worker = null;
  }
  if (!worker) return inPage(samples, sampleRate, opts, onProgress);
  const w = worker;
  return new Promise<BeatAnalysis>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      w.terminate();
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => finish(() => reject(new Error("Cancelled")));
    signal.addEventListener("abort", onAbort, { once: true });
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: "progress"; f: number; msg: string } | { type: "done"; analysis: BeatAnalysis } | { type: "error"; error: string };
      if (m.type === "progress") onProgress(m.f, m.msg);
      else if (m.type === "done") finish(() => resolve(m.analysis));
      else finish(() => reject(new Error(`Audio analysis failed: ${m.error}`)));
    };
    // A worker that can't load its script: analyze in the page instead.
    w.onerror = (e) => {
      e.preventDefault();
      console.warn("[local] analysis worker failed to load; analyzing in the page", e.message);
      finish(() => inPage(samples, sampleRate, opts, onProgress).then(resolve, reject));
    };
    w.postMessage({ samples, sampleRate, opts });
  });
}

async function inPage(samples: Float32Array, sampleRate: number, opts: Opts, onProgress: Progress): Promise<BeatAnalysis> {
  const { analyzeSamples } = await import("./analyzer");
  await new Promise((r) => setTimeout(r, 0));
  return analyzeSamples(samples, sampleRate, { ...opts, onProgress });
}
