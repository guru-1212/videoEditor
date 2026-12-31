/**
 * The automatic editing engine ("Generate My Reel").
 *
 * Pipeline:
 *   1. choose the song window (smart trim to the reel length)
 *   2. plan cut points on real beat timestamps, driven by section energy and style pace
 *   3. assign media to slots (best shots on the drop, no back-to-back repeats)
 *   4. choose transitions per cut (music intensity + style + visual continuity)
 *   5. choose motion per clip (energy, image orientation, focal point) → keyframes
 *   6. place beat-reactive FX, colour grade, optional title and the music clip
 *
 * Every decision comes from a seeded RNG, so a seed reproduces the same edit, and
 * independent streams keep regenerating one aspect from disturbing the others.
 */
import { generateTalk } from "./ai-talk";
import { generateSteps } from "./beat-steps";
import { challengePlan, EXERCISE_SECONDS, generateAsk, withSuggestedCuts } from "./ask";
import { challengeVideo, CLOSEUP_SECONDS } from "./challenge";
import { applyFrames, cutView, suggestCut } from "./cuts";
import { findBuildUps, type BuildUp } from "./buildups";
import { SURE, type CamShot } from "./camera-motion";
import { CROP_IDS, CROPS, cropSpec } from "./crops";
import { feelOf, lightsOn, speedOn } from "./feel";
import { applySpeedEdit, type SpeedEdit } from "./speed";
import { planLights } from "./light-plan";
import { hasHighlights, pickMoment, windowStats } from "./highlights";
import { withSpeedOf } from "./keyframes";
import { buildMotionKeyframes, MOTIONS } from "./motion";
import {
  beatPeriodAt,
  energyAt,
  makeClip,
  meanEnergy,
  syntheticBeats,
  TRACK_IDS,
  uid,
} from "./project";
import { Rng } from "./random";
import { bigHitTimes, planBeatHits } from "./beat-recipe";
import { matchReferenceSound, type SoundMatch } from "./reference";
import { hasSubjects, lookOf, subjectFocus } from "./shot-look";
import { matchShots, type MatchPick } from "./shot-match";
import { averageTone, toneMatch, toneOfScore } from "./tone";
import { autoStyle, findStyle, fitToTempo, resolveStyle, styleOf, type CutRecipe, type ReferenceCues, type RefShot, type StylePreset } from "./styles";
import { BASE_TEXT, buildTemplateLayers, getTextTemplate, templateValues } from "./text-templates";
import { lyricClips } from "./lyrics";
import { generateWater } from "./water";
import { TRANSITIONS } from "./transitions";
import type {
  BeatInstrument,
  Asset,
  BeatMarker,
  BuildUpMode,
  Clip,
  ClipEffect,
  ColorAdjust,
  FitMode,
  FxKind,
  GenerationInfo,
  LookId,
  MotionPreset,
  MotionSpec,
  Project,
  StyleId,
  TransitionSpec,
  TransitionType,
} from "./types";
import { ASPECT_RATIOS, DEFAULT_COLOR, DEFAULT_TRANSFORM } from "./types";

export interface GenerateOptions {
  seed: string;
  styleId: StyleId | "auto";
  /** "text": only rebuild the generated text (template words, title); cuts and shots stay. */
  mode: "full" | "section" | "clips" | "text";
  /** Timeline range for mode "section". */
  range?: [number, number];
  /** Clip ids for mode "clips". */
  clipIds?: string[];
  reroll?: { media: boolean; motion: boolean; transition: boolean };
  /** "Simple" template: lay the videos out again instead of keeping the clips as the user cut them. */
  fresh?: boolean;
}

export interface GenerateResult {
  clips: Clip[];
  generation: GenerationInfo;
  warnings: string[];
}

interface TBeat {
  t: number;
  strength: number;
  downbeat: boolean;
  locked: boolean;
  /** On a bass hit (kick / 808). */
  bass?: boolean;
  inst?: BeatInstrument;
  level?: number;
  db?: number;
}

interface TSection {
  start: number;
  end: number;
  label: string;
  energy: number;
}

interface Slot {
  index: number;
  start: number;
  end: number;
  energy: number;
  section: TSection | null;
  sectionStart: boolean;
}

interface Ctx {
  project: Project;
  assets: Record<string, Asset>;
  style: StylePreset;
  styleId: StyleId;
  seed: string;
  songStart: number;
  songEnd: number;
  duration: number;
  beats: TBeat[];
  sections: TSection[];
  frameAR: number;
  pool: Asset[];
  /** How many times each pooled asset is used (from the media bin's 1×/2×/3×/★), only when some differ from 1. */
  uses: Map<string, number> | null;
  stars: Set<string>;
  intensity: number;
  sigTransitions: TransitionType[];
  sigMotions: MotionPreset[];
  look: LookId;
  energyLo: number;
  energyHi: number;
  /** Typical brightness / colourfulness / warmth of the media, for colour matching (null = off). */
  colorRef: { b: number; c: number; w: number } | null;
  /** Reel templates: the moment the edit builds towards (the drop, or a bar ~⅓ in). */
  reveal: number | null;
  /**
   * The song is the template's reference song: the reference's cuts (how each shot changed) and
   * effects at the same moments, covering [start, end] of the reel. Null otherwise.
   */
  cues: {
    cuts: { t: number; kind: ReferenceCues["cuts"][number]["kind"] }[];
    fx: { t: number; kind: FxKind }[];
    start: number;
    end: number;
    reveal: number | null;
    /** Timeline time − reference time. */
    shift: number;
  } | null;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/* ------------------------------------------------------------------ */
/* Context                                                             */
/* ------------------------------------------------------------------ */

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * p)))];
}

/**
 * The photos and videos Generate will match to a reference reel's shots but hasn't looked at for
 * people yet (empty: no matching, or all done). Only templates whose shots were looked at match.
 */
export function footageToDescribe(project: Project, assets: Record<string, Asset>): Asset[] {
  const st = project.style;
  if (st.matchShots === false || (st.orderMode !== "smart" && st.orderMode !== "library") || st.presetId === "auto") return [];
  const style = findStyle(st.presetId, st.custom);
  if (!style?.shots?.some((s) => s.look) || style.continuous) return [];
  return mediaPool(project, assets).filter((a) => !hasSubjects(a.subjects));
}

export function mediaPool(project: Project, assets: Record<string, Asset>): Asset[] {
  const usable = project.media
    .map((m) => ({ m, a: assets[m.assetId] }))
    .filter(({ a }) => a && a.status === "ready" && (a.kind === "image" || a.kind === "video"));
  const selected = usable.filter(({ m }) => m.selected);
  return (selected.length ? selected : usable).map(({ a }) => a!);
}

/** Times each photo/video is used: 1–3 from the media bin, ★ = 3. Null when all are used once. */
export function mediaUses(project: Project, pool: Asset[]): { uses: Map<string, number> | null; stars: Set<string> } {
  const ids = new Set(pool.map((a) => a.id));
  const uses = new Map<string, number>();
  const stars = new Set<string>();
  let any = false;
  for (const m of project.media) {
    if (!ids.has(m.assetId)) continue;
    const n = m.star ? 3 : clamp(Math.round(m.uses ?? 1), 1, 3);
    if (m.star) stars.add(m.assetId);
    if (n !== 1) any = true;
    uses.set(m.assetId, n);
  }
  return { uses: any ? uses : null, stars };
}

/**
 * The part of the song a full Generate uses: the reference's part for a template copied from a
 * reel with this song, as long as the videos for "Continue video", otherwise the reel length.
 */
function fullSongWindow(project: Project, pool: Asset[], style: StylePreset, same: SoundMatch | null, wholeSecs = continueLength(pool, style)): { start: number; end: number } {
  const a = project.analysis!;
  if (same && project.style.songStart == null) {
    // The part of the song the reference used.
    return { start: r3(clamp(same.offset, 0, Math.max(0, a.duration - 1))), end: r3(Math.min(a.duration, same.offset + style.cues!.duration)) };
  }
  // "Simple": the videos decide the length, to the end (no snapping to a beat).
  if (style.whole) {
    const len = wholeSecs;
    const { start } = chooseSongWindow({ ...project, style: { ...project.style, reelLength: Math.max(1, len) } });
    return { start, end: r3(Math.min(a.duration, start + len)) };
  }
  // "Continue video": as much song as the videos last (all of it at most: the song plays once).
  const cont = project.style.orderMode === "continue" ? continueLength(pool, style) : 0;
  // An exact copy left at the reel's own length gets as long as all its shots take on this song.
  const all = !cont && style.exact && style.cues && style.recipe?.pattern && project.style.reelLength === Math.round(style.cues.duration) ? [...style.recipe.pattern.intro, ...style.recipe.pattern.main] : null;
  const fit = all ? (all.reduce((x, y) => x + y, 0) * 60) / (a.bpm ?? 120) + (project.beats[0]?.time ?? 0) : 0;
  const len = cont ? Math.max(2, cont) : fit >= 2 ? Math.round(fit * 100) / 100 : null;
  return chooseSongWindow(len ? { ...project, style: { ...project.style, reelLength: len } } : project);
}

/**
 * The part of the song the next full Generate will use, worked out the same way (style chosen
 * by the same seed). The Beat FX step's preview plays exactly this part, so its hits match the reel.
 */
export function plannedSongWindow(project: Project, assets: Record<string, Asset>, seed = project.style.seed): { start: number; end: number } {
  if (project.ask) {
    project = { ...project, media: askMedia(project, assets), style: { ...project.style, orderMode: "continue" } };
    const plan = challengePlan(project, assets);
    if (plan) {
      project = { ...project, media: plan.media };
      assets = plan.assets;
    }
  }
  assets = cutView(project.media, assets)?.assets ?? assets;
  const a = project.analysis;
  if (!a || !project.audioAssetId) return { start: 0, end: 0 };
  const values = a.energy.values;
  const meanE = values.length ? values.reduce((x, y) => x + y, 0) / values.length : 0.5;
  const bpm = a.bpm ?? 120;
  const styleId: StyleId = project.style.presetId === "auto" ? autoStyle(bpm, meanE, seed) : project.style.presetId;
  const pool = mediaPool(project, assets);
  const style = holdPhotos(project, pool, fitToTempo(resolveStyle(styleId, seed, project.style.custom), bpm));
  const same = style.exact && style.cues ? matchReferenceSound(style.cues, a) : null;
  return fullSongWindow(project, pool, style, same);
}

/** "Backlight": the photos share the length that was asked for (what the videos leave of it). */
function holdPhotos(project: Project, pool: Asset[], style: StylePreset): StylePreset {
  const photos = pool.filter((a) => a.kind === "image").length;
  if (!style.whole || !project.style.glow?.back || !photos) return style;
  const asked = Math.min(typeof project.style.reelLength === "number" ? project.style.reelLength : Infinity, (project.audioAssetId && project.analysis?.duration) || 15);
  const videos = continueLength(pool.filter((a) => a.kind !== "image"), style);
  return { ...style, photoSecs: r3(Math.max(Math.min(3, asked), (asked - videos) / photos)) };
}

