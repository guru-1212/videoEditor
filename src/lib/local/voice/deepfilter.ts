/**
 * DeepFilterNet3: a neural network that knows what a voice sounds like, and takes away everything
 * else (traffic, a fan, typing, wind, music). Files and license: public/models/voice. 48 kHz mono.
 */
export const DF_RATE = 48000;
/** The network hears a little ahead: its output comes this many samples late. */
const DELAY = 1440;
/** Noise goes down by at most this many dB. A trace of the room stays, so words don't stand in a void. */
const MOST = 40;

/** What the WebAssembly file (libDF, built with wasm-bindgen) offers. */
interface Exports {
  memory: WebAssembly.Memory;
  __wbindgen_start(): void;
  __wbindgen_malloc_command_export(bytes: number, align: number): number;
  __wbindgen_externrefs: WebAssembly.Table;
  df_create(model: number, bytes: number, most: number): number;
  df_get_frame_length(state: number): number;
  df_process_frame(state: number, samples: number, count: number): Float32Array;
}

/**
 * The voice without the noise, same length and not shifted. Uses about 100 MB that are only given
 * back when the worker it runs in ends, so call it once per worker.
 */
export function denoise(module: WebAssembly.Module, model: Uint8Array, x: Float32Array, onProgress: (f: number) => void = () => {}): Float32Array {
  const bytes = (at: number, n: number) => new Uint8Array(wasm.memory.buffer, at >>> 0, n);
  const imports = {
    "./df_bg.js": {
      __wbg___wbindgen_throw_6b64449b9b9ed33c: (at: number, n: number) => {
        throw new Error(new TextDecoder().decode(bytes(at, n)));
      },
      __wbg_getRandomValues_cc7f052a444bb2ce: (at: number, n: number) => void crypto.getRandomValues(bytes(at, n)),
      __wbg_new_from_slice_b6858b485924da4e: (at: number, n: number) => new Float32Array(wasm.memory.buffer, at >>> 0, n).slice(),
      __wbindgen_init_externref_table: () => {
        const t = wasm.__wbindgen_externrefs;
        const at = t.grow(4);
        t.set(0, undefined);
        [undefined, null, true, false].forEach((v, i) => t.set(at + i, v));
      },
    },
  };
  const wasm = new WebAssembly.Instance(module, imports).exports as unknown as Exports;
  wasm.__wbindgen_start();
  // Both are taken over (and freed) by the function they are passed to.
  const take = (n: number, align: number) => wasm.__wbindgen_malloc_command_export(n, align) >>> 0;
  const at = take(model.length, 1);
  bytes(at, model.length).set(model);
  const state = wasm.df_create(at, model.length, MOST) >>> 0;
  const n = wasm.df_get_frame_length(state) >>> 0;

  const out = new Float32Array(x.length);
  const frame = new Float32Array(n);
  const end = x.length + DELAY;
  for (let i = 0, k = 0; i < end; i += n, k++) {
    frame.fill(0);
    if (i < x.length) frame.set(x.subarray(i, Math.min(x.length, i + n)));
    const p = take(n * 4, 4);
    new Float32Array(wasm.memory.buffer, p, n).set(frame);
    const y = wasm.df_process_frame(state, p, n);
    for (let j = Math.max(0, DELAY - i); j < n; j++) {
      const to = i + j - DELAY;
      if (to >= out.length) break;
      out[to] = y[j];
    }
    if (k % 50 === 0) onProgress(i / end);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Long recordings: several workers, each with its own part            */
/* ------------------------------------------------------------------ */

/** The network needs a moment to get used to a recording: each part starts this much earlier. */
const LEAD = 2 * DF_RATE;
/** Neighbours overlap this much and are blended there. */
const BLEND = 960;
/** What the network hears ahead at the end of a part. */
const TAIL = 2 * DELAY;

export interface Part {
  /** Samples to hand to the worker. */
  from: number;
  to: number;
  /** Samples of the whole that it is responsible for. */
  start: number;
  end: number;
}

export function splitParts(length: number, count: number): Part[] {
  const n = Math.max(1, Math.floor(count));
  return Array.from({ length: n }, (_, i) => {
    const start = Math.round((length * i) / n);
    const end = Math.round((length * (i + 1)) / n);
    return { start, end, from: Math.max(0, start - LEAD), to: i === n - 1 ? length : Math.min(length, end + BLEND + TAIL) };
  });
}

export function joinParts(length: number, parts: Part[], done: Float32Array[]): Float32Array {
  const out = new Float32Array(length);
  parts.forEach((p, i) => {
    const x = done[i];
    const last = i === parts.length - 1;
    const until = last ? p.end : Math.min(length, p.end + BLEND);
    for (let k = p.start; k < until; k++) {
      const fadeIn = i && k < p.start + BLEND ? (k - p.start) / BLEND : 1;
      const fadeOut = !last && k >= p.end ? 1 - (k - p.end) / BLEND : 1;
      out[k] += x[k - p.from] * fadeIn * fadeOut;
    }
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Loudness going in, and what is left coming out                      */
/* ------------------------------------------------------------------ */

/**
 * How loud the loud parts are: RMS of 20 ms pieces, without the loudest 5%, but at most without the
 * loudest half second. So one bang doesn't count, and a few words in a long recording do.
 */
export function loudParts(x: Float32Array): number {
  const n = Math.floor(x.length / BLEND);
  if (!n) return 0;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * BLEND; k < (i + 1) * BLEND; k++) s += x[k] * x[k];
    v[i] = Math.sqrt(s / BLEND);
  }
  return v.sort()[n - 1 - Math.min(25, Math.ceil((n - 1) * 0.05))];
}

/** Below about -45 dBFS the network takes a voice for silence, so a quiet recording is made louder first (in place). */
export function liftQuiet(x: Float32Array): void {
  const loud = loudParts(x);
  if (loud < 1e-6 || loud > 0.06) return;
  const gain = Math.min(0.15 / loud, 300);
  // A knock on the phone may be far louder than the voice: it is cut off, not the reason to stay quiet.
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-1, Math.min(1, x[i] * gain));
}

/** Nearly everything was taken away: there was no talking in it (a song, for example). */
export const nothingLeft = (loudBefore: number, after: Float32Array): boolean => loudParts(after) < loudBefore * 0.1; // -20 dB
