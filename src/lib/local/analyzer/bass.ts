/**
 * Bass hits: kicks and 808s, told apart from other hits by the low band alone (below ~200 Hz).
 * A frame is a hit when its bass flux is a local peak well above the local level (median +
 * k × spread over ±1 s), loud enough, and at least 0.18 s after the previous hit.
 * Strength is relative to the song's strongest bass hits, so it doubles as a confidence.
 */
import type { Features } from "./features";

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function percentile(v: Float64Array | number[], p: number): number {
  const a = Array.from(v).sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.max(0, Math.floor((a.length - 1) * p)))];
}

export function detectBassHits(feat: Features, sensitivity = 0.5): { time: number; strength: number }[] {
  const { n, bassEnv, bassDb, hop, sr } = feat;
  if (n < 8) return [];
  const fps = sr / hop;
  const win = Math.max(4, Math.round(fps * 1));
  const gap = Math.round(fps * 0.18);
  const top = percentile(bassEnv, 0.98) || 1;
  const loud = percentile(bassDb, 0.95) - 24; // quieter than this is rumble, not a hit
  // Higher sensitivity = lower threshold.
  const k = 2.6 - 1.6 * Math.min(1, Math.max(0, sensitivity));
  const out: { time: number; strength: number }[] = [];
  let last = -Infinity;
  const buf: number[] = [];
  for (let t = 1; t < n - 1; t++) {
    const v = bassEnv[t];
    if (v <= 0 || v < bassEnv[t - 1] || v < bassEnv[t + 1]) continue;
    if (!feat.active[t] || bassDb[t] < loud) continue;
    buf.length = 0;
    for (let j = Math.max(0, t - win); j <= Math.min(n - 1, t + win); j++) buf.push(bassEnv[j]);
    buf.sort((a, b) => a - b);
    const med = buf[buf.length >> 1];
    const mad = buf.map((x) => Math.abs(x - med)).sort((a, b) => a - b)[buf.length >> 1] || 1e-9;
    if (v < med + k * mad * 1.4826 || v < top * 0.12) continue;
    const s = Math.min(1, v / top);
    if (t - last < gap) {
      // Too close: keep the stronger of the two.
      const prev = out[out.length - 1];
      if (prev && s > prev.strength) {
        prev.time = r3(t / fps);
        prev.strength = r3(s);
        last = t;
      }
      continue;
    }
    out.push({ time: r3(t / fps), strength: r3(s) });
    last = t;
  }
  return out;
}

/** Beats that land on a bass hit (within 70 ms). */
export function markBassBeats<T extends { time: number }>(beats: T[], hits: { time: number }[]): (T & { bass?: boolean })[] {
  let j = 0;
  return beats.map((b) => {
    while (j < hits.length && hits[j].time < b.time - 0.07) j++;
    return j < hits.length && Math.abs(hits[j].time - b.time) <= 0.07 ? { ...b, bass: true } : b;
  });
}