/** Pick the best window of the song for the requested reel length. */
export function chooseSongWindow(project: Project): { start: number; end: number } {
  const a = project.analysis;
  if (!a) return { start: 0, end: 0 };
  const D = a.duration;
  const len = project.style.reelLength === "full" ? D : Math.min(project.style.reelLength, D);
  const beats = project.beats;
  const snapEnd = (s: number, e: number) => {
    const before = beats.filter((b) => b.time <= e + 0.05 && b.time > s + len * 0.8);
    const last = before[before.length - 1];
    return last && e - last.time < 0.6 ? last.time : e;
  };
  if (project.style.songStart != null) {
    const s = clamp(project.style.songStart, 0, Math.max(0, D - 1));
    return { start: s, end: snapEnd(s, Math.min(D, s + len)) };
  }
  if (len >= D - 0.5) return { start: 0, end: D };
  // The song as is: from its beginning (only the end is cut, on a beat).
  if (project.style.songPart !== "best") return { start: 0, end: snapEnd(0, Math.min(D, len)) };

  const downs = beats.filter((b) => b.downbeat).map((b) => b.time);
  const cands = (downs.length ? downs : beats.map((b) => b.time)).filter((t) => t + len <= D + 0.01);
  if (!cands.length) return { start: 0, end: Math.min(D, len) };
  const sectionStarts = a.sections.slice(1).map((s) => s);
  let best = cands[0];
  let bestScore = -Infinity;
  for (const s of cands) {
    let score = meanEnergy(a, s, s + len);
    const drop = sectionStarts.find((sec) => sec.start >= s + len * 0.08 && sec.start <= s + len * 0.45 && sec.energy >= 0.6);
    if (drop) score += 0.25;
    if (sectionStarts.some((sec) => Math.abs(sec.start - s) < 0.3)) score += 0.12;
    score -= Math.max(0, 0.3 - meanEnergy(a, s, s + 2)) * 1.2;
    if (s < 0.5) score += 0.03; // slight preference for natural song starts
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return { start: best, end: snapEnd(best, best + len) };
}

function buildContext(project: Project, assets: Record<string, Asset>, opts: GenerateOptions): { ctx: Ctx; warnings: string[] } {
  const warnings: string[] = [];
  const pool = mediaPool(project, assets);
  if (!pool.length) throw new Error("Add at least one image or video to generate a reel.");

  const a = project.analysis;
  const hasMusic = !!(project.audioAssetId && a && a.duration > 0);
  if (project.audioAssetId && !a) throw new Error("The music is still being analysed. Try again in a moment.");

  const values = a?.energy.values ?? [];
  const bpm = a?.bpm ?? 120;
  const meanE = values.length ? values.reduce((x, y) => x + y, 0) / values.length : 0.5;
  const styleId: StyleId = opts.styleId === "auto" ? autoStyle(bpm, meanE, opts.seed) : opts.styleId;
  // A reference template counts in the song's beats, in half or double time when the tempos differ a lot.
  // New motion or transitions asked for by hand on "Simple" clips: it has none of its own to pick from.
  const asked = opts.mode === "clips" && styleOf(styleId, project.style.custom).whole;
  const style = holdPhotos(project, pool, fitToTempo(resolveStyle(asked ? "trending" : styleId, opts.seed, project.style.custom), bpm));
  // Only photos: another length asked for is laid out anew.
  if (project.style.glow?.back && pool.every((a) => a.kind === "image")) opts = { ...opts, fresh: true };
  // "Simple": how long the reel is. Clips already on the timeline (with the cuts made by hand) stay.
  const row = rowEnd(project);
  const wholeSecs = opts.mode !== "full" && row ? row : keepsRow(project, styleId, opts) ? row + continueLength(notOnRow(project, pool), style) : continueLength(pool, style);
  // The reference's own song: copy its edit at the same moments of the song.
  const same = hasMusic && style.exact && style.cues ? matchReferenceSound(style.cues, a!) : null;

  let songStart = 0;
  let songEnd: number;
  let markers: BeatMarker[];
  if (hasMusic) {
    // Keep the existing window when only part of the edit is regenerated.
    if (opts.mode !== "full" && project.generation) {
      songStart = project.generation.songStart;
      songEnd = project.generation.songEnd;
    } else {
      const w = fullSongWindow(project, pool, style, same, wholeSecs);
      songStart = w.start;
      songEnd = w.end;
    }
    markers = project.beats.length ? project.beats : syntheticBeats(a!.duration, a!.bpm || 120);
    if (!project.beats.length) warnings.push("No beats were detected; using an even grid.");
  } else {
    const len =
      style.whole
        ? r3(wholeSecs)
        : project.style.orderMode === "continue"
        ? Math.round(clamp(continueLength(pool, style), 2, 600))
        : typeof project.style.reelLength === "number"
          ? project.style.reelLength
          : Math.round(clamp(pool.length * 1.8, 6, 60));
    songEnd = len;
    markers = syntheticBeats(len, 120);
    warnings.push(style.whole ? "No song: your video keeps its own sound, without beat effects." : "No music: using a 120 BPM grid.");
  }
  let duration = r3(songEnd - songStart);
  if (style.whole) {
    // The videos run on when the song is shorter.
    duration = r3(wholeSecs);
    if (hasMusic && opts.mode === "full" && duration > songEnd - songStart + 0.5) warnings.push("The song is shorter than your video: the last part has no music.");
  }

  const beats: TBeat[] = markers
    .filter((m) => m.time >= songStart - 1e-3 && m.time <= songEnd + 1e-3)
    .map((m) => ({ t: r3(m.time - songStart), strength: m.strength, downbeat: m.downbeat, locked: m.locked, bass: !!m.bass, inst: m.inst, level: m.level, db: m.db }));

  const sections: TSection[] = (a?.sections ?? [])
    .filter((s) => s.end > songStart && s.start < songEnd)
    .map((s) => ({ start: Math.max(0, s.start - songStart), end: Math.min(duration, s.end - songStart), label: s.label, energy: s.energy }));

  // Visual signature: a small palette of transitions/motions this reel favours.
  const sig = new Rng(`${opts.seed}::signature`);
  const takeWeighted = <T extends string>(w: Partial<Record<T, number>>, n: number): T[] => {
    const out: T[] = [];
    for (let i = 0; i < n; i++) {
      const k = sig.weighted(w, out);
      if (!k || out.includes(k)) break;
      out.push(k);
    }
    return out;
  };
  const { w: fw, h: fh } = ASPECT_RATIOS[project.settings.aspectRatio];
  const ctx: Ctx = {
    project,
    assets,
    style,
    styleId,
    seed: opts.seed,
    songStart,
    songEnd,
    duration,
    beats,
    sections,
    frameAR: fw / fh,
    pool,
    ...mediaUses(project, pool),
    intensity: clamp((project.style.intensity ?? 1) * feelOf(project.style).intensity, 0.4, 1.6),
    sigTransitions: takeWeighted(style.transitions, sig.int(2, 4)),
    sigMotions: takeWeighted(style.motions, sig.int(3, 5)),
    // The user's own filter wins. Otherwise: a copied reel grade is put on each clip (copiedTone),
    // so a look on top would colour it twice.
    look:
      project.style.look && project.style.look !== "auto"
        ? project.style.look
        : style.tone && project.style.autoColor !== false
          ? "none"
          : ((sig.weighted(style.looks) as LookId | null) ?? "none"),
    energyLo: percentile(values, 0.1),
    energyHi: Math.max(percentile(values, 0.95), percentile(values, 0.1) + 0.05),
    colorRef: colorReference(project, pool),
    reveal: null,
    cues: null,
  };
  if (same) {
    ctx.cues = placeCues(ctx, style.cues!, same.offset - songStart);
    if (ctx.cues) warnings.push("Same song as the template's reel: its cuts are copied at the same moments.");
  }
  if (ctx.cues) ctx.reveal = ctx.cues.reveal;
  else if (patternOn(ctx)) ctx.reveal = patternReveal(ctx);
  else if (style.recipe) ctx.reveal = revealTime(ctx);
  return { ctx, warnings };
}

/**
 * The reference's cuts and effects on this reel's timeline (`shift` = timeline time − reference
 * time). Cuts that sat on the reference's beat are locked to this song's beat (or half beat), so
 * they land on it exactly. Null when hardly any of the reference falls in the reel.
 */
export function placeCues(ctx: Pick<Ctx, "beats" | "duration">, cues: ReferenceCues, shift: number): Ctx["cues"] {
  const grid: number[] = [];
  ctx.beats.forEach((b, i) => {
    grid.push(b.t);
    const n = ctx.beats[i + 1];
    if (n) grid.push((b.t + n.t) / 2);
  });
  const lock = (t: number) => {
    let best = t;
    let bd = 0.06;
    for (const g of grid) {
      const d = Math.abs(g - t);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  };
  const inside = (t: number) => t > 0.1 && t < ctx.duration - 0.1;
  const cuts = cues.cuts
    .map((c) => ({ t: r3(c.onBeat ? lock(c.t + shift) : c.t + shift), kind: c.kind }))
    .filter((c) => inside(c.t))
    .filter((c, i, all) => i === 0 || c.t - all[i - 1].t > 0.08);
  const end = Math.min(ctx.duration, cues.duration + shift);
  if (end - Math.max(0, shift) < Math.min(3, ctx.duration * 0.5)) return null;
  // The reveal is one of the copied cuts.
  let reveal: number | null = null;
  if (cues.reveal != null) {
    const want = cues.reveal + shift;
    for (const c of cuts) if (Math.abs(c.t - want) < 0.15 && (reveal == null || Math.abs(c.t - want) < Math.abs(reveal - want))) reveal = c.t;
  }
  return {
    cuts,
    fx: cues.fx.map((f) => ({ t: r3(f.t + shift), kind: f.kind })).filter((f) => inside(f.t)),
    start: Math.max(0, shift),
    end,
    reveal,
    shift,
  };
}

/**
 * The moment a reel template builds towards: the song's drop when it comes soon enough (in the
 * first 70% of the reel and within 12 s, so a held "before" never drags), otherwise the bar start
 * nearest a third of the way in (2–8 s).
 */
export function revealTime(ctx: Pick<Ctx, "duration" | "beats" | "sections">): number | null {
  if (ctx.duration < 3) return null;
  const drop = firstDrop(ctx);
  if (drop != null && drop >= Math.min(1.5, ctx.duration * 0.15) && drop <= Math.min(ctx.duration * 0.7, 12)) {
    // Land exactly on the beat nearest the section change.
    const near = ctx.beats.filter((b) => Math.abs(b.t - drop) <= 0.3);
    return near.length ? near.reduce((best, b) => (Math.abs(b.t - drop) < Math.abs(best.t - drop) ? b : best)).t : drop;
  }
  const target = clamp(ctx.duration * 0.33, 2, 8);
  const inRange = ctx.beats.filter((b) => b.t >= 1 && b.t <= ctx.duration - 1.5);
  const downs = inRange.filter((b) => b.downbeat);
  const cands = (downs.length ? downs : inRange).map((b) => b.t);
  if (!cands.length) return r3(target);
  return cands.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best), cands[0]);
}

/**
 * Where an exact copy changes gear on another song: simply after the intro shots, so the copy
 * starts with the reel's first shot and every shot keeps its own move and transition. Only a
 * "hold the first shot until the drop" reel moves it to the song's drop. Null when the reel
 * doesn't change gear.
 */
function patternReveal(ctx: Pick<Ctx, "duration" | "beats" | "sections" | "style">): number | null {
  if (ctx.style.recipe?.holdIntro) return revealTime(ctx);
  const intro = ctx.style.recipe?.pattern?.intro ?? [];
  if (!intro.length || ctx.beats.length < 2) return null;
  // Counted on the song's half beats, like the cuts themselves (patternTimeline).
  const half = Math.round(intro.reduce((a, b) => a + b, 0) * 2);
  const i = Math.floor(half / 2);
  const beat = ctx.beats[i];
  const next = ctx.beats[i + 1];
  if (!beat || (half % 2 && !next)) return null;
  const after = half % 2 ? (beat.t + next.t) / 2 : beat.t;
  return after < ctx.duration - 0.5 ? r3(after) : null;
}

/* ------------------------------------------------------------------ */
/* Colour matching                                                     */
/* ------------------------------------------------------------------ */

/** Warm (+) or cool (−) cast of a hex colour, −1..1. */
function warmth(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return 0;
  return (parseInt(m[1], 16) - parseInt(m[3], 16)) / 255;
}

function median(values: number[]): number {
  return percentile(values, 0.5);
}

function colorReference(project: Project, pool: Asset[]): Ctx["colorRef"] {
  if (project.style.autoColor === false) return null;
  const scored = pool.filter((a) => a.score);
  if (scored.length < 2) return null;
  return {
    b: median(scored.map((a) => a.score!.brightness)),
    c: median(scored.map((a) => a.score!.colorfulness)),
    w: median(scored.map((a) => warmth(a.score!.dominant))),
  };
}

/**
 * Nudge a clip towards the reel's typical brightness, saturation and white balance so shots from
 * different phones and light look like one edit. Small, capped corrections: it evens things out,
 * it doesn't grade.
 */
export function matchColor(ref: Ctx["colorRef"], asset: Asset, brightness?: number): ColorAdjust {
  const out = { ...DEFAULT_COLOR };
  const s = asset.score;
  if (!ref || !s) return out;
  const b = brightness ?? s.brightness;
  const dead = (v: number) => (Math.abs(v) < 0.03 ? 0 : r3(v));
  out.brightness = dead(clamp((clamp(ref.b, 0.4, 0.56) - b) * 0.9, -0.2, 0.25));
  out.saturation = dead(clamp((ref.c - s.colorfulness) * 0.5, -0.15, 0.2));
  out.temperature = dead(clamp((ref.w - warmth(s.dominant)) * 0.8, -0.15, 0.15));
  return out;
}

/** Energy at a timeline time, rescaled to the song's own dynamic range (0..1). */
function E(ctx: Ctx, t0: number, t1?: number): number {
  const a = ctx.project.analysis;
  if (!a) return 0.6;
  const raw = t1 == null ? energyAt(a, t0 + ctx.songStart) : meanEnergy(a, t0 + ctx.songStart, t1 + ctx.songStart);
  return clamp((raw - ctx.energyLo) / (ctx.energyHi - ctx.energyLo), 0, 1);
}

function beatPeriod(ctx: Ctx, t: number): number {
  return beatPeriodAt(ctx.beats.map((b) => ({ time: b.t })), t, 0.5);
}

const strongCache = new WeakMap<Ctx["beats"], number>();

/**
 * Is the cut at `t` on a big beat (a bar start or one of the strongest ~40% of beats)? Small
 * beats get a clean cut; transitions are kept for the big ones. No beat nearby (no music, an
 * even grid) counts as big so those edits keep their transitions.
 */
export function isBigBeat(ctx: Pick<Ctx, "beats">, t: number): boolean {
  let best: Ctx["beats"][number] | null = null;
  for (const b of ctx.beats) if (Math.abs(b.t - t) <= 0.1 && (!best || Math.abs(b.t - t) < Math.abs(best.t - t))) best = b;
  if (!best) return true;
  if (best.downbeat || best.locked || best.bass) return true;
  let thr = strongCache.get(ctx.beats);
  if (thr === undefined) {
    const s = ctx.beats.map((b) => b.strength).sort((a, b) => a - b);
    thr = s.length ? s[Math.floor(s.length * 0.6)] : 0;
    strongCache.set(ctx.beats, thr);
  }
  return best.strength >= thr;
}

/* ------------------------------------------------------------------ */
/* Cut planning                                                        */
/* ------------------------------------------------------------------ */

const patternCache = new WeakMap<Ctx, number[]>();

/**
 * A reference template's shots laid on this song, shot for shot, over the whole reel: counted in
 * the song's half beats from the reveal, the intro pattern backwards (so it ends on the reveal)
 * and the main pattern forwards, each repeated as needed. Without a reveal, from the first beat.
 */
export function patternTimeline(ctx: Pick<Ctx, "beats" | "duration" | "reveal" | "style">): number[] {
  const p = ctx.style.recipe?.pattern;
  const beats = ctx.beats.map((b) => b.t);
  if (!p?.main.length || beats.length < 2) return [];
  // The grid in half beats, carried on past the last beat at its pace.
  const at = (i: number): number => {
    const k = Math.floor(i / 2);
    const n = beats.length;
    const beat = (j: number) => (j < n ? beats[j] : beats[n - 1] + (j - n + 1) * (beats[n - 1] - beats[n - 2]));
    if (k < 0) return beats[0] + (i / 2) * (beats[1] - beats[0]);
    return i % 2 === 0 ? beat(k) : (beat(k) + beat(k + 1)) / 2;
  };
  const steps = (v: number) => Math.max(1, Math.round(v * 2));
  const nearestIdx = (t: number) => {
    let best = 0;
    for (let i = 0; i <= beats.length * 2; i++) if (Math.abs(at(i) - t) < Math.abs(at(best) - t)) best = i;
    return best;
  };
  const out: number[] = [];
  const end = ctx.duration;
  let fwdIdx: number;
  let fwdSeq: number[];
  if (ctx.reveal != null) {
    const r = nearestIdx(ctx.reveal);
    out.push(at(r));
    const back = p.intro.length ? p.intro : p.main;
    for (let i = r, k = back.length - 1; ; k = (k - 1 + back.length) % back.length) {
      i -= steps(back[k]);
      const t = at(i);
      if (t <= 0.15) break;
      out.push(t);
    }
    fwdIdx = r;
    fwdSeq = p.main;
  } else {
    fwdIdx = Math.max(0, nearestIdx(0));
    fwdSeq = [...p.intro, ...p.main];
  }
  // Forward: play the sequence once, then keep repeating the main pattern.
  const introLen = fwdSeq.length - p.main.length;
  for (let i = fwdIdx, k = 0; k < 4000; k++) {
    const v = k < fwdSeq.length ? fwdSeq[k] : p.main[(k - introLen) % p.main.length];
    i += steps(v);
    const t = at(i);
    if (t >= end - 0.15) break;
    out.push(t);
  }
  return out.map(r3).sort((x, y) => x - y);
}

/** Cut points of a gap from the template's pattern (plus any beat the user locked). */
function patternGapCuts(ctx: Ctx, gapStart: number, gapEnd: number): number[] {
  let all = patternCache.get(ctx);
  if (!all) {
    all = patternTimeline(ctx);
    patternCache.set(ctx, all);
  }
  const locked = ctx.beats.filter((b) => b.locked).map((b) => b.t);
  const half = beatPeriod(ctx, gapStart) * 0.5;
  const inner = [...all.filter((t) => !locked.some((l) => Math.abs(l - t) < half)), ...locked]
    .filter((t) => t > gapStart + 0.2 && t < gapEnd - 0.2)
    .sort((x, y) => x - y);
  return [r3(gapStart), ...inner.map(r3), r3(gapEnd)];
}

/**
 * Templates from a reel cut to its pattern of shots, beat for beat: with "Exact" on, and always in
 * "Continue video" (the footage plays in order, so the reference's rhythm is what is copied).
 */
