/**
 * "Water drops" reels: photos that stay still under a thin layer of clear water, and a song. Every
 * beat is a drop that touches the photo; its rings bend the picture a little and die away. This file
 * lays the reel out and says where and when each drop falls; water-draw.ts draws it. Pure.
 */
import { hasBeats, newSteps, songOf, stepsWindow } from "./beat-steps";
import { songPlaces } from "./beat-steps-scene";
import type { GenerateOptions, GenerateResult } from "./generator";
import { lyricClips } from "./lyrics";
import { makeClip, TRACK_IDS } from "./project";
import { hashString } from "./random";
import { BASE_TEXT } from "./text-templates";
import { normalizeTransitions } from "./timeline-ops";
import { ASPECT_RATIOS, type Asset, type Clip, type Project, type StepHit, type TransitionSpec, type WaterLook, type WaterSetup, type WaterSong, type WaterSpot } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const WATER_SEED = "water";

export function newWater(): WaterSetup {
  return { on: "beats", change: "ring", look: { strength: 0.4, size: 1, float: 1, fall: true, wave: true, loop: true, spots: {} } };
}

export const waterClips = (clips: readonly Clip[]) => clips.filter((c) => c.fx?.kind === "water" && c.fx.water);
const mine = (c: Clip) => !!c.gen?.seed.startsWith(WATER_SEED);

/* ------------------------------------------------------------------ */
/* The song                                                            */
/* ------------------------------------------------------------------ */

/** The beats a drop falls on. Where nothing is heard nothing falls, except on beats set by hand. */
export function waterSong(project: Project, from: number, to: number): WaterSong {
  const fresh = newSteps();
  const { assetId, hits, drop } = songOf({ ...project, steps: { ...fresh, on: project.water!.on, look: { ...fresh.look, words: false } } }, from, to);
  const heard = hasBeats(project, from, to);
  const hand = project.beats.filter((b) => b.manual || b.locked);
  let i = 0;
  /** Hits lie on the sound itself, a moment beside the beat they belong to. */
  const isBeat = (t: number) => {
    while (i < project.beats.length && project.beats[i].time < t - 0.06) i++;
    return i < project.beats.length && project.beats[i].time <= t + 0.06;
  };
  return {
    assetId,
    from: r3(from),
    hits: heard ? hits.map((h) => (isBeat(h.t) ? h : { ...h, note: true })) : hits.filter((h) => h.t < from || h.t >= to || hand.some((b) => Math.abs(b.time - h.t) < 0.02)),
    drop: heard ? drop : null,
  };
}

/** The drops still follow another song than the reel's: the reel has to be made again. */
export const staleWater = (p: Project) => !!p.water && !!p.audioAssetId && waterClips(p.clips).some((c) => c.fx!.water!.song.assetId !== p.audioAssetId);

