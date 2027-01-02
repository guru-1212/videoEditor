/**
 * The figures in the 3D scene: add `root`, call `set` for each picture. For the live picture a figure is loaded and
 * built little by little between the pictures, and the one before it stays until then; in the export everything is
 * there at once (see loadToys in ../index.ts).
 */
import * as T from "three";
import type { Frame3, Toys3 } from "@/lib/engine/beat-steps-3d";
import { setMaking, tellMade } from "../making";
import { Maker } from "../names/maker";
import { finish } from "../names/work";
import { characterOf, loadFigure } from "./figures";
import { crewWork, middle, type ToyCrew } from "./toy";

/** Seen from further away the figures have fewer corners: nobody can tell, and there are many more of them. */
const FEWER = 0.72;
const keyOf = (figure: string, zoom: number) => `${figure}|${zoom < 0.75 ? FEWER : 1}`;
/** One that could not be loaded is asked for again after so long (ms). */
const AGAIN = 3000;

export class Crews {
  readonly root = new T.Group();
  /** Set by the scene: makes shaders and pictures of something new ready. Only asked for live pictures. */
  warm: ((o: T.Object3D) => Promise<void>) | null = null;
  private crews = new Map<string, ToyCrew>();
  private maker = new Maker(() => this.tell());
  /** Made, and now being given to the graphics chip. */
  private warming = new Set<string>();
  /** On its way; could not be loaded so far; and when it is asked for again. */
  private loading = new Set<string>();
  private missing = new Set<string>();
  private again = new Map<string, ReturnType<typeof setTimeout>>();
  private over = false;
  /** What is asked for now: one kind, or those that take turns. */
  private wanted: string[] = [];
  /** What is shown: the ones before stay until all the new ones are there. */
  private last: string[] = [];

  set(f: Pick<Frame3, "toys" | "zoom" | "best" | "colors">) {
    const live = !f.best;
    if (live) this.maker.picture();
    for (const c of this.crews.values()) c.root.visible = false;
    if (!f.toys) return this.want([]);
    const { kinds, list, t } = f.toys;
    const keys = kinds.map((k) => keyOf(k.figure, f.zoom));
    this.want(keys);
    keys.forEach((key, i) => {
      if (this.crews.has(key)) return;
      if (live) return this.begin(kinds[i].figure, f.toys!, key);
      const who = characterOf(kinds[i].figure);
      if (!who) throw new Error("The figures could not be loaded. Check the connection and export again.");
      this.keep(key, finish(crewWork(who, Number(key.split("|")[1]))));
    });
    // (One that can't be had is left out.)
    const here = keys.filter((key) => this.crews.has(key));
    const now = here.length > 0 && keys.every((key) => this.crews.has(key) || this.given(key));
    if (now && here.join() !== this.last.join()) {
      this.last = here;
      this.clear();
    }
    const c = f.colors[0];
    const theme = c && `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    const mid = middle(list);
    // (The colours are this figure's own: another one shows its usual ones for that moment.)
    this.last.forEach((key, i) => this.crews.get(key)?.set(this.last.length > 1 ? list.filter((q) => q.n % this.last.length === i) : list, t, { choice: now ? kinds[keys.indexOf(key)].wear : {}, theme, mid }));
  }

  /** Another reel was opened: nothing of the last one is shown in it. */
  forget() {
    this.last = [];
    this.maker.failed.clear();
    this.rest();
    this.want([]);
  }

  private want(keys: string[]) {
    if (this.wanted.join() === keys.join()) return;
    this.wanted = keys;
    this.maker.drop((k) => !keys.includes(k));
    this.tell();
  }
  /** Nobody waits for it: it could not be made, or there is no connection to load it. */
  private given = (key: string) => this.maker.failed.has(key) || this.missing.has(key);
  private tell() {
    const name = this.wanted.some((k) => !this.crews.has(k) && !this.given(k));
    setMaking({ name, any: name || this.maker.any || this.warming.size > 0, missing: this.wanted.some((k) => this.missing.has(k)) }, "toys");
  }
  /** Nothing is asked for again later on. */
  private rest() {
    for (const timer of this.again.values()) clearTimeout(timer);
    this.again.clear();
    this.missing.clear();
  }

  private load(figure: string, key: string) {
    if (this.loading.has(key) || this.again.has(key)) return;
    this.loading.add(key);
    void loadFigure(figure)
      .then(
        () => void this.missing.delete(key),
        (e) => {
          if (this.over) return;
          if (!this.missing.has(key)) console.warn("this figure could not be loaded", figure, e);
          this.missing.add(key);
          // (A reel that stands still draws nothing: so it is told to, and asks again then.)
          this.again.set(key, setTimeout(() => (this.again.delete(key), tellMade()), AGAIN));
        },
      )
      .then(() => {
        this.loading.delete(key);
        if (this.over) return;
        this.tell();
        if (!this.missing.has(key)) tellMade();
      });
  }

  private begin(figure: string, toys: Toys3, key: string) {
    if (this.maker.has(key) || this.warming.has(key) || this.maker.failed.has(key)) return;
    const who = characterOf(figure);
    if (!who) return this.load(figure, key);
    // (It may be here by now because of another size of it.)
    if (this.missing.delete(key)) this.tell();
    this.maker.add(key, 0, crewWork(who, Number(key.split("|")[1])), (crew) => {
      // (Seen only when its shaders are ready too; until then the one before it stays.)
      this.warming.add(key);
      const i = this.wanted.indexOf(key);
      crew.ready(this.wanted.length > 1 ? toys.list.filter((q) => q.n % this.wanted.length === i) : toys.list, toys.t);
      // (In the scene for its lights, but not drawn yet: that would wait for the shaders.)
      crew.root.visible = false;
      this.root.add(crew.root);
      void (this.warm?.(crew.root) ?? Promise.resolve())
        .catch(() => {})
        .then(() => {
          this.warming.delete(key);
          this.root.remove(crew.root);
          if (this.wanted.includes(key) && !this.crews.has(key)) this.keep(key, crew);
          else crew.dispose();
          this.tell();
          tellMade();
        });
    });
  }

  private keep(key: string, crew: ToyCrew) {
    this.crews.set(key, crew);
    this.root.add(crew.root);
    crew.root.visible = false;
    this.clear();
  }
  /** Those that are neither shown nor asked for go, but for the last one: the user may go back to it. */
  private clear() {
    const old = [...this.crews].filter(([k]) => !this.wanted.includes(k) && !this.last.includes(k));
    for (const [k, c] of old.slice(0, -1)) {
      this.root.remove(c.root);
      c.dispose();
      this.crews.delete(k);
    }
  }

  dispose() {
    this.over = true;
    this.maker.stop();
    this.rest();
    for (const c of this.crews.values()) c.dispose();
    this.crews.clear();
    this.last = this.wanted = [];
    this.warming.clear();
    setMaking({ name: false, any: false }, "toys");
  }
}
