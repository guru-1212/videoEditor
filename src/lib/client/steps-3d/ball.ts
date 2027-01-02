/** One ball of the 3D "Beat Steps" scene, with its shine, its light and the trail behind it. */
import * as T from "three";
import { setColor } from "./objects";
import { setMaking, tellMade } from "./making";
import { slowly } from "./names/work";
import { ballSkin, canvas2d, cricketSkin, cricketWork, fromCanvas, softDot } from "./textures";
import type { Frame3 } from "@/lib/engine/beat-steps-3d";
import type { Rgb } from "@/lib/engine/beat-steps-ball";
import type { BeatStepsLook, StepsBall } from "@/lib/engine/types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Adds light without making a see-through picture (sky, own video) any less see-through. */
export const ADDS = { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthWrite: false, transparent: true } as const;

const ACROSS = new T.Vector3(1, 0, 0);
const AWAY = new T.Vector3(0, 0, 1);

const rgbs = (look: BeatStepsLook) => look.ballColors.map((x) => { const v = parseInt(x.slice(1), 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255] as Rgb; });

/** So many balls are being made for the live picture. */
let busy = 0;
const count = (n: number) => setMaking({ name: false, any: (busy += n) > 0 }, "ball");

export class Ball {
  readonly root = new T.Group();
  /** Set by the scene: makes the shaders of something new ready. Only asked for live pictures. */
  warm: ((o: T.Object3D) => Promise<void>) | null = null;
  private body = new T.Group();
  private light = new T.PointLight(0xffffff, 0, 7, 1.7);
  private skins = new Map<string, { map: T.Texture; glow: T.Texture }>();
  private balls = new Map<string, { m: T.Mesh; mat: T.MeshPhysicalMaterial }>();
  private halo = new T.Sprite(new T.SpriteMaterial({ map: softDot(), ...ADDS, premultipliedAlpha: true, toneMapped: false }));
  private trail = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ vertexColors: true, ...ADDS, side: T.DoubleSide, toneMapped: false }));
  private leather: { key: string; map: T.Texture; bump: T.Texture } | null = null;
  private photo: { key: string; map: T.Texture } | null = null;
  /** A cricket ball is being made for the live picture; and that went wrong, so the next one is made at once. */
  private busy = false;
  private failed = false;
  /** The ball that is seen: it stays until the next one is ready. */
  private seen: StepsBall | null = null;

  constructor() {
    this.trail.frustumCulled = false;
    this.root.add(this.light, this.body, this.halo, this.trail);
  }

  /** `look`: of this ball. */
  set(f: Frame3, look: BeatStepsLook, b: Frame3["ball"], trail: Frame3["trail"]) {
    this.ribbon(look, b, trail);
    this.body.visible = !!b;
    this.halo.visible = !!b && look.ballGlow > 0.02;
    this.light.intensity = 0;
    if (!b) return;
    if (this.ready(look, b.kind, !f.best)) this.seen = b.kind;
    if (this.seen) this.dress(f, look, b, this.seen);
    else this.body.visible = false;
    const B = rgbs(look)[1];
    // In a bright room the same light is seen less.
    setColor((this.halo.material as T.SpriteMaterial).color, B).multiplyScalar(look.ballGlow * (0.3 + 0.4 * clamp(b.hot, 0, 1) + 0.12 * f.level) * (1.1 - 0.75 * clamp(look.bright, 0, 1)));
    const { fwd } = f.view;
    this.halo.position.set(b.x + fwd[0] * 0.6, b.y + fwd[1] * 0.6, fwd[2] * 0.6);
    // (A softer glow is also a smaller one.)
    this.halo.scale.setScalar(b.r * (6.4 + 3 * clamp(b.hot, 0, 1)) * (look.soft ? 0.7 + 0.3 * Math.min(1, look.ballGlow) : 1));
    this.light.position.set(b.x, b.y, 0.1);
    setColor(this.light.color, B);
    this.light.intensity = look.ballGlow * (1.6 + 1.2 * f.level + 2.2 * clamp(b.hot, 0, 1));
  }

  /** Another reel was opened: the ball of the last one is not seen in it. */
  forget() {
    this.seen = null;
  }

  /** This look was chosen: its ball can be made for the live picture before it comes. */
  expect(look: BeatStepsLook) {
    this.ready(look, look.ball, true);
  }

  /**
   * Is this ball there? The leather of a cricket ball takes a while to paint: for the live picture that is done between
   * the pictures, and its shaders, too. Until then the ball before it is seen (or the same one in its old colour).
   */
  private ready(look: BeatStepsLook, kind: StepsBall, live: boolean): boolean {
    if (kind !== "cricket") return true;
    // (Its second colour is only its light.)
    const key = `${look.ballColors[0]}${look.ballColors[2]}`;
    if (this.leather?.key === key && (!live || this.balls.has(kind))) return true;
    if (live && !this.failed) {
      if (!this.busy) void this.slow(key, look);
      return this.balls.has(kind);
    }
    if (this.leather?.key !== key) this.tan(key, cricketSkin(look));
    return true;
  }
  private async slow(key: string, look: BeatStepsLook) {
    this.busy = true;
    count(1);
    try {
      const skin = this.leather?.key === key ? null : await slowly(cricketWork(look), 10);
      // (An export may have needed it at once meanwhile.)
      if (skin && this.leather?.key !== key) this.tan(key, skin);
      if (!this.balls.has("cricket")) {
        const made = this.make("cricket");
        this.skin(made.mat);
        made.m.visible = false;
        this.body.add(made.m);
        await this.warm?.(made.m);
        if (!this.balls.has("cricket")) this.balls.set("cricket", made);
        else {
          this.body.remove(made.m);
          made.m.geometry.dispose();
          made.mat.dispose();
        }
      }
    } catch (e) {
      console.warn("the ball could not be made little by little", e);
      this.failed = true;
    } finally {
      this.busy = false;
      count(-1);
      tellMade();
    }
  }
  private tan(key: string, skin: { map: T.Texture; bump: T.Texture }) {
    this.leather?.map.dispose();
    this.leather?.bump.dispose();
    this.leather = { key, ...skin };
    for (const t of [skin.map, skin.bump]) t.anisotropy = 8;
  }
  private skin(mat: T.MeshPhysicalMaterial) {
    if (mat.map === this.leather!.map) return;
    mat.map = mat.emissiveMap = this.leather!.map;
    mat.bumpMap = this.leather!.bump;
    mat.needsUpdate = true;
  }

  private make(k: StepsBall): { m: T.Mesh; mat: T.MeshPhysicalMaterial } {
    const g = k === "disco" ? new T.SphereGeometry(1, 22, 13).toNonIndexed() : k === "ice" ? new T.IcosahedronGeometry(1, 1) : k === "cricket" ? seamed() : new T.SphereGeometry(1, 56, 40);
    if (k === "disco") g.computeVertexNormals();
    if (k === "photo") {
      // The picture lies on the front half, seen from the camera.
      const [p, uv] = [g.attributes.position, g.attributes.uv];
      for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) * 0.5, 0.5 + p.getY(i) * 0.5);
    }
    const mat = new T.MeshPhysicalMaterial(
      k === "chrome" ? { metalness: 1, roughness: 0.04 }
      : k === "gold" ? { metalness: 1, roughness: 0.12 }
      : k === "disco" ? { metalness: 1, roughness: 0.16, flatShading: true }
      : k === "ice" ? { roughness: 0.04, metalness: 0.15, flatShading: true, transparent: true, opacity: 0.86, clearcoat: 1 }
      : k === "bubble" ? { roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.42, iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 620, clearcoat: 1 }
      : k === "pearl" ? { roughness: 0.18, metalness: 0.25, iridescence: 0.9, iridescenceIOR: 1.5, iridescenceThicknessMinimum: 220, iridescenceThicknessMaximum: 420, clearcoat: 1, clearcoatRoughness: 0.08 }
      : k === "cricket" ? { roughness: 0.46, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.28, envMapIntensity: 0.75, bumpScale: 3.2, emissive: 0xffffff }
      : { roughness: 0.16, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 },
    );
    if (k === "bubble") mat.envMapIntensity = 2.4;
    const m = new T.Mesh(g, mat);
    m.castShadow = true;
    m.renderOrder = 5;
    if (k === "photo") {
      const ring = new T.Mesh(new T.TorusGeometry(1.0, 0.075, 14, 64), new T.MeshStandardMaterial({ metalness: 0.9, roughness: 0.2 }));
      ring.name = "ring";
      ring.castShadow = true;
      m.add(ring);
    }
    return { m, mat };
  }

  /** The ball as it is now. `kind`: what is seen of it. */
  private dress(f: Frame3, look: BeatStepsLook, b: NonNullable<Frame3["ball"]>, kind: StepsBall) {
    const [A, B, C] = rgbs(look);
    let made = this.balls.get(kind);
    if (!made) {
      this.balls.set(kind, (made = this.make(kind)));
      this.body.add(made.m);
    }
    for (const [k, x] of this.balls) x.m.visible = k === kind;
    const { m, mat } = made;
    const hot = clamp(b.hot, 0, 1);
    if (kind !== b.kind) {
      // (The one before it stays as it was.)
    } else if (["swirl", "lightning", "fire", "rainbow", "gem"].includes(b.kind)) {
      const key = `${b.kind}${look.ballColors}`;
      let skin = this.skins.get(key);
      if (!skin) {
        if (this.skins.size > 5) {
          this.skins.forEach((s) => (s.map.dispose(), s.glow.dispose()));
          this.skins.clear();
        }
        this.skins.set(key, (skin = ballSkin(look)));
      }
      if (mat.map !== skin.map) {
        mat.map = skin.map;
        mat.emissiveMap = skin.glow;
        mat.emissive.set(0xffffff);
        mat.needsUpdate = true;
      }
      mat.emissiveIntensity = (b.kind === "rainbow" ? 0.6 : 1.1) * look.ballGlow * (0.75 + 0.5 * f.level) + 1.5 * hot;
    } else if (b.kind === "cricket") {
      this.skin(mat);
      mat.emissiveIntensity = 0.05 + 0.1 * hot;
    } else if (b.kind === "photo") {
      if (b.photo && this.photo?.key !== b.photoKey) {
        const ctx = canvas2d(512, 512);
        const [w, h] = [(b.photo as HTMLImageElement).naturalWidth || (b.photo as HTMLCanvasElement).width || 512, (b.photo as HTMLImageElement).naturalHeight || (b.photo as HTMLCanvasElement).height || 512];
        const g = ctx.createLinearGradient(0, 0, 512, 512);
        g.addColorStop(0, look.ballColors[0]);
        g.addColorStop(1, look.ballColors[1]);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 512, 512);
        const k = 500 / Math.min(w, h);
        ctx.drawImage(b.photo, 256 - (w * k) / 2, 256 - (h * k) / 2, w * k, h * k);
        this.photo?.map.dispose();
        this.photo = { key: b.photoKey, map: fromCanvas(ctx.canvas, true) };
      }
      const map = b.photo ? this.photo!.map : null;
      if (mat.map !== map) {
        mat.map = map;
        mat.emissiveMap = map;
        mat.needsUpdate = true;
      }
      if (!map) setColor(mat.color, A);
      else mat.color.set(0xffffff);
      mat.emissive.set(map ? 0xffffff : 0);
      mat.emissiveIntensity = 0.26 + 0.3 * hot;
      mat.clearcoat = 0.5;
      mat.envMapIntensity = 0.4;
      setColor(((m.getObjectByName("ring") as T.Mesh).material as T.MeshStandardMaterial).color, B);
    } else {
      setColor(mat.color, b.kind === "ice" ? C : b.kind === "disco" ? B : A);
      setColor(mat.emissive, B);
      mat.emissiveIntensity = (b.kind === "ice" ? 0.25 : 0.02) * look.ballGlow + (b.kind === "bubble" ? 0.5 : 0.35) * hot;
    }
    this.body.position.set(b.x, b.y - b.r * b.flat * 0.8, 0);
    this.body.scale.set(b.r * (1 + b.flat * 0.5), b.r * (1 - b.flat), b.r * (1 + b.flat * 0.5));
    if (kind === "photo") m.rotation.set(0, b.swing, Math.sin(b.tumble) * 0.12);
    else if (kind === "cricket") {
      // It spins along its seam, as when it is bowled: the stitches run, and are always seen.
      m.rotation.set(0, b.tumble * 1.6, 0);
      m.rotateOnWorldAxis(ACROSS, 0.34 + 0.2 * Math.sin(b.tumble * 0.9));
      m.rotateOnWorldAxis(AWAY, 0.55 - b.roll * 0.5);
    } else {
      m.rotation.set(0, 0, 0);
      m.rotateOnWorldAxis(new T.Vector3(1, 0, 0), b.tumble);
      m.rotateOnWorldAxis(new T.Vector3(0, 0, 1), -b.roll);
    }
  }

  private ribbon(look: BeatStepsLook, b: Frame3["ball"], pts: Frame3["trail"]) {
    this.trail.visible = pts.length > 2 && !!b;
    if (!this.trail.visible || !b) return;
    const n = pts.length;
    const across = [-1, -0.55, 0, 0.55, 1];
    const pos = new Float32Array(n * 5 * 3);
    const col = new Float32Array(n * 5 * 3);
    const idx: number[] = [];
    const c = new T.Color();
    const v = parseInt(look.ballColors[1].slice(1), 16) || 0;
    setColor(c, [(v >> 16) & 255, (v >> 8) & 255, v & 255]);
    for (let i = 0; i < n; i++) {
      const [p, q] = [pts[Math.max(0, i - 1)], pts[Math.min(n - 1, i + 1)]];
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const [nx, ny] = [-(q.y - p.y) / l, (q.x - p.x) / l];
      const k = i / (n - 1);
      const w = b.r * 0.95 * Math.pow(k, 0.8);
      across.forEach((s, j) => {
        const o = (i * 5 + j) * 3;
        pos.set([pts[i].x + nx * w * s, pts[i].y + ny * w * s, -0.25], o);
        const a = Math.pow(k, 1.6) * pts[i].a * (1 - Math.abs(s)) ** 1.2 * (0.72 - 0.4 * clamp(look.bright, 0, 1));
        col.set([c.r * a, c.g * a, c.b * a], o);
        if (i < n - 1 && j < 4) idx.push(o / 3, o / 3 + 1, o / 3 + 5, o / 3 + 1, o / 3 + 6, o / 3 + 5);
      });
    }
    this.trail.geometry.dispose();
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.setAttribute("color", new T.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.trail.geometry = g;
  }
}

/** A ball with a raised band around its middle. */
function seamed(): T.BufferGeometry {
  const g = new T.SphereGeometry(1, 96, 90);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.03 * clamp((0.24 - Math.abs(Math.asin(clamp(p.getY(i), -1, 1)))) / 0.05, 0, 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  // (Not computeVertexNormals: it would leave a line where the sphere closes. The band is low enough for the old ones.)
  return g;
}
