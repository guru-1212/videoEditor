/**
 * Made-up songs in different styles, with the exact second of every sound that starts in them: to
 * measure how many of them the app hears. Every sound is only roughly like the real instrument, but
 * soft ones lie under loud ones, notes ring on, a voice wavers and slides, and there is an echo.
 */
export interface NoteSong {
  name: string;
  seconds: number;
  sr: number;
  x: Float32Array;
  /** Every start that a listener hears clearly, in order (what falls together is one). */
  notes: number[];
  /** Seconds in which nothing starts (a held voice or pad, or silence). */
  calm: [number, number][];
}

const SR = 44100;
const TAU = Math.PI * 2;

class Song {
  x: Float32Array;
  notes: number[] = [];
  private seed = 7;
  constructor(readonly name: string, readonly seconds: number) {
    this.x = new Float32Array(Math.round(seconds * SR));
  }
  rand() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  private put(at: number, len: number, f: (t: number) => number, heard = true) {
    const i0 = Math.round(at * SR);
    const n = Math.min(this.x.length - i0, Math.round(len * SR));
    // No click where it stops.
    for (let i = 0; i < n; i++) this.x[i0 + i] += f(i / SR) * Math.min(1, (len - i / SR) / Math.min(0.05, len * 0.3));
    if (heard && n > 0) this.notes.push(at);
  }
  kick(at: number, a = 0.8) {
    this.put(at, 0.35, (t) => a * Math.sin(TAU * (48 * t + 3 * (1 - Math.exp(-t * 35)))) * Math.exp(-t * 11) * Math.min(1, t * 900));
  }
  snare(at: number, a = 0.45) {
    this.put(at, 0.22, (t) => a * ((this.rand() * 2 - 1) * Math.exp(-t * 20) + 0.6 * Math.sin(TAU * 185 * t) * Math.exp(-t * 25)));
  }
  hat(at: number, a = 0.12) {
    let last = 0;
    this.put(at, 0.06, (t) => {
      const v = this.rand() * 2 - 1;
      const out = v - last;
      last = v;
      return a * out * Math.exp(-t * 70);
    });
  }
  /** Tabla or dhol: a drum with a pitch. */
  drum(at: number, f: number, a = 0.4) {
    this.put(at, 0.3, (t) => a * (Math.sin(TAU * f * t * (1 + 0.15 * Math.exp(-t * 30))) * Math.exp(-t * 14) + 0.25 * (this.rand() * 2 - 1) * Math.exp(-t * 90)));
  }
  /** Piano or guitar: overtones that ring on. */
  pluck(at: number, midi: number, a = 0.25, ring = 3.5, soft = 0.004) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    this.put(at, 1.6, (t) => {
      let v = 0;
      for (let k = 1; k <= 7 && f * k < 9000; k++) v += (Math.sin(TAU * f * k * t) / k ** 1.3) * Math.exp(-t * ring * (0.6 + 0.4 * k));
      return a * v * Math.min(1, t / soft);
    });
  }
  /** A held voice: wavers, slides into the note, comes in softly. Its start isn't counted. */
  voice(at: number, len: number, midi: number, a = 0.18) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    let ph = 0;
    this.put(at, len, (t) => {
      ph += (f * (1 - 0.04 * Math.exp(-t * 9)) * (1 + 0.012 * Math.sin(TAU * 5.6 * t) * Math.min(1, t * 2))) / SR;
      let v = 0;
      for (let k = 1; k <= 9; k++) v += (Math.sin(TAU * k * ph) * [1, 0.8, 0.9, 0.5, 0.3, 0.35, 0.2, 0.1, 0.08][k - 1]);
      return a * 0.5 * v * Math.min(1, t / 0.09) * Math.min(1, (len - t) / 0.12);
    }, false);
  }
  pad(at: number, len: number, midis: number[], a = 0.08) {
    for (const m of midis) {
      const f = 440 * 2 ** ((m - 69) / 12);
      this.put(at, len, (t) => a * (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 2.003 * t)) * Math.min(1, t / 0.6) * Math.min(1, (len - t) / 0.6), false);
    }
  }
  done(calm: [number, number][] = [], echo = 0): NoteSong {
    if (echo) {
      const d = [0.031, 0.047, 0.083].map((s) => Math.round(s * SR));
      for (let i = d[2]; i < this.x.length; i++) this.x[i] += echo * (this.x[i - d[0]] * 0.4 + this.x[i - d[1]] * 0.3 + this.x[i - d[2]] * 0.3);
    }
    let top = 0;
    for (const v of this.x) top = Math.max(top, Math.abs(v));
    // As loud songs are: pressed against the top.
    for (let i = 0; i < this.x.length; i++) this.x[i] = Math.tanh((this.x[i] / top) * 1.8) * 0.95;
    const notes: number[] = [];
    for (const n of [...this.notes].sort((a, b) => a - b)) if (!notes.length || n - notes[notes.length - 1] > 0.03) notes.push(n);
    return { name: this.name, seconds: this.seconds, sr: SR, x: this.x, notes, calm };
  }
}

