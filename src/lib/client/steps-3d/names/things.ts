/** Everything 3D on the wall of a "Beat Steps" reel: the name and the things around it. Used like WallArt: add `root` to the scene, call `set` for each picture. */
import * as T from "three";
import { thingOf } from "@/lib/engine/beat-steps-art";
import { WALL3, type Frame3, type Sign3 } from "@/lib/engine/beat-steps-3d";
import { signFonts } from "@/lib/engine/beat-steps-sign-styles";
import { EPICS, epicWork, type EpicStyle } from "./epic";
import { wallObject } from "./objects";
import { RICH_STYLES, richTextWork, type RichStyle } from "./rich";
import { wallTextWork, type TextOptions, type TextStyle, type WallText } from "./text";
import { finish, goOn, type Work } from "./work";

export type NameStyle = TextStyle | RichStyle | EpicStyle;
/** Any name in any style, in small pieces of work. */
export function nameWork(text: string, style: NameStyle = "metal", o?: TextOptions): Work<WallText> {
  if (EPICS.some((s) => s.id === style)) return epicWork(text, style as EpicStyle, o);
  if (RICH_STYLES.some((s) => s.id === style)) return richTextWork(text, style as RichStyle, o);
  return wallTextWork(text, style as TextStyle, o);
}

/** Letters and emoji are in the phone's memory before a name is drawn, or it would keep the outlines of another font. */
const ready = new Map<string, boolean>();
export async function loadSignFonts(style: NameStyle): Promise<void> {
  if (ready.get(style)) return;
  await Promise.all(signFonts(style).map((font) => document.fonts.load(font).catch(() => [])));
  if (!ready.size) {
    // The first emoji takes the longest.
    const c = document.createElement("canvas").getContext("2d");
    c?.fillText("\u{1F600}", 0, 10);
  }
  ready.set(style, true);
}

/**
 * Shaders and pictures of something new, made ready one after the other, so that the first picture with it is as quick
 * as the others.
 */
export async function warmUp(gl: T.WebGLRenderer, o: T.Object3D, camera: T.Camera, scene: T.Scene): Promise<void> {
  await gl.compileAsync(o, camera, scene);
  const maps = new Set<T.Texture>();
  o.traverse((x) => {
    const m = x instanceof T.Mesh ? (x.material as T.MeshStandardMaterial) : null;
    for (const t of [m?.map, m?.normalMap, m?.roughnessMap, m?.emissiveMap]) if (t) maps.add(t);
  });
  for (const t of maps) {
    gl.initTexture(t);
    await new Promise((r) => setTimeout(r));
  }
}

/** A name that was made: `ready` when it can be shown without a wait. `w`, `h`: its size, with its middle `y` higher than 0. */
interface Made { text: WallText; scale: number; w: number; h: number; y: number; ready: boolean }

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

/** How much work on a new name is done for each live picture, in milliseconds. */
const SHARE = 7;
/** A name's letters as they are made: as wide as a wall of the reel, and high when there are only a few. */
const MADE = { width: 4.4, letter: 1.7 };

export class WallThings {
  readonly root = new T.Group();
  /** A name is still being made: the picture should be drawn again. */
  busy = false;
  /** Set by the scene: `(o) => warmUp(gl, o, camera, scene)`. Only asked for live pictures. */
  warm: ((o: T.Object3D) => Promise<void>) | null = null;
  private objects = new Map<string, T.Mesh[]>();
  private texts = new Map<string, Made>();
  private making: { key: string; work: Work<WallText> } | null = null;
  /** What was shown last, for while a new name is made. */
  private last = "";

  /**
   * In the live picture a name is made little by little, and until it is ready the one before it stays.
   * In the export and in still pictures everything is complete at once.
   */
  set(f: Pick<Frame3, "art" | "sign" | "t" | "best">) {
    this.root.children.forEach((c) => (c.visible = false));
    this.busy = false;
    const used = new Map<string, number>();
    for (const a of f.art ?? []) {
      const id = thingOf(a.key);
      if (!id) continue;
      const i = used.get(id) ?? 0;
      used.set(id, i + 1);
      let made = this.objects.get(id);
      if (!made) this.objects.set(id, (made = []));
      if (!made[i]) {
        const m = wallObject(id);
        if (!m) continue;
        this.root.add((made[i] = m));
      }
      this.put(made[i], a.x, a.y, a.size, a.turn);
    }
    if (f.sign) this.name(f.sign, f.t, !f.best);
  }

  private put(o: T.Object3D, x: number, y: number, size: number, turn = 0) {
    o.visible = size > 0.002;
    o.scale.setScalar(Math.max(0.001, size));
    o.position.set(x, y, WALL3);
    o.rotation.z = turn;
  }

  private name(a: Sign3, time: number, live: boolean) {
    const key = `${a.style}|${a.color ?? ""}|${a.text}`;
    // (Work that nobody waits for any more is dropped.)
    if (this.making && this.making.key !== key) this.making = null;
    let t = this.texts.get(key);
    if (!t && live && !ready.get(a.style)) void loadSignFonts(a.style);
    else if (!t) {
      const work = this.making?.work ?? nameWork(a.text, a.style, { ...MADE, color: a.color });
      this.making = { key, work };
      const text = live ? goOn(work, SHARE) : finish(work);
      if (text) {
        this.making = null;
        const made: Made = { text, scale: text.root.scale.x, ...measure(text, a.style), ready: !live || !this.warm };
        if (!made.ready) this.warm!(text.root).catch(() => {}).then(() => (made.ready = true));
        this.texts.set(key, made);
        text.root.visible = false;
        this.root.add(text.root);
        t = made;
      }
    }
    if (!t || (live && !t.ready)) {
      this.busy = true;
      t = this.texts.get(this.last);
      if (!t?.ready) return;
    } else this.last = key;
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
      this.root.remove(t.text.root);
      t.text.dispose();
      this.texts.delete(k);
    }
  }

  dispose() {
    this.making = null;
    for (const t of this.texts.values()) {
      this.root.remove(t.text.root);
      t.text.dispose();
    }
    this.texts.clear();
    for (const list of this.objects.values()) list.forEach((m) => (this.root.remove(m), m.geometry.dispose()));
    this.objects.clear();
    this.last = "";
  }
}
