/**
 * The real 3D scene of a "Beat Steps" reel (three.js): one renderer for the whole app, asked for one
 * picture at a time by beat-steps-draw.ts. Everything follows from the frame it is given, so the preview,
 * a jump and the export show the same.
 */
import * as T from "three";
import { ADDS, Ball } from "./ball";
import { WallArt } from "./art";
import { warmUp, WallThings } from "./names/things";
import { bandDecor } from "./decor";
import { making, tellMade } from "./making";
import { Story } from "./story";
import { Crews } from "./toys/crews";
import { makeRail, makeStep, setColor, woodSlowly, type RailObject, type StepObject } from "./objects";
import { bricks, hearts, neonGrid, planks, plaster, type WallPaper } from "./textures";
import { KEY3, shadeReach, WALL3, type Frame3, type Rail3, type Steps3D } from "@/lib/engine/beat-steps-3d";
import type { Rgb } from "@/lib/engine/beat-steps-ball";
import { thingOf } from "@/lib/engine/beat-steps-art";
import { bandKind, goesUp } from "@/lib/engine/beat-steps-path";
import type { StepsKind, StepsSignStyle, StepsWall } from "@/lib/engine/types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Lights of the hits that can be on at once (a fixed number: changing it would rebuild every material). */
const HIT_LIGHTS = 5;
const SHADOW = { best: 2048, live: 1024 };

export class Scene3D implements Steps3D {
  private gl: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(30, 1, 0.5, 80);
  private key = new T.DirectionalLight(0xffffff, 3);
  private sky = new T.HemisphereLight(0xffffff, 0x404058, 0.6);
  private hits: T.PointLight[] = [];
  private rooms = new Map<string, T.WebGLRenderTarget>();
  private pmrem: T.PMREMGenerator;
  private steps = new Map<StepsKind, StepObject[]>();
  private rails = new Map<object, { objects: RailObject[]; kind: string; used: number }>();
  private papers = new Map<string, WallPaper>();
  private walls = new Map<string, T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>>();
  private shade: T.Mesh;
  private ball = new Ball();
  /** Made when a reel has two. */
  private second: Ball | null = null;
  private frame = 0;
  private lost = false;
  private decor = bandDecor();
  private story = new Story();
  private art = new WallArt();
  private things = new WallThings();
  private crews = new Crews();
  /** What the materials were made ready for. */
  private warm = new Set<string>();
  /** How large the live picture is drawn, and how fast the last ones came. */
  private pace = { scale: 1, last: 0, t: -1, gaps: [] as number[], before: 0, fixed: false };

