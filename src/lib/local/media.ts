/** Small helpers around <video>, <canvas> and the Web Audio decoder, shared by probe and export. */

export function waitEvent(el: EventTarget, ok: string, timeoutMs: number, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      el.removeEventListener(ok, onOk);
      el.removeEventListener("error", onErr);
      clearTimeout(timer);
      fn();
    };
    const onOk = () => done(resolve);
    const onErr = () => done(() => reject(new Error(`${what}: this phone can't read the file`)));
    const timer = setTimeout(() => done(() => reject(new Error(`${what}: timed out`))), timeoutMs);
    el.addEventListener(ok, onOk, { once: true });
    el.addEventListener("error", onErr, { once: true });
  });
}

/** A muted <video> with its first frame decoded. */
export async function openVideo(url: string): Promise<HTMLVideoElement> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.crossOrigin = "anonymous";
  const ready = waitEvent(v, "loadeddata", 60_000, "Opening the video");
  v.src = url;
  await ready;
  return v;
}

/** Seek and wait until the frame at `t` is ready to draw. */
export async function seekVideo(v: HTMLVideoElement, t: number): Promise<void> {
  const dur = Number.isFinite(v.duration) ? v.duration : t;
  const want = Math.max(0, Math.min(t, Math.max(0, dur - 0.04)));
  if (Math.abs(v.currentTime - want) < 1e-3 && v.readyState >= 2) return;
  const done = waitEvent(v, "seeked", 20_000, "Reading a video frame");
  v.currentTime = want;
  await done;
}

export function closeVideo(v: HTMLVideoElement) {
  v.pause();
  v.removeAttribute("src");
  v.load();
}

export function canvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return { c, ctx: c.getContext("2d", { willReadFrequently: true })! };
}

export function toBlob(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode an image"))), type, quality));
}

/** RGB bytes (no alpha) of a canvas area. */
export function rgbOf(ctx: CanvasRenderingContext2D, w: number, h: number): Uint8Array {
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    out[j] = d[i];
    out[j + 1] = d[i + 1];
    out[j + 2] = d[i + 2];
  }
  return out;
}

/** Decode a whole audio (or video) file's sound at `sampleRate`. */
export async function decodeAudio(file: Blob, sampleRate: number, channels = 2): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(channels, 1, sampleRate);
  return ctx.decodeAudioData(await file.arrayBuffer());
}

/** Mono mix of an AudioBuffer. */
export function monoOf(buf: AudioBuffer): Float32Array {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i];
  }
  if (buf.numberOfChannels > 1) for (let i = 0; i < out.length; i++) out[i] /= buf.numberOfChannels;
  return out;
}

/** Same as the Python analyzer's compute_waveform: max |amplitude| per 1/100 s, normalized. */
export function waveformOf(mono: Float32Array, sampleRate: number, perSecond = 100): { peaksPerSecond: number; peaks: number[] } {
  const n = Math.ceil((mono.length * perSecond) / sampleRate);
  const peaks = new Array<number>(n).fill(0);
  let top = 0;
  for (let k = 0; k < n; k++) {
    const a = Math.min(mono.length - 1, Math.round((k * sampleRate) / perSecond));
    const b = k + 1 < n ? Math.min(mono.length, Math.round(((k + 1) * sampleRate) / perSecond)) : mono.length;
    let m = 0;
    for (let i = a; i < Math.max(a + 1, b); i++) {
      const v = Math.abs(mono[i]);
      if (v > m) m = v;
    }
    peaks[k] = m;
    if (m > top) top = m;
  }
  return { peaksPerSecond: perSecond, peaks: peaks.map((v) => Math.round((top > 0 ? v / top : 0) * 1000) / 1000) };
}

export const tick = () => new Promise<void>((r) => setTimeout(r, 0));