function patternOn(ctx: Pick<Ctx, "style" | "project">): boolean {
  return !!ctx.style.recipe?.pattern?.main.length && (!!ctx.style.exact || ctx.project.style.orderMode === "continue");
}

/** Plan cut points in [gapStart, gapEnd]. Returns boundaries including both ends. */
export function planCuts(ctx: Ctx, gapStart: number, gapEnd: number, rng: Rng): number[] {
  const { style } = ctx;
  const recipe = style.recipe;
  if (patternOn(ctx)) return patternGapCuts(ctx, gapStart, gapEnd);
  const every = ctx.project.style.cutEvery;
  if (typeof every === "number") return everyNBeats(ctx, gapStart, gapEnd, every);
  // Templates count shots in beats; the shortest shot sets how close cuts may come.
  const shortestBeats = recipe ? Math.min(recipe.intro[0], recipe.main[0]) : 0;
  const minLen = recipe ? Math.max(0.25, (shortestBeats - 0.5) * beatPeriod(ctx, gapStart)) : Math.max(0.28, style.pace.min * 0.9);
  const cuts = [r3(gapStart)];
  if (gapEnd - gapStart < minLen * 1.2) return [r3(gapStart), r3(gapEnd)];
  // Templates with half-beat shots may also cut halfway between two beats.
  const halfBeats: TBeat[] =
    recipe && shortestBeats < 1
      ? ctx.beats.slice(1).map((b, i) => ({ t: r3((ctx.beats[i].t + b.t) / 2), strength: Math.min(b.strength, ctx.beats[i].strength) * 0.5, downbeat: false, locked: false }))
      : [];

  /** Shot length (s) wanted at `pos`, its bounds, from the style's pace or the template's beats. */
  const paceAt = (pos: number, e: number) => {
    if (recipe) {
      const period = beatPeriod(ctx, pos);
      const [bMin, bMax] = ctx.reveal != null && pos < ctx.reveal - 0.05 ? recipe.intro : recipe.main;
      const loud = clamp(0.5 + (e - 0.5) * style.energyResponse * 1.6, 0, 1);
      const beats = clamp((bMax - (bMax - bMin) * loud) / ctx.intensity, bMin, bMax);
      // Half a beat of slack each way, so a shot that starts between beats still finds its beat.
      return { min: Math.max(0.25, (bMin - 0.5) * period), target: beats * period * rng.range(0.95, 1.05), max: (bMax + 0.5) * period };
    }
    let target = style.pace.target * (1 - style.energyResponse * (e - 0.5) * 1.3);
    target = clamp(target / ctx.intensity, style.pace.min, style.pace.max) * rng.range(0.85, 1.15);
    return { min: minLen, target, max: Math.max(style.pace.max, target * 1.6) };
  };

  const userRecipe = ctx.project.style.beatRecipe;
  const forced = [
    ...ctx.sections.map((s) => s.start),
    ...ctx.beats.filter((b) => b.locked).map((b) => b.t),
    // "Cut on the big hits": every big hit changes the clip (spaced so shots don't get too short).
    ...(userRecipe?.cutBig ? bigHitTimes(ctx.beats, userRecipe, Math.max(minLen * 1.4, 0.7)) : []),
    ...(ctx.reveal != null ? [ctx.reveal] : []),
  ]
    .map((t) => {
      // Snap section boundaries to the nearest beat.
      let best = t;
      let bd = Math.max(0.3, beatPeriod(ctx, t) * 0.6);
      for (const b of ctx.beats) {
        if (Math.abs(b.t - t) <= bd) {
          bd = Math.abs(b.t - t);
          best = b.t;
        }
      }
      return best;
    })
    .filter((t) => t > gapStart + minLen * 0.8 && t < gapEnd - minLen * 0.8)
    .sort((a, b) => a - b);

  let pos = gapStart;
  for (let guard = 0; guard < 4000 && gapEnd - pos > minLen * 1.2; guard++) {
    const e = E(ctx, pos, Math.min(gapEnd, pos + 2));
    const pace = paceAt(pos, e);
    const target = pace.target;
    const maxLen = pace.max;
    const nextForced = forced.find((f) => f > pos + minLen * 0.6);
    const lo = pos + pace.min;
    let hi = Math.min(pos + maxLen, gapEnd);
    const forcedInReach = nextForced != null && nextForced <= pos + maxLen * 1.15;
    if (forcedInReach) hi = Math.min(hi, nextForced!);

    const cands: { t: number; strength: number; downbeat: boolean; boost: number }[] = [...ctx.beats, ...halfBeats]
      .filter((b) => b.t >= lo - 1e-6 && b.t <= hi + 1e-6 && b.t < gapEnd - 1e-6)
      .map((b) => ({ t: b.t, strength: b.strength, downbeat: b.downbeat, boost: b.locked ? 25 : 1 }));
    if (forcedInReach && !cands.some((c) => Math.abs(c.t - nextForced!) < 1e-3)) {
      cands.push({ t: nextForced!, strength: 1, downbeat: true, boost: 25 });
    } else if (forcedInReach) {
      for (const c of cands) if (Math.abs(c.t - nextForced!) < 1e-3) c.boost = 25;
    }

    let next: number;
    // Templates always cut on a beat: with none in reach, take the next one.
    const nextBeat = recipe && !cands.length ? ctx.beats.find((b) => b.t >= lo - 1e-6 && b.t < gapEnd - minLen * 0.75) : undefined;
    if (nextBeat) {
      next = nextBeat.t;
    } else if (!cands.length) {
      next = Math.min(gapEnd, pos + target);
    } else {
      const scores = cands.map((c) => {
        const d = c.t - pos;
        const fit = Math.exp(-Math.pow((d - target) / (target * 0.45), 2)) + 0.02;
        const q = 1 + style.beatSync * ((c.downbeat ? 1.5 : 0) + c.strength * 1.2);
        return Math.pow(fit * q, 1 + style.beatSync * 1.5) * c.boost;
      });
      next = cands[rng.weightedIndex(scores)].t;
    }
    if (gapEnd - next < minLen * 0.75) next = gapEnd;
    if (next <= pos + 1e-3) next = Math.min(gapEnd, pos + target);
    cuts.push(r3(next));
    pos = next;
  }
  const last = cuts[cuts.length - 1];
  if (Math.abs(last - gapEnd) > 1e-3) {
    if (gapEnd - last < minLen * 0.6 && cuts.length > 1) cuts[cuts.length - 1] = r3(gapEnd);
    else cuts.push(r3(gapEnd));
  }
  return cuts;
}

/**
 * Fixed pace chosen by the user: a cut on every n-th beat, plus on every beat they placed or
 * locked themselves (those always cut, and the count starts again there).
 */
export function everyNBeats(ctx: Ctx, gapStart: number, gapEnd: number, n: number): number[] {
  const cuts = [r3(gapStart)];
  const minLen = 0.2;
  let count = 0;
  for (const b of ctx.beats) {
    if (b.t <= gapStart + minLen || b.t >= gapEnd - minLen) continue;
    count++;
    if (b.locked || count >= n) {
      cuts.push(r3(b.t));
      count = 0;
    }
  }
  cuts.push(r3(gapEnd));
  return cuts;
}

/**
 * One take: every video plays in one piece. Each media item gets one stretch of the gap (a fair
 * share, never longer than the video itself, photos 2–4 s), and changes land on a downbeat.
 * Returns the cut points and the media for each stretch.
 */
export function planContinuous(ctx: Ctx, gapStart: number, gapEnd: number, rng: Rng): { cuts: number[]; media: Asset[] } {
  const mode = ctx.project.style.orderMode;
  const order = mode === "shuffle" ? rng.shuffle(ctx.pool) : ctx.pool.slice();
  const len = gapEnd - gapStart;
  const share = len / Math.max(1, order.length);
  const maxFor = (a: Asset) => (a.kind === "video" ? Math.max(0.5, a.duration ?? 4) : 4);
  const downs = ctx.beats.filter((b) => b.downbeat).map((b) => b.t);
  const cuts = [r3(gapStart)];
  const media: Asset[] = [];
  let pos = gapStart;
  for (let k = 0; gapEnd - pos > 0.05 && k < 400; k++) {
    const asset = order[k % order.length];
    const most = maxFor(asset);
    let end: number;
    if (gapEnd - pos <= most + 1e-3 && (order.length === 1 || k >= order.length - 1 || gapEnd - pos < 2)) {
      end = gapEnd; // the rest fits in this item
    } else {
      const want = Math.min(most, asset.kind === "video" ? Math.max(share, 2) : clamp(share, 2, 4));
      end = Math.min(gapEnd, pos + want);
      // Change on a downbeat close to the planned point, without running past the footage.
      const period = beatPeriod(ctx, end);
      const near = downs.filter((d) => d > pos + 1 && d <= pos + most + 1e-3 && Math.abs(d - end) <= period * 2);
      if (near.length) end = near.reduce((best, d) => (Math.abs(d - end) < Math.abs(best - end) ? d : best), near[0]);
      if (gapEnd - end < 1 && gapEnd - pos <= most + 1e-3) end = gapEnd; // don't leave a sliver
    }
    media.push(asset);
    cuts.push(r3(end));
    pos = end;
  }
  return { cuts, media };
}

/* ------------------------------------------------------------------ */
/* Media order "Continue video"                                        */
/* ------------------------------------------------------------------ */

/** How long a photo shows in "Continue video": about one of the style's shots. */
const photoSecs = (style: StylePreset) => style.photoSecs ?? clamp(style.pace.target * 1.2, 1, 3);

/** Seconds of reel the media wants when every video plays to its end. */
export function continueLength(pool: Asset[], style: StylePreset): number {
  return pool.reduce((s, a) => s + (a.kind === "video" ? Math.max(0.5, a.duration ?? 4) : photoSecs(style)), 0);
}

/** Where "Continue video" is: the item being placed and how much of its reel time is used. */
export interface ContinueState {
  item: number;
  done: number;
  /** Reel seconds per second of video: always 1 (every video plays straight on, nothing skipped). */
  ratio: number;
}

export function continueState(): ContinueState {
  // The videos always play straight on, never with parts skipped to fit: with a song shorter
  // than them the reel ends with the song (the rest can be brought in on the timeline: delete
  // a part and the video after it moves up, the rest of the video filling the end).
  return { item: 0, done: 0, ratio: 1 };
}

/**
 * The best start for a `len`-second piece of a video inside [p0, p1] (in order through the
 * video). With no room to choose it starts at p0, so the pieces join up: the video plays on.
 */
function startInPart(asset: Asset, p0: number, p1: number, len: number): number {
  const V = asset.duration ?? 0;
  const lo = clamp(p0, 0, Math.max(0, V - len));
  const hi = clamp(Math.min(p1, V) - len, lo, Math.max(lo, V - len));
  if (hi - lo < 0.1 || !hasHighlights(asset.highlights)) return r3(lo);
  let best = lo;
  let bestV = -Infinity;
  for (let s = lo; s <= hi + 1e-6; s += 0.1) {
    const st = windowStats(asset.highlights, s, s + len);
    const v = st.score - 0.25 * asset.highlights.scenes.filter((t) => t > s + 0.12 && t < s + len - 0.12).length;
    if (v > bestV) {
      bestV = v;
      best = s;
    }
  }
  return r3(best);
}

/**
 * "Continue video" for one stretch of the main row: each video from start to end, cut on the
 * beats, then the next item. The cut between two videos lands on the last beat the footage
 * reaches. When the song is shorter than the videos the reel ends with the song, the videos
 * still played straight on (no part skipped).
 */
export function planContinueGap(ctx: Ctx, a: number, b: number, rng: Rng, st: ContinueState): { cuts: number[]; media: Asset[]; timings: { sourceIn: number; speed: number }[] } {
  const cuts = [r3(a)];
  const media: Asset[] = [];
  const timings: { sourceIn: number; speed: number }[] = [];
  // Where a new item may start: on a beat, or with a reference template on its pattern's cuts.
  const beats = patternOn(ctx) ? patternGapCuts(ctx, a, b).slice(1, -1) : ctx.beats.map((x) => x.t);
  let pos = a;
  for (let guard = 0; b - pos > 0.15 && st.item < ctx.pool.length && guard < 2000; guard++) {
    const asset = ctx.pool[st.item];
    if (asset.kind !== "video") {
      const want = pos + photoSecs(ctx.style);
      const near = beats.filter((t) => t > pos + 0.4 && t <= b).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0];
      const end = near == null || b - near < 0.4 ? b : near;
      cuts.push(r3(end));
      media.push(asset);
      timings.push({ sourceIn: 0, speed: 1 });
      st.item++;
      st.done = 0;
      pos = end;
      continue;
    }
    const V = Math.max(0.5, asset.duration ?? 4);
    const share = V * st.ratio;
    const target = pos + (share - st.done);
    let end: number;
    if (target >= b - 0.3) end = b;
    else {
      const before = beats.filter((t) => t > pos + 0.3 && t <= target + 0.05);
      const after = beats.find((t) => t > pos + 0.3 && t <= b);
      end = before.length ? before[before.length - 1] : (after ?? target);
    }
    const whole = !!ctx.project.style.onePiece;
    if (whole && end < b) end = strongEnd(ctx, pos, target) ?? end;
    const sub = whole ? [pos, end] : planCuts(ctx, pos, end, rng);
    for (let i = 0; i < sub.length - 1; i++) {
      const len = sub[i + 1] - sub[i];
      const into = st.done + (sub[i] - pos); // reel seconds into this video's share
      const sourceIn = startInPart(asset, (into * V) / share, ((into + len) * V) / share, len);
      cuts.push(r3(sub[i + 1]));
      media.push(asset);
      timings.push({ sourceIn, speed: sourceIn + len > V + 0.01 ? r3(Math.max(0.5, (V - sourceIn) / len)) : 1 });
    }
    st.done += end - pos;
    // Done with this video (a few tenths left over are dropped rather than a sliver later).
    if (whole || end < b - 1e-3 || st.done >= share - 0.35) {
      st.item++;
      st.done = 0;
    }
    pos = end;
  }
  return { cuts, media, timings };
}

const onRow = (project: Project) => project.clips.filter((c) => c.trackId === TRACK_IDS.main);
const rowEnd = (project: Project) => Math.max(0, ...onRow(project).map((c) => c.start + c.duration));
/** Media of the reel that has no clip on the timeline yet. */
const notOnRow = (project: Project, pool: Asset[]) => pool.filter((a) => !onRow(project).some((c) => c.assetId === a.id));
/** Making a "Simple" reel again keeps the clips as the user cut them; only the guided setup starts over. */
const keepsRow = (project: Project, styleId: StyleId, opts: GenerateOptions) =>
  opts.mode === "full" && !opts.fresh && !!styleOf(styleId, project.style.custom).whole && project.generation?.styleId === styleId && onRow(project).length > 0;

