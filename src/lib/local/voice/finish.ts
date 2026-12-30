/** After the noise is gone: who is heard when, then tone and loudness. */
import { hearVoice, type HeardVoice } from "@/lib/engine/ai-talk";
import { cleanVoice } from "./clean";

export interface Finished {
  out: Float32Array;
  heard: HeardVoice;
}

export function finishVoice(samples: Float32Array, rate: number, denoised: boolean, onProgress: (f: number) => void): Finished {
  // Before the loudness is evened out: loud and soft words should still differ.
  const heard = hearVoice(third(samples), rate / 3);
  return { heard, out: cleanVoice(samples, rate, onProgress, denoised) };
}

/** Every third sample (each the mean of three): 48 kHz to 16 kHz, enough to hear who talks. */
function third(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / 3));
  for (let i = 0; i < out.length; i++) out[i] = (x[i * 3] + x[i * 3 + 1] + x[i * 3 + 2]) / 3;
  return out;
}
