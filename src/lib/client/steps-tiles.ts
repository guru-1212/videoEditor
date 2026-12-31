/** Draws the little picture of one choice (steps-shots.ts). */
import { browserFactory } from "./preview";
import { type Shot, SAMPLE, SAMPLE_PHOTO } from "./steps-shots";
import { newSteps, sampleClips, sampleSong } from "@/lib/engine/beat-steps";
import { SurfacePool } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { AspectRatio, Asset, Project } from "@/lib/engine/types";

let pool: SurfacePool | null = null;

/** A simple picture of a dog, drawn here. */
let photo: { image: CanvasImageSource; width: number; height: number } | null = null;
function samplePhoto() {
  if (photo) return photo;
  const { ctx: c, canvas } = browserFactory(300, 400);
  const dot = (x: number, y: number, rx: number, ry: number, color: string, turn = 0) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    c.fill();
  };
  const sky = c.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, "#58c7f3");
  sky.addColorStop(0.62, "#bfeaf7");
  sky.addColorStop(0.63, "#74c365");
  sky.addColorStop(1, "#3f9a4c");
  c.fillStyle = sky;
  c.fillRect(0, 0, 300, 400);
  dot(245, 60, 32, 32, "#ffe27a");
  dot(150, 370, 92, 110, "#c98a4b");
  dot(150, 390, 52, 80, "#f3dfc4");
  dot(150, 190, 88, 82, "#c98a4b");
  dot(66, 188, 26, 62, "#7d4a22", 0.25);
  dot(234, 188, 26, 62, "#7d4a22", -0.25);
  dot(150, 224, 50, 40, "#f3dfc4");
  dot(116, 172, 13, 15, "#23170f");
  dot(184, 172, 13, 15, "#23170f");
  dot(121, 167, 4, 4, "#ffffff");
  dot(189, 167, 4, 4, "#ffffff");
  dot(150, 208, 17, 12, "#23170f");
  dot(150, 250, 13, 18, "#ff7d8f");
  return (photo = { image: canvas as HTMLCanvasElement, width: 300, height: 400 });
}

/** `side`: width of the square in pixels; `scale`: how much larger than needed it is drawn. */
export function takePicture(shot: Shot, side = 160, W = 270, best = false): string {
  const H = Math.round((W * 16) / 9);
  pool ??= new SurfacePool(browserFactory, W, H);
  pool.resize(W, H);
  const s = browserFactory(W, H);
  const song = sampleSong(SAMPLE);
  if (shot.quiet) song.hits = song.hits.filter((h) => h.t < 3.1 || h.t > 9);
  // The big moment in the middle, for the ball that nearly falls.
  if (shot.look.almost) song.drop = 6;
  const look = { ...newSteps().look, ...shot.look };
  const project = { tracks: defaultTracks(), clips: sampleClips(look, song, SAMPLE), settings: { aspectRatio: "9:16" as AspectRatio, fps: 30, background: "#000000", safeZones: false } } as Project;
  renderFrame(s, project, shot.at, { pool, factory: browserFactory, assets: shot.look.hidden ? { [SAMPLE_PHOTO]: { id: SAMPLE_PHOTO, kind: "image" } as Asset } : {}, quality: best ? "export" : "preview", getFrame: () => (shot.look.hidden ? samplePhoto() : null) });
  const size = Math.round(W * shot.zoom);
  const out = browserFactory(side, side);
  out.ctx.drawImage(s.canvas, (W - size) * (shot.x ?? 0.5), Math.max(0, Math.min(H - size, H * shot.y - size / 2)), size, size, 0, 0, side, side);
  return (out.canvas as HTMLCanvasElement).toDataURL("image/jpeg", 0.86);
}