/** "Simple": every video from its first to its last second in one piece, then the next one. */
function planWhole(ctx: Ctx, a: number, b: number, st: ContinueState): { cuts: number[]; media: Asset[]; timings: { sourceIn: number; speed: number }[] } {
  const plan = { cuts: [r3(a)], media: [] as Asset[], timings: [] as { sourceIn: number; speed: number }[] };
  for (let pos = a; st.item < ctx.pool.length && b - pos > 0.02; ) {
    const asset = ctx.pool[st.item];
    const left = continueLength([asset], ctx.style) - st.done;
    const len = Math.min(left, b - pos);
    plan.media.push(asset);
    plan.timings.push({ sourceIn: asset.kind === "video" ? r3(st.done) : 0, speed: 1 });
    pos += len;
    plan.cuts.push(r3(pos));
    if (len < left - 0.02) st.done += len;
    else {
      st.item++;
      st.done = 0;
    }
  }
  return plan;
}

/**
 * Where a video that plays in one piece ends: a downbeat (else the strongest beat) in the last
 * 0.6 s of its footage, so the next one comes in on a hit and hardly any of the cut is lost.
 */
function strongEnd(ctx: Pick<Ctx, "beats">, pos: number, target: number): number | null {
  const near = ctx.beats.filter((x) => x.t > pos + 0.5 && x.t >= target - 0.6 && x.t <= target + 0.05);
  const rank = (x: TBeat) => (x.downbeat ? 1 : 0) + x.strength;
  return near.length ? near.reduce((a, c) => (rank(c) >= rank(a) ? c : a)).t : null;
}

/** Cut points (and, for one-take styles, the media) for a stretch of the main track. */
function planGap(ctx: Ctx, a: number, b: number, rng: Rng): { cuts: number[]; media?: Asset[] } {
  if (ctx.style.continuous) return planContinuous(ctx, a, b, rng);
  // The reference's own song: its cuts, at the same moments (past the reference's end, its pattern).
  if (ctx.cues) {
    const cuts = [r3(a), ...ctx.cues.cuts.map((c) => c.t).filter((t) => t > a + 0.15 && t < b - 0.15)];
    const last = cuts[cuts.length - 1];
    if (b - Math.max(last, ctx.cues.end) > 1) cuts.push(...planCuts(ctx, last, b, rng).slice(1));
    else cuts.push(r3(b));
    return { cuts };
  }
  // Before → after: the first shot holds from the start until the reveal.
  const r = ctx.reveal;
  if (ctx.style.recipe?.holdIntro && r != null && a < 0.01 && r > a + 1 && r < b - 0.5) {
    return { cuts: [r3(a), ...planCuts(ctx, r, b, rng)] };
  }
  return { cuts: planCuts(ctx, a, b, rng) };
}

function slotsFromCuts(ctx: Ctx, cuts: number[], indexOffset = 0): Slot[] {
  const slots: Slot[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = cuts[i];
    const end = cuts[i + 1];
    const section = ctx.sections.find((s) => start >= s.start - 0.15 && start < s.end) ?? null;
    slots.push({
      index: indexOffset + i,
      start,
      end,
      energy: E(ctx, start, end),
      section,
      sectionStart: ctx.sections.some((s) => s.start > 0.05 && Math.abs(s.start - start) < 0.15) || (ctx.reveal != null && Math.abs(ctx.reveal - start) < 0.05),
    });
  }
  return slots;
}

/* ------------------------------------------------------------------ */
/* Media assignment                                                    */
/* ------------------------------------------------------------------ */

function assetAR(a: Asset): number {
  const w = a.width ?? 1;
  const h = a.height ?? 1;
  const rot = Math.abs(a.rotation ?? 0) % 180 === 90;
  return rot ? h / w : w / h;
}

/**
 * Media order when the user set how many times each photo/video is used (1×/2×/3×/★).
 * Each item gets its count (fewer, dropping the weakest singles first, when the reel has fewer
 * shots; the whole set repeated when it has more). Repeats come in later "passes", so the
 * copies of one photo are spread out instead of back to back.
 */
function countedSequence(ctx: Ctx, pool: Asset[], n: number, rng: Rng, mode: string, score: (a: Asset) => number): Asset[] {
  const count = new Map(pool.map((a) => [a.id, ctx.uses?.get(a.id) ?? 1]));
  const total = () => [...count.values()].reduce((s, v) => s + v, 0);
  // Too many: drop the weakest plain (1×, unstarred) items, then trim the biggest counts.
  if (total() > n) {
    const plain = pool.filter((a) => count.get(a.id) === 1 && !ctx.stars.has(a.id)).sort((x, y) => score(x) - score(y));
    for (const a of plain) {
      if (total() <= n) break;
      count.delete(a.id);
    }
    while (total() > n) {
      const [id] = [...count.entries()].sort((x, y) => y[1] - x[1] || (ctx.stars.has(x[0]) ? 1 : 0) - (ctx.stars.has(y[0]) ? 1 : 0))[0];
      if (count.get(id)! <= 1) count.delete(id);
      else count.set(id, count.get(id)! - 1);
    }
  }
  const items = pool.filter((a) => count.has(a.id));
  // One round of every item at its count, each copy near its evenly spaced spot in the round
  // (a 3× photo near the start, middle and end), never the same one twice in a row if avoidable.
  const seq: Asset[] = [];
  while (seq.length < n && items.length) {
    const order = mode === "library" ? items : rng.shuffle(items);
    const L = order.reduce((s, a) => s + count.get(a.id)!, 0);
    const used = new Map<string, number>();
    for (let k = 0; k < L; k++) {
      const last = seq[seq.length - 1]?.id;
      let best: Asset | null = null;
      let bestAt = Infinity;
      for (let i = 0; i < order.length; i++) {
        const a = order[i];
        const c = count.get(a.id)!;
        const u = used.get(a.id) ?? 0;
        if (u >= c || (a.id === last && items.length > 1)) continue;
        const at = ((u + 0.5) * L) / c + i * 1e-3;
        if (at < bestAt) {
          best = a;
          bestAt = at;
        }
      }
      const pick: Asset = best ?? order.find((a) => (used.get(a.id) ?? 0) < count.get(a.id)!)!;
      used.set(pick.id, (used.get(pick.id) ?? 0) + 1);
      seq.push(pick);
    }
  }
  return seq.slice(0, n);
}

function assignMedia(ctx: Ctx, slots: Slot[], rng: Rng, avoid: { before?: string; after?: string } = {}): Asset[] {
  let pool = ctx.pool.slice();
  const mode = ctx.project.style.orderMode;
  if (mode === "shuffle") pool = rng.shuffle(pool);
  const n = slots.length;
  const score = (a: Asset) => a.score?.overall ?? 0.5;

  let seq: Asset[] = [];
  if (ctx.uses) {
    seq = countedSequence(ctx, pool, n, rng, mode, score);
  } else if (pool.length >= n) {
    if (pool.length > n) {
      if (mode === "shuffle") pool = pool.slice(0, n);
      else {
        // Keep the best n, preserving library order.
        const keep = new Set([...pool].sort((x, y) => score(y) - score(x)).slice(0, n).map((a) => a.id));
        pool = pool.filter((a) => keep.has(a.id));
      }
    }
    seq = pool.slice(0, n);
  } else {
    // Fewer assets than slots: cycle, reshuffling each pass and never repeating back to back.
    let pass = pool.slice();
    while (seq.length < n) {
      for (const a of pass) {
        if (seq.length >= n) break;
        seq.push(a);
      }
      pass = rng.shuffle(pool);
      // With only two items the same one may come twice in a row (a repeated photo gets a new
      // crop, see repeatCrops), so the order stays shuffled instead of strictly alternating.
      if (pool.length > 2 && pass[0].id === seq[seq.length - 1].id) pass.push(pass.shift()!);
    }
  }

  // Starred photos/videos go on the strongest moments (the drop, chorus starts), in any order mode.
  if (ctx.stars.size && n >= 3) {
    const heroSlots = slots
      .map((s, i) => ({ i, w: s.energy + (s.sectionStart ? 0.5 : 0) }))
      .sort((x, y) => y.w - x.w)
      .map((x) => x.i);
    const starIdx = seq.map((a, i) => (ctx.stars.has(a.id) ? i : -1)).filter((i) => i >= 0);
    const placed = new Set<number>();
    for (const src of starIdx) {
      const target = heroSlots.find((h) => !placed.has(h) && !ctx.stars.has(seq[h].id) && seq[h - 1]?.id !== seq[src].id && seq[h + 1]?.id !== seq[src].id);
      if (target == null) break;
      if (heroSlots.indexOf(target) > Math.max(2, Math.round(n * 0.3))) break; // only real highlights
      [seq[target], seq[src]] = [seq[src], seq[target]];
      placed.add(target);
    }
  }

  // Smart: put the strongest shots on high-energy moments (drops, chorus starts).
  if (mode === "smart" && n >= 4 && !ctx.uses && ctx.pool.some((a) => a.score)) {
    const heroSlots = slots
      .map((s, i) => ({ i, w: s.energy + (s.sectionStart ? 0.5 : 0) }))
      .sort((x, y) => y.w - x.w)
      .slice(0, Math.max(1, Math.round(n * 0.2)))
      .map((x) => x.i);
    const ranked = seq.map((a, i) => ({ a, i })).sort((x, y) => score(y.a) - score(x.a));
    heroSlots.forEach((slotIdx, k) => {
      const src = ranked[k]?.i;
      if (src == null || src === slotIdx) return;
      [seq[slotIdx], seq[src]] = [seq[src], seq[slotIdx]];
    });
  }

  // Before → after: the held first shot is the first item in the media list (the "before").
  if (ctx.style.recipe?.holdIntro && mode !== "shuffle" && n > 0 && slots[0].start < 0.01) {
    const first = ctx.pool[0];
    const j = seq.findIndex((a) => a.id === first.id);
    if (j > 0) [seq[0], seq[j]] = [seq[j], seq[0]];
    else if (j < 0) seq[0] = first;
  }

  // Two items: the same one may repeat (with a new crop), but never three times running.
  if (ctx.pool.length === 2) {
    for (let i = 2; i < seq.length; i++) {
      if (seq[i].id === seq[i - 1].id && seq[i].id === seq[i - 2].id) seq[i] = ctx.pool.find((a) => a.id !== seq[i].id)!;
    }
  }

  // Fix adjacent duplicates (including neighbours outside the regenerated range).
  for (let i = 0; i < seq.length && ctx.pool.length > 2; i++) {
    const prev = i === 0 ? avoid.before : seq[i - 1].id;
    const next = i === seq.length - 1 ? avoid.after : undefined;
    if (seq[i].id === prev || seq[i].id === next) {
      const alt = ctx.pool.filter((a) => a.id !== prev && a.id !== next && a.id !== seq[i + 1]?.id);
      if (alt.length) seq[i] = rng.pick(alt);
    }
  }
  return seq;
}

/* ------------------------------------------------------------------ */
/* Transitions                                                         */
/* ------------------------------------------------------------------ */

function chooseTransition(
  ctx: Ctx,
  rng: Rng,
  prev: { slot: Slot; motion?: MotionPreset; transition?: TransitionType | null; halfIn: number } | null,
  slot: Slot,
  /** The reference shot this one is an exact copy of. */
  copied?: RefShot,
): TransitionSpec | null {
  const { style } = ctx;
  if (style.whole) return null;
  if (!prev) {
    // Gentle fade-in from black for calm styles.
    if (style.transitionRate >= 0.55 && slot.energy < 0.6 && rng.chance(0.6)) {
      return { type: "crossfade", duration: r3(clamp(beatPeriod(ctx, 0) * 1.5, 0.3, Math.min(1.2, (slot.end - slot.start) * 0.8))), easing: "easeOut" };
    }
    return null;
  }
  const prevDur = prev.slot.end - prev.slot.start;
  const dur = slot.end - slot.start;
  const minDur = Math.min(prevDur, dur);
  // An exact copy of a reel: each shot comes in the way it did there.
  if (copied) return refTransition(ctx, copied, prevDur - prev.halfIn, dur, slot);
  // Same song as the reference: the shot changes the way it did there.
  const cue = ctx.cues?.cuts.find((c) => Math.abs(c.t - slot.start) < 0.02);
  if (cue) return cueTransition(ctx, rng, cue.kind, prevDur - prev.halfIn, dur, slot);
  // Small beats: a clean cut. Transitions go on the big beats (and where the song changes).
  const big = isBigBeat(ctx, slot.start);
  if (!big && !slot.sectionStart) return null;
  let p = style.transitionRate * (slot.sectionStart ? 1.7 : 1.35) * (minDur < 0.45 ? 0.35 : 1);
  if (Object.keys(style.transitions).length === 0) p = 0;
  if (!rng.chance(Math.min(0.95, p))) return null;

  const energyJump = slot.energy - prev.slot.energy;
  const e = Math.max(slot.energy, E(ctx, Math.max(0, slot.start - 0.3), slot.start + 0.3));
  const prevDir = prev.motion ? MOTIONS[prev.motion]?.direction : undefined;
  const weights: Partial<Record<TransitionType, number>> = {};
  for (const [k, w0] of Object.entries(style.transitions) as [TransitionType, number][]) {
    const info = TRANSITIONS[k];
    let w = w0 * (ctx.sigTransitions.includes(k) ? 3 : 0.35);
    w *= Math.max(0.1, 1.25 - Math.abs(info.energy - e) * 0.9);
    if (slot.sectionStart) w *= energyJump > 0.15 ? 1 + info.energy * 2 : energyJump < -0.15 ? 1 + (1 - info.energy) * 2 : 1;
    if (k === prev.transition) w *= 0.15;
    if (prevDir && info.direction === prevDir) w *= 2.2;
    weights[k] = w;
  }
  const type = rng.weighted(weights);
  if (!type || type === "cut") return null;
  const info = TRANSITIONS[type];
  let d = info.beats * beatPeriod(ctx, slot.start) * style.transitionLength * rng.range(0.85, 1.15);
  const half = Math.min(d / 2, dur * 0.45, prevDur - prev.halfIn - 0.04);
  d = half * 2;
  if (d < 0.12) return null;
  return { type, duration: r3(d), easing: info.easing, intensity: r3(clamp(0.7 + e * 0.5, 0.6, 1.2)) };
}

/** A copied shot's own way in, at its own length (scaled to this song's beat). */
function refTransition(ctx: Ctx, shot: RefShot, prevRoom: number, dur: number, slot: Slot): TransitionSpec | null {
  if (shot.transition === "cut") return null;
  const info = TRANSITIONS[shot.transition];
  if (!info) return null;
  const refBpm = ctx.style.recipe?.refBpm;
  const beat = beatPeriod(ctx, slot.start);
  const len = shot.transitionLen ? shot.transitionLen * (ctx.cues || !refBpm ? 1 : (beat * refBpm) / 60) : info.beats * beat * ctx.style.transitionLength;
  const half = Math.min(len / 2, dur * 0.45, prevRoom - 0.04);
  if (half * 2 < 0.1) return null;
  return { type: shot.transition, duration: r3(half * 2), easing: info.easing, intensity: r3(clamp(0.7 + slot.energy * 0.5, 0.6, 1.2)) };
}

