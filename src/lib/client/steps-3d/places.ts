/**
 * Finds the places of the figures of a "Beat Steps" reel between the pictures, so that the app never stands still
 * (see beat-steps-later.ts). Loaded with the app: the first picture of a reel is drawn before its 3D part is there.
 */
import { workBetween } from "@/lib/engine/beat-steps-later";
import { setMaking, tellMade } from "./making";
import { Maker } from "./names/maker";

const places: Maker = new Maker(() => setMaking({ name: places.any, any: places.any }, "places"));
/** A slider asks for something else with every step: only the last few are still looked for. */
const MOST = 4;
/** What was asked for, the newest last; and what since something was ready. */
let asked: string[] = [];
const since = new Set<string>();
/** So long (ms) after something was ready everybody who still waits has asked again: the next picture does it. */
const AGAIN = 400;

const dropBut = (keep: (key: string) => boolean) => {
  asked = asked.filter(keep);
  places.drop((key) => !asked.includes(key));
};

workBetween((key, work) => {
  places.picture();
  since.add(key);
  // (Not tried again and again.)
  if (places.failed.has(key)) return;
  asked = [...asked.filter((k) => k !== key), key].slice(-MOST);
  dropBut(() => true);
  if (!places.has(key))
    places.add(key, 0, work(), () => {
      since.clear();
      tellMade();
      setTimeout(() => dropBut((k) => since.has(k)), AGAIN);
    });
  places.first(key);
});
