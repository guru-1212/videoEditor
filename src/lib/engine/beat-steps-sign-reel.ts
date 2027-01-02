/**
 * What a 3D name on the wall means for the rest of the reel: the user's end card and the small name in a
 * corner step aside for it, and the panel says so when there is no room for it. Pure.
 */
import { steps3D } from "./beat-steps-3d";
import { sceneShown } from "./beat-steps-scene";
import { signOf, signShown } from "./beat-steps-signs";
import type { StepsLayout } from "./beat-steps-path";
import type { BeatStepsLook, Clip } from "./types";

/** Does one of the falling balls show a 3D name? */
export const hasSign = (clips: readonly Clip[]) => clips.some((c) => c.fx?.kind === "beatSteps" && !c.fx.off && !!c.fx.steps && !!signOf(c.fx.steps));

/**
 * How much of the small name in the corner is seen at `t` (0..1), and whether the end card comes.
 * `seen`: the clips that are drawn. `card`: when the end card would begin. `live`: as in sceneShown.
 */
export function besideSign(seen: readonly Clip[], clips: Clip[], t: number, card: number, ratio: number, live = false): { corner: number; card: boolean } {
  const out = { corner: 1, card: true };
  // (Drawn flat there is no name.)
  if (!steps3D()) return out;
  for (const c of seen) {
    if (c.fx?.kind !== "beatSteps" || c.fx.off || !c.fx.steps || !signOf(c.fx.steps)) continue;
    const { signs = [], end } = sceneShown(c, clips, ratio, live).layout;
    for (const s of signs) {
      if (s.k === "way") continue;
      if (s.k === "end" && end > card + 0.1) out.card = false;
      if (t >= c.start && t < c.start + c.duration) out.corner = Math.min(out.corner, 1 - Math.min(1, signShown(s, t)));
    }
  }
  return out;
}

/** Where the name was wanted but has no room, in one short sentence. */
export function signNote(look: BeatStepsLook, l: Pick<StepsLayout, "signs" | "start" | "end">): string | null {
  const sign = signOf(look);
  if (!sign) return null;
  const has = (k: "start" | "end") => !!l.signs?.some((s) => s.k === k);
  const short = l.end - l.start < 5;
  const first = sign.where !== "end" && !has("start");
  const last = sign.where !== "start" && !has("end");
  if (first && last) return short ? "This reel is too short for your name. Make it longer." : "There is no room for your name here. Try “Small”, or move your title.";
  if (first) return short ? "This reel is too short to show your name at the start. Make it longer, or choose “End”." : "There is no room for your name at the start. Try “Small”, or choose “End”.";
  if (last) return short ? "This reel is too short to show your name at the end. Make it longer, or choose “Start”." : "There is no room for your name at the end. Try “Small”, or move your title.";
  return null;
}
