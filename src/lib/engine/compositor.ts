/**
 * The compositor draws one frame of a project at time t.
 *
 * It is the single source of truth for what a reel looks like: the browser preview and the
 * export worker both call `renderFrame`, so exports match the preview exactly.
 */
import { TRACK_IDS } from "./project";
import { renderTalk } from "./ai-talk-draw";
import { renderSteps } from "./beat-steps-draw";
import { renderGlow } from "./beat-glow-draw";
import { drawSurface, releaseSide, resetCtx, rgbSplit, sideSurface, vignette, type Ctx, type Surface, type SurfaceFactory, type SurfacePool } from "./canvas";
import { ease } from "./easing";
import { fontStack } from "./fonts";
import { sourceTimeAt, transformAt } from "./keyframes";
import { lightEnvelope, renderLight } from "./lights";
import { currentWord } from "./captions";
import { keyPixels } from "./chroma";
import { clipNeedsMask, cutoutActive, needsWhole } from "./cutout";
import { colorFilter, combinedAdjust, isNeutral, LOOKS } from "./looks";
import { besideSign } from "./beat-steps-sign-reel";
import { Rng } from "./random";
import { hasSubjects, lookOf } from "./shot-look";
import { placeMatrix, sourceToFrame } from "./tracking";
import { correctionAt, steadyOn } from "./stabilize";
import { renderTransition } from "./transitions";
import { DEFAULT_COLOR, type Asset, type ChromaSpec, type Clip, type Project, type TextSpec, type Track, type Transform, type Watermark } from "./types";
import { renderWater } from "./water-draw";

export interface FrameSource {
  image: CanvasImageSource;
  width: number;
  height: number;
  /** Smooth slow motion: the next real frame, blended on top by w (0..1). */
  next?: { image: CanvasImageSource; w: number } | null;
  /** The source time this frame really is (a playing preview can be a moment off the time asked for). */
  time?: number;
}

export interface RenderEnv {
  pool: SurfacePool;
  factory: SurfaceFactory;
  assets: Record<string, Asset | undefined>;
  /** Returns the decoded frame of an asset at a source time (seconds), or null if not ready. */
  getFrame(clip: Clip, asset: Asset, sourceTime: number): FrameSource | null;
  noise?: Surface | null;
  /** Lower sample counts for live preview. */
  quality: "preview" | "export";
  /** Low-resolution scratch surfaces for cheap blurs (created on demand). */
  small?: SurfacePool;
  /**
   * The person in a frame as a mask (white; alpha = person), any size, covering the whole
   * source picture; null when not available (then cut-out effects are skipped).
   * `whole`: arms and feet matter too, so it may take longer to look.
   */
  getMask?(clip: Clip, asset: Asset, sourceTime: number, src: FrameSource, whole?: boolean): CanvasImageSource | null;
}

/** A 1/div-resolution scratch surface: blurring small and scaling up is far cheaper than a full-res blur. */
export function smallSurface(env: RenderEnv, W: number, H: number, div = 8): Surface {
  const w = Math.max(2, Math.ceil(W / div));
  const h = Math.max(2, Math.ceil(H / div));
  return sideSurface(env.pool, env.factory, w, h);
}

export type RenderableProject = Pick<Project, "tracks" | "clips" | "settings">;

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/* ------------------------------------------------------------------ */
/* Indexing                                                            */
/* ------------------------------------------------------------------ */

const indexCache = new WeakMap<Clip[], Map<string, Clip[]>>();

export function clipsByTrack(clips: Clip[]): Map<string, Clip[]> {
  let idx = indexCache.get(clips);
  if (!idx) {
    idx = new Map();
    for (const c of clips) {
      let list = idx.get(c.trackId);
      if (!list) idx.set(c.trackId, (list = []));
      list.push(c);
    }
    for (const list of idx.values()) list.sort((a, b) => a.start - b.start);
    indexCache.set(clips, idx);
  }
  return idx;
}

const plainCache = new WeakMap<Clip[], RenderableProject>();

/**
 * The reel without looks, lights and effects ("Hold to compare"): colour rows and effect rows
 * are left out, photos lose their look, colour and effects. Motion, transitions and text stay.
 */
export function withoutLooks(p: RenderableProject): RenderableProject {
  const hit = plainCache.get(p.clips);
  if (hit && hit.tracks === p.tracks && hit.settings === p.settings) return hit;
  const fxRows = new Set(p.tracks.filter((t) => t.kind === "fx").map((t) => t.id));
  const clips = p.clips
    // The falling ball is the picture itself, not an effect on one.
    .filter((c) => c.fx?.kind === "beatSteps" || (!fxRows.has(c.trackId) && c.type !== "fx"))
    .map((c) => (c.type === "media" ? { ...c, look: "none" as const, color: { ...DEFAULT_COLOR }, effects: [], cutout: null } : c));
  const out = { ...p, clips };
  plainCache.set(p.clips, out);
  return out;
}

export function projectDuration(p: Pick<Project, "clips">): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, c.start + c.duration);
  return end;
}

/** Visual tracks in render order (bottom first), honouring hide and solo. */
export function renderTracks(tracks: Track[]): Track[] {
  const visual = tracks.filter((t) => t.kind !== "audio");
  const solo = visual.some((t) => t.solo);
  return visual.filter((t) => !t.hidden && (!solo || t.solo)).reverse();
}

/* ------------------------------------------------------------------ */
/* Frame rendering                                                     */
/* ------------------------------------------------------------------ */

/** Layers that belong to the picture, whatever row they are on. */
const isPicture = (c: Clip) => c.fx?.kind === "beatSteps" || c.fx?.kind === "water";

export function renderFrame(target: Surface, project: RenderableProject, t: number, env: RenderEnv) {
  const { ctx, width: W, height: H } = target;
  resetCtx(ctx);
  ctx.fillStyle = project.settings.background || "#000";
  ctx.fillRect(0, 0, W, H);

  const byTrack = clipsByTrack(project.clips);
  const frame = Math.floor(t * 30 + 1e-6);

  const tracks = renderTracks(project.tracks);
  // The falling ball (or the water over a photo) is the picture itself: over the main videos, under everything else (colour looks, lights, overlays).
  let balls = tracks.filter((x) => x.kind === "fx").flatMap((x) => (byTrack.get(x.id) ?? []).filter((c) => isPicture(c)));
  const drawBalls = () => {
    for (const c of balls) if (t >= c.start && t < c.start + c.duration) applyFx(target, c, t, env, frame, project.clips);
    balls = [];
  };
  // So is the light behind the person: zooms, shakes and colours then move it along with them.
  let glows = tracks.filter((x) => x.kind === "fx").flatMap((x) => (byTrack.get(x.id) ?? []).filter((c) => c.fx?.kind === "beatGlow"));
  const drawGlows = () => {
    for (const c of glows)
      if (needsWhole(c) && t >= c.start && t < c.start + c.duration) {
        const back = c.fx!.glow?.back;
        const who = personPlace(project, t, env, W, H, back?.follow);
        if (back) fadePicture(target, project, t, env);
        renderGlow(target, c, t, env, project.clips, who.seen && back?.cut !== false ? peopleMask(project, t, env, W, H, true, !!back) : null, who);
      }
    glows = [];
  };
  for (const track of tracks) {
    if (track.id !== TRACK_IDS.main) {
      drawBalls();
      drawGlows();
    }
    const list = byTrack.get(track.id);
    if (!list?.length) continue;
    if (track.kind === "video") renderVideoTrack(target, list, t, env, frame);
    else if (track.kind === "fx") {
      for (const c of list) if (!isPicture(c) && c.fx?.kind !== "beatGlow" && t >= c.start && t < c.start + c.duration) applyFx(target, c, t, env, frame, project.clips);
    } else if (track.kind === "text") {
      // Text behind the person: the person (from the picture so far) is drawn again over it.
      let front: Surface | null | undefined;
      for (const c of list) {
        if (t < c.start || t >= c.start + c.duration) continue;
        if (c.text?.behind && env.getMask && front === undefined) front = frontOfPicture(target, project, t, env);
        drawText(ctx, c, t - c.start, W, H);
        if (c.text?.behind && front) {
          resetCtx(ctx);
          ctx.drawImage(front.canvas, 0, 0);
        }
      }
    }
  }
  drawBalls();
  drawGlows();
  const wm = project.settings.watermark;
  if (wm?.text.trim() && (wm.corner || wm.endCard)) {
    const duration = projectDuration(project);
    // A 3D name on the wall is enough: the same name isn't written over it.
    const beside = besideSign(tracks.flatMap((x) => byTrack.get(x.id) ?? []), project.clips, t, duration - END_CARD_S, W / H, env.quality !== "export");
    drawWatermark(ctx, beside.card ? wm : { ...wm, endCard: false }, t, duration, W, H, beside.corner);
  }
  env.pool.releaseAll();
  env.small?.releaseAll();
  releaseSide(env.pool);
}

