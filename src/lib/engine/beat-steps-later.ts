/**
 * What takes too long for one picture: where the figures of a "Beat Steps" reel stand. For the live picture it is
 * worked out in little pieces between the pictures; an export does all of it at once. What comes out is the same. Pure.
 */

/** Long work in little pieces. */
export type Search<R = void> = Generator<void, R>;
/** Thrown where something is needed that takes long to work out: do `work`, then ask again. */
export class Missing extends Error {
  constructor(readonly work: () => Search) {
    super("This is still being worked out");
  }
}

/** Who does it between the pictures; told each time somebody asks for it. Null: everything is done at once. */
let between: ((key: string, work: () => Search) => void) | null = null;
/** (Set by the app, see steps-3d/places.ts.) */
export function workBetween(fn: typeof between) {
  between = fn;
}

/** The last few results of some long work, each under the key of everything it depends on. */
export class Kept<R extends object> {
  private made = new Map<string, R>();

  constructor(private most: number) {}

  find = (key: string): R | undefined => this.made.get(key);
  /** Works it out and keeps it. */
  *make(key: string, work: () => Search<R>): Search {
    const made = yield* work();
    if (this.made.size >= this.most) this.made.delete(this.made.keys().next().value!);
    this.made.set(key, made);
  }
  /** At once. */
  get(key: string, work: () => Search<R>): R {
    if (!this.made.has(key)) for (const all = this.make(key, work); !all.next().done; );
    return this.made.get(key)!;
  }
  /** For the live picture: null as long as it isn't there. */
  ask(key: string, work: () => Search<R>): R | null {
    const made = this.made.get(key);
    if (made || !between) return made ?? this.get(key, work);
    between(key, () => this.make(key, work));
    return null;
  }
}
