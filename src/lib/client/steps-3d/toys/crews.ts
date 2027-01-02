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
import { placeBetween, wanted } from "@/lib/engine/beat-steps-toys";
import { characterOf, loadFigure } from "./figures";
import { crewWork, type ToyCrew } from "./toy";

/** So many kinds are kept: the one that is shown, and the one before it. */
const KEPT = 2;
/** Seen from further away the figures have fewer corners: nobody can tell, and there are many more of them. */
const FEWER = 0.72;
const keyOf = (figure: string, zoom: number) => `${figure}|${zoom < 0.75 ? FEWER : 1}`;

export class Crews {
  readonly root = new T.Group();
  /** Set by the scene: makes shaders and pictures of something new ready. Only asked for live pictures. */
  warm: ((o: T.Object3D) => Promise<void>) | null = null;
  private crews = new Map<string, ToyCrew>();
  private maker = new Maker(() => this.tell());
  /** Made, and now being given to the graphics chip. */
  private warming = "";
  private wanted = "";
  /** Looks for the places of the figures, as little by little as they are built. */
  private places = new Maker(() => this.tell());
  private last = "";

  constructor() {
    placeBetween((key, search) => {
      this.places.drop((k) => !wanted(k));
      this.places.add(key, 0, search, tellMade);
    });
  }

  set(f: Pick<Frame3, "toys" | "zoom" | "best" | "colors">) {
    const live = !f.best;
    if (live) {
      this.maker.picture();
      this.places.picture();
    }
    for (const c of this.crews.values()) c.root.visible = false;
    if (!f.toys) return this.want("");
    const key = keyOf(f.toys.figure, f.zoom);
    this.want(key);
    let crew = this.crews.get(key);
    if (!crew && live) {
      this.begin(f.toys, key);
      crew = this.crews.get(this.last);
    } else if (!crew) {
      const who = characterOf(f.toys.figure);
      if (!who) throw new Error("The figures could not be loaded. Check the connection and export again.");
      crew = finish(crewWork(who, Number(key.split("|")[1])));
      this.keep(key, crew);
    }
    if (!crew) return;
    if (this.crews.has(key)) this.last = key;
    // (The colours are this figure's own: another one shows its usual ones for that moment.)
    const c = f.colors[0];
    crew.set(f.toys.list, f.toys.t, { choice: this.last === key ? f.toys.wear : {}, theme: c && `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` });
  }

  /** Another reel was opened: nothing of the last one is shown in it. */
  forget() {
    this.last = "";
    this.maker.failed.clear();
    this.want("");
  }

  private want(key: string) {
    if (this.wanted === key) return;
    this.wanted = key;
    this.maker.drop((k) => k !== key);
    this.tell();
  }
  private given = (key: string) => this.maker.failed.has(key);
  private tell() {
    const name = this.places.any || (!!this.wanted && !this.crews.has(this.wanted) && !this.given(this.wanted));
    setMaking({ name, any: name || this.maker.any || !!this.warming }, "toys");
  }

  private begin(toys: Toys3, key: string) {
    if (this.maker.has(key) || this.warming === key || this.given(key)) return;
    const who = characterOf(toys.figure);
    if (!who) {
      void loadFigure(toys.figure).then(tellMade, (e) => {
        console.warn("this figure could not be loaded", toys.figure, e);
        this.maker.failed.add(key);
        this.tell();
      });
      return;
    }
    this.maker.add(key, 0, crewWork(who, Number(key.split("|")[1])), (crew) => {
      // (Seen only when its shaders are ready too; until then the one before it stays.)
      this.warming = key;
      crew.ready(toys.list, toys.t);
      this.root.add(crew.root);
      void (this.warm?.(crew.root) ?? Promise.resolve())
        .catch(() => {})
        .then(() => {
          this.warming = "";
          this.root.remove(crew.root);
          if (this.wanted === key && !this.crews.has(key)) this.keep(key, crew);
          else crew.dispose();
          this.tell();
          tellMade();
        });
    });
  }

  private keep(key: string, crew: ToyCrew) {
    this.crews.set(key, crew);
    this.root.add(crew.root);
    for (const [k, c] of this.crews) {
      if (this.crews.size <= KEPT) return;
      if (k === key || k === this.last) continue;
      this.root.remove(c.root);
      c.dispose();
      this.crews.delete(k);
    }
  }

  dispose() {
    this.maker.stop();
    this.places.stop();
    placeBetween(null);
    for (const c of this.crews.values()) c.dispose();
    this.crews.clear();
    this.last = this.wanted = this.warming = "";
    setMaking({ name: false, any: false }, "toys");
  }
}