/** End card length (seconds). */
export const END_CARD_S = 1.5;

/** Your name: small in a corner, and big in the middle over the last 1.5 s (the picture dims). `corner`: how much of the small one is seen. */
export function drawWatermark(ctx: Ctx, wm: Watermark, t: number, duration: number, W: number, H: number, corner = 1) {
  const text = wm.text.trim();
  const m = Math.min(W, H);
  const cardStart = duration - END_CARD_S;
  const card = wm.endCard && duration > END_CARD_S + 1 && t >= cardStart ? clamp((t - cardStart) / 0.4, 0, 1) : 0;
  resetCtx(ctx);
  ctx.save();
  ctx.textBaseline = "middle";
  if (wm.corner && card < 1 && corner > 0) {
    // Inside Instagram's safe area: clear of the top bar, and of the buttons and caption at the bottom.
    const size = Math.round(m * 0.034);
    ctx.font = `700 ${size}px ${fontStack("Inter")}`;
    const left = wm.position === "tl" || wm.position === "bl";
    const top = wm.position === "tl" || wm.position === "tr";
    const x = left ? W * 0.05 : W * 0.95;
    const y = top ? H * (H > W ? 0.1 : 0.07) : H * (H > W ? 0.8 : 0.92);
    ctx.textAlign = left ? "left" : "right";
    ctx.globalAlpha = 0.72 * (1 - card) * corner;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = size * 0.35;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x, y);
  }
  if (card > 0) {
    ctx.shadowColor = "transparent";
    ctx.globalAlpha = 0.7 * card;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, W, H);
    let size = Math.round(m * 0.085);
    ctx.font = `800 ${size}px ${fontStack("Inter")}`;
    const w = ctx.measureText(text).width;
    if (w > W * 0.86) {
      size = Math.max(10, Math.floor((size * W * 0.86) / w));
      ctx.font = `800 ${size}px ${fontStack("Inter")}`;
    }
    ctx.textAlign = "center";
    ctx.globalAlpha = card;
    ctx.fillStyle = "#ffffff";
    const s = 0.85 + 0.15 * ease("backOut", card);
    ctx.translate(W / 2, H / 2);
    ctx.scale(s, s);
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

function renderVideoTrack(target: Surface, list: Clip[], t: number, env: RenderEnv, frame: number) {
  const { ctx, width: W, height: H } = target;

  // 1) Transition windows take priority.
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const tr = b.transitionIn;
    if (!tr || tr.type === "cut" || tr.duration <= 0) continue;
    const half = tr.duration / 2;
    if (t < b.start - half || t >= b.start + half) continue;
    const prev = i > 0 && Math.abs(list[i - 1].start + list[i - 1].duration - b.start) < 0.05 ? list[i - 1] : null;
    const layerA = prev ? clipLayer(prev, t, env, frame, W, H) : null;
    const layerB = clipLayer(b, t, env, frame, W, H);
    const raw = (t - (b.start - half)) / tr.duration;
    renderTransition(tr.type, {
      ctx,
      a: layerA,
      b: layerB,
      p: ease(tr.easing, raw),
      W,
      H,
      intensity: tr.intensity ?? 1,
      pool: env.pool,
      frame,
      at: tr.at,
    });
    return;
  }

  // 2) Plain clip at t. Simple clips draw straight onto the frame (no intermediate layer).
  for (const c of list) {
    if (t >= c.start && t < c.start + c.duration) {
      const asset = c.assetId ? env.assets[c.assetId] : undefined;
      if (c.type === "media" && asset && !c.effects.some((e) => e.enabled && e.amount > 0) && isNeutral(c.look, c.color) && !c.chroma && !(env.getMask && clipNeedsMask(c))) {
        drawMediaSample(ctx, c, asset, t - c.start, env, W, H, 1, frame);
        return;
      }
      const layer = clipLayer(c, t, env, frame, W, H);
      if (layer) drawSurface(ctx, layer);
      return;
    }
    if (c.start > t) return;
  }
}

/** Draw a clip (with its transform, colour and effects) into a fresh full-frame layer. */
export function clipLayer(clip: Clip, t: number, env: RenderEnv, frame: number, W: number, H: number): Surface | null {
  if (clip.type !== "media") return null;
  const layer = env.pool.acquire();
  const lt = t - clip.start;
  const asset = clip.assetId ? env.assets[clip.assetId] : undefined;
  if (!asset) {
    drawMissing(layer.ctx, W, H);
    return layer;
  }

  const blurFx = clip.effects.find((e) => e.enabled && e.type === "motionBlur");
  const samples = blurFx ? (env.quality === "export" ? 1 + Math.round(blurFx.amount * 6) : 1 + Math.round(blurFx.amount * 2)) : 1;
  const shutter = blurFx ? (blurFx.amount * 1.2) / 30 : 0;
  for (let s = 0; s < samples; s++) {
    const st = samples === 1 ? lt : lt - shutter * (s / (samples - 1));
    drawMediaSample(layer.ctx, clip, asset, st, env, W, H, s === 0 ? 1 : 1 / (s + 1), frame);
  }

  // Green screen first, on the camera's own colours.
  if (clip.chroma) applyChroma(layer, clip.chroma, env, W, H);

  // Colour overlays (temperature, split tone, fade, vignette, grain) only touch drawn pixels.
  const adj = combinedAdjust(clip.look, clip.color);
  if (!isNeutral(clip.look, clip.color)) applyColorOverlays(layer, clip.look, adj, env, frame);
  applyClarity(layer, LOOKS[clip.look ?? "none"]?.clarity ?? 0, env);

  // Clip effects
  for (const fx of clip.effects) {
    if (!fx.enabled || fx.amount <= 0) continue;
    if (fx.type === "rgbSplit") {
      const copy = env.pool.acquire();
      copy.ctx.drawImage(layer.canvas, 0, 0);
      const tA = env.pool.acquire();
      const tB = env.pool.acquire();
      layer.ctx.clearRect(0, 0, W, H);
      rgbSplit(layer.ctx, copy, W * 0.008 * fx.amount * (1 + 0.5 * Math.sin(lt * 9)), tA, tB);
      layer.ctx.globalCompositeOperation = "destination-in";
      layer.ctx.drawImage(copy.canvas, 0, 0);
      layer.ctx.globalCompositeOperation = "source-over";
    } else if (fx.type === "glow") {
      const sm = smallSurface(env, W, H, 4);
      sm.ctx.filter = `blur(${(Math.min(sm.width, sm.height) * 0.02).toFixed(1)}px) brightness(1.2)`;
      sm.ctx.drawImage(layer.canvas, 0, 0, sm.width, sm.height);
      sm.ctx.filter = "none";
      layer.ctx.save();
      layer.ctx.globalCompositeOperation = "screen";
      layer.ctx.globalAlpha = 0.55 * fx.amount;
      layer.ctx.drawImage(sm.canvas, 0, 0, W, H);
      layer.ctx.restore();
    } else if (fx.type === "pixelate") {
      const size = Math.max(2, Math.round(fx.amount * 28 * (Math.min(W, H) / 1080)));
      const sw = Math.max(1, Math.round(W / size));
      const sh = Math.max(1, Math.round(H / size));
      const small = env.pool.acquire();
      small.ctx.drawImage(layer.canvas, 0, 0, sw, sh);
      layer.ctx.clearRect(0, 0, W, H);
      layer.ctx.imageSmoothingEnabled = false;
      layer.ctx.drawImage(small.canvas, 0, 0, sw, sh, 0, 0, W, H);
      layer.ctx.imageSmoothingEnabled = true;
    }
  }
  if (env.getMask && clipNeedsMask(clip)) applyCutout(layer, clip, t, env, W, H);
  return layer;
}

