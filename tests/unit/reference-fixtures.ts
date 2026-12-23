/** Made-up reference reels and their music, for the reference template tests. */
import { HIST_BINS, type RefFrame, type RefMusic } from "@/lib/engine/reference";
import { Rng } from "@/lib/engine/random";
import type { AnalysisBeat } from "@/lib/engine/types";

/** A made-up reel: shots of different colours, cut at `cuts`, with optional white flashes. */
export function fakeScan(o: { duration: number; cuts: number[]; fps?: number; flashes?: number[]; fadeBlack?: number[]; motion?: number; seed?: string }) {
  const fps = o.fps ?? 30;
  const rng = new Rng(o.seed ?? "scan");
  const palettes = Array.from({ length: o.cuts.length + 1 }, () => {
    const h = new Array(HIST_BINS).fill(0);
    for (let k = 0; k < 4; k++) h[rng.int(0, HIST_BINS - 1)] += rng.range(0.5, 1);
    const sum = h.reduce((a, b) => a + b, 0);
    return { hist: h.map((v) => v / sum), y: rng.range(0.25, 0.7), r: rng.range(0.3, 0.8), g: rng.range(0.2, 0.6), b: rng.range(0.2, 0.6) };
  });
  const frames: RefFrame[] = [];
  let prevShot = 0;
  for (let i = 0; i * (1 / fps) < o.duration; i++) {
    const t = i / fps;
    const shot = o.cuts.filter((c) => c <= t + 1e-9).length;
    const p = palettes[shot];
    const hist = p.hist.map((v) => Math.max(0, v + rng.range(-0.004, 0.004)));
    const s = hist.reduce((a, b) => a + b, 0);
    let y = p.y + rng.range(-0.01, 0.01);
    if (o.flashes?.some((f) => t >= f && t < f + 0.07)) y = 0.97;
    if (o.fadeBlack?.some((f) => Math.abs(t - f) < 0.07)) y = 0.02;
    else if (o.fadeBlack?.some((f) => Math.abs(t - f) < 0.3)) y = Math.min(y, 0.02 + Math.abs(t - (o.fadeBlack!.find((f) => Math.abs(t - f) < 0.3) ?? t)) * 1.5);
    const cutHere = shot !== prevShot;
    prevShot = shot;
    frames.push({
      t,
      y,
      ySd: 0.2,
      r: p.r,
      g: p.g,
      b: p.b,
      sat: 0.3,
      diff: cutHere ? rng.range(0.2, 0.35) : (o.motion ?? 0.015) * rng.range(0.6, 1.4),
      bars: 0,
      hist: hist.map((v) => v / s),
    });
  }
  return { duration: o.duration, frames };
}

export function fakeMusic(bpm: number, duration: number, dropAt?: number): RefMusic {
  const period = 60 / bpm;
  const beats: AnalysisBeat[] = [];
  for (let t = 0, k = 0; t < duration; t += period, k++) {
    beats.push({ time: Math.round(t * 1000) / 1000, strength: k % 4 === 0 ? 1 : 0.6, isDownbeat: k % 4 === 0, bar: Math.floor(k / 4), beatInBar: k % 4, type: k % 4 === 0 ? "strong" : "weak" });
  }
  const sections = dropAt
    ? [
        { start: 0, end: dropAt, label: "build", energy: 0.35 },
        { start: dropAt, end: duration, label: "drop", energy: 0.85 },
      ]
    : [{ start: 0, end: duration, label: "verse", energy: 0.5 }];
  return { bpm, beats, downbeats: beats.filter((b) => b.isDownbeat).map((b) => b.time), sections, energy: { hop: 0.5, values: Array.from({ length: Math.ceil(duration / 0.5) }, (_, i) => (dropAt && i * 0.5 >= dropAt ? 0.85 : 0.35)) } };
}