/** The transition for a reference cut: a plain cut stays a cut; the rest keep their kind. */
function cueTransition(ctx: Ctx, rng: Rng, kind: ReferenceCues["cuts"][number]["kind"], prevRoom: number, dur: number, slot: Slot): TransitionSpec | null {
  if (kind === "cut") return null;
  const whips = (["whipLeft", "whipRight", "zoomBlur"] as TransitionType[]).filter((t) => (ctx.style.transitions[t] ?? 0) > 0);
  const type: TransitionType =
    kind === "dissolve" ? "crossfade" : kind === "flashCut" ? "flash" : kind === "whip" ? (whips.length ? rng.pick(whips) : "whipLeft") : kind;
  const info = TRANSITIONS[type];
  const half = Math.min((info.beats * beatPeriod(ctx, slot.start) * ctx.style.transitionLength) / 2, dur * 0.45, prevRoom - 0.04);
  if (half * 2 < 0.12) return null;
  const e = slot.energy;
  return { type, duration: r3(half * 2), easing: info.easing, intensity: r3(clamp(0.7 + e * 0.5, 0.6, 1.2)) };
}

/* ------------------------------------------------------------------ */
/* Motion                                                              */
/* ------------------------------------------------------------------ */

const QUICK: MotionPreset[] = ["centerZoom", "zoomIn", "beatPulse", "elasticPop", "shake", "none", "dynamicScale", "zoomOut"];
const ROTATING: MotionPreset[] = ["rotateCW", "rotateCCW", "tilt", "perspective", "rotate3D"];

function chooseMotion(ctx: Ctx, rng: Rng, slot: Slot, asset: Asset, fit: FitMode, prev: MotionPreset | undefined): MotionPreset {
  const { style } = ctx;
  if (style.whole) return "none";
  const dur = slot.end - slot.start;
  const isVideo = asset.kind === "video";
  const ar = assetAR(asset);
  const wider = ar > ctx.frameAR * 1.3;
  const taller = ar < ctx.frameAR / 1.3;
  const weights: Partial<Record<MotionPreset, number>> = {};
  const levels = { low: 0.2, mid: 0.55, high: 0.9 };
  // The feel leans the choice (and brings in moves the style doesn't list, like squeeze).
  const feel = feelOf(ctx.project.style).motions;
  const pool: Partial<Record<MotionPreset, number>> = { ...style.motions };
  const vals = Object.values(style.motions).filter((v): v is number => (v ?? 0) > 0);
  const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 1;
  for (const [m, f] of Object.entries(feel) as [MotionPreset, number][]) if (!(pool[m] ?? 0) && f >= 0.9) pool[m] = mean * 0.3 * f;
  for (const [m, w0] of Object.entries(pool) as [MotionPreset, number][]) {
    const info = MOTIONS[m];
    if (!info) continue;
    let w = w0 * (ctx.sigMotions.includes(m) ? 2.5 : 0.5) * (feel[m] ?? 1);
    if (isVideo && !info.video) w = 0;
    w *= Math.max(0.15, 1.2 - Math.abs(levels[info.energy] - slot.energy) * 0.9);
    if (m === prev) w *= 0.1;
    if (dur < 0.6 && !QUICK.includes(m)) w *= 0.15;
    // Long shots usually shouldn't pulse; one-take styles are the exception (the pulse IS the edit).
    if (dur > 3 && !style.continuous && (m === "beatPulse" || m === "shake")) w *= 0.4;
    if (ROTATING.includes(m)) w *= style.rotationIntensity > 0 ? 0.5 + style.rotationIntensity : 0;
    if (fit === "cover" && wider) w *= m === "panLeft" || m === "panRight" || m === "driftH" ? 2.5 : m === "panUp" || m === "panDown" ? 0.4 : 1;
    if (fit === "cover" && taller) w *= m === "panUp" || m === "panDown" || m === "driftV" ? 2.5 : m === "panLeft" || m === "panRight" ? 0.4 : 1;
    if (fit === "blur") w *= m === "kenBurns" || m === "zoomIn" || m === "zoomOut" ? 1.5 : m.startsWith("pan") ? 0.5 : 1;
    if ((prev === "panLeft" && m === "panRight") || (prev === "panRight" && m === "panLeft")) w *= 1.5;
    weights[m] = w;
  }
  return rng.weighted(weights) ?? (isVideo ? "zoomIn" : "kenBurns");
}

/**
 * Templates from a reference reel: which reference shot a slot copies, by position. On the
 * reference's own song, the shot playing at that moment; otherwise counted from the reveal (the
 * main shots repeat after it, the intro shots end on it), or from the start without a reveal.
 * `starts` are the starts of every shot on the main row, sorted.
 */
function refIndexFor(ctx: Ctx, slot: Slot, starts: number[]): number | null {
  const n = ctx.style.shots?.length || ctx.style.camera?.shots.length || 0;
  if (!n) return null;
  const at = (k: number) => ((k % n) + n) % n;
  const mid = (slot.start + slot.end) / 2;
  if (ctx.cues && ctx.style.cues && mid < ctx.cues.end) {
    const refT = mid - ctx.cues.shift;
    return at(ctx.style.cues.cuts.filter((c) => c.t <= refT).length);
  }
  const before = (t: number) => starts.filter((s) => s < t - 0.02).length;
  const r = ctx.reveal;
  const from = ctx.style.shotReveal ?? ctx.style.camera?.reveal ?? null;
  if (r != null && from != null) {
    if (slot.start >= r - 0.02) {
      const main = n - from;
      const j = before(slot.start) - before(r);
      return at(main > 0 ? from + (j % main) : j);
    }
    const j = before(r) - before(slot.start) - 1; // 0: the shot just before the reveal
    return at(from > 0 ? from - 1 - (j % from) : -1 - j);
  }
  return at(before(slot.start));
}

/* ------------------------------------------------------------------ */
/* Clip construction                                                   */
/* ------------------------------------------------------------------ */

interface Built {
  clip: Clip;
  motion: MotionPreset;
  /** The reference shot's move, when the motion is copied from it. */
  path?: CamShot;
}

function fitFor(ctx: Ctx, rng: Rng, asset: Asset): FitMode {
  const ar = assetAR(asset);
  const mismatch = Math.max(ar / ctx.frameAR, ctx.frameAR / ar);
  // "Backlight": the room is black anyway, so a wide video is made bigger instead of small in the middle.
  if (ctx.project.style.glow?.back && ctx.style.whole) return "cover";
  if (mismatch > 1.5 && rng.chance(ctx.style.blurFill)) return "blur";
  return "cover";
}

/**
 * "Backlight": a wide video in a tall reel. Filling the frame would cut the person at the sides, and
 * the whole width would make them small. The room is black anyway, so: as big as the person with some air
 * fits, with the shoulders in the middle (the compositor fades the picture's own edges into the black).
 */
function aroundPerson(ctx: Ctx, asset: Asset, from: number, to: number): { x: number; scale: number } | null {
  if (!ctx.project.style.glow?.back || !ctx.style.whole || !hasSubjects(asset.subjects)) return null;
  const wide = assetAR(asset) / ctx.frameAR;
  if (wide <= 1.01 || lookOf(asset.subjects.samples, from, to).framing === "none") return null;
  const seen = asset.subjects.samples.filter((s) => s.box && (asset.kind !== "video" || (s.t >= from - 0.5 && s.t <= to + 0.5)));
  if (!seen.length) return null;
  const at = (list: number[], k: number) => list.sort((a, b) => a - b)[Math.round((list.length - 1) * k)];
  const middle = at(seen.map((s) => (s.kp && s.kp[0] >= 0 && s.kp[2] >= 0 ? (s.kp[0] + s.kp[2]) / 2 : (s.box![0] + s.box![2]) / 2)), 0.5);
  // The found points lie inside the body: half as much again for cloth, hair and air.
  const half = Math.max(middle - at(seen.map((s) => s.box![0]), 0.2), at(seen.map((s) => s.box![2]), 0.8) - middle);
  const scale = r3(clamp(1 / (wide * Math.max(0.05, half * 2 * 1.5)), 0.66, 1));
  const room = Math.max(0, (wide * scale - 1) / 2);
  return { x: r3(clamp((0.5 - middle) * wide * scale, -room, room)), scale };
}

const videoCursor = new Map<string, number>();
/** Source ranges of each video already used in the current generation. */
const usedRanges = new Map<string, [number, number][]>();

function videoTiming(ctx: Ctx, rng: Rng, asset: Asset, dur: number, energy = 0.5): { sourceIn: number; speed: number; luma?: number } {
  const V = asset.duration ?? 0;
  let speed = r3(rng.range(ctx.style.videoSpeed[0], ctx.style.videoSpeed[1]));
  if (V <= 0) return { sourceIn: 0, speed };
  let need = dur * speed;
  if (need > V) {
    speed = r3(Math.max(0.5, V / dur));
    need = dur * speed;
    return { sourceIn: 0, speed };
  }
  // Best moments: an interesting, single-shot stretch whose movement suits the music.
  if (ctx.project.style.smartMoments !== false && hasHighlights(asset.highlights)) {
    const used = usedRanges.get(asset.id) ?? [];
    // Moving forward through the video keeps its story in order (most visible with one video).
    const after = ctx.project.style.orderMode === "shuffle" ? undefined : used[used.length - 1]?.[1];
    const pick = pickMoment(asset.highlights, V, need, energy, used, (w) => rng.weightedIndex(w), after);
    used.push([pick.start, pick.start + need]);
    usedRanges.set(asset.id, used);
    return { sourceIn: pick.start, speed, luma: pick.luma };
  }
  const key = `${ctx.seed}:${asset.id}`;
  let cursor = videoCursor.get(key);
  if (cursor == null || cursor + need > V) cursor = rng.range(0, Math.max(0, Math.min(V * 0.3, V - need)));
  videoCursor.set(key, cursor + need);
  return { sourceIn: r3(cursor), speed };
}

/**
 * The colour grade of the reel a template was made from: one adjustment for the whole reel (what
 * turns the user's average picture into the reel's), on top of evening the shots out. The same for
 * every clip, so no photo gets a colour cast of its own.
 */
function copiedGrade(ctx: Pick<Ctx, "style" | "pool" | "project">): ColorAdjust | null {
  if (!ctx.style.tone || ctx.project.style.autoColor === false) return null;
  const from = averageTone(ctx.pool.filter((a) => a.score).map((a) => toneOfScore(a.score!)));
  return from ? toneMatch(from, ctx.style.tone) : null;
}

function graded(own: ColorAdjust, grade: ColorAdjust | null): ColorAdjust {
  if (!grade) return own;
  // Evening the shots out at half strength: at full strength it undoes part of the copied colour.
  const add = (k: "brightness" | "contrast" | "saturation" | "temperature") => r3(clamp(own[k] * 0.5 + grade[k], -0.75, 0.75));
  return { ...own, brightness: add("brightness"), contrast: add("contrast"), saturation: add("saturation"), temperature: add("temperature"), fade: grade.fade };
}

/** Average brightness of a stretch of a video (for colour matching), when it was measured. */
function lumaAt(asset: Asset, from: number, len: number): number | undefined {
  return hasHighlights(asset.highlights) ? r3(windowStats(asset.highlights, from, from + len).luma) : undefined;
}

function motionKeyframes(ctx: Ctx, clip: Clip, preset: MotionPreset, rng: Rng, nextHalf: number, path?: CamShot) {
  if (preset === "copied" && path) {
    // The reference shot's own move, over the clip (it holds its first pose through the transition in).
    const asset = clip.assetId ? ctx.assets[clip.assetId] : undefined;
    // A person already moving a lot (a set, a walk) gets a gentler copy, so the two don't add up.
    const busy = asset?.kind === "video" && hasSubjects(asset.subjects) ? lookOfClip(clip, asset).act : 0;
    const spec: MotionSpec = {
      preset,
      intensity: r3(clamp(ctx.intensity * (asset?.kind === "video" ? 0.6 : 1) * (1 - 0.35 * busy), 0.2, 1.6)),
      ...focusFor(clip, asset),
      path: { keys: path.keys, shake: path.shake, conf: path.conf, tags: path.tags },
    };
    clip.motion = spec;
    clip.keyframes = withSpeedOf(buildMotionKeyframes(spec, { duration: clip.duration }), clip.keyframes);
    if (path.shake >= 0.15 && !clip.effects.some((e) => e.type === "shake")) clip.effects.push({ id: uid("fx"), type: "shake", enabled: true, amount: r3(Math.min(1, path.shake)) });
    return;
  }
  const halfIn = clip.transitionIn ? clip.transitionIn.duration / 2 : 0;
  const span = clip.duration + halfIn + nextHalf;
  const asset = clip.assetId ? ctx.assets[clip.assetId] : undefined;
  const isZoom = preset.includes("oom") || preset === "kenBurns" || preset === "beatPulse" || preset === "dynamicScale";
  const intensity = r3(
    clamp(
      ctx.style.motionIntensity * (0.8 + 0.4 * E(ctx, clip.start, clip.start + clip.duration)) * ctx.intensity * rng.range(0.85, 1.15) * (isZoom ? ctx.style.zoomIntensity : 1),
      0.2,
      1.6,
    ),
  );
  const easing = rng.pick(ctx.style.motionEasing);
  const beats = ctx.beats.filter((b) => b.t > clip.start - halfIn && b.t < clip.start + clip.duration + nextHalf).map((b) => b.t - (clip.start - halfIn));
  const spec = {
    preset,
    intensity,
    easing: preset === "zoomIn" || preset === "zoomOut" || preset.startsWith("pan") ? easing : undefined,
    ...focusFor(clip, asset),
  };
  const kfs = buildMotionKeyframes(spec, { duration: span, beats, seed: `${ctx.seed}:${clip.id}` });
  // Shift so the motion also runs through the transition handles.
  if (halfIn > 0) for (const list of Object.values(kfs)) for (const k of list ?? []) k.t = r3(k.t - halfIn);
  clip.motion = spec;
  clip.keyframes = withSpeedOf(kfs, clip.keyframes);
}

/** The part of its source a clip shows, in source seconds. */
const sourceSpan = (clip: Clip): [number, number] => [clip.sourceIn, clip.sourceIn + clip.duration * (clip.speed || 1)];

function lookOfClip(clip: Clip, asset: Asset) {
  return lookOf(asset.subjects!.samples, ...(asset.kind === "video" ? sourceSpan(clip) : ([0, 0] as [number, number])));
}

/** Where zooms aim: at the person in the part of the footage the clip shows, else the picture's most detailed area. */
function focusFor(clip: Clip, asset: Asset | undefined): { focusX?: number; focusY?: number } {
  const at = asset ? subjectFocus(asset.subjects, ...(asset.kind === "video" ? sourceSpan(clip) : ([0, 0] as [number, number]))) : null;
  return at ? { focusX: at.x, focusY: at.y } : { focusX: asset?.score?.focusX, focusY: asset?.score?.focusY };
}

/**
 * Templates from a reference reel whose shots were looked at for people: the footage for each slot,
 * chosen by how much it looks like the reference shot (null: matching doesn't apply, as before).
 * "As I ordered" keeps the user's order and only picks the part of each video.
 */
