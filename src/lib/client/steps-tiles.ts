/** Draws the little picture of one choice (steps-shots.ts). */
import { browserFactory } from "./preview";
import { type Shot, SAMPLE } from "./steps-shots";
import { newSteps, sampleClips, sampleSong } from "@/lib/engine/beat-steps";
import { SurfacePool } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { AspectRatio, Project } from "@/lib/engine/types";

let pool: SurfacePool | null = null;

/** `side`: width of the square in pixels; `scale`: how much larger than needed it is drawn. */
export function takePicture(shot: Shot, side = 160, W = 270, best = false): string {
  const H = Math.round((W * 16) / 9);
  pool ??= new SurfacePool(browserFactory, W, H);
  pool.resize(W, H);
  const s = browserFactory(W, H);
  const song = sampleSong(SAMPLE);
  if (shot.quiet) song.hits = song.hits.filter((h) => h.t < 3.1 || h.t > 9);
  const look = { ...newSteps().look, ...shot.look };
  const project = { tracks: defaultTracks(), clips: sampleClips(look, song, SAMPLE), settings: { aspectRatio: "9:16" as AspectRatio, fps: 30, background: "#000000", safeZones: false } } as Project;
  renderFrame(s, project, shot.at, { pool, factory: browserFactory, assets: {}, quality: best ? "export" : "preview", getFrame: () => null });
  const size = Math.round(W * shot.zoom);
  const out = browserFactory(side, side);
  out.ctx.drawImage(s.canvas, (W - size) * (shot.x ?? 0.5), Math.max(0, Math.min(H - size, H * shot.y - size / 2)), size, size, 0, 0, side, side);
  return (out.canvas as HTMLCanvasElement).toDataURL("image/jpeg", 0.86);
}
