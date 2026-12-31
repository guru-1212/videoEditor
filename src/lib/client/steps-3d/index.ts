/** Loads the 3D scene of "Beat Steps" (three.js and all) the first time a reel uses it. */
import { setSteps3D, steps3D } from "@/lib/engine/beat-steps-3d";
import type { Clip } from "@/lib/engine/types";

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