  constructor() {
    const canvas = document.createElement("canvas");
    this.gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance", premultipliedAlpha: true });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
    });
    // The phone gave the graphics memory to another app and back: what was drawn into it is made again.
    canvas.addEventListener("webglcontextrestored", () => {
      this.rooms.clear();
      this.warm.clear();
      this.pmrem = new T.PMREMGenerator(this.gl);
      this.lost = false;
      tellMade();
    });
    this.gl.toneMapping = T.ACESFilmicToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = T.PCFShadowMap;
    this.gl.setClearColor(0, 0);
    this.pmrem = new T.PMREMGenerator(this.gl);

    this.key.castShadow = true;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 5;
    this.scene.add(this.key, this.key.target, this.sky);
    for (let i = 0; i < HIT_LIGHTS; i++) {
      const l = new T.PointLight(0xffffff, 0, 8, 1.7);
      this.hits.push(l);
      this.scene.add(l);
    }
    this.scene.add(this.ball.root, this.decor.root, this.story.root, this.art.root, this.things.root, this.crews.root);
    this.things.warm = this.crews.warm = this.ball.warm = (o) => warmUp(this.gl, o, this.camera, this.scene);

    // Only the shadows, for a reel whose own video is the wall.
    this.shade = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ opacity: 0.55 }));
    this.shade.receiveShadow = true;
    this.shade.position.z = WALL3;
    this.scene.add(this.shade);
  }

  expect(style: StepsSignStyle) {
    this.things.expect(style);
  }
  forget() {
    this.things.forget();
    this.crews.forget();
    this.ball.forget();
    this.second?.forget();
  }

  dispose() {
    this.things.dispose();
    this.crews.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }

  /** What shiny things mirror: a dark studio with a few soft lamps, some in the colours of the reel. */
  private room(colors: Rgb[], bright: boolean): T.Texture {
    const key = `${bright}${colors.join("|")}`;
    let made = this.rooms.get(key);
    if (!made) {
      if (this.rooms.size > 3) {
        const [old, t] = this.rooms.entries().next().value!;
        t.dispose();
        this.rooms.delete(old);
      }
      const s = new T.Scene();
      const inside = new T.Mesh(new T.SphereGeometry(20, 24, 48), new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true }));
      const p = inside.geometry.attributes.position;
      const c = new Float32Array(p.count * 3);
      const [top, low] = bright ? [1, 0.26] : [0.62, 0.07];
      for (let i = 0; i < p.count; i++) {
        // Light from above, a dark horizon, and a floor that gives a little back: what makes metal look like metal.
        const y = p.getY(i) / 20;
        const v = y > 0 ? low + (top - low) * y ** 0.8 : low * (0.5 + 1.6 * -y);
        c.set([v * 0.96, v * 0.98, v * 1.06], i * 3);
      }
      inside.geometry.setAttribute("color", new T.BufferAttribute(c, 3));
      s.add(inside);
      const lamp = (x: number, y: number, z: number, w: number, h: number, power: number, col: Rgb | null) => {
        const mat = new T.MeshBasicMaterial({ side: T.DoubleSide });
        if (col) setColor(mat.color, col);
        mat.color.multiplyScalar(power);
        const m = new T.Mesh(new T.PlaneGeometry(w, h), mat);
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        s.add(m);
      };
      // One big soft lamp in front; the coloured ones graze the edges. (Two lamps and a bar below would look like a face.)
      lamp(8, 11, 8, 11, 6, 9, null);
      lamp(-13, 3, -3, 5, 15, 7, colors[0]);
      lamp(12, -7, -4, 14, 4, 6, colors[1 % colors.length]);
      lamp(-6, -13, -1, 9, 4, 4, colors[2 % colors.length]);
      lamp(-5, 13, -4, 10, 4, 5, colors[3 % colors.length]);
      made = this.pmrem.fromScene(s, 0.012, 0.1, 60);
      s.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          (o.material as T.Material).dispose();
        }
      });
      this.rooms.set(key, made);
    }
    return made.texture;
  }

  private lamp: T.SpotLight | null = null;

  private paper(kind: StepsWall): WallPaper {
    let p = this.papers.get(kind);
    if (!p) this.papers.set(kind, (p = kind === "brick" ? bricks() : kind === "wood" ? planks(8) : kind === "grid" ? neonGrid() : kind === "hearts" ? hearts() : plaster()));
    return p;
  }

  private wall(f: Frame3) {
    const kind = f.look.wall;
    // Seen from further away it must be larger.
    const more = f.zoom < 1 ? 20 : 0;
    const name = `${kind}${more}`;
    for (const [k, m] of this.walls) m.visible = k === name;
    this.shade.visible = kind === "video" && !f.place;
    this.shade.scale.setScalar(more ? 1.4 : 1);
    this.shade.position.set(f.cam.x, f.cam.y, WALL3);
    if (kind === "sky" || kind === "video") return;
    let m = this.walls.get(name);
    const size = 34 + more;
    const width = kind === "curtain" ? 36 + (more && 24) : size;
    if (!m) {
      const p = kind === "smooth" ? null : this.paper(kind);
      let g: T.BufferGeometry;
      if (kind === "curtain") {
        // Heavy cloth in folds: they repeat every 6 units.
        g = new T.PlaneGeometry(width, size, width * 15, 1);
        const at = g.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const a = (at.getX(i) / 6) * Math.PI * 2;
          at.setZ(i, 0.17 * Math.sin(a * 5 + 0.7 * Math.sin(a * 2)) + 0.09 * Math.sin(a * 9 + 1.3) - 0.26);
        }
        g.computeVertexNormals();
      } else g = new T.PlaneGeometry(size, size);
      const mat = new T.MeshStandardMaterial({ roughness: kind === "curtain" ? 0.7 : (p?.roughness ?? 0.92), metalness: kind === "grid" ? 0.35 : 0 });
      const uv = g.attributes.uv;
      // (The pattern lies where it lies on the smaller one.)
      if (p) for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width - more / 2) / p.units[0], (uv.getY(i) * size - more / 2) / p.units[1]);
      if (p && kind !== "curtain") {
        mat.map = p.map;
        mat.bumpMap = p.bump;
        mat.bumpScale = p.depth;
      }
      if (p?.glow) {
        mat.emissiveMap = p.glow;
        mat.emissive.set(0xffffff);
      }
      m = new T.Mesh(g, mat);
      m.receiveShadow = true;
      this.walls.set(name, m);
      this.scene.add(m);
    }
    const [ux, uy] = kind === "curtain" ? [6, 1] : kind === "smooth" ? [1, 1] : this.paper(kind).units;
    // It goes along with the camera in whole tiles, so it seems to stand still.
    m.position.set(Math.round(f.cam.x / ux) * ux, Math.round(f.cam.y / uy) * uy, WALL3);
    if (kind === "grid") {
      m.material.color.set(0x05050c);
      setColor(m.material.emissive, f.wall);
      m.material.emissiveIntensity = (0.35 + 0.9 * f.look.bright) * (0.75 + 0.5 * f.level) + 1.6 * f.flood;
    } else setColor(m.material.color, f.wall);
    m.material.envMap = this.scene.environment;
    m.material.envMapIntensity = 0.12 + 0.4 * f.look.bright + 0.25 * f.flood;
  }

  /**
   * The first use of a material takes a moment to build. Everything this look will need is built at the
   * start, not when the first rail or the first guitar comes into the picture.
   */
  private prepare(f: Frame3) {
    const rail = f.look.rail ?? "ladder";
    const kinds: StepsKind[] = f.look.step === "band" ? [0, 1, 2, 3, 4].map(bandKind) : f.look.step === "guitar" ? ["guitar", "drum"] : f.look.step === "tube" || f.look.step === "plate" ? [f.look.step, "glass"] : f.look.step === "toy" ? ["wood"] : [f.look.step];
    const key = `${f.look.step}|${rail}|${f.look.wall}${f.zoom < 1}|${f.look.ball}|${!!f.look.decor}`;
    if (this.warm.has(key)) return;
    this.warm.add(key);
    const build = (kind: StepsKind) => {
      if (this.steps.get(kind)?.length) return;
      const s = makeStep(kind);
      s.root.visible = false;
      this.steps.set(kind, [s]);
      this.scene.add(s.root);
      return s.root;
    };
    if (!f.best) this.ball.expect(f.look);
    // (With figures the wood is only needed for the shape at the end: it is painted while the live picture goes on.)
    if (f.look.step === "toy" && !f.best)
      void woodSlowly()
        .then(() => build("wood"))
        .then((root) => root && this.gl.compile(root, this.camera, this.scene))
        .catch(() => {});
    else kinds.forEach(build);
    if (!this.warm.has(rail)) {
      this.warm.add(rail);
      const line = { parts: [{ a: 0, b: 1, side: 1 }], length: 1, at: (k: number) => ({ x: k, y: 0, hx: 1, hy: 0 }) } as unknown as Rail3["rail"];
      const { root } = makeRail({ rail: line, part: 0, out: 1, c: [255, 255, 255], lit: () => 0 }, 0.46, rail);
      root.visible = false;
      this.scene.add(root);
    }
    this.gl.compile(this.scene, this.camera);
  }

  /** On a slow phone the live picture gets smaller, so it keeps up with the song. The export is always full size. */
  private live(t: number): number {
    const p = this.pace;
    const now = performance.now();
    const gap = now - p.last;
    p.last = now;
    const still = p.t === t;
    p.t = t;
    // Not playing: a single picture, or the same one again with something new in it, drawn at full size.
    if (gap > 400 || still) {
      p.gaps = [];
      return 1;
    }
    // (While something is being made, slow pictures say nothing about the phone.)
    if (making().any) {
      p.gaps = [];
      return p.scale;
    }
    p.gaps.push(gap);
    if (p.gaps.length >= 16) {
      const mid = [...p.gaps].sort((a, b) => a - b)[8];
      p.gaps = [];
      if (!p.fixed && mid > 42) {
        // Smaller didn't help: something else is slow, so it stays sharp.
        if (p.before && mid > p.before * 0.94) [p.scale, p.fixed] = [Math.min(1, p.scale / 0.78), true];
        else [p.before, p.scale] = [mid, Math.max(0.45, p.scale * 0.78)];
      }
    }
    return p.scale;
  }

  /** Between the plates the ball itself throws the long shadows, away from it. Made when a look first needs it: one light more means new shaders. */
  private fromBall(f: Frame3) {
    const b = f.look.step === "plate" ? f.ball : null;
    if (!this.lamp) {
      if (!b) return;
      const l = (this.lamp = new T.SpotLight(0x969eff, 0, 9, 1.28, 0.55, 1.1));
      l.castShadow = true;
      l.shadow.mapSize.set(1024, 1024);
      l.shadow.bias = -0.002;
      l.shadow.normalBias = 0.04;
      l.shadow.radius = 9;
      l.shadow.camera.near = 0.06;
      this.scene.add(l, l.target);
    }
    const l = this.lamp;
    l.visible = f.look.step === "plate";
    l.intensity = b ? (5 + 3 * f.level + 3.7 * b.hot) * f.look.ballGlow : 0;
    if (!b) return;
    l.position.set(b.x, b.y, -b.r - 0.08);
    l.target.position.set(b.x, b.y, WALL3);
  }

  draw(f: Frame3): CanvasImageSource | null {
    if (this.lost || this.gl.getContext().isContextLost()) {
      // Never a video that is flat from the middle on.
      if (f.best) throw new Error("The phone needed its graphics memory for something else. Close other apps and export again.");
      return null;
    }
    this.frame++;
    const { gl, camera, scene } = this;
    const scale = f.best ? 1 : this.live(f.t);
    const [w3, h3] = [Math.round(f.W * scale), Math.round(f.H * scale)];
    if (gl.domElement.width !== w3 || gl.domElement.height !== h3) gl.setSize(w3, h3, false);
    const { view, cam, look } = f;

    camera.fov = (view.fov * 180) / Math.PI;
    camera.aspect = f.W / f.H;
    camera.updateProjectionMatrix();
    camera.position.set(...view.pos);
    const [r, u, w] = [view.right, view.up, view.fwd];
    camera.quaternion.setFromRotationMatrix(new T.Matrix4().set(r[0], u[0], -w[0], 0, r[1], u[1], -w[1], 0, r[2], u[2], -w[2], 0, 0, 0, 0, 1));

    // The brighter the wall is set, the more lamps are on.
    const day = clamp(look.bright, 0, 1);
    const metal = look.step === "chrome" || look.step === "rainbow";
    scene.environment = this.room(f.colors, day > 0.62);
    // Shiny things live from what they mirror, also in front of a dark wall; the wall has its own share (below).
    scene.environmentIntensity = 0.8 + 0.35 * day + 0.3 * f.flood + (metal ? 0.3 : 0);
    gl.toneMappingExposure = 0.95 + 0.15 * f.flood;
    this.sky.intensity = 0.05 + 0.75 * day * day;
    this.key.intensity = 0.25 + 2.7 * day;
    // From the upper right, in front: long shadows to the lower left.
    const wide = cam.view * (f.band ? shadeReach(look.camera ?? "tilt", f.W / f.H) : 0.72);
    const away = f.band ? Math.max(1, wide / 9) : 1;
    this.key.position.set(cam.x + KEY3[0] * away, cam.y + KEY3[1] * away, WALL3 + KEY3[2] * away);
    this.key.target.position.set(cam.x, cam.y, WALL3);
    const s = this.key.shadow;
    const size = f.best ? SHADOW.best : SHADOW.live;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    // Long tubes throw long shadows: lighter ones, or the wall would be full of them.
    s.intensity = look.step === "tube" ? 0.26 : look.step === "plate" ? 0.3 : look.step === "tile" || goesUp(look) ? 0.62 : 1;
    this.fromBall(f);
    s.normalBias = 0.03 * away;
    Object.assign(s.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: 32 * away });
    s.camera.updateProjectionMatrix();

    this.wall(f);
    this.decor.set(f);
    this.story.set(f);
    const art = f.art?.filter((a) => !thingOf(a.key));
    this.art.set(art?.length === f.art?.length ? f : { ...f, art });
    this.things.set(f);
    this.crews.set(f);

    // The lights of the hits.
    this.hits.forEach((l, i) => {
      const h = f.lights[i];
      l.intensity = 0;
      if (!h) return;
      setColor(l.color, h.c);
      l.position.set(h.x, h.y, h.z);
      l.distance = h.reach;
      l.intensity = (6 + 4 * day) * h.power * (1 - 0.55 * day * f.flood);
    });

    // The steps.
    const used = new Map<StepsKind, number>();
    for (const b of f.blocks) {
      const kind = b.kind === "band" ? bandKind(b.n) : b.kind;
      let list = this.steps.get(kind);
      if (!list) this.steps.set(kind, (list = []));
      const i = used.get(kind) ?? 0;
      used.set(kind, i + 1);
      if (!list[i]) scene.add((list[i] = makeStep(kind)).root);
      list[i].root.visible = true;
      list[i].set(b);
    }
    for (const [kind, list] of this.steps) for (let i = used.get(kind) ?? 0; i < list.length; i++) list[i].root.visible = false;

    // The rails: built once for each, thrown away when they are long gone.
    for (const x of this.rails.values()) for (const o of x.objects) o.root.visible = false;
    for (const x of f.rails) {
      const kind = `${look.rail ?? "ladder"}${f.r.toFixed(3)}${f.metal ?? ""}`;
      let made = this.rails.get(x.rail);
      if (made && made.kind !== kind) {
        made.objects.forEach((o) => (scene.remove(o.root), o.dispose()));
        this.rails.delete(x.rail);
        made = undefined;
      }
      if (!made) this.rails.set(x.rail, (made = { objects: [], kind, used: 0 }));
      made.used = this.frame;
      if (!made.objects[x.part]) scene.add((made.objects[x.part] = makeRail(x, f.r, look.rail ?? "ladder", f.metal)).root);
      made.objects[x.part].set(x);
    }
    for (const [k, x] of this.rails)
      if (this.frame - x.used > 240) {
        x.objects.forEach((o) => (scene.remove(o.root), o.dispose()));
        this.rails.delete(k);
      }

    this.ball.set(f, f.look, f.ball, f.trail);
    if (f.second && !this.second) {
      scene.add((this.second = new Ball()).root);
      this.second.warm = this.ball.warm;
    }
    // (Out of sight it doesn't count as a light either.)
    if (this.second) this.second.root.visible = !!f.second;
    if (f.second) this.second!.set(f, f.second.look, f.second.ball, f.second.trail);
    this.prepare(f);
    gl.render(scene, camera);
    return gl.domElement;
  }
}
