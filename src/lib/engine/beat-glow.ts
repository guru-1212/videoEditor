/**
 * "Beat Glow": the video goes dark like a film, and a light behind the person comes on with every
 * beat and fades again. Kicks and claps have a light each; before the song's big moment it gets dark,
 * and on it everything shines at once. This file says how bright each light is at every moment;
 * beat-glow-draw.ts draws it. Pure.
 */
import { newSteps, songOf } from "./beat-steps";
import { songPlaces } from "./beat-steps-scene";
import { reelEnd } from "./light-ops";
import { makeClip, TRACK_IDS } from "./project";
import type { BeatAnalysis, BeatGlowLook, BeatGlowSong, Clip, GlowLight, Project } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const GLOW_LIGHTS: Record<GlowLight, { label: string; description: string }> = {
  ring: { label: "Neon ring", description: "A circle of light behind you" },
  tubes: { label: "LED tubes", description: "Upright tubes on both sides" },
  soft: { label: "Soft glow", description: "A calm cloud of light behind you" },
  beams: { label: "Stage beams", description: "Spotlights from above" },
  outline: { label: "Body outline", description: "A line of light that follows your body" },
  hex: { label: "Hexagons", description: "The ceiling lights of a modern gym" },
  smoke: { label: "Glowing smoke", description: "Drifting smoke, lit from behind" },
};
export const GLOW_LIGHT_IDS = Object.keys(GLOW_LIGHTS) as GlowLight[];

export function newGlow(over: Partial<BeatGlowLook> = {}): BeatGlowLook {
  return { light: "ring", clap: "tubes", color: "#2390ff", clapColor: "#8a4dff", dropColor: "#ff3b1f", dark: 0.7, power: 1, size: 1, x: 0, y: 0, mono: false, drop: true, pause: true, back: undefined, ...over };
}

/** Ready looks: one tap sets lights, colours and darkness. Size and place stay. */
export const GLOW_LOOKS: { id: string; name: string; look: Partial<BeatGlowLook> }[] = [
  { id: "ring", name: "Neon ring", look: {} },
  { id: "red", name: "Red power", look: { light: "soft", clap: "outline", color: "#ff2415", clapColor: "#ff5a2a", dropColor: "#ff7a1f", dark: 0.8 } },
  { id: "tubes", name: "LED studio", look: { light: "tubes", clap: "soft", color: "#19b7ff", clapColor: "#2f6bff", dropColor: "#a03cff" } },
  { id: "stage", name: "On stage", look: { light: "beams", clap: "soft", color: "#ffb066", clapColor: "#ff8a3c", dropColor: "#ff4a1f", dark: 0.75 } },
  { id: "outline", name: "Purple outline", look: { light: "outline", clap: "soft", color: "#a03cff", clapColor: "#5a2cff", dropColor: "#ff2fa0", dark: 0.8 } },
  { id: "hex", name: "Hexagon gym", look: { light: "hex", clap: "soft", color: "#dfe9ff", clapColor: "#5a8cff", dropColor: "#ff3b1f" } },
  { id: "smoke", name: "Fire smoke", look: { light: "smoke", clap: "ring", color: "#ff5a14", clapColor: "#ffb02e", dropColor: "#ff2a1a", dark: 0.8 } },
  { id: "mono", name: "Black and white", look: { color: "#ff2415", clapColor: "#ff2415", dropColor: "#ff2415", mono: true, dark: 0.75 } },
];
export const withGlowLook = (look: BeatGlowLook, id: string): BeatGlowLook => ({ ...newGlow(GLOW_LOOKS.find((l) => l.id === id)?.look), size: look.size, x: look.x, y: look.y, drop: look.drop, pause: look.pause, power: look.power });

/** Only the look of a layer, without its song. */
export function lookOf(glow: BeatGlowLook): BeatGlowLook {
  const { light, clap, color, clapColor, dropColor, dark, power, size, x, y, mono, drop, pause, back } = glow;
  return { light, clap, color, clapColor, dropColor, dark, power, size, x, y, mono, drop, pause, back: back && { ...back } };
}

