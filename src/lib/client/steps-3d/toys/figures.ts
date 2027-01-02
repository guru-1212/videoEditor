/** The shapes of the figures, each loaded when a reel first needs it. Names and colours are in beat-steps-figures.ts. */
import { figureOf } from "@/lib/engine/beat-steps-figures";
import type { Character } from "./toy";

const LOAD: Record<string, () => Promise<Character>> = {
  wooden: () => import("./toy").then((m) => m.WOODEN_CRICKETER),
  doll: () => import("./doll").then((m) => m.DOLL),
  bee: () => import("./bee").then((m) => m.BEE),
  robot: () => import("./robot").then((m) => m.ROBOT),
  astronaut: () => import("./astronaut").then((m) => m.ASTRONAUT),
  panda: () => import("./panda").then((m) => m.PANDA),
  cat: () => import("./cat").then((m) => m.CAT),
  teddy: () => import("./teddy").then((m) => m.TEDDY),
  dino: () => import("./dino").then((m) => m.DINO),
  ninja: () => import("./ninja").then((m) => m.NINJA),
  king: () => import("./king").then((m) => m.KING),
  ghost: () => import("./ghost").then((m) => m.GHOST),
};
const there = new Map<string, Character>();
const asked = new Map<string, Promise<void>>();

/** The shapes of a figure, if they are here already. */
export const characterOf = (id: string): Character | undefined => there.get(figureOf(id).id);
/** Brings them. Asked again after it didn't work (no connection while the app is new). */
export function loadFigure(id: string): Promise<void> {
  const one = figureOf(id).id;
  let p = asked.get(one);
  if (!p)
    asked.set(
      one,
      (p = LOAD[one]().then(
        (c) => void there.set(one, c),
        (e) => {
          asked.delete(one);
          throw e;
        },
      )),
    );
  return p;
}
