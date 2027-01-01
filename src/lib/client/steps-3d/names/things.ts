/** Everything 3D on the wall of a "Beat Steps" reel: the name and the things around it. Used like WallArt: add `root` to the scene, call `set` for each picture. */
import * as T from "three";
import { thingOf } from "@/lib/engine/beat-steps-art";
import { WALL3, type Frame3, type Sign3 } from "@/lib/engine/beat-steps-3d";
import { signFonts } from "@/lib/engine/beat-steps-sign-styles";
import { setMaking, tellMade } from "../making";
import { EPICS, epicEarly, epicSlow, epicWork, type EpicStyle } from "./epic";
import { Maker } from "./maker";
import { isObject, objectReady, objectWork, wallObject } from "./objects";
import { RICH_STYLES, richTextWork, type RichStyle } from "./rich";
import { wallTextWork, type TextOptions, type TextStyle, type WallText } from "./text";
import { finish, type Work } from "./work";

export type NameStyle = TextStyle | RichStyle | EpicStyle;
const isEpic = (style: NameStyle): style is EpicStyle => EPICS.some((s) => s.id === style);
/** Any name in any style, in small pieces of work. */
export function nameWork(text: string, style: NameStyle = "metal", o?: TextOptions): Work<WallText> {
  if (isEpic(style)) return epicWork(text, style, o);
  if (RICH_STYLES.some((s) => s.id === style)) return richTextWork(text, style as RichStyle, o);
  return wallTextWork(text, style as TextStyle, o);
}

const asked = new Map<string, Promise<void>>();
/** Letters and emoji are in the phone's memory before a name is drawn, or it would keep the outlines of another font. */
const ready = new Map<string, boolean>();
export function loadSignFonts(style: NameStyle): Promise<void> {
  let p = asked.get(style);
  if (!p) asked.set(style, (p = fontsFor(style)));
  return p;
}
async function fontsFor(style: NameStyle): Promise<void> {
  await Promise.all(signFonts(style).map((font) => document.fonts.load(font).catch(() => [])));
  if (!ready.size) {
    // The first emoji takes the longest.
    const c = document.createElement("canvas").getContext("2d");
    c?.fillText("\u{1F600}", 0, 10);
  }
  ready.set(style, true);
}

/** A phone that gave its graphics memory away never answers: so long it is waited for (ms). */
const PATIENCE = 4000;
const pause = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * Shaders and pictures of something new, made ready one after the other, so that the first picture with it is as quick
 * as the others.
 */
export async function warmUp(gl: T.WebGLRenderer, o: T.Object3D, camera: T.Camera, scene: T.Scene): Promise<void> {
  await Promise.race([gl.compileAsync(o, camera, scene), pause(PATIENCE)]);
  const maps = new Set<T.Texture>();
  o.traverse((x) => {
    const m = x instanceof T.Mesh ? (x.material as T.MeshStandardMaterial) : null;
    for (const t of [m?.map, m?.normalMap, m?.roughnessMap, m?.emissiveMap]) if (t) maps.add(t);
  });
  for (const t of maps) {
    if (gl.getContext().isContextLost()) return;
    gl.initTexture(t);
    await pause();
  }
}

/** A name that was made and can be shown without a wait. `quick`: the less sharp first version. `w`, `h`: its size, with its middle `y` higher than 0. */
interface Made { text: WallText; quick: boolean; scale: number; w: number; h: number; y: number }

/** How large the letters really are: some styles have more room around them than others. */
function measure(text: WallText, style: NameStyle): Pick<Made, "w" | "h" | "y"> {
  const said = { w: text.width, h: text.height, y: 0 };
  // Flames and icicles reach out of the letters.
  const more = style === "lava" || style === "frost" ? 0.35 : 0;
  const box = new T.Box3();
  for (const m of text.root.children)
    if (m instanceof T.Mesh && m.castShadow) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!);
    }
  if (box.isEmpty()) return said;
  const k = text.root.scale.x;
  return { w: (box.max.x - box.min.x) * k + more, h: (box.max.y - box.min.y) * k + more, y: ((box.max.y + box.min.y) / 2) * k };
}

/** A name's letters as they are made: as wide as a wall of the reel, and high when there are only a few. */
const MADE = { width: 4.4, letter: 1.7 };
/** (A "~" marks the work on a quick version.) */
const sameName = (job: string, key: string) => job === key || job === `~${key}`;
/** What is made first. */
const RANK = { name: 0, object: 1, sharp: 2, early: 3 };

export class WallThings {
  readonly root = new T.Group();
  /** Set by the scene: `(o) => warmUp(gl, o, camera, scene)`. Only asked for live pictures. */
  warm: ((o: T.Object3D) => Promise<void>) | null = null;
  private objects = new Map<string, T.Mesh[]>();
  private texts = new Map<string, Made>();
  private maker = new Maker(() => this.tell());
  /** Made, and now being given to the graphics chip. */
  private warming = 0;
  /** What was shown last, for while a new name is made. */
  private last = "";
  /** What the live picture waits for. */
  private wanted = "";

