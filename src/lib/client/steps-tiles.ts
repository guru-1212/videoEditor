/** Draws the little picture of one choice (steps-shots.ts). */
import { browserFactory } from "./preview";
import { type Shot, SAMPLE, SAMPLE_FACES, SAMPLE_PHOTO, SAMPLE_ROOM } from "./steps-shots";
import { newSteps, sampleClips, sampleSong } from "@/lib/engine/beat-steps";
import { inPicture, seenAt } from "@/lib/engine/beat-steps-camera";
import { WALL3 } from "@/lib/engine/beat-steps-3d";
import { toysOf } from "@/lib/engine/beat-steps-figures";
import { ballAt } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { lookPhotos } from "@/lib/engine/beat-steps-story";
import { SurfacePool } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { AspectRatio, Asset, Project } from "@/lib/engine/types";

let pool: SurfacePool | null = null;

type Pic = { image: CanvasImageSource; width: number; height: number };
const samples = new Map<string, Pic>();
/** The pictures a sample needs, drawn here. */
function sample(id: string): Pic {
  let p = samples.get(id);
  if (!p) samples.set(id, (p = id === SAMPLE_ROOM ? room() : id === SAMPLE_PHOTO ? dog() : face(id === SAMPLE_FACES[1])));
  return p;
}