export const glowClips = (clips: readonly Clip[]) => clips.filter((c) => c.fx?.kind === "beatGlow" && c.fx.glow);

/* ------------------------------------------------------------------ */
/* The song                                                            */
/* ------------------------------------------------------------------ */

/** The part of the song that is on the timeline. */
function songPart(project: Project): { from: number; to: number } {
  const music = project.clips.filter((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  if (!music.length) return { from: 0, to: project.analysis?.duration ?? 0 };
  return { from: Math.min(...music.map((c) => c.sourceIn)), to: Math.max(...music.map((c) => c.sourceIn + c.duration * (c.speed || 1))) };
}

/** The big moment lasts to the end of its part of the song, at least and at most this long (seconds). */
const DROP_S = [4, 16] as const;

/** The song's beats, each with the light it belongs to. Empty without a song (or before its beats are found). */
export function glowSong(project: Project): BeatGlowSong {
  const a = project.analysis;
  const { from, to } = songPart(project);
  if (!project.audioAssetId || !a) return { assetId: project.audioAssetId ?? "", from: r3(from), hits: [], drop: null };
  const fresh = newSteps();
  const song = songOf({ ...project, steps: { ...fresh, on: "beats", look: { ...fresh.look, words: false } } }, from, to);
  const marks = project.beats;
  let i = 0;
  let before = false;
  const hits = song.hits.map((h) => {
    while (i < marks.length - 1 && Math.abs(marks[i + 1].time - h.t) <= Math.abs(marks[i].time - h.t)) i++;
    const m = marks[i] && Math.abs(marks[i].time - h.t) < 0.1 ? marks[i] : null;
    // Where the instrument isn't known the two lights take turns, starting on the first beat of the bar.
    const clap = m?.inst ? m.inst !== "kick" && !m.bass : m?.bass || m?.downbeat ? false : !before;
    before = clap;
    return { t: h.t, p: h.p, ...(clap && { clap: true }) };
  });
  let drop: BeatGlowSong["drop"] = null;
  if (song.drop != null) {
    const part = a.sections.find((s) => song.drop! + 1 >= s.start && song.drop! + 1 < s.end);
    drop = { from: r3(song.drop), to: r3(song.drop + clamp((part?.end ?? 0) - song.drop, ...DROP_S)) };
  }
  return { assetId: project.audioAssetId, from: r3(from), hits, drop, level: levelsOf(a) };
}

export const LEVEL_HOP = 0.25;
/** The song's loudness, coarse: 1 = its loud parts. */
function levelsOf(a: BeatAnalysis): number[] {
  const { hop, values } = a.energy;
  if (!values.length || !(hop > 0)) return [];
  const top = [...values].sort((x, y) => x - y)[Math.floor(values.length * 0.9)] || 1;
  return Array.from({ length: Math.ceil((values.length * hop) / LEVEL_HOP) }, (_, i) => {
    const part = values.slice(Math.floor((i * LEVEL_HOP) / hop), Math.max(Math.floor((i * LEVEL_HOP) / hop) + 1, Math.floor(((i + 1) * LEVEL_HOP) / hop)));
    return Math.round(clamp(part.reduce((s, v) => s + v, 0) / Math.max(1, part.length) / top, 0, 1) * 100) / 100;
  });
}

/** What the lights of a project depend on. */
const songKey = (p: Project) => {
  const { from, to } = songPart(p);
  return `${p.audioAssetId}|${from.toFixed(2)}|${to.toFixed(2)}`;
};

/**
 * After an edit: the lights follow the beats as they are now, and a layer over the whole reel stays
 * over the whole reel. One the user made shorter keeps its length. `project` itself when nothing changes.
 */
export function syncGlow(project: Project, before: Project): Project {
  const layers = glowClips(project.clips);
  // Taken off by the user: making the reel again doesn't bring it back.
  if (!layers.length) return project.style.glow && glowClips(before.clips).length ? { ...project, style: { ...project.style, glow: null } } : project;
  const was = new Map(glowClips(before.clips).map((c) => [c.id, c]));
  const heard = project.beats !== before.beats || project.analysis !== before.analysis || songKey(project) !== songKey(before);
  const song = heard ? glowSong(project) : null;
  const end = r3(reelEnd(project.clips));
  let changed = false;
  const clips = project.clips.map((c) => {
    const glow = c.fx?.kind === "beatGlow" ? c.fx.glow : undefined;
    if (!glow) return c;
    const old = was.get(c.id);
    let next = c;
    if (song) next = { ...next, fx: { ...next.fx!, glow: { ...next.fx!.glow!, song } } };
    if (glow.whole && old && (Math.abs(old.start - c.start) > 1e-3 || Math.abs(old.duration - c.duration) > 1e-3)) next = { ...next, fx: { ...next.fx!, glow: { ...next.fx!.glow!, whole: false } } };
    else if (glow.whole && end > 0.2 && (c.start !== 0 || Math.abs(c.duration - end) > 1e-3)) next = { ...next, start: 0, duration: end };
    changed ||= next !== c;
    return next;
  });
  return changed ? { ...project, clips } : project;
}

/** Put the look over the span (or the whole reel). A layer already there gets the look instead of a second one on top. */
export function addGlowLayer(project: Project, look: BeatGlowLook, span: { start: number; end: number } | null): { clips: Clip[]; id: string } {
  const start = span?.start ?? 0;
  const end = span?.end ?? reelEnd(project.clips);
  const here = glowClips(project.clips).find((c) => c.start < end - 0.02 && c.start + c.duration > start + 0.02 && !c.locked);
  if (here) return { clips: project.clips.map((c) => (c.id === here.id ? { ...c, label: look.back ? "Backlight" : "Beat Glow", fx: { ...c.fx!, off: false, glow: { ...c.fx!.glow!, ...look, back: look.back } } } : c)), id: here.id };
  const clip = makeClip({
    trackId: TRACK_IDS.light,
    type: "fx",
    start: r3(start),
    duration: r3(Math.max(0.2, end - start)),
    label: look.back ? "Backlight" : "Beat Glow",
    fx: { kind: "beatGlow", intensity: 1, glow: { ...look, whole: !span, song: glowSong(project) } },
  });
  return { clips: [...project.clips, clip], id: clip.id };
}

/* ------------------------------------------------------------------ */
/* How bright, when                                                    */
/* ------------------------------------------------------------------ */

/** Lights that jump on brightly are at least this far apart: never more than three a second, which can hurt people. */
export const FLASH_GAP = 1 / 3;

export interface GlowHit {
  /** Reel second. */
  t: number;
  /** 0..1: how bright. */
  p: number;
  clap: boolean;
  /** Seconds to the next hit. */
  gap: number;
}

export interface GlowScene {
  hits: GlowHit[];
  /** The big moments, reel seconds. `dark`: where the pause before it starts. */
  drops: { from: number; to: number; dark: number }[];
  /** How loud the song is at a reel second, 0..1. */
  loud: (t: number) => number;
}

const scenes = new WeakMap<object, { clips: readonly Clip[]; scene: GlowScene }>();

/** The hits of a layer where the song lies on the timeline now. */
export function glowScene(clip: Clip, clips: readonly Clip[]): GlowScene {
  const glow = clip.fx!.glow!;
  const kept = scenes.get(glow);
  if (kept?.clips === clips) return kept.scene;
  const hits: GlowHit[] = [];
  const drops: GlowScene["drops"] = [];
  const places = songPlaces(glow.song, clips as Clip[], clip.start);
  for (const p of places) {
    const put = (t: number) => p.at + (t - p.from) / p.speed;
    for (const h of glow.song.hits) if (h.t >= p.from - 1e-3 && h.t < p.to - 1e-3) hits.push({ t: put(h.t), p: h.p, clap: !!h.clap, gap: 1 });
    const d = glow.song.drop;
    if (d && glow.drop && d.from >= p.from && d.from < p.to) drops.push({ from: put(d.from), to: put(Math.min(d.to, p.to)), dark: put(d.from) });
  }
  hits.sort((a, b) => a.t - b.t);
  let last: GlowHit | null = null;
  hits.forEach((h, i) => {
    h.gap = (hits[i + 1]?.t ?? h.t + 1) - h.t;
    const big = drops.some((d) => Math.abs(d.from - h.t) < 0.06);
    const near = !!last && h.t - last.t < FLASH_GAP - 1e-3;
    // A faster beat still moves the light, but softly.
    h.p = big ? 1 : near ? 0.12 : 0.5 + 0.5 * h.p;
    if (big && near) last!.p = 0.12;
    if (big || !near) last = h;
  });
  if (glow.pause)
    for (const d of drops) {
      // One beat of darkness: from the last beat before it.
      const beat = hits.filter((h) => h.t < d.from - 0.2).at(-1);
      d.dark = Math.max(d.from - 0.9, beat?.t ?? d.from - 0.5);
    }
  const { level } = glow.song;
  const loud = (t: number) => {
    if (!level?.length) return 1;
    const p = places.find((x) => t >= x.at && t < x.at + (x.to - x.from) / x.speed);
    if (!p) return hits.length ? 0 : 1;
    const i = (p.from + (t - p.at) * p.speed) / LEVEL_HOP - 0.5;
    const v = (n: number) => level[clamp(n, 0, level.length - 1)];
    const a = Math.floor(i);
    return v(a) + (v(a + 1) - v(a)) * (i - a);
  };
  const scene = { hits, drops, loud };
  scenes.set(glow, { clips, scene });
  return scene;
}

/** How bright a light still is `dt` seconds after its hit, 1 → 0. */
export function glowFade(dt: number, gap: number): number {
  if (dt < 0) return 0;
  // On within a frame or two, so it is felt on the beat; then a long soft tail that fits the tempo.
  const on = Math.min(1, 0.55 + dt / 0.07);
  return on * Math.exp(-dt / clamp(gap * 0.45, 0.12, 0.42));
}

export interface GlowState {
  /** 0..1: the light of the kicks, and that of the claps. */
  light: number;
  clap: number;
  /** 0..1: how much of the big moment is on (smoke, outline and its own colour). */
  drop: number;
  /** 0..1: darker still, just before it. */
  pause: number;
  /** 1 = none: the small zoom on the hits of the big moment. */
  zoom: number;
}

/** A light is never quite off between the beats, so one sees where it hangs. */
const REST = 0.07;

export function glowAt(scene: GlowScene, t: number): GlowState {
  const pause = scene.drops.some((d) => t >= d.dark && t < d.from) ? 1 : 0;
  const on = scene.drops.find((d) => t >= d.from && t < d.to);
  if (pause) return { light: 0, clap: 0, drop: 0, pause, zoom: 1 };
  // Without beats the light breathes slowly.
  if (!scene.hits.length) return { light: 0.4 + 0.2 * Math.sin(t * 1.4), clap: REST, drop: 0, pause: 0, zoom: 1 };
  let light = 0;
  let clap = 0;
  let lo = 0;
  let hi = scene.hits.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (scene.hits[mid].t <= t + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo - 1; i >= 0 && t - scene.hits[i].t < 2.5; i--) {
    const h = scene.hits[i];
    const v = h.p * glowFade(t - h.t, h.gap);
    if (h.clap) clap = Math.max(clap, v);
    else light = Math.max(light, v);
  }
  const drop = on ? clamp((on.to - t) / 0.6, 0, 1) : 0;
  return { light: Math.max(REST, light), clap: Math.max(REST, clap), drop, pause: 0, zoom: 1 + 0.045 * drop * Math.max(light, clap * 0.4) };
}