/** Dance: kick on every beat, hats between, fast fills on the snare. */
export function dance(): NoteSong {
  const s = new Song("dance 128", 24);
  const b = 60 / 128;
  for (let i = 0; i * b < 23.4; i++) {
    const t = 0.3 + i * b;
    s.kick(t);
    s.hat(t + b / 2, 0.2);
    if (i % 4 === 2) s.snare(t);
    if (i % 16 === 15) for (let k = 1; k < 4; k++) s.snare(t + (k * b) / 4, 0.3);
    s.pluck(t + b / 2, [45, 45, 48, 43][(i >> 2) % 4], 0.15, 6);
  }
  return s.done();
}

/** Only a piano: slow, then runs of ten notes a second. */
export function piano(): NoteSong {
  const s = new Song("piano with fast runs", 24);
  const scale = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76];
  let t = 0.5;
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 6; i++) {
      s.pluck(t, scale[(i * 3 + r) % 10], 0.3);
      if (i % 2 === 0) s.pluck(t, 48 - r, 0.25, 2);
      t += 0.42;
    }
    for (let i = 0; i < 16; i++) {
      s.pluck(t, scale[i < 10 ? i : 19 - i] + (r % 2) * 5, 0.22 + 0.05 * s.rand());
      t += 0.1;
    }
    t += 0.4;
  }
  return s.done([], 0.35);
}

/** A film song: tabla in a swinging pattern, a voice over it that wavers and slides, soft chords. */
export function film(): NoteSong {
  const s = new Song("film song, tabla and voice", 30);
  const b = 60 / 92;
  for (let i = 0; i * b < 21; i++) {
    const t = 0.4 + i * b;
    s.drum(t, 78, 0.5);
    s.drum(t + b * 0.5, 310, 0.22);
    s.drum(t + b * 0.75, 290, 0.18);
    if (i % 4 === 3) for (const k of [0.165, 0.33]) s.drum(t + b * k, 330, 0.25);
  }
  for (let i = 0; i < 9; i++) s.voice(0.4 + i * 2.6, 2.4, [64, 67, 65, 62, 64, 69, 67, 64, 60][i], 0.16);
  s.pad(0, 30, [52, 55, 59], 0.03);
  // The drums stop at 21.4: only the voice and the chords, then the drums again.
  for (let i = 0; i < 3; i++) s.drum(28 + i * b * 0.5, 78, 0.5);
  return s.done([[22.2, 27.7]], 0.3);
}

/** Very fast: broken drums at 172 with a growling bass. */
export function breaks(): NoteSong {
  const s = new Song("fast drums 172", 20);
  const q = 60 / 172 / 4;
  for (let bar = 0; bar * 16 * q < 19; bar++)
    for (let i = 0; i < 16; i++) {
      const t = 0.2 + (bar * 16 + i) * q;
      if (t > 19.4) break;
      if (i === 0 || i === 10) s.kick(t, 0.7);
      else if (i === 4 || i === 12) s.snare(t, 0.5);
      else if (i === 7 || i === 9) s.snare(t, 0.16);
      else if (i % 2 === 0) s.hat(t, 0.2);
    }
  for (let i = 0; i * 16 * q < 19; i++) s.pad(0.2 + i * 16 * q, 16 * q, [33, 45], 0.1);
  return s.done();
}

/** Slow and heavy with fast hats, some of them in rolls. */
export function trap(): NoteSong {
  const s = new Song("trap 70 with hat rolls", 24);
  const b = 60 / 70;
  for (let i = 0; i * b < 22.5; i++) {
    const t = 0.4 + i * b;
    if (i % 2 === 0) s.kick(t, 0.9);
    else s.snare(t, 0.5);
    if (i % 4 === 2) s.kick(t + b * 0.75, 0.7);
    const n = i % 4 === 3 ? 8 : 4;
    for (let k = 1; k < n; k++) s.hat(t + (k * b) / n, 0.16);
  }
  return s.done();
}

/** A guitar alone, soft fingers, long ringing, with echo. */
export function guitar(): NoteSong {
  const s = new Song("soft guitar", 24);
  const chords = [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [43, 50, 55, 59, 62], [40, 47, 52, 56, 59]];
  for (let i = 0; i * 0.3 < 22.5; i++) s.pluck(0.4 + i * 0.3, chords[(i >> 3) % 4][[0, 2, 3, 4, 3, 2, 1, 2][i % 8]], 0.2 + 0.08 * (i % 8 === 0 ? 1 : 0), 1.8, 0.008);
  return s.done([], 0.5);
}

export const noteSongs = () => [dance(), piano(), film(), breaks(), trap(), guitar()];

/** How well `found` matches the song's notes. Notes closer together than `apart` count once. */
export function score(song: NoteSong, found: number[], apart = 0.08, tol = 0.035) {
  const want = song.notes.filter((t, i, a) => !i || t - a[i - 1] >= apart * 0.98);
  const near = (t: number, list: number[]) => list.reduce((m, x) => (Math.abs(x - t) < Math.abs(m) ? x - t : m), 9);
  const off = want.map((t) => near(t, found));
  const hit = off.filter((d) => Math.abs(d) <= tol);
  const wrong = found.filter((t) => Math.abs(near(t, song.notes)) > 0.05);
  return {
    want: want.length,
    recall: hit.length / want.length,
    wrong: wrong.length,
    /** Average and largest distance of what was found (ms). */
    bias: (hit.reduce((a, b) => a + b, 0) / Math.max(1, hit.length)) * 1000,
    late: Math.max(0, ...hit.map(Math.abs)) * 1000,
    calm: found.filter((t) => song.calm.some(([a, b]) => t > a && t < b)).length,
  };
}
