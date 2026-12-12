/**
 * Auto-edit's light effects, chosen from the music: lights that grow through a build-up and
 * break on the drop, a dramatic light on the drop, soft natural light on calm parts, pulses
 * on the beat in loud parts and a fade to black at the end (Cinematic). One colour family per
 * reel keeps the look consistent; the same light never comes twice in a row.
 */
import { FEELS } from "./feel";
import { makeAtmos, makeLight, placeLight, subjectPoint } from "./lights";
import { makeClip, TRACK_IDS } from "./project";
import { Rng } from "./random";
import type { Asset, Clip, Feel, LightKind, LightSpec, LookId } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export interface LightPlanInput {
  seed: string;
  feel: Feel;
  duration: number;
  bpm: number;
  look: LookId;
  /** Song parts on the timeline. */
  sections: { start: number; end: number; label: string; energy: number }[];
  buildUps: { start: number; end: number; strength: number }[];
  /** Photos/videos on the main row (for snapping to cuts and aiming at subjects). */
  main: Clip[];
  assets: Record<string, Asset | undefined>;
  /** Light layers the user placed (never covered). */
  keep: Clip[];
}

type Palette = { name: string; warm: string; cool: string; accent: string; accent2: string };

const PALETTES: Record<"warm" | "cool" | "neon", Palette> = {
  warm: { name: "warm", warm: "#ffb04a", cool: "#ff7a3c", accent: "#ff9a3c", accent2: "#ffd36b" },
  cool: { name: "cool", warm: "#9fd4ff", cool: "#4aa8ff", accent: "#7cc4ff", accent2: "#b48cff" },
  neon: { name: "neon", warm: "#ff4fa3", cool: "#2fc8ff", accent: "#ff2fd6", accent2: "#39ff88" },
};

function paletteFor(look: LookId, rng: Rng, feel: Feel): Palette {
  if (["warm", "gold", "vintage", "film", "rose", "tealOrange", "matte"].includes(look)) return PALETTES.warm;
  if (["cool", "noir", "bw"].includes(look)) return PALETTES.cool;
  if (["vivid", "punch"].includes(look) || feel === "high") return rng.chance(0.7) ? PALETTES.neon : PALETTES.cool;
  return rng.pick([PALETTES.warm, PALETTES.cool, PALETTES.neon]);
}

interface LightPick {
  start: number;
  end: number;
  light: LightSpec;
  intensity: number;
  fadeIn: number;
  fadeOut: number;
  reason: string;
  label: string;
}

