/**
 * Makes things for the live picture between the pictures: in small pieces, on a timer of its own. So a reel that
 * stands still needs no new pictures until something is ready, and a playing one goes on playing.
 */
import { goOn, type Work } from "./work";

interface Job {
  key: string;
  /** The lowest goes first. */
  rank: number;
  run(ms: number): boolean;
}
/** So long it works in one piece (ms): while pictures are being drawn, and while the reel stands still. */
const PLAYING = 14;
const STILL = 22;

export class Maker {
  private jobs: Job[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the last picture was drawn. */
  private drawn = -Infinity;

  /** `changed`: something began, ended or was given up. */
  constructor(private changed: () => void) {}

  has = (key: string) => this.jobs.some((j) => j.key === key);
  get any() {
    return this.jobs.length > 0;
  }
  /** A picture was drawn: others will follow soon when the reel plays. */
  picture() {
    this.drawn = performance.now();
  }
  add<R>(key: string, rank: number, work: Work<R>, done: (made: R) => void) {
    if (this.has(key)) return;
    this.jobs.push({
      key,
      rank,
      run(ms) {
        const made = goOn(work, ms);
        if (made) done(made.value);
        return !!made;
      },
    });
    this.changed();
    this.timer ??= setTimeout(this.go);
  }
  /** Asked for just now: it goes before everything else. */
  first(key: string) {
    const job = this.jobs.find((j) => j.key === key);
    const rank = Math.min(...this.jobs.filter((j) => j !== job).map((j) => j.rank));
    if (job && job.rank >= rank) job.rank = rank - 1;
  }
  /** What nobody waits for any more. */
  drop(useless: (key: string) => boolean) {
    const n = this.jobs.length;
    this.jobs = this.jobs.filter((j) => !useless(j.key));
    if (this.jobs.length !== n) this.changed();
  }

  private go = () => {
    this.timer = null;
    const job = this.jobs.reduce<Job | null>((a, b) => (!a || b.rank < a.rank ? b : a), null);
    if (!job) return;
    const playing = performance.now() - this.drawn < 250;
    let over = true;
    try {
      over = job.run(playing ? PLAYING : STILL);
    } catch (e) {
      console.warn("a thing on the wall could not be made", job.key, e);
      this.failed.add(job.key);
    }
    if (over) {
      this.jobs = this.jobs.filter((j) => j !== job);
      this.changed();
    }
    if (this.jobs.length) this.timer ??= setTimeout(this.go, playing ? 3 : 0);
  };
  /** Not tried again and again. */
  readonly failed = new Set<string>();

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.jobs = [];
  }
}