function matchFor(ctx: Ctx, slots: Slot[], refIdx: (number | null)[], assigned: Asset[], rng: Rng): MatchPick[] | null {
  const shots = ctx.style.shots;
  if (ctx.project.style.matchShots === false || !shots?.some((s) => s.look) || ctx.style.continuous) return null;
  const mode = ctx.project.style.orderMode;
  if (mode !== "smart" && mode !== "library") return null;
  // Nothing measured yet: the reel is made as before.
  if (!ctx.pool.some((a) => hasSubjects(a.subjects))) return null;
  const [s0, s1] = ctx.style.videoSpeed;
  const ms = slots.map((s, i) => ({
    dur: s.end - s.start,
    speed: r3(rng.range(s0, s1)),
    weight: s.energy + (s.sectionStart ? 0.5 : 0) + (ctx.reveal != null && Math.abs(s.start - ctx.reveal) < 0.05 ? 1 : 0),
    look: refIdx[i] != null ? (shots[refIdx[i]!]?.look ?? null) : null,
  }));
  return matchShots(ms, ctx.pool, { order: mode === "library" || ctx.uses ? assigned : undefined, stars: ctx.stars, used: usedRanges });
}

function clipEffects(ctx: Ctx, rng: Rng, energy: number): ClipEffect[] {
  const out: ClipEffect[] = [];
  for (const [type, p] of Object.entries(ctx.style.clipEffects) as [ClipEffect["type"], number][]) {
    if (rng.chance(p * (type === "motionBlur" ? 0.5 + energy : 1))) {
      out.push({ id: uid("fx"), type, enabled: true, amount: r3(type === "motionBlur" ? 0.5 + energy * 0.4 : rng.range(0.3, 0.7)) });
    }
  }
  return out;
}

function buildMainClips(
  ctx: Ctx,
  slots: Slot[],
  rng: Rng,
  neighbours: { prev: Clip | null; next: Clip | null },
  media?: Asset[],
  /** Where each video slot starts in its video and how fast it plays ("Continue video"). */
  timings?: { sourceIn: number; speed: number }[],
): Built[] {
  // Every shot start on the main row (this batch and the clips kept around it), for copied moves.
  const lo = slots[0]?.start ?? 0;
  const hi = slots[slots.length - 1]?.end ?? 0;
  const starts = [
    ...ctx.project.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media" && (c.start < lo - 0.02 || c.start >= hi - 0.02)).map((c) => c.start),
    ...slots.map((s) => s.start),
  ].sort((a, b) => a - b);
  const refIdx = slots.map((s) => refIndexFor(ctx, s, starts));

  const assigned = assignMedia(ctx, slots, rng.fork("media"), { before: neighbours.prev?.assetId, after: neighbours.next?.assetId });
  const fixed = media && media.length === slots.length ? media : null;
  // Templates from a reel: each shot gets the footage that looks like it.
  const matched = fixed ? null : matchFor(ctx, slots, refIdx, assigned, rng.fork("match"));
  const assets = fixed ?? matched?.map((m) => m.asset) ?? assigned;
  const tRng = rng.fork("transitions");
  const mRng = rng.fork("motion");
  const built: Built[] = [];
  let prevInfo: Parameters<typeof chooseTransition>[2] = neighbours.prev
    ? {
        slot: { index: -1, start: neighbours.prev.start, end: neighbours.prev.start + neighbours.prev.duration, energy: E(ctx, neighbours.prev.start, neighbours.prev.start + neighbours.prev.duration), section: null, sectionStart: false },
        motion: neighbours.prev.motion?.preset,
        transition: neighbours.prev.transitionIn?.type ?? null,
        halfIn: neighbours.prev.transitionIn ? neighbours.prev.transitionIn.duration / 2 : 0,
      }
    : null;

  slots.forEach((slot, i) => {
    const asset = assets[i];
    const dur = r3(slot.end - slot.start);
    const fit = fitFor(ctx, mRng, asset);
    const given = timings && media && timings.length === slots.length ? timings[i] : matched ? { sourceIn: matched[i].sourceIn, speed: matched[i].speed } : undefined;
    const timing: { sourceIn: number; speed: number; luma?: number } =
      asset.kind !== "video" ? { sourceIn: 0, speed: 1 } : given ? { ...given, luma: lumaAt(asset, given.sourceIn, dur * given.speed) } : videoTiming(ctx, mRng, asset, dur, slot.energy);
    const index = refIdx[i];
    const copied = index != null && ctx.style.exact ? ctx.style.shots?.[index] : undefined;
    const transitionIn = chooseTransition(ctx, tRng, prevInfo, slot, copied);
    const chosen = chooseMotion(ctx, mRng, slot, asset, fit, prevInfo?.motion);
    // Templates from a reel: copy the reference shot's camera move when it was measured clearly.
    const cam = index != null && ctx.project.style.copyMoves !== false ? ctx.style.camera?.shots[index] : undefined;
    // A still camera isn't copied (a photo needs some move, a video already has its own), unless
    // the user set it by hand.
    const still = !!cam && cam.tags.length === 1 && cam.tags[0] === "still";
    const copy = cam && !still && cam.conf >= SURE ? cam : undefined;
    const motion: MotionPreset = copy ? "copied" : still && cam.set ? "none" : chosen;
    // The reel's slow (or fast) shots, for videos.
    if (copied?.speed && asset.kind === "video") {
      timing.speed = copied.speed;
      const V = asset.duration ?? 0;
      if (V > 0) timing.sourceIn = r3(Math.max(0, Math.min(timing.sourceIn, V - 0.05 - dur * copied.speed)));
    }
    const clip = makeClip({
      trackId: TRACK_IDS.main,
      type: "media",
      assetId: asset.id,
      start: slot.start,
      duration: dur,
      sourceIn: timing.sourceIn,
      speed: timing.speed,
      // "Simple" without a song: the video is heard.
      volume: ctx.style.whole && !ctx.project.audioAssetId ? 1 : 0,
      ...(ctx.style.whole && !ctx.project.audioAssetId && ctx.project.cleanVoice && { voice: true }),
      fit,
      transitionIn,
      ...(copied?.speed && copied.speed < 1 && asset.kind === "video" ? { smoothSlow: true } : {}),
      color: graded(matchColor(ctx.colorRef, asset, timing.luma), copiedGrade(ctx)),
      look: "none",
      effects: clipEffects(ctx, mRng, slot.energy),
      label: asset.name,
      ...(asset.kind === "video" && ctx.project.style.stabilize === false ? { stabilize: "off" as const } : {}),
      gen: {
        seed: ctx.seed,
        slot: slot.index,
        section: slot.section?.label,
        energy: r3(slot.energy),
        reason: slot.sectionStart ? "section change" : undefined,
        ...(index != null ? { refShot: index, ...(cam ? { refSure: cam.conf } : {}) } : {}),
        ...(matched?.[i].fit != null ? { match: matched[i].fit!, ...(matched[i].note ? { matchNote: matched[i].note } : {}) } : {}),
      },
    });
    const around = aroundPerson(ctx, asset, clip.sourceIn, clip.sourceIn + dur * clip.speed);
    if (around) clip.transform = { ...clip.transform, x: around.x, scaleX: clip.transform.scaleX * around.scale, scaleY: clip.transform.scaleY * around.scale };
    built.push({ clip, motion, path: copy });
    prevInfo = { slot, motion, transition: transitionIn?.type ?? null, halfIn: transitionIn ? transitionIn.duration / 2 : 0 };
  });

  // Keyframes need to know the next clip's transition (motion runs through both handles).
  built.forEach((b, i) => {
    const next = built[i + 1]?.clip ?? neighbours.next;
    const nextHalf = next?.transitionIn && Math.abs(next.start - (b.clip.start + b.clip.duration)) < 0.05 ? next.transitionIn.duration / 2 : 0;
    motionKeyframes(ctx, b.clip, b.motion, mRng.fork(`kf${i}`), nextHalf, b.path);
  });
  repeatCrops(built, assets, rng.fork("crops"));
  return built;
}

/**
 * A photo used more than once gets a different part of the picture each time after the first
 * (close-up, left, right, top, bottom, in a shuffled order per photo), so repeats look like new
 * shots. Videos already show a different moment each time.
 */
function repeatCrops(built: Built[], assets: Asset[], rng: Rng) {
  const uses = new Map<string, number>();
  const orders = new Map<string, (typeof CROP_IDS)[number][]>();
  built.forEach((b, i) => {
    const a = assets[i];
    if (!a) return;
    const n = uses.get(a.id) ?? 0;
    uses.set(a.id, n + 1);
    if (n === 0 || a.kind !== "image" || b.clip.fit !== "cover") return;
    let order = orders.get(a.id);
    if (!order) orders.set(a.id, (order = rng.shuffle(CROP_IDS)));
    // Every sixth use shows the whole photo again.
    const id = order[(n - 1) % (order.length + 1)];
    if (!id) return;
    b.clip.crop = cropSpec(id);
    b.clip.label = `${a.name} · ${CROPS[id].label}`;
  });
}

/* ------------------------------------------------------------------ */
/* Beat FX, grade, title, music                                        */
/* ------------------------------------------------------------------ */

/** What auto-edit puts on build-ups for this project ("off" when nothing). */
export function buildUpMode(style: { buildUps?: BuildUpMode; beatFx: boolean }, styleHasBeatFx: boolean): Exclude<BuildUpMode, "auto"> {
  const m = style.buildUps ?? "auto";
  if (m !== "auto") return m;
  return style.beatFx && styleHasBeatFx ? "both" : "off";
}

/** Build-ups (drum rolls, rises before a drop) on the timeline, in timeline time. */
export function timelineBuildUps(ctx: Pick<Ctx, "project" | "songStart" | "duration">): BuildUp[] {
  return findBuildUps(ctx.project.analysis)
    .map((b) => ({ ...b, start: r3(Math.max(0, b.start - ctx.songStart)), end: r3(Math.min(ctx.duration, b.end - ctx.songStart)) }))
    .filter((b) => b.end - b.start >= 0.5);
}

/**
 * Speed edits on video clips, from the music: slow motion or a freeze on the drop, speed-up
 * through a build-up, fast → slow-mo → fast or a speed pulse in loud parts, slow motion in calm
 * parts. Only some clips get one, and never the same one twice in a row.
 */
function autoSpeed(ctx: Ctx, main: Clip[], rng: Rng) {
  const feel = ctx.project.style.feel ?? "auto";
  const share = feel === "high" ? 0.6 : feel === "cinematic" ? 0.5 : feel === "dynamic" ? 0.45 : 0.35;
  const drops = ctx.sections.filter((s) => s.start > 0.5 && s.energy >= 0.65 && (s.label === "drop" || s.label === "chorus")).map((s) => s.start);
  const ups = timelineBuildUps(ctx);
  let last: SpeedEdit | null = null;
  for (const clip of main) {
    const asset = clip.assetId ? ctx.assets[clip.assetId] : undefined;
    if (clip.locked || asset?.kind !== "video" || clip.duration < 0.8 || clip.keyframes.speed?.length) continue;
    const end = clip.start + clip.duration;
    const onDrop = drops.some((d) => Math.abs(d - clip.start) < 0.15);
    const inUp = ups.some((u) => clip.start >= u.start - 0.1 && end <= u.end + 0.3);
    if (!onDrop && !inUp && !rng.chance(share)) continue;
    const beats = ctx.beats.filter((b) => b.t > clip.start + 0.05 && b.t < end - 0.05).map((b) => r3(b.t - clip.start));
    const e = E(ctx, clip.start, end);
    const opts: [SpeedEdit, number][] = onDrop
      ? [["dropSlow", 1.2], ["freeze", 1], ["ramp", 0.8]]
      : inUp
        ? [["rampUp", 1]]
        : e >= 0.65
          ? beats.length >= 2 && feel === "high"
            ? [["pulse", 1.2], ["ramp", 1]]
            : [["ramp", 1.2], ["pulse", 0.4]]
          : e < 0.4
            ? [["slowmo", 1.2], ["ramp", 0.3]]
            : [["ramp", 1], ["slowmo", 0.5]];
    const w: Partial<Record<SpeedEdit, number>> = {};
    for (const [k, v] of opts) w[k] = k === last && opts.length > 1 ? v * 0.05 : v;
    const edit = rng.weighted(w) ?? opts[0][0];
    // On the drop the hit is the clip's first moment; otherwise its first beat.
    const hit = onDrop ? 0.15 : beats[0];
    const done = applySpeedEdit(clip, edit, asset.duration, { hit, beats });
    clip.keyframes = done.keyframes;
    clip.sourceIn = done.sourceIn;
    clip.speedEdit = edit;
    last = edit;
  }
}

/**
 * A slow-motion template's speed edits: every video shot gets one, in the template's order,
 * with its hit on a beat a little before the middle of the shot.
 */
function templateSpeed(ctx: Ctx, main: Clip[], speed: NonNullable<CutRecipe["speed"]>) {
  let before = 0;
  let after = 0;
  const usable = (clip: Clip) => {
    const asset = clip.assetId ? ctx.assets[clip.assetId] : undefined;
    return !clip.locked && asset?.kind === "video" && clip.duration >= 0.4 && !clip.keyframes.speed?.length;
  };
  const lastVideo = speed.last ? [...main].sort((a, b) => a.start - b.start).filter(usable).pop() : undefined;
  for (const clip of main) {
    const asset = clip.assetId ? ctx.assets[clip.assetId] : undefined;
    if (!usable(clip) || !asset) continue;
    const intro = !!speed.intro && ctx.reveal != null && clip.start < ctx.reveal - 0.05;
    const isLast = clip === lastVideo && !intro;
    const edit = isLast ? speed.last! : intro ? speed.intro![before++ % speed.intro!.length] : speed.main[after++ % speed.main.length];
    if (edit === "none") continue;
    const end = clip.start + clip.duration;
    const beats = ctx.beats.filter((b) => b.t > clip.start + 0.05 && b.t < end - 0.05).map((b) => r3(b.t - clip.start));
    // The ending's edit lands late in the shot (a freeze to end on); others a little before the middle.
    const aim = clip.duration * (isLast ? 0.7 : 0.4);
    const hit = beats.length ? beats.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a)) : undefined;
    const done = applySpeedEdit(clip, edit, asset.duration, { hit, beats });
    clip.keyframes = done.keyframes;
    clip.sourceIn = done.sourceIn;
    clip.speedEdit = edit;
  }
}

const IMPACT: FxKind[] = ["zoomPunch", "shake", "blurPulse"];