/** After the beats changed: the same reel with new drops. The clips themselves when nothing has to change. */
export function refreshWater(project: Project): Clip[] {
  if (!project.water || !project.analysis || !project.audioAssetId || !waterClips(project.clips).length || staleWater(project)) return project.clips;
  const music = project.clips.filter((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  const from = music.length ? Math.min(...music.map((c) => c.sourceIn)) : (project.generation?.songStart ?? 0);
  const to = music.length ? Math.max(...music.map((c) => c.sourceIn + c.duration * (c.speed || 1))) : (project.generation?.songEnd ?? project.analysis.duration);
  const song = waterSong(project, from, to);
  return project.clips.map((c) => (c.fx?.kind === "water" && c.fx.water ? { ...c, fx: { ...c.fx, water: { ...c.fx.water, song } } } : c));
}

/* ------------------------------------------------------------------ */
/* Where and when the drops fall                                       */
/* ------------------------------------------------------------------ */

export interface WaterDrop {
  /** Reel second at which it touches the photo. */
  t: number;
  /** Place, 0..1 of the frame. */
  x: number;
  y: number;
  /** How high its rings are. */
  p: number;
  /** How wide and slow its rings are. */
  s: number;
  /** Everything about it this many times as large. */
  z: number;
  /** It is seen falling. */
  fall: boolean;
}

export interface WaterScene {
  drops: WaterDrop[];
  start: number;
  end: number;
}

/** Over the photo, but not where a face usually is, and never twice on the same side. */
export const FREE_SPOTS: readonly WaterSpot[] = [
  { x: 0.5, y: 0.66 },
  { x: 0.82, y: 0.52 },
  { x: 0.2, y: 0.76 },
  { x: 0.7, y: 0.85 },
  { x: 0.15, y: 0.54 },
  { x: 0.55, y: 0.58 },
  { x: 0.86, y: 0.76 },
  { x: 0.32, y: 0.62 },
  { x: 0.76, y: 0.62 },
  { x: 0.4, y: 0.87 },
];
const MIDDLE: WaterSpot = { x: 0.5, y: 0.6 };

/** -1..1, the same every time for the same drop. */
const wobble = (seed: string, i: number, axis: string) => ((hashString(`${seed}|${axis}|${i}`) % 2001) - 1000) / 1000;

const photosOf = (clips: readonly Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").sort((a, b) => a.start - b.start);

const scenes = new WeakMap<object, { clips: readonly Clip[]; start: number; end: number; scene: WaterScene }>();

/** The song's hits and big moment in reel seconds, wherever the song lies on the timeline now. */
function songOnReel(song: WaterSong, clips: readonly Clip[], start: number, end: number): Pick<WaterSong, "hits" | "drop"> {
  const hits: WaterSong["hits"] = [];
  let drop: number | null = null;
  for (const p of songPlaces(song, clips as Clip[], start)) {
    const put = (t: number) => p.at + (t - p.from) / p.speed;
    for (const h of song.hits) {
      if (h.t < p.from - 1e-3 || h.t >= p.to - 1e-3) continue;
      const t = put(h.t);
      if (t < start - 1e-3 || t >= end) continue;
      if (hits.length && t - hits[hits.length - 1].t < 0.09) continue;
      hits.push({ ...h, t });
    }
    if (drop == null && song.drop != null && song.drop >= p.from && song.drop < p.to) drop = put(song.drop);
  }
  return { hits, drop };
}

/** The drops of a "water" clip as the timeline is now. */
export function waterScene(clip: Clip, clips: readonly Clip[]): WaterScene {
  const water = clip.fx!.water!;
  const seed = clip.gen?.seed ?? clip.id;
  const layer = clips.filter((c) => c.fx?.kind === "water" && (c.gen?.seed ?? c.id) === seed);
  // A layer that was split is still one water.
  const start = Math.min(clip.start, ...layer.map((c) => c.start));
  const end = Math.max(clip.start + clip.duration, ...layer.map((c) => c.start + c.duration));
  const kept = scenes.get(water);
  if (kept && kept.clips === clips && kept.start === start && kept.end === end) return kept.scene;

  const { hits, drop } = songOnReel(water.song, clips, start, end);
  const best = water.wave ? drop : null;

  const photos = photosOf(clips);
  const under = (t: number) => photos.find((c) => t >= c.start - 0.01 && t < c.start + c.duration) ?? photos[0];
  /** A photo that opens inside a ring: that ring is a drop of its own. */
  const rings = photos.flatMap((c) => (c.transitionIn?.at ? [{ t: c.start - c.transitionIn.duration / 2, at: c.transitionIn.at }] : []));

  const drops: WaterDrop[] = [];
  const turn = new Map<string, number>();
  const shift = hashString(seed) % FREE_SPOTS.length;
  let strongAt = -9;
  hits.forEach((h, i) => {
    if (rings.some((r) => Math.abs(r.t - h.t) < 0.2)) return;
    const before = h.t - (hits[i - 1]?.t ?? -9);
    const gap = Math.min(before, (hits[i + 1]?.t ?? 1e9) - h.t);
    const big = best != null && Math.abs(h.t - best) < 0.06;
    const strong = !h.note && h.p >= 0.62 && h.t - strongAt >= 0.6;
    if (strong || big) strongAt = h.t;
    // Fast notes between the beats: a tiny drop for each, like drizzle.
    const tiny = !!h.note && !big && gap < 0.28;
    const id = under(h.t)?.assetId ?? "";
    const own = water.spots[id];
    const n = turn.get(own?.length ? id : "") ?? 0;
    turn.set(own?.length ? id : "", n + 1);
    const at = own?.length ? own[n % own.length] : big ? MIDDLE : FREE_SPOTS[(n * 3 + shift) % FREE_SPOTS.length];
    const loose = own?.length ? 0.012 : 0.035;
    drops.push({
      t: h.t,
      x: clamp(at.x + loose * wobble(seed, i, "x"), 0.03, 0.97),
      y: clamp(at.y + loose * wobble(seed, i, "y"), 0.03, 0.97),
      ...(big ? { p: 1.25, s: 1.2, z: 1.5 } : strong ? { p: 0.85 + 0.12 * h.p, s: 1, z: 1 } : tiny ? { p: 0.4, s: 0.3, z: 1 } : { p: 0.4 + 0.25 * h.p, s: 0.55, z: 1 }),
      fall: water.fall && !tiny && (before > 0.24 || !h.note),
    });
  });
  for (const r of rings) if (r.t >= start) drops.push({ t: r.t, ...r.at, p: 1.25, s: 1.2, z: best != null && Math.abs(r.t - best) < 0.2 ? 1.5 : 1, fall: water.fall });
  drops.sort((a, b) => a.t - b.t);
  const scene = { drops, start, end };
  scenes.set(water, { clips, start, end, scene });
  return scene;
}

/* ------------------------------------------------------------------ */
/* The reel                                                            */
/* ------------------------------------------------------------------ */

/** A photo is seen at least this long (seconds). */
export const PHOTO_MIN = 4;
/**
 * The first photo comes back this long before the end, so the reel starts over without a jump. Long enough that
 * `normalizeTransitions` never shortens the ring it opens in: that would take the ring off its beat.
 */
const BACK = 3.6;

const opens = (kind: WaterSetup["change"], at: WaterSpot): TransitionSpec =>
  kind === "ring" ? { type: "iris", duration: 2.2, easing: "linear", at } : { type: "crossfade", duration: 1.4, easing: "easeInOut" };

const ownSpot = (look: WaterLook, id: string): WaterSpot => look.spots[id]?.[0] ?? MIDDLE;

export const waterPhotos = (project: Project, assets: Record<string, Asset>): Asset[] =>
  project.media.flatMap((m) => {
    const a = assets[m.assetId];
    return m.selected && a?.status === "ready" && a.kind === "image" ? [a] : [];
  });

/** How a photo fills the frame: cropped a little, or whole on a blurred copy of itself when its shape is very different. */
export function photoFit(a: Asset, project: Pick<Project, "settings">): "cover" | "blur" {
  const f = ASPECT_RATIOS[project.settings.aspectRatio];
  const turned = Math.abs(a.rotation ?? 0) % 180 === 90;
  const ratio = turned ? (a.height ?? 1) / (a.width ?? 1) : (a.width ?? 1) / (a.height ?? 1);
  const off = ratio / (f.w / f.h);
  return Math.max(off, 1 / off) > 1.5 ? "blur" : "cover";
}

/** The photos over the whole reel: the song shared between them, each change on a strong beat. `hits`: reel seconds. */
function layPhotos(project: Project, assets: Record<string, Asset>, total: number, hits: StepHit[], drop: number | null, gen: Clip["gen"], keep: Clip[]): { clips: Clip[]; left: number } {
  const { change, look } = project.water!;
  const all = waterPhotos(project, assets);
  const photos = all.slice(0, Math.max(1, Math.floor(total / PHOTO_MIN)));
  const wait = opens(change, MIDDLE).duration / 2;
  /** The best beat near a moment. */
  const near = (ideal: number, lo: number, hi: number) => {
    let at = clamp(ideal, lo, hi);
    let most = -1;
    for (const h of hits) {
      if (h.t < lo || h.t > hi) continue;
      const score = h.p + (drop != null && Math.abs(h.t - drop) < 0.06 ? 0.8 : 0) - Math.abs(h.t - ideal) / 2;
      if (score > most) [at, most] = [h.t, score];
    }
    return at;
  };
  // With several photos the first one comes back at the very end.
  const last = total - BACK;
  const back = look.loop && photos.length > 1 && last >= photos.length * PHOTO_MIN * 0.9 ? near(last - 0.6, Math.max(last - 1.6, photos.length * PHOTO_MIN * 0.8), last) : null;
  const until = back ?? total;
  const cuts: number[] = [];
  for (let i = 1; i < photos.length; i++) {
    const lo = (cuts[i - 2] ?? 0) + PHOTO_MIN * 0.8;
    const hi = Math.max(lo, until - (photos.length - i) * PHOTO_MIN * 0.8);
    cuts.push(near((until * i) / photos.length, lo, hi));
  }
  if (back != null) cuts.push(back);
  const shown = back != null ? [...photos, photos[0]] : photos;
  const clips = shown.map((a, i) => {
    const start = i ? r3(cuts[i - 1] + wait) : 0;
    const end = i < shown.length - 1 ? r3(cuts[i] + wait) : total;
    // How the user framed or coloured this photo stays.
    const was = keep.find((c) => c.assetId === a.id);
    const kept = was ? (({ fit, transform, crop, color, look: filter, effects, cutout }) => ({ fit, transform, crop, color, look: filter, effects, cutout }))(was) : { fit: photoFit(a, project) };
    return makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: a.id, start, duration: r3(end - start), volume: 0, gen, ...structuredClone(kept), transitionIn: i ? opens(change, ownSpot(look, a.id)) : null });
  });
  return { clips, left: all.length - photos.length };
}

/** The song's words, when they are turned on. */
function wordClips(project: Project, from: number, to: number, seed: string): Clip[] {
  const st = project.style.lyrics;
  const ly = project.lyrics;
  if (!st?.on || !ly || ly.assetId !== project.audioAssetId || !ly.lines.length) return [];
  const { look, font, x, y, scale, motion, beat, reveal, wordMove, opacity, ghost, drift } = st;
  const beats = project.beats.filter((b) => b.time >= from && b.time < to).map((b) => ({ t: r3(b.time - from), downbeat: b.downbeat }));
  return lyricClips(ly.lines, { songStart: from, songEnd: to, duration: r3(to - from), beats, drop: null, look, font, x, y, scale, motion, beat, reveal, wordMove, opacity, ghost, drift, seed, base: BASE_TEXT });
}
const isWords = (c: Clip) => c.gen?.reason === "lyrics";

export function generateWater(project: Project, assets: Record<string, Asset>, opts: Pick<GenerateOptions, "seed" | "mode" | "fresh">): GenerateResult {
  const setup = project.water!;
  const id = project.audioAssetId;
  const a = project.analysis;
  if (!id || !assets[id]) throw new Error("Add your song first.");
  if (!a) throw new Error(project.analysisStatus === "error" ? "The beats of this song couldn't be found. Open the Song step and try again." : "The music is still being analysed. Try again in a moment.");
  const info = (start: number, end: number): GenerateResult["generation"] => ({
    seed: opts.seed,
    styleId: "simple",
    createdAt: new Date().toISOString(),
    songStart: start,
    songEnd: end,
    signature: { transitions: [], motions: [], look: "none" },
    cuts: 0,
  });
  if (opts.mode !== "full" && waterClips(project.clips).length) {
    const now = project.generation ?? info(0, a.duration);
    const clips = opts.mode === "text" ? [...project.clips.filter((c) => !isWords(c)), ...wordClips(project, now.songStart, now.songEnd, now.seed)] : project.clips;
    return { clips, generation: now, warnings: [] };
  }
  if (!waterPhotos(project, assets).length) throw new Error("Add at least one photo first.");

  const warnings: string[] = [];
  const win = stepsWindow(project);
  const total = r3(win.end - win.start);
  if (total < 1) throw new Error("This part of the song is too short.");
  const gen = { seed: `${WATER_SEED}-${opts.seed}`, slot: -1 };
  const song = waterSong(project, win.start, win.end);
  if (!hasBeats(project, win.start, win.end)) warnings.push("No beats are heard in this part of the song, so no drops fall: the photo only floats. Try “Best part” in the Song step.");
  const old = project.clips.filter(mine);
  const { hits, drop } = songOnReel(song, [], 0, total);
  const row = layPhotos(project, assets, total, hits, setup.look.wave ? drop : null, gen, opts.fresh ? [] : photosOf(old));
  if (row.left) warnings.push(`${row.left} ${row.left === 1 ? "photo doesn’t" : "photos don’t"} fit: each one is shown for at least ${PHOTO_MIN} seconds. Choose a longer part of the song to see them all.`);
  const clips: Clip[] = [
    makeClip({
      trackId: TRACK_IDS.music,
      type: "audio",
      assetId: id,
      start: 0,
      duration: total,
      sourceIn: win.start,
      fadeIn: win.start > 0.5 ? 0.08 : 0,
      fadeOut: win.end < a.duration - 0.5 ? 0.35 : 0,
      label: assets[id].name,
      gen,
    }),
    ...row.clips,
    makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: total, label: "Water drops", gen, fx: { kind: "water", intensity: 1, water: { ...structuredClone(setup.look), song } } }),
    ...wordClips(project, win.start, win.end, opts.seed),
  ];
  // What the user added by hand stays, as long as the reel is now.
  const hand = project.clips.filter((c) => !mine(c) && !isWords(c) && !(c.type === "audio" && c.trackId === TRACK_IDS.music));
  const added = hand.filter((c) => c.start < total - 0.3).map((c) => (c.start + c.duration > total ? { ...c, duration: r3(total - c.start) } : c));
  if (added.length < hand.length) warnings.push("What you had added after the new end was left out. It is still in Versions.");
  return { clips: [...clips, ...added], generation: info(win.start, win.end), warnings };
}

