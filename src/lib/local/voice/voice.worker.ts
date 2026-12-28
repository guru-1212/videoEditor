/// <reference lib="webworker" />
import { cleanVoice } from "./clean";

self.onmessage = (e: MessageEvent<{ samples: Float32Array; rate: number }>) => {
  try {
    const out = cleanVoice(e.data.samples, e.data.rate, (f) => self.postMessage({ type: "progress", f }));
    self.postMessage({ type: "done", out }, { transfer: [out.buffer] });
  } catch (err) {
    self.postMessage({ type: "error", error: (err as Error)?.message || String(err) });
  }
};