function beatFx(ctx: Ctx, rng: Rng, main: Clip[], from: number, to: number, existing: Clip[]): Clip[] {
  // No song: no beats to hit.
  if (ctx.style.whole && !ctx.project.audioAssetId) return [];
  const kinds = Object.entries(ctx.style.beatFx).filter(([, p]) => (p ?? 0) > 0) as [FxKind, number][];
  if (ctx.project.style.beatRecipe) return recipeFx(ctx, rng, main, from, to, existing, kinds);
  const out: Clip[] = [];
  // "auto" only for styles that really hit the beats (not the odd soft flash of calm styles).
  const build = buildUpMode(ctx.project.style, kinds.reduce((s, [, p]) => s + p, 0) >= 0.2);
  if (build !== "off" && !(ctx.cues && ctx.cues.end >= to - 0.5)) out.push(...buildUpFx(ctx, rng.fork("buildups"), from, to, existing, build, kinds));
  // A template with no random beat effects can still have its one hit on the reveal (below).
  const revealOnly = !kinds.length && !!ctx.style.recipe?.revealFx;
  if (!ctx.project.style.beatFx || (!kinds.length && !revealOnly)) return out;
  const busy = (a: number, b: number) => [...existing, ...out].some((c) => a < c.start + c.duration && b > c.start);
  const transitionAt = (t: number) => main.find((c) => c.transitionIn && Math.abs(c.start - t) < 0.12 && ["flash", "glitch", "zoomBlur", "fadeWhite"].includes(c.transitionIn.type));

  const place = (t: number, kind: FxKind, energy: number, strong: boolean) => {
    const period = beatPeriod(ctx, t);
    const len: Record<FxKind, number> = {
      flash: clamp(period * 0.45, 0.12, 0.3),
      zoomPunch: clamp(period * 0.6, 0.15, 0.45),
      shake: clamp(period * 0.7, 0.2, 0.5),
      rgbSplit: clamp(period * 0.4, 0.12, 0.3),
      blurPulse: clamp(period * 0.5, 0.15, 0.4),
      strobe: clamp(period * 1, 0.3, 0.8),
      buildUp: 0,
      blur: 0,
      impact: clamp(period * 1.1, 0.4, 0.7),
      adjust: 0,
      letterbox: 0,
      light: 0,
      aiTalk: 0,
      beatSteps: 0,
      water: 0,
      beatGlow: 0,
    };
    const d = r3(len[kind]);
    if (!d || t + d > ctx.duration || busy(t, t + d)) return false;
    if (kind === "flash" && transitionAt(t)) return false;
    out.push(
      makeClip({
        trackId: TRACK_IDS.fx,
        type: "fx",
        start: r3(t),
        duration: d,
        fx: { kind, intensity: r3(clamp((0.55 + energy * 0.45) * (strong ? 1 : 0.8) * rng.range(0.85, 1.1), 0.3, 1.3)), color: "#ffffff" },
        label: kind,
        gen: { seed: ctx.seed, slot: -1, energy: r3(energy) },
      }),
    );
    return true;
  };

  const recipe = ctx.style.recipe;
  // Templates: their effect always hits on the reveal.
  if (recipe?.revealFx && ctx.reveal != null && ctx.reveal >= from && ctx.reveal < to) {
    place(ctx.reveal, recipe.revealFx, 1, true);
  }
  if (revealOnly) return out;
  // Same song as the reference: its flashes and punches at the same moments, and no others.
  if (ctx.cues) {
    for (const f of ctx.cues.fx) if (f.t >= from && f.t < to) place(f.t, f.kind, E(ctx, f.t), true);
    if (ctx.cues.end >= to - 0.5) return out;
  }
  // Guaranteed hit at the first big drop.
  const drop = ctx.sections.find((s) => s.start > 0.5 && s.start >= from && s.start < to && s.energy >= 0.65 && (s.label === "drop" || s.label === "chorus"));
  if (drop && kinds.some(([k]) => k === "flash" || k === "zoomPunch")) {
    place(drop.start, kinds.some(([k]) => k === "zoomPunch") ? "zoomPunch" : "flash", 1, true);
  }

  for (const b of ctx.beats) {
    if (b.t < from || b.t >= to || b.t < 0.2) continue;
    if (!isBigBeat(ctx, b.t)) continue; // effects only on the big beats
    const e = E(ctx, b.t);
    // One take: the beat effects ARE the edit, so quieter passages get them too. Some templates
    // build tension with effects before the reveal.
    const introFx = !!recipe?.introFx && ctx.reveal != null && b.t < ctx.reveal;
    if (!ctx.style.continuous && !ctx.style.whole && !introFx && e < 0.45) continue;
    // Bass hits get an impact first (scale punch or shake), other big beats any effect.
    const order = b.bass ? [...kinds].sort(([a], [c]) => Number(IMPACT.includes(c)) - Number(IMPACT.includes(a))) : rng.shuffle(kinds);
    for (const [kind, p] of order) {
      const boost = b.bass && IMPACT.includes(kind) ? 1.6 : 1;
      if (rng.chance(p * boost * (0.4 + e) * (b.downbeat ? 1.3 : 0.8) * ctx.intensity)) {
        if (place(b.t, kind, e, b.downbeat)) break;
      }
    }
  }
  return out;
}

/** The drop the user's recipe hits: the first big drop or chorus, else null (= its loudest beat). */
function recipeDrop(ctx: Ctx): number | null {
  return ctx.sections.find((s) => s.start > 0.5 && s.energy >= 0.65 && (s.label === "drop" || s.label === "chorus"))?.start ?? null;
}

/**
 * The user's own beat effects (Beat FX step): exactly the hits its recipe plans, so the reel gets
 * what the step's preview showed. Build-ups only when the user asked for them in Details.
 */
function recipeFx(ctx: Ctx, rng: Rng, main: Clip[], from: number, to: number, existing: Clip[], kinds: [FxKind, number][]): Clip[] {
  const recipe = ctx.project.style.beatRecipe!;
  const out: Clip[] = [];
  const build = buildUpMode(ctx.project.style, false);
  if (build !== "off" && !(ctx.cues && ctx.cues.end >= to - 0.5)) out.push(...buildUpFx(ctx, rng.fork("buildups"), from, to, existing, build, kinds));
  const busy = (a: number, b: number) => [...existing, ...out].some((c) => a < c.start + c.duration - 1e-3 && b > c.start + 1e-3);
  const transitionAt = (t: number) => main.find((c) => c.transitionIn && Math.abs(c.start - t) < 0.12 && ["flash", "glitch", "zoomBlur", "fadeWhite"].includes(c.transitionIn.type));
  const hits = planBeatHits(ctx.beats, recipe, { from: Math.max(from, 0.05), to: Math.min(to, ctx.duration - 0.05), shift: -ctx.songStart, drop: recipeDrop(ctx) });
  for (const h of hits) {
    if (busy(h.t, h.t + h.duration)) continue;
    // A flash on top of a flash transition is one too many: punch instead.
    const kind: FxKind = h.kind === "flash" && transitionAt(h.t) ? "zoomPunch" : h.kind;
    out.push(
      makeClip({
        trackId: TRACK_IDS.fx,
        type: "fx",
        start: r3(h.t),
        duration: h.duration,
        fx: { kind, intensity: h.intensity, color: "#ffffff" },
        label: kind,
        gen: { seed: ctx.seed, slot: -1, energy: r3(E(ctx, h.t)) },
      }),
    );
  }
  return out;
}

/**
 * Drum rolls and rises before a drop: one "buildUp" block over each (shake and/or zoom that grow
 * stronger), then a punch exactly where it ends, on the drop.
 */
function buildUpFx(ctx: Ctx, rng: Rng, from: number, to: number, existing: Clip[], mode: "both" | "shake" | "zoom", kinds: [FxKind, number][]): Clip[] {
  const out: Clip[] = [];
  const busy = (a: number, b: number) => [...existing, ...out].some((c) => a < c.start + c.duration - 1e-3 && b > c.start + 1e-3);
  const punch: FxKind = kinds.some(([k]) => k === "zoomPunch") || !kinds.some(([k]) => k === "flash") ? "zoomPunch" : "flash";
  for (const b of timelineBuildUps(ctx)) {
    if (b.start < from || b.start >= to) continue;
    const end = Math.min(b.end, to);
    if (end - b.start < 0.5 || busy(b.start, end)) continue;
    out.push(
      makeClip({
        trackId: TRACK_IDS.fx,
        type: "fx",
        start: r3(b.start),
        duration: r3(end - b.start),
        fx: { kind: "buildUp", build: mode, intensity: r3(clamp((0.7 + b.strength * 0.5) * ctx.intensity * rng.range(0.92, 1.05), 0.4, 1.3)), color: "#ffffff" },
        label: b.kind === "roll" ? "Build-up (roll)" : "Build-up",
        gen: { seed: ctx.seed, slot: -1, energy: r3(b.strength), reason: b.kind },
      }),
    );
    // The hit it builds towards.
    const period = beatPeriod(ctx, end);
    const d = r3(punch === "flash" ? clamp(period * 0.45, 0.12, 0.3) : clamp(period * 0.6, 0.15, 0.45));
    if (end + d <= ctx.duration && end < to && !busy(end, end + d)) {
      out.push(
        makeClip({
          trackId: TRACK_IDS.fx,
          type: "fx",
          start: r3(end),
          duration: d,
          fx: { kind: punch, intensity: r3(clamp(1.05 * ctx.intensity, 0.5, 1.3)), color: "#ffffff" },
          label: punch,
          gen: { seed: ctx.seed, slot: -1, energy: 1 },
        }),
      );
    }
  }
  return out;
}

function gradeClip(ctx: Ctx, rng: Rng): Clip | null {
  const letter = ctx.style.letterbox > 0 && rng.chance(ctx.style.letterbox * (ctx.frameAR < 1 ? 0.5 : 1));
  if (ctx.look === "none" && !letter) return null;
  return makeClip({
    trackId: TRACK_IDS.grade,
    type: "fx",
    start: 0,
    duration: ctx.duration,
    fx: { kind: "adjust", intensity: 1, look: ctx.look, colorAdjust: { ...DEFAULT_COLOR }, letterbox: letter ? 1 : 0 },
    label: `Look: ${ctx.look}`,
    gen: { seed: ctx.seed, slot: -1 },
  });
}

/** First big moment of the reel: the drop or chorus, else the biggest jump in energy. */
export function firstDrop(ctx: Pick<Ctx, "sections">): number | null {
  const named = ctx.sections.find((s) => s.start > 0.8 && s.energy >= 0.6 && (s.label === "drop" || s.label === "chorus"));
  if (named) return named.start;
  let best: number | null = null;
  let jump = 0.15;
  for (let k = 1; k < ctx.sections.length; k++) {
    const d = ctx.sections[k].energy - ctx.sections[k - 1].energy;
    if (ctx.sections[k].start > 0.8 && d > jump) {
      jump = d;
      best = ctx.sections[k].start;
    }
  }
  return best;
}

/** Text clips for the chosen text template (empty when none is chosen). */
function templateClips(ctx: Ctx, main: Clip[]): Clip[] {
  const tpl = getTextTemplate(ctx.project.style.textTemplate);
  if (!tpl) return [];
  const layers = buildTemplateLayers(
    tpl,
    {
      duration: ctx.duration,
      beats: ctx.beats.map((b) => ({ t: b.t, downbeat: b.downbeat })),
      // Templates: the text flips on the same moment the edit builds towards.
      drop: ctx.reveal ?? firstDrop(ctx),
      cuts: main.map((c) => c.start).sort((a, b) => a - b),
      portrait: ctx.frameAR <= 1,
      now: new Date(),
    },
    templateValues(ctx.project.style.templateText, tpl.id),
  );
  return layers.map((l, k) =>
    makeClip({
      trackId: TRACK_IDS.text,
      type: "text",
      start: l.start,
      duration: r3(l.end - l.start),
      text: { ...BASE_TEXT, ...l.spec },
      transform: { ...DEFAULT_TRANSFORM, y: l.y },
      label: `${tpl.name} ${k + 1}`,
      gen: { seed: ctx.seed, slot: -1, reason: `template:${tpl.id}` },
    }),
  );
}

/** Words put on a copied reel's shots (typed in the template's shot editor). */
function refTextClips(ctx: Ctx, main: Clip[]): Clip[] {
  const shots = ctx.style.shots;
  if (!shots?.some((s) => s.text)) return [];
  const t = ctx.style.title;
  const y = { top: -0.36, middle: 0, bottom: 0.32 };
  return [...main]
    .sort((a, b) => a.start - b.start)
    .flatMap((c) => {
      const text = c.gen?.refShot != null ? shots[c.gen.refShot]?.text : undefined;
      if (!text) return [];
      return makeClip({
        trackId: TRACK_IDS.text,
        type: "text",
        start: c.start,
        duration: c.duration,
        text: { ...BASE_TEXT, content: text.content, font: t.font, size: ctx.frameAR < 1 ? 0.055 : 0.08, weight: t.weight, animation: t.animation, uppercase: t.uppercase, letterSpacing: t.letterSpacing },
        transform: { ...DEFAULT_TRANSFORM, y: y[text.place] },
        label: "Reel words",
        gen: { seed: ctx.seed, slot: -1, reason: "reel-text" },
      });
    });
}

/** The song's words on the reel (when turned on and found for this song). */
function songLyricClips(ctx: Ctx): Clip[] {
  const st = ctx.project.style.lyrics;
  const ly = ctx.project.lyrics;
  if (!st?.on || !ly || ly.assetId !== ctx.project.audioAssetId || !ly.lines.length) return [];
  return lyricClips(ly.lines, {
    songStart: ctx.songStart,
    songEnd: ctx.songEnd,
    duration: ctx.duration,
    beats: ctx.beats,
    drop: ctx.reveal ?? firstDrop(ctx),
    look: st.look,
    font: st.font,
    x: st.x,
    y: st.y,
    scale: st.scale,
    motion: st.motion,
    beat: st.beat,
    reveal: st.reveal,
    wordMove: st.wordMove,
    opacity: st.opacity,
    ghost: st.ghost,
    drift: st.drift,
    seed: ctx.seed,
    base: BASE_TEXT,
  });
}

function titleClip(ctx: Ctx): Clip | null {
  if (getTextTemplate(ctx.project.style.textTemplate)) return null; // the template brings its own text
  const text = ctx.project.style.title?.trim();
  if (!text) return null;
  const target = Math.min(3, ctx.duration * 0.4);
  const end = ctx.beats.reduce((best, b) => (Math.abs(b.t - target) < Math.abs(best - target) ? b.t : best), target);
  const t = ctx.style.title;
  return makeClip({
    trackId: TRACK_IDS.text,
    type: "text",
    start: 0,
    // "Simple": the words stay for the whole reel.
    duration: ctx.style.whole ? ctx.duration : r3(Math.max(1, end)),
    text: {
      content: text,
      font: t.font,
      size: ctx.frameAR < 1 ? 0.055 : 0.08,
      color: "#ffffff",
      weight: t.weight,
      align: "center",
      animation: t.animation,
      background: null,
      shadow: true,
      uppercase: t.uppercase,
      letterSpacing: t.letterSpacing,
    },
    label: "Title",
    gen: { seed: ctx.seed, slot: -1 },
  });
}