/** Light clips for the reel (empty when the feel has no lights). */
export function planLights(input: LightPlanInput): Clip[] {
  const feel = FEELS[input.feel] ?? FEELS.auto;
  const rng = new Rng(`${input.seed}::lights`);
  const pal = paletteFor(input.look, rng, input.feel);
  const cuts = [...new Set(input.main.flatMap((c) => [r3(c.start), r3(c.start + c.duration)]))].sort((a, b) => a - b);
  const reelEnd = cuts.length ? cuts[cuts.length - 1] : input.duration;
  const snap = (t: number, max = 0.35) => {
    let best = t;
    let bd = max;
    for (const c of cuts) {
      const d = Math.abs(c - t);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  };
  /** First cut at or after t (else the reel end). */
  const cutAfter = (t: number) => cuts.find((c) => c >= t - 1e-3) ?? reelEnd;
  const picks: LightPick[] = [];
  const busy = (a: number, b: number) => [...picks, ...input.keep.map((c) => ({ start: c.start, end: c.start + c.duration }))].some((p) => a < p.end - 0.02 && b > p.start + 0.02);
  let lastKind: LightKind | null = null;
  const cover = () => picks.reduce((s, p) => s + p.end - p.start, 0);
  const budget = Math.max(0, feel.lightCover) * Math.max(1, reelEnd);
  const add = (p: LightPick) => {
    p.start = r3(clamp(p.start, 0, reelEnd));
    p.end = r3(clamp(p.end, 0, reelEnd));
    if (p.end - p.start < 0.4 || busy(p.start, p.end)) return false;
    if (p.reason !== "ending" && p.reason !== "drop" && cover() + (p.end - p.start) > budget) return false;
    picks.push(p);
    lastKind = p.light.kind;
    return true;
  };
  const choose = (opts: [LightKind, number][]): LightKind => {
    const w: Partial<Record<LightKind, number>> = {};
    for (const [k, v] of opts) w[k] = k === lastKind ? v * 0.05 : v;
    return rng.weighted(w) ?? opts[0][0];
  };
  /** Place a light inside a song part: at its start, or else at the first cut inside it that is free. */
  const fit = (s: { start: number; end: number }, len: number, make: (start: number) => LightPick) => {
    const starts = [snap(s.start), ...cuts.filter((c) => c > s.start + 0.2 && c < s.end - 1)];
    for (const start of starts) {
      const p = make(start);
      p.end = cutAfter(Math.min(s.end, start + len));
      if (add(p)) return true;
    }
    return false;
  };
  const aimed = (light: LightSpec, at: number) => placeLight(light, subjectPoint({ clips: input.main, settings: { aspectRatio: "9:16", fps: 30, background: "#000", safeZones: false } }, input.assets, at));
  const neonish = pal.name === "neon";

  // 1) Build-ups: a light that grows over the whole roll/rise and is at full strength on the drop.
  const ups = feel.lightCover > 0 ? input.buildUps.filter((b) => b.end - b.start >= 0.8).slice(0, 3) : [];
  for (const b of ups) {
    const kind = choose(input.feel === "high" || neonish ? [["pulse", 2], ["back", 1]] : [["back", 2], ["sun", 1], ["pulse", 0.6]]);
    const light = aimed(makeLight(kind, { color: kind === "pulse" ? pal.accent : pal.warm, speed: kind === "pulse" ? r3(clamp(input.bpm / 120, 0.5, 2)) : 0.6 }), (b.start + b.end) / 2);
    add({ start: snap(b.start), end: r3(b.end), light, intensity: r3(clamp(0.8 + b.strength * 0.4, 0.7, 1.2)), fadeIn: r3(Math.max(0.3, b.end - b.start)), fadeOut: 0, reason: "build-up", label: "Build-up light" });
  }

  // 2) The drop (or the first loud chorus): a dramatic change of light, right on the hit.
  const drops = input.sections.filter((s) => s.start > 0.5 && s.energy >= 0.65 && (s.label === "drop" || s.label === "chorus")).slice(0, 2);
  for (const d of drops) {
    if (feel.lightCover <= 0) break;
    const kind = choose(
      input.feel === "cinematic"
        ? [["rim", 2], ["silhouette", 1], ["back", 1], ["dark", 0.6]]
        : neonish
          ? [["neon", 2], ["rgb", 1.5], ["border", 0.8], ["rim", 0.6]]
          : [["rgb", 1.2], ["neon", 1], ["rim", 1.2], ["back", 0.8]],
    );
    const start = snap(d.start);
    const end = cutAfter(Math.min(d.end, start + clamp(4 * (60 / Math.max(60, input.bpm)) * 2, 2.5, 5)));
    const light = aimed(makeLight(kind, { color: kind === "rgb" ? pal.accent : kind === "neon" || kind === "border" ? pal.accent : pal.cool, color2: pal.accent2 }), start + 0.5);
    add({ start, end, light, intensity: 1.05, fadeIn: 0, fadeOut: 0.4, reason: "drop", label: "Drop light" });
  }

  // 3) Calm parts (Cinematic, and some for the others): soft natural light, sometimes with haze.
  const calm = input.sections.filter((s) => s.energy < 0.45 && s.end - s.start >= 2);
  for (const s of rng.shuffle(calm)) {
    if (input.feel !== "cinematic" && !rng.chance(0.35)) continue;
    const kind = choose([["window", 1.2], ["sun", 1.2], ["leak", 1], ["wash", 0.8], ["spot", 0.5]]);
    const light = aimed(makeLight(kind, { color: kind === "wash" ? pal.warm : kind === "leak" ? "#ff7a2f" : LIGHTS_WARM(kind), speed: 0.4 }), (s.start + s.end) / 2);
    if (input.feel === "cinematic" && rng.chance(0.45)) light.atmos = makeAtmos(rng.pick(["haze", "dust", "fog"] as const), { amount: 0.4 });
    const intensity = r3(rng.range(0.6, 0.85));
    fit(s, 6, (start) => ({ start, end: start, light, intensity, fadeIn: 0.6, fadeOut: 0.6, reason: "calm", label: "Soft light" }));
  }

  // 3b) Medium parts (most verses): a mood light that suits the feel, kept within the budget.
  const mid = input.sections.filter((s) => s.energy >= 0.45 && s.energy < 0.7 && s.end - s.start >= 2);
  for (const s of rng.shuffle(mid)) {
    if (input.feel === "balanced" && !rng.chance(0.5)) continue;
    const kind = choose(MID_KINDS[input.feel] ?? MID_BALANCED);
    const pulse = kind === "pulse";
    const colors: Partial<Record<LightKind, string>> = { neon: pal.accent, rgb: pal.accent, pulse: pal.accent, rim: pal.cool, leak: "#ff7a2f" };
    const light = aimed(
      makeLight(kind, {
        color: colors[kind] ?? pal.warm,
        color2: pal.accent2,
        speed: pulse ? r3(clamp(input.bpm / 120, 0.5, 2)) : 0.5,
      }),
      (s.start + s.end) / 2,
    );
    if (input.feel === "cinematic" && rng.chance(0.5)) light.atmos = makeAtmos(rng.pick(["haze", "smoke", "dust"] as const), { amount: 0.35 });
    const intensity = r3(rng.range(0.7, 0.9));
    fit(s, 4, (start) => ({ start, end: start, light, intensity, fadeIn: 0.4, fadeOut: 0.5, reason: "mood", label: pulse ? "Beat pulse" : "Mood light" }));
  }

  // 4) Loud parts (High energy, Dynamic): light pulses on the beat, or neon.
  if (input.feel === "high" || input.feel === "dynamic") {
    const loud = input.sections.filter((s) => s.energy >= 0.7 && s.end - s.start >= 2);
    for (const s of loud) {
      const kind = choose(input.feel === "high" ? [["pulse", 2], ["neon", 1], ["border", 0.6]] : [["pulse", 1], ["leak", 0.8], ["neon", 0.6]]);
      const light = makeLight(kind, { color: pal.accent, color2: pal.accent2, speed: kind === "pulse" ? r3(clamp(input.bpm / 120, 0.5, 2)) : 1 });
      fit(s, 4, (start) => ({ start, end: start, light, intensity: input.feel === "high" ? 1 : 0.8, fadeIn: 0.1, fadeOut: 0.3, reason: "loud", label: kind === "pulse" ? "Beat pulse" : "Neon" }));
    }
  }

  // 5) Cinematic ending: a fade to black over the last second.
  if (input.feel === "cinematic" && reelEnd > 4 && !input.keep.some((c) => c.start + c.duration > reelEnd - 1.2)) {
    add({ start: r3(reelEnd - 1.1), end: reelEnd, light: makeLight("solid", { color: "#000000" }), intensity: 1, fadeIn: 1.0, fadeOut: 0, reason: "ending", label: "Fade to black" });
  }

  return picks
    .sort((a, b) => a.start - b.start)
    .map((p) =>
      makeClip({
        trackId: TRACK_IDS.light,
        type: "fx",
        start: p.start,
        duration: r3(p.end - p.start),
        fadeIn: r3(Math.min(p.fadeIn, (p.end - p.start) * (p.reason === "build-up" ? 1 : 0.5))),
        fadeOut: r3(Math.min(p.fadeOut, (p.end - p.start) * 0.5)),
        fx: { kind: "light", intensity: p.intensity, opacity: 1, light: p.light },
        label: p.label,
        gen: { seed: input.seed, slot: -1, reason: p.reason },
      }),
    );
}

/** Mood lights for medium-energy parts, by feel. */
const MID_BALANCED: [LightKind, number][] = [["sun", 1], ["leak", 1], ["wash", 0.8]];
const MID_KINDS: Partial<Record<Feel, [LightKind, number][]>> = {
  cinematic: [["rim", 1], ["back", 1], ["spot", 0.8], ["window", 0.6]],
  high: [["neon", 1.2], ["pulse", 1], ["rgb", 0.8]],
  dynamic: [["leak", 1], ["rgb", 0.8], ["back", 0.8], ["pulse", 0.6]],
  balanced: MID_BALANCED,
};

const LIGHTS_WARM =(k: LightKind) => (k === "window" ? "#ffc477" : k === "sun" ? "#ffb347" : "#ffe2b0");