function face(second: boolean): Pic {
  const { ctx: c, canvas } = browserFactory(256, 256);
  c.fillStyle = second ? "#ff6fa8" : "#2f7fe0";
  c.fillRect(0, 0, 256, 256);
  const dot = (x: number, y: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  dot(128, 128, 88, "#ffd75e");
  dot(98, 108, 11, "#3a2a18");
  dot(158, 108, 11, "#3a2a18");
  dot(76, 142, 13, "rgba(255,110,90,0.5)");
  dot(180, 142, 13, "rgba(255,110,90,0.5)");
  c.strokeStyle = "#3a2a18";
  c.lineWidth = 9;
  c.lineCap = "round";
  c.beginPath();
  c.arc(128, 132, 42, 0.3, Math.PI - 0.3);
  c.stroke();
  return { image: canvas as HTMLCanvasElement, width: 256, height: 256 };
}

/** A table in the evening: a cup and a pile of books in front of a window. */
function room(): Pic {
  const [W, H] = [540, 960];
  const { ctx: c, canvas } = browserFactory(W, H);
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  };
  const wall = c.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, "#6b5a78");
  wall.addColorStop(0.55, "#8a6f7c");
  c.fillStyle = wall;
  c.fillRect(0, 0, W, H);
  box(40, 40, 230, 230, 8, "#e9dccf");
  box(54, 54, 202, 202, 4, "#35537f");
  box(150, 54, 10, 202, 0, "#e9dccf");
  const top = c.createLinearGradient(0, 540, 0, H);
  top.addColorStop(0, "#a8683c");
  top.addColorStop(1, "#5a3018");
  c.fillStyle = top;
  c.fillRect(0, 540, W, H - 540);
  c.fillStyle = "rgba(0,0,0,0.25)";
  for (const [x, y, rx] of [[165, 612, 140], [405, 632, 130]]) {
    c.beginPath();
    c.ellipse(x, y, rx, 24, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = "#e8e3da";
  c.lineWidth = 22;
  c.beginPath();
  c.arc(256, 492, 44, -1.4, 1.5);
  c.stroke();
  box(68, 404, 190, 208, 34, "#f6f1e8");
  c.fillStyle = "#7a4526";
  c.beginPath();
  c.ellipse(163, 412, 84, 18, 0, 0, Math.PI * 2);
  c.fill();
  box(300, 564, 214, 62, 8, "#2f7d84");
  box(318, 500, 190, 64, 8, "#d8793a");
  box(306, 438, 204, 62, 8, "#7a4a9a");
  box(330, 376, 160, 62, 8, "#d9b13c");
  box(346, 318, 130, 58, 8, "#bf4550");
  return { image: canvas as HTMLCanvasElement, width: W, height: H };
}

/** A simple picture of a dog. */
function dog(): Pic {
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
  return { image: canvas as HTMLCanvasElement, width: 300, height: 400 };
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
  let { at, zoom, x = 0.5, y } = shot;
  if (shot.thing) {
    // Of all things on the wall and all moments: where the ball and the edges are furthest from it.
    const l = stepsScene(project.clips[0], project.clips, W / H).layout;
    let most = -Infinity;
    for (const a of l.art ?? [])
      for (let t = 0; t < SAMPLE - 2; t += 0.2) {
        const { seen } = seenAt(l, look, t, W / H);
        const [p, b] = [inPicture(seen, W / H, a.x, a.y, WALL3 + 0.15 * a.size), ballAt(l, t)!];
        const wide = (inPicture(seen, W / H, a.x + a.size / 2, a.y, WALL3)[0] - inPicture(seen, W / H, a.x - a.size / 2, a.y, WALL3)[0]) * 1.4;
        const edge = Math.min(p[0], 1 - p[0], p[1] / (W / H), (1 - p[1]) / (W / H)) - wide / 2;
        const room = Math.min(1, edge * 12) * 3 + Math.min(4, Math.hypot(b.x - a.x, b.y - a.y)) + a.size;
        if (room > most) [most, at, zoom, x, y] = [room, t, wide, (p[0] - wide / 2) / (1 - wide), p[1]];
      }
  }
  if (shot.toys) {
    // Of all hits: where that many figures are seen whole, and nobody else beside them.
    const ratio = W / H;
    const l = stepsScene(project.clips[0], project.clips, ratio).layout;
    let most = -Infinity;
    const list = l.toys?.list ?? [];
    const kinds = toysOf(look)?.kinds.length ?? 1;
    for (const q of list) {
      const t = q.hits.length ? q.hits[0].t + 0.04 : SAMPLE;
      if (t > SAMPLE - 2) continue;
      const { seen } = seenAt(l, look, t, ratio);
      const mid = (v: (typeof list)[number]) => inPicture(seen, ratio, v.at[0] + 0.24 * v.f * v.scale, v.at[1] + 0.72 * v.scale, v.at[2]);
      const [cx, cy] = mid(q);
      const all = list.map(mid);
      const tall = (inPicture(seen, ratio, q.at[0], q.at[1], q.at[2])[1] - inPicture(seen, ratio, q.at[0], q.at[1] + q.scale, q.at[2])[1]) / ratio;
      const wide = Math.min(1, tall * (shot.toys > 1 ? 4.3 : 1.95));
      // (More than one: it may be on any side of the others.)
      const sides = shot.toys > 1 ? [-0.24, -0.12, 0, 0.12, 0.24] : [0];
      for (const dx of sides)
        for (const dy of sides) {
          const [px, py] = [Math.max(wide / 2, Math.min(1 - wide / 2, cx + dx * wide)), Math.max(wide / 2, Math.min(1 / ratio - wide / 2, cy / ratio + dy * wide))];
          const far = shot.toys > 1 ? [0.3, 0.72] : [0.42, 0.86];
          const inside = all.map((v, n) => [...v, n]).filter(([x1, y1]) => Math.abs(x1 - px) < wide / 2 - far[0] * tall && Math.abs(y1 / ratio - py) < wide / 2 - far[1] * tall);
          const near = all.filter(([x1, y1]) => Math.abs(x1 - px) < wide / 2 + 0.42 * tall && Math.abs(y1 / ratio - py) < wide / 2 + 0.75 * tall).length;
          const off = Math.hypot(px - cx, py - cy / ratio);
          const room = -3 * Math.abs(Math.min(inside.length, 4) - shot.toys) - (shot.toys > 1 ? 0.5 : 1.5) * (near - inside.length) + 2 * new Set(inside.map((v) => v[2] % kinds)).size - (shot.toys > 1 ? (off > 0.36 * wide ? 9 : off) : 6 * off) + (q.f > 0 ? 0.2 : 0) + 0.8 * q.hits[0].ny;
          if (room > most) [most, at, zoom, x, y] = [room, t, wide, (px - wide / 2) / (1 - wide || 1), py * ratio];
        }
    }
  }
  renderFrame(s, project, at, { pool, factory: browserFactory, assets: Object.fromEntries(lookPhotos(look).map((id) => [id, { id, kind: "image" } as Asset])), quality: best ? "export" : "preview", getFrame: (_clip, asset) => sample(asset.id) });
  const size = Math.round(W * zoom);
  const out = browserFactory(side, side);
  out.ctx.drawImage(s.canvas, (W - size) * x, Math.max(0, Math.min(H - size, H * y - size / 2)), size, size, 0, 0, side, side);
  return (out.canvas as HTMLCanvasElement).toDataURL("image/jpeg", 0.86);
}