/** Green screen on a clip's layer (half size in the preview for speed, full size in exports). */
function applyChroma(layer: Surface, spec: ChromaSpec, env: RenderEnv, W: number, H: number) {
  const half = env.quality !== "export";
  const s = half ? smallSurface(env, W, H, 2) : layer;
  if (half) s.ctx.drawImage(layer.canvas, 0, 0, s.width, s.height);
  const img = s.ctx.getImageData(0, 0, s.width, s.height);
  keyPixels(img.data, spec);
  s.ctx.putImageData(img, 0, 0);
  if (half) {
    resetCtx(layer.ctx);
    layer.ctx.clearRect(0, 0, W, H);
    layer.ctx.drawImage(s.canvas, 0, 0, W, H);
  }
}

/**
 * Where a picture ends inside the frame, fade it out there: someone cut off by the camera then goes into
 * the dark instead of ending in a straight line. Draws in the picture's own place (after placeSource).
 */
function fadeEdges(ctx: Ctx, clip: Clip, tr: Transform, W: number, H: number, sw: number, sh: number, how: "destination-out" | "source-over") {
  const inside = (u: number, v: number) => {
    const p = sourceToFrame(clip.fit, tr, W, H, sw, sh, u, v);
    return [0.5 + p.x, 0.5 + p.y];
  };
  const sides = [
    { gap: inside(0, 0.5)[0], line: [-1, 0], most: 0.2 },
    { gap: 1 - inside(1, 0.5)[0], line: [1, 0], most: 0.2 },
    // Little at the top: the hair is often close to it.
    { gap: inside(0.5, 0)[1], line: [0, -1], most: 0.05 },
    { gap: 1 - inside(0.5, 1)[1], line: [0, 1], most: 0.3 },
  ];
  ctx.globalCompositeOperation = how;
  ctx.globalAlpha = 1;
  for (const { gap, line, most } of sides) {
    // Grows with how far inside it ends, so nothing jumps while the picture moves.
    const band = Math.min(sw, sh) * most * clamp(gap / 0.06, 0, 1);
    if (band < 1) continue;
    const [x, y] = [(line[0] * sw) / 2, (line[1] * sh) / 2];
    const g = ctx.createLinearGradient(x, y, x - line[0] * band, y - line[1] * band);
    for (const [at, a] of [[0, 1], [0.08, 0.98], [0.3, 0.78], [0.55, 0.4], [0.8, 0.1], [1, 0]]) g.addColorStop(at, `rgba(0,0,0,${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(-sw / 2 - 2, -sh / 2 - 2, sw + 4, sh + 4);
  }
}

/** The same for the finished picture under a "Backlight", when one photo or video is on screen. */
function fadePicture(on: Surface, project: RenderableProject, t: number, env: RenderEnv) {
  const seen = visibleMediaAt(project, t);
  const clip = seen[0]?.clip;
  const asset = clip?.assetId ? env.assets[clip.assetId] : undefined;
  if (seen.length !== 1 || !clip || !asset?.width || !asset.height) return;
  const { ctx, width: W, height: H } = on;
  const tr = clipTransform(clip, t - clip.start);
  ctx.save();
  placeSource(ctx, clip, tr, W, H, asset.width, asset.height);
  fadeEdges(ctx, clip, tr, W, H, asset.width, asset.height, "source-over");
  ctx.restore();
}

/** The person mask of a media clip at t, placed exactly like its picture; null without one. */
function personMask(clip: Clip, t: number, env: RenderEnv, W: number, H: number, whole = false, soft = false): Surface | null {
  if (!env.getMask || clip.type !== "media" || !clip.assetId) return null;
  const asset = env.assets[clip.assetId];
  if (!asset) return null;
  const lt = t - clip.start;
  const dur = asset.duration ?? 0;
  let srcT = sourceTimeAt(clip, lt);
  if (asset.kind === "video" && dur > 0) srcT = clamp(srcT, 0, Math.max(0, dur - 0.04));
  const src = env.getFrame(clip, asset, srcT);
  if (!src) return null;
  const m = env.getMask(clip, asset, srcT, src, whole);
  if (!m) return null;
  const out = env.pool.acquire();
  const ctx = out.ctx;
  const tr = clipTransform(clip, lt);
  const sw = src.width || 1;
  const sh = src.height || 1;
  ctx.save();
  ctx.globalAlpha = clamp(tr.opacity, 0, 1);
  placeSource(ctx, clip, tr, W, H, sw, sh);
  steady(ctx, clip, asset, src.time ?? srcT, sw, sh);
  ctx.drawImage(m, -sw / 2, -sh / 2, sw, sh);
  if (soft) fadeEdges(ctx, clip, tr, W, H, sw, sh, "destination-out");
  ctx.restore();
  return out;
}

/**
 * The frame blurred by r px and zoomed by `scale` (to hide the soft border). A strong blur is drawn
 * at a quarter of the size and scaled up: it looks the same and costs a fraction (the filter's
 * work grows with the radius and the pixels).
 */
function drawBlurred(ctx: Ctx, env: RenderEnv, copy: Surface, r: number, scale: number, W: number, H: number) {
  if (r < 8) {
    drawSurface(ctx, copy, { filter: `blur(${r.toFixed(1)}px)`, scale });
    return;
  }
  const sm = smallSurface(env, W, H, 4);
  const k = sm.width / W;
  sm.ctx.save();
  sm.ctx.clearRect(0, 0, sm.width, sm.height);
  sm.ctx.filter = `blur(${(r * k).toFixed(2)}px)`;
  sm.ctx.drawImage(copy.canvas, 0, 0, sm.width, sm.height);
  sm.ctx.restore();
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.translate(W / 2, H / 2);
  ctx.scale(scale, scale);
  ctx.drawImage(sm.canvas, 0, 0, sm.width, sm.height, -W / 2, -H / 2, W, H);
  ctx.restore();
}

/** A soft glow just outside the person: the mask blurred small, coloured, drawn under the person. */
function drawOutline(ctx: Ctx, mask: Surface, color: string, env: RenderEnv, W: number, H: number) {
  const sm = smallSurface(env, W, H, 4);
  const r = Math.max(1, Math.min(sm.width, sm.height) * 0.018);
  sm.ctx.filter = `blur(${r.toFixed(1)}px)`;
  sm.ctx.drawImage(mask.canvas, 0, 0, sm.width, sm.height);
  sm.ctx.filter = "none";
  sm.ctx.globalCompositeOperation = "source-in";
  sm.ctx.fillStyle = color;
  sm.ctx.fillRect(0, 0, sm.width, sm.height);
  sm.ctx.globalCompositeOperation = "source-over";
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(sm.canvas, 0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(sm.canvas, 0, 0, W, H);
  ctx.restore();
}

/** Background change and glow of a clip's person cut-out, on the clip's own layer. */
function applyCutout(layer: Surface, clip: Clip, t: number, env: RenderEnv, W: number, H: number) {
  const spec = clip.cutout;
  if (!cutoutActive(spec)) return;
  const mask = personMask(clip, t, env, W, H);
  if (!mask) return;
  const a = clamp(spec.amount, 0, 1);
  const person = env.pool.acquire();
  person.ctx.drawImage(layer.canvas, 0, 0);
  person.ctx.globalCompositeOperation = "destination-in";
  person.ctx.drawImage(mask.canvas, 0, 0);
  person.ctx.globalCompositeOperation = "source-over";

  const bg = env.pool.acquire();
  const b = bg.ctx;
  if (spec.bg === "blur") {
    const sm = smallSurface(env, W, H, 4);
    sm.ctx.filter = `blur(${(Math.min(sm.width, sm.height) * (0.008 + 0.03 * a)).toFixed(1)}px)`;
    sm.ctx.drawImage(layer.canvas, 0, 0, sm.width, sm.height);
    sm.ctx.filter = "none";
    b.drawImage(layer.canvas, 0, 0);
    b.drawImage(sm.canvas, 0, 0, W, H);
  } else if (spec.bg === "dark") {
    b.drawImage(layer.canvas, 0, 0);
    b.globalCompositeOperation = "source-atop";
    b.globalAlpha = 0.45 + 0.5 * a;
    b.fillStyle = "#000";
    b.fillRect(0, 0, W, H);
  } else if (spec.bg === "bw") {
    b.filter = `grayscale(1) brightness(${(1 - 0.3 * a).toFixed(2)}) contrast(1.1)`;
    b.drawImage(layer.canvas, 0, 0);
    b.filter = "none";
  } else if (spec.bg === "color") {
    b.drawImage(layer.canvas, 0, 0);
    b.globalAlpha = 0.35 + 0.65 * a;
    b.fillStyle = spec.color || "#111827";
    b.fillRect(0, 0, W, H);
  } else if (spec.bg === "keep") {
    b.drawImage(layer.canvas, 0, 0);
  }
  resetCtx(b);

  const L = layer.ctx;
  resetCtx(L);
  L.clearRect(0, 0, W, H);
  L.drawImage(bg.canvas, 0, 0);
  if (spec.outline) drawOutline(L, mask, spec.outline, env, W, H);
  L.drawImage(person.canvas, 0, 0);
}

/** The people of the photos/videos on screen, as one mask. Null when there is none. */
function peopleMask(project: RenderableProject, t: number, env: RenderEnv, W: number, H: number, whole = false, soft = false): Surface | null {
  let masks: Surface | null = null;
  for (const { clip } of visibleMediaAt(project, t)) {
    const m = personMask(clip, t, env, W, H, whole, soft);
    if (!m) continue;
    if (!masks) masks = m;
    else masks.ctx.drawImage(m.canvas, 0, 0);
  }
  return masks;
}

/**
 * Where a light hangs behind the person of the shot at t: round the head and shoulders, 0..1 of the
 * frame. The same for the whole shot, like a lamp in the room; `follow`: it moves along, slowly.
 * `seen` is false when it is known that nobody is in it; `gain` makes dark and bright recordings alike.
 */
export function personPlace(project: Pick<Project, "clips">, t: number, env: Pick<RenderEnv, "assets">, W: number, H: number, follow = false): { x: number; y: number; seen: boolean; gain: number } {
  const clip = project.clips.find((c) => c.trackId === TRACK_IDS.main && c.type === "media" && t >= c.start && t < c.start + c.duration);
  const asset = clip?.assetId ? env.assets[clip.assetId] : undefined;
  const gain = asset?.score ? clamp(Math.pow(0.45 / Math.max(0.08, asset.score.brightness), 0.7), 0.65, 1.8) : 1;
  const usual = { x: 0.5, y: 0.4, seen: true, gain };
  if (!clip || !asset || !hasSubjects(asset.subjects) || !asset.subjects.samples.length) return usual;
  const video = asset.kind === "video";
  const ends = video ? [sourceTimeAt(clip, 0), sourceTimeAt(clip, clip.duration)] : [0, 0];
  let [from, to] = [Math.min(...ends), Math.max(...ends)];
  // A video that was cut before has more than one shot in it: each has its own place.
  const now = video ? sourceTimeAt(clip, t - clip.start) : 0;
  for (const cut of (video && asset.highlights?.scenes) || []) {
    if (cut <= now + 0.02) from = Math.max(from, cut);
    else to = Math.min(to, cut - 0.05);
  }
  const look = lookOf(asset.subjects.samples, from, to);
  if (look.framing === "none") return { ...usual, seen: look.seen > 0 };
  const inShot = asset.subjects.samples.filter((s) => s.box && (!video || (s.t >= from - 1e-3 && s.t <= to + 1e-3)));
  // Between the highest place of the head and the usual one: right for a squat, up and down.
  const tops = inShot.map((s) => s.box![1]).sort((a, b) => a - b);
  let top = tops[Math.floor(tops.length * 0.4)] ?? Math.max(0, look.y - 0.25);
  let middle = look.x;
  if (follow && video && inShot.length > 1) {
    // Where the person is about now: near moments count most, so the light glides.
    let [sum, sx, sy] = [0, 0, 0];
    for (const s of inShot) {
      const k = Math.exp(-(((s.t - now) / 0.7) ** 2)) + 1e-6;
      sum += k;
      sx += (k * (s.box![0] + s.box![2])) / 2;
      sy += k * s.box![1];
    }
    [middle, top] = [sx / sum, sy / sum];
  }
  const p = sourceToFrame(clip.fit, transformAt(clip, 0), W, H, asset.width || W, asset.height || H, middle, top);
  return { x: clamp(0.5 + p.x, 0.15, 0.85), y: clamp(0.5 + p.y + 0.13, 0.22, 0.65), seen: true, gain };
}

/**
 * For text behind the person: the finished picture (all rows below the text) cut to the people
 * of the photos/videos on screen, to draw again over that text. Null when there is no mask.
 */
function frontOfPicture(target: Surface, project: RenderableProject, t: number, env: RenderEnv): Surface | null {
  const { width: W, height: H } = target;
  const masks = peopleMask(project, t, env, W, H);
  if (!masks) return null;
  const front = env.pool.acquire();
  front.ctx.drawImage(target.canvas, 0, 0);
  front.ctx.globalCompositeOperation = "destination-in";
  front.ctx.drawImage(masks.canvas, 0, 0);
  front.ctx.globalCompositeOperation = "source-over";
  return front;
}

/** A clip's transform at a local time, with its shake effect. */
function clipTransform(clip: Clip, lt: number): Transform {
  const tr: Transform = transformAt(clip, lt);
  const shakeFx = clip.effects.find((e) => e.enabled && e.type === "shake");
  if (shakeFx) {
    const r = new Rng(`${clip.id}-shake-${Math.floor((clip.start + lt) * 24)}`);
    tr.x += r.range(-1, 1) * 0.012 * shakeFx.amount;
    tr.y += r.range(-1, 1) * 0.012 * shakeFx.amount;
    tr.rotation += r.range(-1, 1) * 0.8 * shakeFx.amount;
  }
  return tr;
}

/**
 * Move ctx so that a source of sw×sh drawn at (-sw/2, -sh/2) lands where the clip shows it:
 * fit, position, turn, 3D turn and zoom. Returns the fit scale.
 */
function placeSource(ctx: Ctx, clip: Clip, tr: Transform, W: number, H: number, sw: number, sh: number): number {
  // One matrix shared with motion tracking (tracking.ts), so followed points land exactly.
  const { m, fit } = placeMatrix(clip.fit, tr, W, H, sw, sh);
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  return fit;
}

/** Steady a shaky video: move the picture (and the mask of who is in it) against the camera's jitter. With a cut-out of its own it is left as it is. */
function steady(ctx: Ctx, clip: Clip, asset: Asset, srcT: number, sw: number, sh: number) {
  if (asset.kind !== "video" || !steadyOn(clip.stabilize, asset.stab) || clipNeedsMask(clip)) return;
  const c = correctionAt(asset.stab, srcT);
  ctx.scale(c.s, c.s);
  ctx.rotate(rad(c.r));
  ctx.translate(c.x * sw, c.y * sh);
}

function drawMediaSample(ctx: Ctx, clip: Clip, asset: Asset, lt: number, env: RenderEnv, W: number, H: number, alpha: number, frame: number) {
  const dur = asset.duration ?? 0;
  let srcT = sourceTimeAt(clip, lt);
  if (asset.kind === "video" && dur > 0) srcT = clamp(srcT, 0, Math.max(0, dur - 0.04));
  const src = env.getFrame(clip, asset, srcT);
  if (!src) return;

  const tr = clipTransform(clip, lt);
  const sw = src.width || 1;
  const sh = src.height || 1;
  const cover = Math.max(W / sw, H / sh);
  const adj = combinedAdjust(clip.look, clip.color);
  const colorF = colorFilter(clip.look, adj);
  const blurPx = Math.max(0, tr.blur) * (Math.min(W, H) / 1080);

  ctx.save();
  ctx.globalAlpha = alpha * clamp(tr.opacity, 0, 1);

  if (clip.fit === "blur") {
    // Blurred, darkened, cover-scaled background (moves less than the foreground = parallax).
    // Drawn on a 1/8-size surface and scaled up: same look, a fraction of the cost.
    const sm = smallSurface(env, W, H, 8);
    const k = sm.width / W;
    const sc = sm.ctx;
    sc.save();
    sc.translate(sm.width / 2 - tr.x * sm.width * 0.4, sm.height / 2 - tr.y * sm.height * 0.4);
    const s = cover * k * 1.15 * (1 + (Math.max(tr.scaleX, tr.scaleY) - 1) * 0.3);
    sc.scale(s, s);
    sc.filter = `blur(${Math.max(1, Math.min(sm.width, sm.height) * 0.03).toFixed(1)}px) brightness(0.62) ${colorF}`.trim();
    sc.drawImage(src.image, -sw / 2, -sh / 2, sw, sh);
    sc.restore();
    ctx.drawImage(sm.canvas, 0, 0, sm.width, sm.height, -W * 0.02, -H * 0.02, W * 1.04, H * 1.04);
  }

  const fit = placeSource(ctx, clip, tr, W, H, sw, sh);
  steady(ctx, clip, asset, src.time ?? srcT, sw, sh);
  const filters = [colorF, blurPx > 0.3 ? `blur(${(blurPx / (fit * Math.max(0.05, Math.abs(tr.scaleX)))).toFixed(2)}px)` : ""].filter(Boolean).join(" ");
  if (filters) ctx.filter = filters;
  ctx.drawImage(src.image, -sw / 2, -sh / 2, sw, sh);
  if (src.next && src.next.w > 0.02) {
    // Smooth slow motion: the next real frame over this one (video frames are opaque).
    ctx.globalAlpha = alpha * clamp(tr.opacity, 0, 1) * Math.min(1, src.next.w);
    ctx.drawImage(src.next.image, -sw / 2, -sh / 2, sw, sh);
  }
  ctx.restore();
  void frame;
}

/**
 * Clarity: sharper fine detail, the crisp "HD" look (gym filters). The detail is the picture
 * minus a blurred copy (a high-pass layer: mid-grey where flat, lighter or darker at edges and
 * texture), blended on top with "overlay", which brightens the light side of every edge and
 * darkens the dark side. `amount` 0..1.
 */
export function applyClarity(layer: Surface, amount: number, env: RenderEnv, preserveAlpha = true) {
  if (amount <= 0.01) return;
  const { ctx, width: W, height: H } = layer;
  const r = Math.max(1, Math.min(W, H) * 0.0045); // about 5 px on a 1080 px wide frame
  const hp = env.pool.acquire();
  const h = hp.ctx;
  h.save();
  // Behind everything a mid-grey, so see-through parts and the blur's soft border add no detail.
  h.fillStyle = "#808080";
  h.fillRect(0, 0, W, H);
  h.drawImage(layer.canvas, 0, 0);
  // Half the picture, half its blurred negative: 128 + (picture - blur) / 2.
  h.globalAlpha = 0.5;
  h.filter = `blur(${r.toFixed(1)}px) invert(1)`;
  h.drawImage(layer.canvas, 0, 0);
  h.restore();
  const mask = preserveAlpha ? snapshot(layer, env) : null;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = clamp(amount, 0, 1);
  ctx.drawImage(hp.canvas, 0, 0);
  ctx.restore();
  if (mask) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask.canvas, 0, 0);
    ctx.restore();
  }
}

function applyColorOverlays(
  layer: Surface,
  look: Clip["look"],
  adj: ReturnType<typeof combinedAdjust>,
  env: RenderEnv,
  frame: number,
  preserveAlpha = true,
) {
  const { ctx, width: W, height: H } = layer;
  // Blend modes below would also paint transparent pixels; keep a mask to restore alpha.
  const mask = preserveAlpha ? snapshot(layer, env) : null;
  ctx.save();
  if (Math.abs(adj.temperature) > 0.01) {
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = Math.min(0.6, Math.abs(adj.temperature) * 0.55);
    ctx.fillStyle = adj.temperature > 0 ? "#ff9a3c" : "#3c8cff";
    ctx.fillRect(0, 0, W, H);
  }
  for (const o of LOOKS[look ?? "none"]?.overlays ?? []) {
    ctx.globalCompositeOperation = o.blend;
    ctx.globalAlpha = o.alpha;
    ctx.fillStyle = o.color;
    ctx.fillRect(0, 0, W, H);
  }
  if (adj.fade > 0.01) {
    ctx.globalCompositeOperation = "lighten";
    ctx.globalAlpha = 1;
    const v = Math.round(adj.fade * 55);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  if (mask) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask.canvas, 0, 0);
    ctx.restore();
  }
  if (adj.vignette > 0.01) vignette(ctx, W, H, adj.vignette);
  if (adj.grain > 0.01 && env.noise) {
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    ctx.globalAlpha = adj.grain * 0.45;
    const pat = ctx.createPattern(env.noise.canvas, "repeat");
    if (pat) {
      const r = new Rng(`grain-${frame}`);
      ctx.translate(-r.range(0, 128), -r.range(0, 128));
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W + 128, H + 128);
    }
    ctx.restore();
  }
}

function drawMissing(ctx: Ctx, W: number, H: number) {
  ctx.save();
  ctx.fillStyle = "#2a1215";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,80,80,0.25)";
  ctx.lineWidth = Math.max(2, W / 120);
  for (let x = -H; x < W; x += W / 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }
  ctx.fillStyle = "#ff8080";
  ctx.font = `600 ${Math.round(H * 0.03)}px ${fontStack("Inter")}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Missing media", W / 2, H / 2);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* FX track                                                            */
/* ------------------------------------------------------------------ */

function snapshot(target: Surface, env: RenderEnv): Surface {
  const copy = env.pool.acquire();
  copy.ctx.drawImage(target.canvas, 0, 0);
  return copy;
}

/** `clips`: the whole timeline, for effects that follow its sound. */
export function applyFx(target: Surface, clip: Clip, t: number, env: RenderEnv, frame: number, clips: Clip[] = []) {
  const fx = clip.fx;
  if (!fx || fx.off) return;
  if (fx.kind === "light") {
    renderLight(target, clip, t, env);
    return;
  }
  if (fx.kind === "aiTalk") {
    renderTalk(target, clip, t, env, clips);
    return;
  }
  if (fx.kind === "beatSteps") {
    renderSteps(target, clip, t, env, clips);
    return;
  }
  if (fx.kind === "water") {
    renderWater(target, clip, t, env, clips);
    return;
  }
  const { ctx, width: W, height: H } = target;
  const lt = t - clip.start;
  const q = clamp(lt / Math.max(0.001, clip.duration), 0, 1);
  const decay = Math.pow(1 - q, 2);
  const k = fx.intensity;
  ctx.save();
  resetCtx(ctx);
  switch (fx.kind) {
    case "flash": {
      ctx.globalAlpha = clamp(k * decay, 0, 1);
      ctx.fillStyle = fx.color ?? "#ffffff";
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case "zoomPunch": {
      const copy = snapshot(target, env);
      drawSurface(ctx, copy, { scale: 1 + 0.14 * k * decay });
      break;
    }
    case "shake": {
      const copy = snapshot(target, env);
      const r = new Rng(`${clip.id}-${frame}`);
      drawSurface(ctx, copy, {
        x: r.range(-1, 1) * W * 0.03 * k * decay,
        y: r.range(-1, 1) * H * 0.02 * k * decay,
        rotation: rad(r.range(-1.5, 1.5) * k * decay),
        scale: 1 + 0.08 * k,
      });
      break;
    }
    case "rgbSplit": {
      const copy = snapshot(target, env);
      const tA = env.pool.acquire();
      const tB = env.pool.acquire();
      rgbSplit(ctx, copy, W * 0.014 * k * decay + 1, tA, tB);
      break;
    }
    case "blurPulse": {
      const copy = snapshot(target, env);
      const r = Math.min(W, H) * 0.02 * k * decay;
      if (r > 0.3) drawBlurred(ctx, env, copy, r, 1.02, W, H);
      break;
    }
    case "blur": {
      // Steady blur (no decay); the clip's fade in/out eases it on and off.
      const copy = snapshot(target, env);
      const r = Math.min(W, H) * 0.02 * k * lightEnvelope(clip, lt);
      if (r > 0.3) drawBlurred(ctx, env, copy, r, 1 + Math.min(0.06, (r / Math.min(W, H)) * 2), W, H);
      break;
    }
    case "adjust": {
      const adj = combinedAdjust(fx.look, fx.colorAdjust);
      const f = colorFilter(fx.look, adj);
      const copy = snapshot(target, env);
      if (f) {
        ctx.clearRect(0, 0, W, H);
        drawSurface(ctx, copy, { filter: f });
      }
      applyColorOverlays(target, fx.look ?? "none", adj, env, frame, false);
      applyClarity(target, LOOKS[fx.look ?? "none"]?.clarity ?? 0, env, false);
      if (fx.letterbox && fx.letterbox > 0) {
        resetCtx(ctx);
        const h = H * 0.09 * fx.letterbox;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, h);
        ctx.fillRect(0, H - h, W, h);
      }
      break;
    }
    case "letterbox": {
      const inP = ease("easeOut", clamp(lt / 0.5, 0, 1));
      const outP = ease("easeIn", clamp((clip.duration - lt) / 0.5, 0, 1));
      const h = H * 0.1 * k * Math.min(inP, outP);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, h);
      ctx.fillRect(0, H - h, W, h);
      break;
    }
    case "buildUp": {
      // Grows from nothing to full strength at the end of the block (the drop).
      const grow = q * q;
      const shake = fx.build !== "zoom";
      const zoom = fx.build !== "shake";
      const amp = shake ? k * grow : 0;
      const r = new Rng(`${clip.id}-${frame}`);
      const copy = snapshot(target, env);
      drawSurface(ctx, copy, {
        x: r.range(-1, 1) * W * 0.022 * amp,
        y: r.range(-1, 1) * H * 0.016 * amp,
        rotation: rad(r.range(-1.2, 1.2) * amp),
        scale: 1 + (zoom ? 0.16 * k * ease("easeIn", q) : 0) + (shake ? 0.05 * amp : 0),
      });
      break;
    }
    case "impact": {
      // The drop: a zoom punch and a shake together, with a white flash that fades fast.
      const copy = snapshot(target, env);
      const r = new Rng(`${clip.id}-${frame}`);
      drawSurface(ctx, copy, {
        x: r.range(-1, 1) * W * 0.025 * k * decay,
        y: r.range(-1, 1) * H * 0.018 * k * decay,
        rotation: rad(r.range(-1.2, 1.2) * k * decay),
        scale: 1 + 0.16 * k * decay + 0.05 * k,
      });
      ctx.globalAlpha = clamp(0.85 * k * Math.pow(1 - q, 4), 0, 1);
      ctx.fillStyle = fx.color ?? "#ffffff";
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case "strobe": {
      if (Math.floor(lt * 14) % 2 === 1) {
        ctx.globalAlpha = 0.55 * k;
        ctx.fillStyle = fx.color ?? "#ffffff";
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export function drawText(ctx: Ctx, clip: Clip, lt: number, W: number, H: number) {
  const spec = clip.text;
  if (!spec || !spec.content) return;
  const tr = transformAt(clip, lt);
  const inP = clamp(lt / 0.45, 0, 1);
  const outP = clamp((clip.duration - lt) / 0.3, 0, 1);
  const outT = 1 - outP; // exit progress, 0 → 1 over the last 0.3 s
  let alpha = tr.opacity;
  let scale = 1;
  let dy = 0;
  let blur = 0;
  let wave = false;
  let glitch = 0;
  let spacing = spec.letterSpacing;
  let content = spec.uppercase ? spec.content.toUpperCase() : spec.content;
  const whole = content;
  // Song words: each word is drawn only once it is sung (needs one time for every word).
  const reveal = spec.reveal && spec.reveal !== "line" && spec.words?.length && spec.words.length === whole.split(" ").length ? spec.reveal : null;
  let dx = 0;
  let spin = 0;

  switch (spec.animation) {
    case "fade":
      alpha *= ease("easeOut", inP);
      break;
    case "pop":
      scale = 0.4 + 0.6 * ease("backOut", inP);
      alpha *= Math.min(1, inP * 3);
      break;
    case "slideUp":
      dy = (1 - ease("easeOut", inP)) * H * 0.05;
      alpha *= ease("easeOut", inP);
      break;
    case "typewriter": {
      const chars = Math.ceil(content.length * clamp(lt / Math.max(0.3, Math.min(1.5, content.length * 0.05)), 0, 1));
      content = content.slice(0, chars);
      break;
    }
    case "tracking":
      spacing = spec.letterSpacing + (1 - ease("easeOut", inP)) * 0.5;
      alpha *= ease("easeOut", inP);
      break;
    case "blurIn":
      blur = (1 - ease("easeOut", inP)) * 20;
      alpha *= ease("easeOut", inP);
      break;
    case "smallZoom":
      // Tiny text that keeps growing for the whole clip.
      scale = 0.28 + 0.72 * ease("easeOut", clamp(lt / Math.max(0.8, clip.duration * 0.85), 0, 1));
      alpha *= Math.min(1, inP * 2.5);
      break;
    case "slideDown":
      dy = -(1 - ease("easeOut", inP)) * H * 0.05;
      alpha *= ease("easeOut", inP);
      break;
    case "bounce":
      dy = -(1 - ease("bounce", inP)) * H * 0.08;
      alpha *= Math.min(1, inP * 4);
      break;
    case "zoomOut":
      scale = 1 + (1 - ease("easeOut", inP)) * 1.2;
      alpha *= ease("easeOut", inP);
      break;
    case "wordByWord": {
      const words = content.split(" ");
      // With word times (song lyrics, captions) each word comes in when it's sung; else evenly.
      const n =
        spec.words?.length === words.length
          ? currentWord(spec.words, lt) + 1
          : Math.ceil(words.length * clamp(lt / Math.max(0.3, Math.min(2, words.length * 0.18)), 0, 1));
      content = words.slice(0, Math.max(1, n)).join(" ");
      alpha *= Math.min(1, inP * 6);
      break;
    }
    case "wave":
      wave = true; // letters rise in one after another (drawn below)
      break;
    case "glitch":
      glitch = 1 - inP;
      alpha *= Math.min(1, 0.3 + inP * 3);
      break;
  }

  if (reveal) {
    content = whole;
    wave = false;
  }
  // Slow movement for as long as the line is on screen (steady in time, so exports match).
  if (spec.drift && spec.drift !== "none") {
    const run = clamp(lt / Math.max(0.5, clip.duration), 0, 1);
    switch (spec.drift) {
      case "float":
        dy += Math.sin(lt * 2.1) * H * 0.012;
        dx += Math.sin(lt * 1.3 + 1) * W * 0.008;
        break;
      case "drift":
        dx += (run - 0.5) * W * 0.07;
        dy += Math.sin(lt * 1.2) * H * 0.006;
        break;
      case "sway":
        spin += Math.sin(lt * 1.9) * 2.6;
        dx += Math.sin(lt * 1.9) * W * 0.012;
        break;
      case "breathe":
        scale *= 1 + Math.sin(lt * 2.6) * 0.035;
        break;
      case "grow":
        scale *= 1 + run * 0.1;
        break;
    }
  }

  // Exit.
  if (outT > 0) {
    const o = ease("easeIn", outT);
    switch (spec.animationOut ?? "fade") {
      case "fade":
        alpha *= Math.min(1, outP * 1.2);
        break;
      case "none":
        break;
      case "slideUp":
        dy -= o * H * 0.05;
        alpha *= 1 - outT;
        break;
      case "slideDown":
        dy += o * H * 0.05;
        alpha *= 1 - outT;
        break;
      case "zoomIn":
        scale *= 1 + o * 0.6;
        alpha *= 1 - outT;
        break;
      case "shrink":
        scale *= 1 - o * 0.9;
        alpha *= 1 - outT * 0.5;
        break;
      case "blurOut":
        blur = Math.max(blur, o * 20);
        alpha *= 1 - outT;
        break;
    }
  }
  if (alpha <= 0.001 || !content) return;

  const size = Math.max(6, spec.size * H);
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(W / 2 + tr.x * W + dx, H / 2 + tr.y * H + dy);
  if (tr.rotation + spin) ctx.rotate(rad(tr.rotation + spin));
  ctx.scale(scale * tr.scaleX, scale * tr.scaleY);
  if (blur > 0.3) ctx.filter = `blur(${((blur * Math.min(W, H)) / 1080).toFixed(1)}px)`;
  ctx.font = `${spec.weight} ${size.toFixed(1)}px ${fontStack(spec.font)}`;
  ctx.textBaseline = "middle";
  const spacingPx = spacing * size;
  // Wrap long lines so captions stay inside the frame (88% of the width at full scale).
  const room = (W * 0.88) / Math.max(0.05, Math.abs(scale * tr.scaleX));
  const lines = wrapLines(ctx, content.split("\n"), room, spacingPx);
  const lh = size * 1.15;
  const widths = lines.map((l) => measure(ctx, l, spacingPx));
  const maxW = Math.max(...widths);
  const totalH = lh * lines.length;

  if (spec.background) {
    const pad = size * 0.35;
    ctx.fillStyle = spec.background;
    const bx = spec.align === "left" ? -pad : spec.align === "right" ? -maxW - pad : -maxW / 2 - pad;
    roundRect(ctx, bx, -totalH / 2 - pad * 0.6, maxW + pad * 2, totalH + pad * 1.2, size * 0.2);
    ctx.fill();
  }
  if (spec.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = size * 0.18;
    ctx.shadowOffsetY = size * 0.04;
  }
  if (spec.glow) {
    // Neon letters: a coloured glow instead of a drop shadow (drawn twice below for strength).
    ctx.shadowColor = spec.glow;
    ctx.shadowBlur = size * 0.45;
    ctx.shadowOffsetY = 0;
  }
  const base = ctx.globalAlpha;
  let g = 0; // letter index across lines, for the wave
  // Auto captions: the word being said, drawn again in the highlight colour.
  const hiWord = spec.highlight && spec.words?.length ? currentWord(spec.words, lt) : -1;
  let wordBase = 0;
  lines.forEach((line, i) => {
    const y = -totalH / 2 + lh * (i + 0.5);
    const w = widths[i];
    const x0 = spec.align === "left" ? 0 : spec.align === "right" ? -w : -w / 2;
    let jitter = 0;
    if (glitch > 0.02) {
      // Colour-split copies jumping sideways while the glitch settles (changes ~24 times a second).
      const rnd = (k: number) => Math.abs((Math.sin(Math.floor(lt * 24) * 12.9898 + i * 7.31 + k) * 43758.5453) % 1);
      const off = size * 0.2 * glitch * (0.5 + rnd(1));
      jitter = (rnd(2) - 0.5) * size * 0.25 * glitch;
      ctx.globalAlpha = base * 0.85;
      ctx.fillStyle = "#ff2d6f";
      drawSpaced(ctx, line, x0 - off + jitter, y - off * 0.15, spacingPx);
      ctx.fillStyle = "#2de2ff";
      drawSpaced(ctx, line, x0 + off + jitter, y + off * 0.15, spacingPx);
      ctx.globalAlpha = base;
    }
    ctx.fillStyle = spec.color;
    if (reveal && spec.words) {
      // Only the words already sung, each coming in as it is sung; the line keeps its place
      // (each word sits where it will be in the whole line, so nothing jumps).
      const ws = line.split(" ");
      const cur = currentWord(spec.words, lt);
      ws.forEach((word, k) => {
        const gi = wordBase + k;
        const sung = spec.words![gi]?.s;
        if (sung == null || lt < sung - 1e-6 || !word) return;
        const now = gi === cur;
        if (reveal === "single" && !now) return;
        const pre = k > 0 ? measure(ctx, `${ws.slice(0, k).join(" ")} `, spacingPx) : 0;
        const ww = measure(ctx, word, spacingPx);
        const p = clamp((lt - sung) / 0.28, 0, 1);
        const e = ease("easeOut", p);
        let mul = 1;
        let ws2 = 1;
        let wy = 0;
        let wb = 0;
        switch (spec.wordMove ?? "pop") {
          case "pop":
            ws2 = 0.5 + 0.5 * ease("backOut", p);
            mul = Math.min(1, p * 3);
            break;
          case "slideUp":
            wy = (1 - e) * size * 0.5;
            mul = e;
            break;
          case "blurIn":
            wb = (1 - e) * 14;
            mul = e;
            break;
          case "bounce":
            wy = -(1 - ease("bounce", p)) * size * 0.7;
            mul = Math.min(1, p * 4);
            break;
          case "zoomOut":
            ws2 = 1 + (1 - e) * 0.8;
            mul = e;
            break;
          case "fade":
            mul = e;
            break;
        }
        if (!now && gi < cur) mul *= spec.pastOpacity ?? 1;
        ctx.save();
        const wx = reveal === "single" ? -ww / 2 : x0 + jitter + pre;
        const rowY = reveal === "single" ? 0 : y;
        ctx.translate(wx + ww / 2, rowY + wy);
        ctx.scale(ws2, ws2);
        if (wb > 0.3) ctx.filter = `blur(${((wb * Math.min(W, H)) / 1080).toFixed(1)}px)`;
        ctx.fillStyle = now && spec.highlight ? spec.highlight : spec.color;
        paintText(ctx, word, -ww / 2, 0, spacingPx, spec, size, mul, now);
        ctx.restore();
      });
      wordBase += ws.length;
      return;
    }
    if (!wave) {
      paintText(ctx, line, x0 + jitter, y, spacingPx, spec, size, 1, false);
      if (spec.glow) paintText(ctx, line, x0 + jitter, y, spacingPx, spec, size, 1, false);
      const ws = line.split(" ");
      const k = hiWord - wordBase;
      if (hiWord >= 0 && k >= 0 && k < ws.length && spec.highlight) {
        const pre = k > 0 ? measure(ctx, `${ws.slice(0, k).join(" ")} `, spacingPx) : 0;
        ctx.fillStyle = spec.highlight;
        drawSpaced(ctx, ws[k], x0 + jitter + pre, y, spacingPx);
      }
      wordBase += ws.length;
      return;
    }
    let cx = x0;
    for (const ch of line) {
      const p = clamp((lt - g * 0.035) / 0.35, 0, 1);
      g++;
      if (p > 0) {
        ctx.globalAlpha = base * ease("easeOut", p);
        ctx.textAlign = "left";
        ctx.fillText(ch, cx, y + (1 - ease("backOut", p)) * size * 0.6);
      }
      cx += ctx.measureText(ch).width + spacingPx;
    }
    ctx.globalAlpha = base;
  });
  ctx.restore();
}

/** How big a text is on the picture, at rest (its coming in and going out are left out). */
export function textSize(ctx: Ctx, clip: Clip, lt: number, W: number, H: number): { w: number; h: number } | null {
  const spec = clip.text;
  if (!spec?.content) return null;
  const tr = transformAt(clip, lt);
  const size = Math.max(6, spec.size * H);
  ctx.save();
  ctx.font = `${spec.weight} ${size.toFixed(1)}px ${fontStack(spec.font)}`;
  const spacing = spec.letterSpacing * size;
  const lines = wrapLines(ctx, (spec.uppercase ? spec.content.toUpperCase() : spec.content).split("\n"), (W * 0.88) / Math.max(0.05, Math.abs(tr.scaleX)), spacing);
  const w = Math.max(...lines.map((l) => measure(ctx, l, spacing)));
  ctx.restore();
  return { w: w * Math.abs(tr.scaleX), h: size * 1.15 * lines.length * Math.abs(tr.scaleY) };
}

function wrapLines(ctx: Ctx, lines: string[], maxW: number, spacing: number): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (measure(ctx, line, spacing) <= maxW || !line.includes(" ")) {
      out.push(line);
      continue;
    }
    let cur = "";
    for (const word of line.split(" ")) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure(ctx, next, spacing) > maxW) {
        out.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) out.push(cur);
  }
  return out;
}

function measure(ctx: Ctx, text: string, spacing: number): number {
  if (!spacing) return ctx.measureText(text).width;
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + spacing;
  return Math.max(0, w - spacing);
}

function drawSpaced(ctx: Ctx, text: string, x: number, y: number, spacing: number, stroke = false) {
  ctx.textAlign = "left";
  const put = (s: string, px: number) => (stroke ? ctx.strokeText(s, px, y) : ctx.fillText(s, px, y));
  if (!spacing) {
    put(text, x);
    return;
  }
  let cx = x;
  for (const ch of text) {
    put(ch, cx);
    cx += ctx.measureText(ch).width + spacing;
  }
}

/**
 * Text in the current colour. Ghost text is a thin outline with the inside barely coloured (the
 * word being sung, `solid`, is drawn filled); `mul` fades it (words coming in or already sung).
 */
function paintText(ctx: Ctx, text: string, x: number, y: number, spacing: number, spec: TextSpec, size: number, mul: number, solid: boolean) {
  const a = ctx.globalAlpha;
  if (spec.ghost && !solid) {
    ctx.globalAlpha = a * mul;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.2, size * 0.035);
    ctx.strokeStyle = ctx.fillStyle as string;
    drawSpaced(ctx, text, x, y, spacing, true);
    ctx.globalAlpha = a * mul * clamp(spec.ghostFill ?? 0.15, 0, 1);
    drawSpaced(ctx, text, x, y, spacing);
  } else {
    ctx.globalAlpha = a * mul;
    drawSpaced(ctx, text, x, y, spacing);
  }
  ctx.globalAlpha = a;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const DEFAULT_TEXT: TextSpec = {
  content: "Your title",
  font: "Inter",
  size: 0.06,
  color: "#ffffff",
  weight: 800,
  align: "center",
  animation: "pop",
  background: null,
  shadow: true,
  uppercase: false,
  letterSpacing: 0,
};

/**
 * Media clips that are visible at time t (including transition handles), with their local
 * time. Used to pre-load/seek video sources before drawing a frame.
 */
export function visibleMediaAt(project: RenderableProject, t: number): { clip: Clip; lt: number }[] {
  const out: { clip: Clip; lt: number }[] = [];
  const byTrack = clipsByTrack(project.clips);
  for (const track of renderTracks(project.tracks)) {
    if (track.kind !== "video") continue;
    const list = byTrack.get(track.id) ?? [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const halfIn = c.transitionIn && c.transitionIn.type !== "cut" ? c.transitionIn.duration / 2 : 0;
      const next = list[i + 1];
      const halfOut =
        next?.transitionIn && next.transitionIn.type !== "cut" && Math.abs(next.start - (c.start + c.duration)) < 0.05 ? next.transitionIn.duration / 2 : 0;
      if (t >= c.start - halfIn && t < c.start + c.duration + halfOut) out.push({ clip: c, lt: t - c.start });
      if (c.start - halfIn > t) break;
    }
  }
  return out;
}