  /**
   * For the live picture everything is made little by little between the pictures; until a name is ready the one
   * before it stays. In the export and in still pictures everything is complete at once.
   */
  set(f: Pick<Frame3, "art" | "sign" | "t" | "best">) {
    const live = !f.best;
    this.root.children.forEach((c) => (c.visible = false));
    if (live) this.maker.picture();
    const used = new Map<string, number>();
    for (const a of f.art ?? []) {
      const id = thingOf(a.key);
      if (!id || !isObject(id)) continue;
      const i = used.get(id) ?? 0;
      used.set(id, i + 1);
      let made = this.objects.get(id);
      if (!made) this.objects.set(id, (made = []));
      if (!made[i]) {
        if (live && !objectReady(id)) {
          if (!this.maker.failed.has(id)) this.maker.add(id, RANK.object, objectWork(id), tellMade);
          continue;
        }
        this.root.add((made[i] = wallObject(id)!));
      }
      this.put(made[i], a.x, a.y, a.size, a.turn);
    }
    if (f.sign) this.name(f.sign, f.t, live);
    else if (live) this.want("");
  }

  /** The user is about to write a name in this style: what is the same for every name is begun. */
  expect(style: NameStyle) {
    if (isEpic(style)) this.maker.add(`early ${style}`, RANK.early, epicEarly(style), () => {});
  }
  /** Another reel was opened: nothing of the last one is shown in it. */
  forget() {
    this.last = "";
    this.maker.failed.clear();
    this.want("");
  }

  private put(o: T.Object3D, x: number, y: number, size: number, turn = 0) {
    o.visible = size > 0.002;
    o.scale.setScalar(Math.max(0.001, size));
    o.position.set(x, y, WALL3);
    o.rotation.z = turn;
  }

  /** Work on any other name is given up. */
  private want(key: string) {
    if (this.wanted === key) return;
    this.wanted = key;
    this.maker.drop((k) => k.includes("|") && !sameName(k, key));
    this.tell();
  }
  private tell() {
    const t = this.texts.get(this.wanted);
    const name = !!this.wanted && !t && !this.given(this.wanted);
    setMaking({ name, any: name || this.maker.any || this.warming > 0 });
  }

  /** It could not be made: nothing waits for it. */
  private given = (key: string) => [...this.maker.failed].some((k) => sameName(k, key));

  private build(a: Sign3, quick: boolean): Work<WallText> {
    return nameWork(a.text, a.style, { ...MADE, color: a.color, quick });
  }
  private keep(key: string, style: NameStyle, text: WallText, quick: boolean): Made {
    const made: Made = { text, quick, scale: text.root.scale.x, ...measure(text, style) };
    text.root.visible = false;
    this.root.add(text.root);
    const old = this.texts.get(key);
    this.texts.set(key, made);
    if (old) this.free(old);
    return made;
  }
  private free(t: Made) {
    this.root.remove(t.text.root);
    t.text.dispose();
  }

  /** Begins what is still missing of this name: where it would take long a quick version first, then the sharp one. */
  private begin(a: Sign3, key: string) {
    const there = this.texts.get(key);
    if ((there && !there.quick) || this.maker.has(key) || this.maker.has(`~${key}`) || this.given(key)) return;
    if (!ready.get(a.style)) {
      void loadSignFonts(a.style).then(tellMade);
      return;
    }
    const quick = !there && isEpic(a.style) && epicSlow(a.style);
    this.maker.add(quick ? `~${key}` : key, there ? RANK.sharp : RANK.name, this.build(a, quick), (text) => {
      // (Seen only when its shaders and pictures are ready too; until then the version before it stays.)
      this.warming++;
      text.root.visible = false;
      this.root.add(text.root);
      void (this.warm?.(text.root) ?? Promise.resolve())
        .catch(() => {})
        .then(() => {
          this.warming--;
          const now = this.texts.get(key);
          if (this.wanted !== key || (now && !now.quick)) {
            this.root.remove(text.root);
            text.dispose();
          } else {
            this.keep(key, a.style, text, quick);
            if (quick) this.begin(a, key);
          }
          this.tell();
          tellMade();
        });
    });
  }

  private name(a: Sign3, time: number, live: boolean) {
    const key = `${a.style}|${a.color ?? ""}|${a.text}`;
    let t = this.texts.get(key);
    if (live) {
      this.want(key);
      if (!this.warming) this.begin(a, key);
      if (t) this.last = key;
      else t = this.texts.get(this.last);
      if (!t) return;
    } else if (!t || t.quick) {
      t = this.keep(key, a.style, finish(this.build(a, false)), false);
      this.maker.drop((k) => sameName(k, key));
    }
    t.text.light(a.light, time);
    // As large as its room allows.
    const k = Math.min(a.w / t.w, a.h / t.h) * a.shown;
    this.put(t.text.root, a.x, a.y - t.y * k, t.scale * k);
    this.tidy(key);
  }

  /** While a name is typed, only what is shown and the one before it are kept. */
  private tidy(key: string) {
    for (const [k, t] of this.texts) {
      if (this.texts.size <= 2) return;
      if (k === key || k === this.last) continue;
      this.free(t);
      this.texts.delete(k);
    }
  }

  dispose() {
    this.maker.stop();
    for (const t of this.texts.values()) this.free(t);
    this.texts.clear();
    for (const list of this.objects.values()) list.forEach((m) => (this.root.remove(m), m.geometry.dispose()));
    this.objects.clear();
    this.last = this.wanted = "";
    setMaking({ name: false, any: false });
  }
}
