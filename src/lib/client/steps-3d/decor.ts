/** Windows and lamps on the wall of the 3D "Beat Steps" scene: always at the same places of the wall, so they pass by as the ball falls. */
import * as T from "three";
import { WALL3, type Frame3 } from "@/lib/engine/beat-steps-3d";
import { rnd } from "@/lib/engine/beat-steps-path";
import { signNear } from "@/lib/engine/beat-steps-signs";
import { makeDecor } from "./objects";

/** One thing on every so many units of the wall. */
const EVERY = 6.6;
const SLOTS = 4;
/** From one end of a string of lamps to the other. */
const LAMPS_WIDE = 5;
/** So many are seen at once at most. */
const SHOWN = 12;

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
      const [low, high] = f.band ? [Math.ceil((f.band.low - 2.2) / EVERY), Math.floor((f.band.high + 2.2) / EVERY)] : [mid - 1, mid + 1];
      for (let i = low; i <= high; i++) {
        const kind = f.look.wall === "curtain" || f.look.wall === "grid" || rnd(f.seed, 71, i) > 0.62 ? "lamps" : "window";
        // Seen from further away one string of lamps is too short: more of them go on at both ends.
        const more = kind === "lamps" && f.zoom < 1 ? (f.W > f.H * 0.8 ? 3 : 1) : 0;
        const slot = ((i % SLOTS) + SLOTS) % SLOTS;
        const key = `${kind}${night}${more}-${((i % SHOWN) + SHOWN) % SHOWN}`;
        let g = made.get(key);
        if (!g) {
          g = makeDecor(kind, night, slot);
          if (more) {
            const [one, row] = [g, new T.Group()];
            for (let n = -more; n <= more; n++) {
              const c = n ? one.clone() : one;
              c.position.set(n * LAMPS_WIDE, n * (slot % 2 ? 0.25 : -0.25), 0);
              row.add(c);
            }
            g = row;
          }
          made.set(key, g);
          root.add(g);
        }
        const side = (((i % 2) + 2) % 2) * 2 - 1;
        // It makes room for the shape at the end.
        g.scale.setScalar(Math.max(0.001, 1 - f.end));
        const [x, y] = [kind === "lamps" ? 0 : side * (1.2 + 0.7 * rnd(f.seed, 72, i)), i * EVERY + 1.4 * (rnd(f.seed, 73, i) - 0.5)];
        // (Nothing is behind a name. The ones at the end come when all this is gone.)
        g.visible = !f.signs?.length || !signNear({ signs: f.signs.filter((s) => s.k !== "end") }, x, y, kind === "lamps" ? 3 + more * LAMPS_WIDE : 1.5, kind === "lamps" ? 1 : 1.9);
        g.position.set(x, y, WALL3 + (f.look.wall === "curtain" ? 0.12 : 0.01));
      }
    },
  };
}
