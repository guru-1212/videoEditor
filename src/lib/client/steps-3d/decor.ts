/** Windows and lamps on the wall of the 3D "Beat Steps" scene: always at the same places of the wall, so they pass by as the ball falls. */
import * as T from "three";
import { WALL3, type Frame3 } from "@/lib/engine/beat-steps-3d";
import { rnd } from "@/lib/engine/beat-steps-path";
import { makeDecor } from "./objects";

/** One thing on every so many units of the wall. */
const EVERY = 6.6;
const SLOTS = 4;

export function bandDecor(): { root: T.Group; set(f: Frame3): void } {
  const root = new T.Group();
  const made = new Map<string, T.Group>();
  return {
    root,
    set(f) {
      root.visible = !!f.look.decor && f.look.wall !== "sky" && f.look.wall !== "video";
      if (!root.visible) return;
      made.forEach((g) => (g.visible = false));
      const night = f.look.bright < 0.6;
      const mid = Math.round(f.cam.y / EVERY);
      for (let i = mid - 1; i <= mid + 1; i++) {
        const kind = f.look.wall === "curtain" || f.look.wall === "grid" || rnd(f.seed, 71, i) > 0.62 ? "lamps" : "window";
        const key = `${kind}${night}${((i % SLOTS) + SLOTS) % SLOTS}`;
        let g = made.get(key);
        if (!g) {
          g = makeDecor(kind, night, ((i % SLOTS) + SLOTS) % SLOTS);
          made.set(key, g);
          root.add(g);
        }
        g.visible = true;
        const side = (((i % 2) + 2) % 2) * 2 - 1;
        // It makes room for the shape at the end.
        g.scale.setScalar(Math.max(0.001, 1 - f.end));
        g.position.set(kind === "lamps" ? 0 : side * (1.2 + 0.7 * rnd(f.seed, 72, i)), i * EVERY + 1.4 * (rnd(f.seed, 73, i) - 0.5), WALL3 + (f.look.wall === "curtain" ? 0.12 : 0.01));
      }
    },
  };
}
