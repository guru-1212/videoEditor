/** What the app knows about things in the 3D scene that are still being made (names, objects, figures), without loading the 3D part for it. */
export interface Making {
  /** A name (or a figure) should be seen and there is nothing to show yet. */
  name: boolean;
  /** Something is still being made, or made sharper. */
  any: boolean;
  /** Of these it is the figures. */
  toys?: boolean;
  /** A figure could not be loaded (no connection): it is tried again and again. */
  missing?: boolean;
}
/** Who tells it: the names and things on the wall, the figures, those who find their places, or the ball. */
type Maker = "things" | "toys" | "places" | "ball";
const NOTHING: Making = { name: false, any: false };
let now = NOTHING;
const all: Record<Maker, Making> = { things: NOTHING, toys: NOTHING, places: NOTHING, ball: NOTHING };
const watchers = new Set<() => void>();
const ready = new Set<() => void>();

export const making = () => now;
export const nothingMade = () => NOTHING;
/** Told when something begins or ends (for a sign on the screen). */
export const watchMaking = (fn: () => void) => (watchers.add(fn), () => void watchers.delete(fn));
/** Told when something new can be seen: a picture that stands still is drawn again. */
export const onMade = (fn: () => void) => (ready.add(fn), () => void ready.delete(fn));

export function setMaking(part: Making, who: Maker = "things") {
  all[who] = part;
  const { things, toys, places, ball } = all;
  const figures = toys.name || places.name;
  const next: Making = { name: things.name || figures, any: things.any || toys.any || places.any || ball.any, ...(!things.name && figures && { toys: true }), ...(toys.missing && { missing: true }) };
  if (next.name === now.name && next.any === now.any && next.toys === now.toys && next.missing === now.missing) return;
  now = next;
  watchers.forEach((fn) => fn());
}
export const tellMade = () => ready.forEach((fn) => fn());

/** Nothing is being made any more, or `ms` are over. */
export async function allMade(ms: number): Promise<void> {
  const end = performance.now() + ms;
  while (now.any && performance.now() < end) await new Promise((r) => setTimeout(r, 60));
}
