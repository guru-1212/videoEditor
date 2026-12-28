/**
 * The Cut step: the part of each video the user picked, and how the picture sits in the frame.
 *
 * The generator doesn't know about cuts. It is given each cut video as if the file were only that
 * part (time 0 = the cut's start, length = the cut's length), so every media order, style and
 * best-moment search stays inside the cut by itself; the clips it makes are moved back to the
 * real file's times afterwards. Pure.
 */
import { hasHighlights, pickMoment } from "./highlights";
import { TRACK_IDS } from "./project";
import type { Asset, Clip, CropSpec, MediaCut, MediaFrame, MediaItem } from "./types";

/** Shortest part that can be picked (seconds). */
export const MIN_CUT = 0.5;
export const MAX_ZOOM = 4;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** A cut that fits the video, or null when it is (nearly) the whole video or there is none. */
export function validCut(cut: MediaCut | undefined, asset: Pick<Asset, "kind" | "duration"> | undefined): MediaCut | null {
  const D = asset?.kind === "video" ? (asset.duration ?? 0) : 0;
  if (!cut || !(D > 0)) return null;
  const a = clamp(Math.min(cut.in, cut.out), 0, Math.max(0, D - MIN_CUT));
  const b = clamp(Math.max(cut.in, cut.out), a + Math.min(MIN_CUT, D), D);
  if (a < 0.02 && b > D - 0.02) return null;
  return { in: r3(a), out: r3(b) };
}

/** The best `want` seconds of a video, to start the Cut step with (the whole video when it is shorter). */
export function suggestCut(asset: Asset, want: number): MediaCut {
  const D = asset.duration ?? want;
  if (D <= want + 0.3) return { in: 0, out: r3(D) };
  // Without measured moments: the middle, past the walk to the bar and before the walk back.
  let start = (D - want) / 2;
  if (hasHighlights(asset.highlights)) start = pickMoment(asset.highlights, D, want, 0.8, [], () => 0).start;
  return { in: r3(start), out: r3(start + want) };
}

/** Width / height of the video as it is shown (upright). */
export function shownRatio(a: Pick<Asset, "width" | "height" | "rotation">): number {
  const r = (a.width || 9) / (a.height || 16);
  return Math.abs(a.rotation ?? 0) % 180 === 90 ? 1 / r : r;
}

/** Zoom and shift kept so the picture always covers the whole frame. Null = centred, not zoomed. */
export function validFrame(f: MediaFrame | undefined, ratio: number, frameRatio: number): MediaFrame | null {
  if (!f) return null;
  const zoom = clamp(f.zoom, 1, MAX_ZOOM);
  const room = frameRoom(zoom, ratio, frameRatio);
  const x = clamp(f.x, -room.x, room.x);
  const y = clamp(f.y, -room.y, room.y);
  if (zoom < 1.005 && Math.abs(x) < 0.002 && Math.abs(y) < 0.002) return null;
  return { zoom: r3(zoom), x: r3(x), y: r3(y) };
}

/** How far the picture can move each way before an edge shows (frame widths / heights). */
export function frameRoom(zoom: number, ratio: number, frameRatio: number): { x: number; y: number } {
  const w = Math.max(1, ratio / frameRatio) * zoom;
  const h = Math.max(1, frameRatio / ratio) * zoom;
  return { x: Math.max(0, (w - 1) / 2), y: Math.max(0, (h - 1) / 2) };
}

export const frameCrop = (f: MediaFrame): CropSpec => ({ id: "frame", zoom: f.zoom, x: f.x, y: f.y });

/** The video as if its file were only the cut part. */
export function cutAsset(asset: Asset, cut: MediaCut): Asset {
  const out: Asset = { ...asset, duration: r3(cut.out - cut.in) };
  const h = asset.highlights;
  if (hasHighlights(h)) {
    const i0 = Math.min(h.score.length - 1, Math.max(0, Math.round(cut.in / h.hop)));
    const i1 = Math.max(i0 + 1, Math.ceil(cut.out / h.hop));
    out.highlights = {
      hop: h.hop,
      score: h.score.slice(i0, i1),
      motion: h.motion.slice(i0, i1),
      luma: h.luma.slice(i0, i1),
      scenes: h.scenes.filter((t) => t > cut.in && t < cut.out).map((t) => r3(t - cut.in)),
    };
  }
  if (asset.subjects) {
    const samples = asset.subjects.samples.filter((s) => s.t >= cut.in - 0.3 && s.t <= cut.out + 0.3).map((s) => ({ ...s, t: r3(s.t - cut.in) }));
    out.subjects = { ...asset.subjects, samples };
  }
  return out;
}

export interface CutView {
  assets: Record<string, Asset>;
  /** Real file times → times inside the cut. */
  enter(clips: Clip[]): Clip[];
  /** Times inside the cut → real file times. */
  leave(clips: Clip[]): Clip[];
}

/** The project's media as the generator should see it, or null when nothing is cut. */
export function cutView(media: MediaItem[], assets: Record<string, Asset>): CutView | null {
  const starts = new Map<string, number>();
  const seen = { ...assets };
  for (const m of media) {
    const a = assets[m.assetId];
    const cut = validCut(m.cut, a);
    if (!a || !cut) continue;
    seen[m.assetId] = cutAsset(a, cut);
    starts.set(m.assetId, cut.in);
  }
  if (!starts.size) return null;
  const move = (clips: Clip[], dir: 1 | -1) =>
    clips.map((c) => {
      const s = c.type === "media" && c.assetId ? starts.get(c.assetId) : undefined;
      return s ? { ...c, sourceIn: r3(c.sourceIn + dir * s) } : c;
    });
  return { assets: seen, enter: (c) => move(c, -1), leave: (c) => move(c, 1) };
}

/** Put the user's framing on the clips made from each media item (`skip`: clips left as they are). */
export function applyFrames(clips: Clip[], media: MediaItem[], assets: Record<string, Asset>, frameRatio: number, skip: Set<string>): Clip[] {
  const frames = new Map<string, CropSpec>();
  for (const m of media) {
    const a = assets[m.assetId];
    const f = a && validFrame(m.frame, shownRatio(a), frameRatio);
    if (f) frames.set(m.assetId, frameCrop(f));
  }
  if (!frames.size) return clips;
  return clips.map((c) => {
    if (c.trackId !== TRACK_IDS.main || c.type !== "media" || !c.assetId || skip.has(c.id)) return c;
    const crop = frames.get(c.assetId);
    // A photo used again keeps the different part it was given, so repeats still look new.
    return crop && !c.crop ? { ...c, crop, fit: "cover" as const } : c;
  });
}
