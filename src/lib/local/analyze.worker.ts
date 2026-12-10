/// <reference lib="webworker" />
import { analyzeSamples } from "./analyzer";

self.onmessage = (e: MessageEvent<{ samples: Float32Array; sampleRate: number; opts: { sensitivity: number; manualBpm: number | null } }>) => {
  const { samples, sampleRate, opts } = e.data;
  try {
    let last = 0;
    const analysis = analyzeSamples(samples, sampleRate, {
      ...opts,
      onProgress: (f, msg) => {
        const t = Date.now();
        if (t - last < 150) return;
        last = t;
        self.postMessage({ type: "progress", f, msg });
      },
    });
    self.postMessage({ type: "done", analysis });
  } catch (err) {
    self.postMessage({ type: "error", error: (err as Error)?.message || String(err) });
  }
};