function musicClip(ctx: Ctx): Clip | null {
  const id = ctx.project.audioAssetId;
  if (!id || !ctx.project.analysis) return null;
  const songDur = ctx.project.analysis.duration;
  return makeClip({
    trackId: TRACK_IDS.music,
    type: "audio",
    assetId: id,
    start: 0,
    duration: ctx.style.whole ? r3(Math.min(ctx.duration, ctx.songEnd - ctx.songStart)) : ctx.duration,
    sourceIn: r3(ctx.songStart),
    volume: 1,
    fadeIn: ctx.songStart > 0.5 ? 0.2 : 0,
    fadeOut: ctx.songEnd < songDur - 0.5 ? r3(Math.min(1.5, ctx.duration * 0.1)) : 0,
    label: ctx.assets[id]?.name ?? "Music",
    gen: { seed: ctx.seed, slot: -1 },
  });
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

const isGenerated = (c: Clip) => !!c.gen;

export function generateReel(project: Project, assets: Record<string, Asset>, opts: GenerateOptions): GenerateResult {
  if (project.talk) return generateTalk(project, assets, opts);
  if (project.steps) return generateSteps(project, assets, opts);
  if (project.water) return generateWater(project, assets, opts);
  if (!project.ask) return generateCut(project, assets, opts);
  const p = { ...project, media: askMedia(project, assets) };
  return generateAsk(p, assets, opts, mediaPool(p, assets), generateCut);
}

/** The workout's videos, each with the part that plays: the user's cut, or the suggested one. */
function askMedia(project: Project, assets: Record<string, Asset>) {
  const ch = project.ask?.challenge;
  // The challenge itself is used whole: its last seconds matter most.
  const whole = ch && challengeVideo(project.media, assets)?.asset.id;
  return withSuggestedCuts(project.media, assets, (a) => (a.id === whole ? { in: 0, out: a.duration! } : suggestCut(a, ch ? CLOSEUP_SECONDS : EXERCISE_SECONDS)));
}

/** Generate with every video limited to the part picked in the Cut step (see cuts.ts), framed as the user placed it. */
function generateCut(project: Project, assets: Record<string, Asset>, opts: GenerateOptions): GenerateResult {
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const had = new Set(project.clips.map((c) => c.id));
  const view = cutView(project.media, assets);
  const res = view ? generateCore({ ...project, clips: view.enter(project.clips) }, view.assets, opts) : generateCore(project, assets, opts);
  const clips = view ? view.leave(res.clips) : res.clips;
  return { ...res, clips: applyFrames(clips, project.media, assets, w / h, had) };
}

function generateCore(project: Project, assets: Record<string, Asset>, opts: GenerateOptions): GenerateResult {
  videoCursor.clear();
  usedRanges.clear();
  // Text only: keep the style the reel was made with, so template text lands on the same reveal.
  if (opts.mode === "text" && project.generation) opts = { ...opts, styleId: project.generation.styleId };
  const { ctx, warnings } = buildContext(project, assets, opts);
  const rng = new Rng(`${opts.seed}::${opts.mode}`);
  const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
  let clips: Clip[];

  if (opts.mode === "full") {
    const kept = keepsRow(project, ctx.styleId, opts);
    const locked = kept ? main : main.filter((c) => c.locked);
    // Plan around locked clips: each gap between them is generated independently.
    const gaps: [number, number][] = [];
    let cursor = 0;
    for (const c of locked) {
      if (!kept && c.start - cursor > 0.2) gaps.push([cursor, c.start]);
      cursor = Math.max(cursor, c.start + c.duration);
    }
    if (ctx.duration - cursor > 0.2) gaps.push([cursor, ctx.duration]);

    const newMain: Clip[] = [];
    let slotOffset = 0;
    // "Continue video" runs through every gap in turn, each video from where it stopped.
    const cont = ctx.project.style.orderMode === "continue" && (!ctx.style.continuous || ctx.project.style.onePiece) ? continueState() : null;
    const whole = ctx.style.whole ? continueState() : null;
    gaps.forEach(([a, b], gi) => {
      const plan: { cuts: number[]; media?: Asset[]; timings?: { sourceIn: number; speed: number }[] } = whole
        ? planWhole(kept ? { ...ctx, pool: notOnRow(project, ctx.pool) } : ctx, a, b, whole)
        : cont
        ? planContinueGap(ctx, a, b, rng.fork(`cuts${gi}`), cont)
        : planGap(ctx, a, b, rng.fork(`cuts${gi}`));
      if (cont && !whole && plan.cuts.length > 1 && b - plan.cuts[plan.cuts.length - 1] > 0.05) {
        if (gi === gaps.length - 1) {
          // The videos ran out before the song window: the reel (and its song) ends with them.
          const endT = plan.cuts[plan.cuts.length - 1];
          ctx.duration = r3(endT);
          ctx.songEnd = r3(ctx.songStart + endT);
        } else {
          // Before a locked clip: the last piece stretches to meet it.
          plan.cuts[plan.cuts.length - 1] = r3(b);
        }
      }
      if (plan.cuts.length < 2) {
        if (cont && !whole && gi === gaps.length - 1 && a > 0.5) {
          ctx.duration = r3(a);
          ctx.songEnd = r3(ctx.songStart + a);
        }
        return;
      }
      const slots = slotsFromCuts(ctx, plan.cuts, slotOffset);
      slotOffset += slots.length;
      const prev = locked.filter((c) => c.start + c.duration <= a + 0.01).pop() ?? null;
      const next = locked.find((c) => c.start >= b - 0.01) ?? null;
      newMain.push(...buildMainClips(ctx, slots, rng.fork(`gap${gi}`), { prev, next }, plan.media, plan.timings).map((x) => x.clip));
    });

    // Keep the user's own clips and anything locked; replace previously generated extras.
    const keepOther = project.clips.filter((c) => c.trackId !== TRACK_IDS.main && (c.locked || !isGenerated(c)));
    const hasKept = (track: string) => keepOther.some((c) => c.trackId === track);
    const allMain = [...locked, ...newMain].sort((a, b) => a.start - b.start);
    // Auto speed edits would jump around in the footage, which "Continue video" plays in order.
    // A slow-motion template is chosen for its speed, so it keeps it.
    const templated = ctx.style.recipe?.speed;
    if (speedOn(ctx.project.style) && !ctx.cues && templated) templateSpeed(ctx, newMain, templated);
    else if (speedOn(ctx.project.style) && !ctx.cues && !cont && !whole) autoSpeed(ctx, newMain, rng.fork("speed"));
    const fx = beatFx(ctx, rng.fork("beatfx"), allMain, 0, ctx.duration, keepOther.filter((c) => c.trackId === TRACK_IDS.fx));
    const extras: Clip[] = [];
    const grade = gradeClip(ctx, rng.fork("grade"));
    if (grade && !hasKept(TRACK_IDS.grade)) extras.push(grade);
    const title = titleClip(ctx);
    const lockedText = keepOther.filter((c) => c.trackId === TRACK_IDS.text && c.locked);
    if (title && !lockedText.length) extras.push(title);
    // Template text fills around any text the user locked.
    for (const t of templateClips(ctx, allMain)) {
      if (!lockedText.some((c) => t.start < c.start + c.duration && t.start + t.duration > c.start)) extras.push(t);
    }
    for (const t of refTextClips(ctx, allMain)) {
      if (!lockedText.some((c) => t.start < c.start + c.duration && t.start + t.duration > c.start)) extras.push(t);
    }
    extras.push(...songLyricClips(ctx));
    const music = musicClip(ctx);
    if (music && !hasKept(TRACK_IDS.music)) extras.push(music);
    // Light effects from the music (feel / auto lights), never over lights the user placed.
    if (lightsOn(ctx.project.style) && !ctx.cues) {
      extras.push(
        ...planLights({
          seed: ctx.seed,
          feel: ctx.project.style.feel === "auto" || !ctx.project.style.feel ? "balanced" : ctx.project.style.feel,
          duration: ctx.duration,
          bpm: ctx.project.analysis?.bpm || 120,
          look: ctx.look,
          sections: ctx.sections,
          buildUps: timelineBuildUps(ctx),
          main: allMain,
          assets: ctx.assets,
          keep: keepOther.filter((c) => c.trackId === TRACK_IDS.light),
        }),
      );
    }
    clips = [...keepOther, ...allMain, ...fx, ...extras];
  } else if (opts.mode === "text") {
    // Replace the generated text (title or template) and keep everything else as it is.
    const keep = project.clips.filter((c) => !(c.trackId === TRACK_IDS.text && isGenerated(c) && !c.locked));
    const lockedText = keep.filter((c) => c.trackId === TRACK_IDS.text && c.locked);
    const text: Clip[] = [];
    const title = titleClip(ctx);
    if (title && !lockedText.length) text.push(title);
    for (const t of templateClips(ctx, main)) {
      if (!lockedText.some((c) => t.start < c.start + c.duration && t.start + t.duration > c.start)) text.push(t);
    }
    text.push(...refTextClips(ctx, main).filter((t) => !lockedText.some((c) => t.start < c.start + c.duration && t.start + t.duration > c.start)));
    text.push(...songLyricClips(ctx));
    clips = [...keep, ...text];
  } else if (opts.mode === "section") {
    const [ra, rb] = opts.range ?? [0, ctx.duration];
    // "Simple": the video and the user's own cuts stay; only the beat effects of this part are new.
    if (ctx.style.whole) {
      const keep = project.clips.filter((c) => !(c.trackId === TRACK_IDS.fx && isGenerated(c) && !c.locked && c.start >= ra && c.start < rb));
      const fx = beatFx(ctx, rng.fork("beatfx"), main, ra, rb, keep.filter((c) => c.trackId === TRACK_IDS.fx));
      return { clips: [...keep, ...fx], generation: { ...(project.generation as GenerationInfo) }, warnings };
    }
    const affected = main.filter((c) => !c.locked && c.start < rb && c.start + c.duration > ra);
    if (!affected.length) throw new Error("No unlocked clips in the selected range.");
    // Contiguous runs of affected clips form the gaps to regenerate.
    const runs: Clip[][] = [];
    for (const c of affected) {
      const run = runs[runs.length - 1];
      if (run && Math.abs(run[run.length - 1].start + run[run.length - 1].duration - c.start) < 0.05) run.push(c);
      else runs.push([c]);
    }
    const removed = new Set(affected.map((c) => c.id));
    const kept = main.filter((c) => !removed.has(c.id));
    const fresh: Clip[] = [];
    runs.forEach((run, ri) => {
      const a = run[0].start;
      const b = run[run.length - 1].start + run[run.length - 1].duration;
      const plan = planGap(ctx, a, b, rng.fork(`cuts${ri}`));
      const slots = slotsFromCuts(ctx, plan.cuts, 1000 + ri * 100);
      const prev = kept.filter((c) => c.start + c.duration <= a + 0.01).pop() ?? null;
      const next = kept.find((c) => c.start >= b - 0.01) ?? null;
      fresh.push(...buildMainClips(ctx, slots, rng.fork(`run${ri}`), { prev, next }, plan.media).map((x) => x.clip));
    });
    const lo = Math.min(...affected.map((c) => c.start));
    const hi = Math.max(...affected.map((c) => c.start + c.duration));
    const others = project.clips.filter((c) => c.trackId !== TRACK_IDS.main);
    const fxKeep = others.filter((c) => !(c.trackId === TRACK_IDS.fx && isGenerated(c) && !c.locked && c.start >= lo && c.start < hi));
    const allMain = [...kept, ...fresh].sort((x, y) => x.start - y.start);
    const fx = beatFx(ctx, rng.fork("beatfx"), allMain, lo, hi, fxKeep.filter((c) => c.trackId === TRACK_IDS.fx));
    clips = [...fxKeep, ...allMain, ...fx];
  } else {
    // Regenerate specific clips in place: same timing, new media/motion/transition.
    const ids = new Set(opts.clipIds ?? []);
    const reroll = opts.reroll ?? { media: true, motion: true, transition: true };
    const targets = main.filter((c) => ids.has(c.id) && !c.locked);
    if (!targets.length) throw new Error("Select one or more unlocked clips on the main track.");
    const replaced = new Map<string, Clip>();
    targets.forEach((c, k) => {
      const crng = rng.fork(`clip${k}`);
      const idx = main.indexOf(c);
      const prev = idx > 0 ? (replaced.get(main[idx - 1].id) ?? main[idx - 1]) : null;
      const next = main[idx + 1] ?? null;
      const slot: Slot = { index: c.gen?.slot ?? idx, start: c.start, end: c.start + c.duration, energy: E(ctx, c.start, c.start + c.duration), section: null, sectionStart: false };
      let asset = c.assetId ? assets[c.assetId] : undefined;
      if (reroll.media || !asset) {
        const choices = ctx.pool.filter((a) => a.id !== c.assetId && a.id !== prev?.assetId && a.id !== next?.assetId);
        asset = choices.length ? crng.pick(choices) : crng.pick(ctx.pool);
      }
      const fit = reroll.media ? fitFor(ctx, crng, asset) : c.fit;
      const timing: { sourceIn: number; speed: number; luma?: number } =
        asset.kind === "video" ? (reroll.media ? videoTiming(ctx, crng, asset, c.duration, slot.energy) : { sourceIn: c.sourceIn, speed: c.speed }) : { sourceIn: 0, speed: 1 };
      const prevSlot: Slot | null = prev ? { index: -1, start: prev.start, end: prev.start + prev.duration, energy: E(ctx, prev.start, prev.start + prev.duration), section: null, sectionStart: false } : null;
      const transitionIn = reroll.transition
        ? chooseTransition(ctx, crng, prevSlot && prev ? { slot: prevSlot, motion: prev.motion?.preset, transition: prev.transitionIn?.type ?? null, halfIn: prev.transitionIn ? prev.transitionIn.duration / 2 : 0 } : null, slot)
        : c.transitionIn ?? null;
      const preset = reroll.motion ? chooseMotion(ctx, crng, slot, asset, fit, c.motion?.preset) : (c.motion?.preset ?? "none");
      const nc: Clip = {
        ...c,
        assetId: asset.id,
        label: asset.name,
        fit,
        sourceIn: timing.sourceIn,
        speed: timing.speed,
        color: reroll.media ? graded(matchColor(ctx.colorRef, asset, timing.luma), copiedGrade(ctx)) : c.color,
        transitionIn,
        effects: reroll.motion ? clipEffects(ctx, crng, slot.energy) : c.effects,
        gen: { ...(c.gen ?? { slot: idx }), seed: ctx.seed, energy: r3(slot.energy) },
      };
      const nextHalf = next?.transitionIn && Math.abs(next.start - (c.start + c.duration)) < 0.05 ? next.transitionIn.duration / 2 : 0;
      if (reroll.motion || reroll.transition || reroll.media) motionKeyframes(ctx, nc, preset, crng.fork("kf"), nextHalf);
      replaced.set(c.id, nc);
    });
    clips = project.clips.map((c) => replaced.get(c.id) ?? c);
  }

  const generation: GenerationInfo = {
    seed: opts.seed,
    styleId: ctx.styleId,
    createdAt: new Date().toISOString(),
    songStart: ctx.songStart,
    songEnd: ctx.songEnd,
    signature: { transitions: ctx.sigTransitions, motions: ctx.sigMotions, look: ctx.look },
    cuts: clips.filter((c) => c.trackId === TRACK_IDS.main).length,
    cutEvery: ctx.project.style.cutEvery ?? "auto",
  };
  return { clips, generation, warnings };
}
