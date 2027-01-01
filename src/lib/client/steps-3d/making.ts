/** What the app knows about things on the wall that are still being made (names, objects), without loading the 3D part for it. */
export interface Making {
  /** A name should be seen and there is nothing to show yet. */
  name: boolean;
  /** Something is still being made, or made sharper. */
  any: boolean;
}
const NOTHING: Making = { name: false, any: false };
let now = NOTHING;
const watchers = new Set<() => void>();
const ready = new Set<() => void>();

export const making = () => now;
export const nothingMade = () => NOTHING;
/** Told when something begins or ends (for a sign on the screen). */
export const watchMaking = (fn: () => void) => (watchers.add(fn), () => void watchers.delete(fn));
/** Told when something new can be seen: a picture that stands still is drawn again. */
export const onMade = (fn: () => void) => (ready.add(fn), () => void ready.delete(fn));

export function setMaking(next: Making) {
  if (next.name === now.name && next.any === now.any) return;
  now = next;
  watchers.forEach((fn) => fn());
}
export const tellMade = () => ready.forEach((fn) => fn());

/** Nothing is being made any more, or `ms` are over. */
export async function allMade(ms: number): Promise<void> {
  const end = performance.now() + ms;
  while (now.any && performance.now() < end) await new Promise((r) => setTimeout(r, 60));
}
