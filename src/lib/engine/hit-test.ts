/**
 * What is under a tap on the preview, and where a clip's frame is on the picture. Uses the same
 * placing maths as the drawing (compositor.ts), so a box is where the clip is seen.
 */
import { TRACK_IDS } from "./project";
import type { Ctx } from "./canvas";
import { clipsByTrack, renderTracks, textSize } from "./compositor";
import { transformAt } from "./keyframes";
import { placeMatrix } from "./tracking";
import type { Asset, Clip, Project } from "./types";

/** A turned rectangle: its middle and size in frame pixels, and its angle in degrees. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

/** The box of a photo, video, text or sticker `lt` seconds into the clip; null for the other kinds. */
export function clipBox(ctx: Ctx, clip: Clip, asset: Asset | undefined, lt: number, W: number, H: number): Box | null {
  if (clip.type === "text") {
    const s = textSize(ctx, clip, lt, W, H);
    if (!s) return null;
    const tr = transformAt(clip, lt);
    const a = (tr.rotation * Math.PI) / 180;
    // Left- and right-aligned words grow to one side of their place.
    const dx = clip.text!.align === "left" ? s.w / 2 : clip.text!.align === "right" ? -s.w / 2 : 0;
    return { x: W / 2 + tr.x * W + dx * Math.cos(a), y: H / 2 + tr.y * H + dx * Math.sin(a), w: s.w, h: s.h, angle: tr.rotation };
  }
  if (clip.type !== "media") return null;
  const sw = asset?.width || W;
  const sh = asset?.height || H;
  const { m } = placeMatrix(clip.fit, transformAt(clip, lt), W, H, sw, sh);
  return { x: m[4], y: m[5], w: sw * Math.hypot(m[0], m[1]), h: sh * Math.hypot(m[2], m[3]), angle: (Math.atan2(m[1], m[0]) * 180) / Math.PI };
}

/** Is the point inside the box, with `slop` pixels around it for a finger? */
export function inBox(b: Box, px: number, py: number, slop = 0): boolean {
  const a = (-b.angle * Math.PI) / 180;
  const dx = px - b.x;
  const dy = py - b.y;
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 + slop && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2 + slop;
}

/** The topmost clip seen at a point of the picture (frame pixels) at time `t`: texts first, then overlays, then the main video. */
export function clipAtPoint(ctx: Ctx, project: Pick<Project, "clips" | "tracks">, assets: Record<string, Asset | undefined>, t: number, px: number, py: number, W: number, H: number): Clip | null {
  const byTrack = clipsByTrack(project.clips);
  const tracks = renderTracks(project.tracks);
  const slop = Math.min(W, H) * 0.03;
  for (const kind of ["text", "video"] as const) {
    // The falling ball fills the picture: over the main videos, under the overlays.
    const ball = kind === "video" ? tracks.flatMap((x) => byTrack.get(x.id) ?? []).find((c) => c.fx?.kind === "beatSteps" && !c.fx.off && t >= c.start && t < c.start + c.duration) : undefined;
    for (const track of tracks.filter((x) => x.kind === kind).reverse()) {
      if (ball && track.id === TRACK_IDS.main) return ball;
      for (const c of [...(byTrack.get(track.id) ?? [])].reverse()) {
        if (t < c.start || t >= c.start + c.duration) continue;
        const box = clipBox(ctx, c, c.assetId ? assets[c.assetId] : undefined, t - c.start, W, H);
        if (box && inBox(box, px, py, kind === "text" ? slop : 0)) return c;
      }
    }
    if (ball) return ball;
  }
  return null;
}