/** Every photo opens the other way, on the same beat and with the same timing. */
function reopen(clips: Clip[], setup: WaterSetup): Clip[] {
  const next = new Map<string, Clip>();
  const row = photosOf(clips);
  row.forEach((c, i) => {
    const old = c.transitionIn;
    const prev = row[i - 1];
    if (!prev || !old || !c.assetId || !mine(c)) return;
    const spec = opens(setup.change, ownSpot(setup.look, c.assetId));
    // A change starts on its beat and is centred on the cut, so a longer one needs a later cut.
    const by = r3((spec.duration - old.duration) / 2);
    const before = next.get(prev.id) ?? prev;
    if (Math.abs(prev.start + prev.duration - c.start) < 0.05) next.set(prev.id, { ...before, duration: r3(before.duration + by) });
    next.set(c.id, { ...c, start: r3(c.start + by), duration: r3(c.duration - by), transitionIn: spec });
  });
  return normalizeTransitions(clips.map((c) => next.get(c.id) ?? c));
}

/** The reel after the setup was changed from `before`. The photos are only laid again when what counts for them was changed. */
export function restyleWater(before: WaterSetup, project: Project, assets: Record<string, Asset>): Clip[] {
  const setup = project.water!;
  const layer = waterClips(project.clips);
  if (!layer.length) return project.clips;
  let clips = project.clips.map((c) => (c.fx?.kind === "water" && c.fx.water ? { ...c, fx: { ...c.fx, water: { ...structuredClone(setup.look), song: c.fx.water.song } } } : c));
  if (setup.on !== before.on) clips = refreshWater({ ...project, clips });
  if (setup.change !== before.change) clips = reopen(clips, setup);
  const row = photosOf(clips);
  if (setup.look.loop !== before.look.loop && row.length > 1 && row.every(mine)) {
    const total = Math.max(...layer.map((c) => c.start + c.duration));
    const { hits, drop } = songOnReel(waterClips(clips)[0].fx!.water!.song, clips, Math.min(...layer.map((c) => c.start)), total);
    const next = layPhotos(project, assets, total, hits, setup.look.wave ? drop : null, layer[0].gen, row);
    if (next.clips.length) return [...clips.filter((c) => !row.includes(c)), ...next.clips];
  }
  // The ring a photo opens in falls where its drops fall.
  return clips.map((c) => (c.transitionIn?.at && c.assetId && mine(c) ? { ...c, transitionIn: { ...c.transitionIn, at: ownSpot(setup.look, c.assetId) } } : c));
}

/** The reel as "Make" would lay it out, for the preview of the look. */
export function previewWater(project: Project, assets: Record<string, Asset>): Clip[] {
  try {
    // The same ids every time: the song then plays on while the look is changed.
    return generateWater({ ...project, clips: [] }, assets, { seed: "preview", mode: "full", fresh: true }).clips.map((c, i) => ({ ...c, id: `water-preview-${c.type}-${c.assetId ?? ""}-${i}` }));
  } catch {
    return [];
  }
}
