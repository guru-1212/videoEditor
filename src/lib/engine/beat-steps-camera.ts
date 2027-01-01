/**
 * From where a "Beat Steps" reel is seen at every moment. The drawing and the places of the names on the
 * wall (beat-steps-signs.ts) use the same camera, so what is found to be free there is free in the picture. Pure.
 */
import { frontView, view3, WALL3, type View3 } from "./beat-steps-3d";
import { ballAt, CAM_RATE, cameraAt, smooth, type StepsLayout, zoomOf } from "./beat-steps-path";
import type { BeatStepsLook } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export interface Cam {
  x: number;
  y: number;
  view: number;
}

/** A value kept 30 times a second. */
function sampled(v: Float32Array, at: number): number {
  const q = clamp(at, 0, v.length - 1);
  const i = Math.floor(q);
  return lerp(v[i], v[Math.min(v.length - 1, i + 1)], q - i);
}

/** The camera that stays near the ball: it follows its way without jumping along. `free`: how much it may. */
function closeUp(l: StepsLayout, t: number, zoom: number, free: number): Cam {
  const cam = cameraAt(l, t, zoom);
  const usual = cameraAt(l, t).view;
  let [x, y, n] = [0, 0, 0];
  for (let i = -4; i <= 4; i++) {
    // Between both, when there are two.
    for (const who of l.legs2 ? ([0, 1] as const) : ([0] as const)) {
      const p = ballAt(l, clamp(t + i * 0.14, l.start, l.end), who);
      const w = 5 - Math.abs(i);
      if (p) [x, y, n] = [x + p.x * w, y + p.y * w, n + w];
    }
  }
  // At the end it moves back like the other cameras.
  const k = n ? 0.75 * free * clamp(1 - (usual / l.view - 1) * 12, 0, 1) * (l.ending ? 1 - smooth((t - l.ending.from) / (l.ending.done - l.ending.from)) : 1) : 0;
  return n ? { x: lerp(cam.x, x / n, k), y: lerp(cam.y, y / n - (1.1 * cam.view) / usual, k), view: cam.view } : cam;
}

/** Nearer than normal the sides of the way would be out of the picture: it goes along with the ball more. */
function along(l: StepsLayout, t: number, cam: Cam, ratio: number, free: number): Cam {
  const room = Math.max(0, (cam.view * ratio) / 2 - l.r - 0.35);
  let [x, n] = [0, 0];
  for (let i = -5; i <= 5; i++) {
    const p = ballAt(l, clamp(t + i * 0.05, l.start, l.end));
    if (p) [x, n] = [x + clamp(cam.x, p.x - room, p.x + room) * (6 - Math.abs(i)), n + 6 - Math.abs(i)];
  }
  // (At the end the whole shape is in the middle.)
  const k = (l.ending ? 1 - smooth((t - l.ending.from) / (l.ending.done - l.ending.from)) : 1) * free;
  return n ? { ...cam, x: lerp(cam.x, x / n, k) } : cam;
}

/** What is seen at a moment. `solid`: drawn by the 3D scene. */
export function seenAt(l: StepsLayout, look: BeatStepsLook, t: number, ratio: number, solid = true): { cam: Cam; seen: View3 } {
  const zoom = l.place ? 1 : zoomOf(look);
  // While the name at the start is read it stands still.
  const at = (t - l.start) * CAM_RATE;
  const free = l.hold ? 1 - sampled(l.hold.still, at) : 1;
  const far = solid && !l.place && look.camera === "close" ? closeUp(l, t, zoom, free) : cameraAt(l, t, zoom);
  const near = zoom > 1 ? along(l, t, far, ratio, free) : far;
  const cam = l.hold ? { x: near.x * free, y: near.y, view: near.view * sampled(l.hold.back, at) } : near;
  return { cam, seen: l.place ? frontView(cam.view) : view3(cam, look.camera ?? "tilt", t - l.start, l.ending ? smooth((t - l.ending.from) / Math.max(0.6, l.ending.done - l.ending.from)) : 0) };
}

/** Where a point is in the picture: 0..1 from the left and from the top. */
export function inPicture(v: View3, ratio: number, x: number, y: number, z: number): [number, number] {
  const d = [x - v.pos[0], y - v.pos[1], z - v.pos[2]];
  const dot = (a: readonly number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const k = dot(v.fwd) * Math.tan(v.fov / 2) * 2;
  return [0.5 + dot(v.right) / (k * ratio), 0.5 - dot(v.up) / k];
}
/** What of the wall a point hides: where the line from the eye through it meets the wall. */
export function onWall(v: View3, x: number, y: number, z: number): [number, number] {
  const k = (v.pos[2] - WALL3) / (v.pos[2] - z);
  return [v.pos[0] + (x - v.pos[0]) * k, v.pos[1] + (y - v.pos[1]) * k];
}
/** The place on the wall (or on the ball's way, `z` 0) that is seen there in the picture. */
export function wallAt(v: View3, ratio: number, px: number, py: number, z = WALL3): [number, number] {
  const k = 2 * Math.tan(v.fov / 2);
  const d = [0, 1, 2].map((i) => v.fwd[i] + v.right[i] * (px - 0.5) * k * ratio + v.up[i] * (0.5 - py) * k);
  const far = (z - v.pos[2]) / d[2];
  return [v.pos[0] + d[0] * far, v.pos[1] + d[1] * far];
}
