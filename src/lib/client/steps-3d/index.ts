/** Loads the 3D scene of "Beat Steps" (three.js and all) the first time a reel uses it. */
import { setSteps3D, steps3D } from "@/lib/engine/beat-steps-3d";
import { toysOf } from "@/lib/engine/beat-steps-figures";
import { signOf } from "@/lib/engine/beat-steps-signs";
import type { Clip } from "@/lib/engine/types";
import "./places";

let loading: Promise<boolean> | null = null;

/** Does something on the timeline need it? */
export const uses3D = (clips: readonly Clip[]) => clips.some((c) => c.fx?.kind === "beatSteps" && c.fx.steps?.style === "3d");

/** Ready to draw? False when this phone can't show 3D: the reel is then drawn flat. */
export function load3D(): Promise<boolean> {
  if (steps3D()) return Promise.resolve(true);
  loading ??= import("./scene")
    .then(({ Scene3D }) => {
      setSteps3D(new Scene3D());
      return true;
    })
    .catch((e) => {
      console.warn("no 3D here", e);
      return false;
    });
  return loading;
}

/** The figures that hit the ball: for the export they must be there before the first picture. */
export async function loadToys(clips: readonly Clip[]): Promise<void> {
  const ids = new Set(clips.flatMap((c) => (c.fx?.steps && toysOf(c.fx.steps)?.kinds.map((k) => k.figure)) || []));
  if (!ids.size) return;
  const { loadFigure } = await import("./toys/figures");
  await Promise.all([...ids].map(loadFigure));
}

/** The letters of the names on the wall: for the export they must be there before the first picture. */
export async function loadSigns(clips: readonly Clip[]): Promise<void> {
  const signs = clips.flatMap((c) => (c.fx?.steps && signOf(c.fx.steps)) || []);
  if (!signs.length) return;
  const { loadSignFonts } = await import("./names/things");
  await Promise.all(signs.map((s) => loadSignFonts(s.style)));
}
