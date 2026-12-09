/**
 * Seeded, deterministic randomness. The same seed always produces the same edit.
 * `fork(label)` derives an independent stream so changing one decision (e.g. transitions)
 * does not reshuffle unrelated decisions (e.g. cut points).
 */

export function hashString(str: string): number {
  // cyrb53-style 32-bit hash
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

export class Rng {
  private state: number;
  readonly seed: string;

  constructor(seed: string) {
    this.seed = seed;
    this.state = hashString(seed) || 1;
  }

  /** Uniform float in [0, 1). mulberry32. */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  sign(): 1 | -1 {
    return this.next() < 0.5 ? -1 : 1;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  /** Weighted choice. Entries with weight <= 0 are never picked. */
  weighted<T extends string>(weights: Partial<Record<T, number>>, exclude: readonly T[] = []): T | null {
    const entries = (Object.entries(weights) as [T, number][]).filter(
      ([k, w]) => w > 0 && !exclude.includes(k),
    );
    const total = entries.reduce((s, [, w]) => s + w, 0);
    if (total <= 0) {
      const fallback = (Object.entries(weights) as [T, number][]).filter(([, w]) => w > 0);
      return fallback.length ? fallback[0][0] : null;
    }
    let r = this.next() * total;
    for (const [k, w] of entries) {
      r -= w;
      if (r <= 0) return k;
    }
    return entries[entries.length - 1][0];
  }

  /** Weighted choice by index from a list of scores. */
  weightedIndex(scores: number[]): number {
    const total = scores.reduce((s, w) => s + Math.max(0, w), 0);
    if (total <= 0) return Math.floor(this.next() * scores.length);
    let r = this.next() * total;
    for (let i = 0; i < scores.length; i++) {
      r -= Math.max(0, scores[i]);
      if (r <= 0) return i;
    }
    return scores.length - 1;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Independent child stream. */
  fork(label: string): Rng {
    return new Rng(`${this.seed}::${label}`);
  }

  /** Multiply by a random factor in [1 - spread, 1 + spread]. */
  jitter(value: number, spread: number): number {
    return value * this.range(1 - spread, 1 + spread);
  }
}

const WORDS = [
  "amber", "bloom", "coral", "drift", "ember", "flare", "glow", "halo", "iris", "jade",
  "kite", "lumen", "mist", "nova", "onyx", "pulse", "quartz", "ripple", "solar", "tide",
  "ultra", "velvet", "wave", "xenon", "yonder", "zephyr", "aurora", "blaze", "comet", "dusk",
];

/** Human-friendly random seed like "nova-4821". */
export function newSeed(): string {
  const r = Math.random;
  return `${WORDS[Math.floor(r() * WORDS.length)]}-${Math.floor(1000 + r() * 9000)}`;
}
