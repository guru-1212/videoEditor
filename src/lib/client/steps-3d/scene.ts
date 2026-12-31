/**
 * The real 3D scene of a "Beat Steps" reel (three.js): one renderer for the whole app, asked for one
 * picture at a time by beat-steps-draw.ts. Everything follows from the frame it is given, so the preview,
 * a jump and the export show the same.
 */
import * as T from "three";
import { bandDecor } from "./decor";
import { Story } from "./story";
import { bandKind, makeRail, makeStep, setColor, type RailObject, type StepObject } from "./objects";
import { ballSkin, bricks, fromCanvas, canvas2d, hearts, neonGrid, planks, plaster, softDot, type WallPaper } from "./textures";
import { WALL3, type Frame3, type Rail3, type Steps3D } from "@/lib/engine/beat-steps-3d";
import type { Rgb } from "@/lib/engine/beat-steps-ball";
import type { StepsKind, StepsWall } from "@/lib/engine/types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Adds light without making a see-through picture (sky, own video) any less see-through. */
const ADDS = { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthWrite: false, transparent: true } as const;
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
  private ballLight = new T.PointLight(0xffffff, 0, 7, 1.7);
  private rooms = new Map<string, T.WebGLRenderTarget>();
  private pmrem: T.PMREMGenerator;
  private steps = new Map<StepsKind, StepObject[]>();
  private rails = new Map<object, { objects: RailObject[]; kind: string; used: number }>();
  private papers = new Map<string, WallPaper>();
  private walls = new Map<string, T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>>();
  private shade: T.Mesh;
  private skins = new Map<string, { map: T.Texture; glow: T.Texture }>();
  private ballRoot = new T.Group();
  private balls = new Map<string, { m: T.Mesh; mat: T.MeshPhysicalMaterial }>();
  private halo: T.Sprite;
  private trail: T.Mesh;
  private photo: { key: string; map: T.Texture } | null = null;
  private frame = 0;
  private lost = false;
  private decor = bandDecor();
  private story = new Story();
  /** What the materials were made ready for. */
  private warm = new Set<string>();
  /** How large the live picture is drawn, and how fast the last ones came. */
  private pace = { scale: 1, last: 0, gaps: [] as number[], before: 0, fixed: false };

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
    this.scene.add(this.ballLight, this.ballRoot, this.decor.root, this.story.root);

    const dot = softDot();
    this.halo = new T.Sprite(new T.SpriteMaterial({ map: dot, ...ADDS, premultipliedAlpha: true, toneMapped: false }));
    this.scene.add(this.halo);
    this.trail = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ vertexColors: true, ...ADDS, side: T.DoubleSide, toneMapped: false }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);
    // Only the shadows, for a reel whose own video is the wall.
    this.shade = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ opacity: 0.55 }));
    this.shade.receiveShadow = true;
    this.shade.position.z = WALL3;
    this.scene.add(this.shade);
  }

  dispose() {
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

  private paper(kind: StepsWall): WallPaper {
    let p = this.papers.get(kind);
    if (!p) this.papers.set(kind, (p = kind === "brick" ? bricks() : kind === "wood" ? planks(8) : kind === "grid" ? neonGrid() : kind === "hearts" ? hearts() : plaster()));
    return p;
  }

  private wall(f: Frame3) {
    const kind = f.look.wall;
    for (const [k, m] of this.walls) m.visible = k === kind;
    this.shade.visible = kind === "video";
    this.shade.position.set(f.cam.x, f.cam.y, WALL3);
    if (kind === "sky" || kind === "video") return;
    let m = this.walls.get(kind);
    const size = 34;
    if (!m) {
      const p = this.paper(kind);
      let g: T.BufferGeometry;
      if (kind === "curtain") {
        // Heavy cloth in folds: they repeat every 6 units.
        g = new T.PlaneGeometry(36, size, 540, 1);
        const at = g.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const a = (at.getX(i) / 6) * Math.PI * 2;
          at.setZ(i, 0.17 * Math.sin(a * 5 + 0.7 * Math.sin(a * 2)) + 0.09 * Math.sin(a * 9 + 1.3) - 0.26);
        }
        g.computeVertexNormals();
      } else g = new T.PlaneGeometry(size, size);
      const mat = new T.MeshStandardMaterial({ roughness: kind === "curtain" ? 0.7 : p.roughness, metalness: kind === "grid" ? 0.35 : 0 });
      const uv = g.attributes.uv;
      const [w, h] = kind === "curtain" ? [36, size] : [size, size];
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / p.units[0], (uv.getY(i) * h) / p.units[1]);
      if (kind !== "curtain") {
        mat.map = p.map;
        mat.bumpMap = p.bump;
        mat.bumpScale = p.depth;
      }
      if (p.glow) {
        mat.emissiveMap = p.glow;
        mat.emissive.set(0xffffff);
      }
      m = new T.Mesh(g, mat);
      m.receiveShadow = true;
      this.walls.set(kind, m);
      this.scene.add(m);
    }
    const [ux, uy] = kind === "curtain" ? [6, 1] : this.paper(kind).units;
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

  private ball(f: Frame3) {
    const b = f.ball;
    this.ballRoot.visible = !!b;
    this.halo.visible = !!b && f.look.ballGlow > 0.02;
    this.ballLight.intensity = 0;
    if (!b) return;
    const { look } = f;
    const [A, B, C] = look.ballColors.map((x) => { const v = parseInt(x.slice(1), 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255] as Rgb; });
    let made = this.balls.get(b.kind);
    if (!made) {
      const k = b.kind;
      const g = k === "disco" ? new T.SphereGeometry(1, 22, 13).toNonIndexed() : k === "ice" ? new T.IcosahedronGeometry(1, 1) : new T.SphereGeometry(1, 56, 40);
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
      this.ballRoot.add(m);
      this.balls.set(k, (made = { m, mat }));
    }
    for (const [k, x] of this.balls) x.m.visible = k === b.kind;
    const { m, mat } = made;
    const hot = clamp(b.hot, 0, 1);
    if (["swirl", "lightning", "fire", "rainbow"].includes(b.kind)) {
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
    this.ballRoot.position.set(b.x, b.y - b.r * b.flat * 0.8, 0);
    this.ballRoot.scale.set(b.r * (1 + b.flat * 0.5), b.r * (1 - b.flat), b.r * (1 + b.flat * 0.5));
    if (b.kind === "photo") m.rotation.set(0, b.swing, Math.sin(b.tumble) * 0.12);
    else {
      m.rotation.set(0, 0, 0);
      m.rotateOnWorldAxis(new T.Vector3(1, 0, 0), b.tumble);
      m.rotateOnWorldAxis(new T.Vector3(0, 0, 1), -b.roll);
    }
    // In a bright room the same light is seen less.
    setColor((this.halo.material as T.SpriteMaterial).color, B).multiplyScalar(look.ballGlow * (0.3 + 0.4 * hot + 0.12 * f.level) * (1.1 - 0.75 * clamp(look.bright, 0, 1)));
    const { fwd } = f.view;
    this.halo.position.set(b.x + fwd[0] * 0.6, b.y + fwd[1] * 0.6, fwd[2] * 0.6);
    this.halo.scale.setScalar(b.r * (6.4 + 3 * hot));
    this.ballLight.position.set(b.x, b.y, 0.1);
    setColor(this.ballLight.color, B);
    this.ballLight.intensity = look.ballGlow * (1.6 + 1.2 * f.level + 2.2 * hot);
  }

  private ribbon(f: Frame3) {
    const pts = f.trail;
    this.trail.visible = pts.length > 2 && !!f.ball;
    if (!this.trail.visible || !f.ball) return;
    const n = pts.length;
    const across = [-1, -0.55, 0, 0.55, 1];
    const pos = new Float32Array(n * 5 * 3);
    const col = new Float32Array(n * 5 * 3);
    const idx: number[] = [];
    const c = new T.Color();
    const v = parseInt(f.look.ballColors[1].slice(1), 16) || 0;
    setColor(c, [(v >> 16) & 255, (v >> 8) & 255, v & 255]);
    for (let i = 0; i < n; i++) {
      const [p, q] = [pts[Math.max(0, i - 1)], pts[Math.min(n - 1, i + 1)]];
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const [nx, ny] = [-(q.y - p.y) / l, (q.x - p.x) / l];
      const k = i / (n - 1);
      const w = f.ball.r * 0.95 * Math.pow(k, 0.8);
      across.forEach((s, j) => {
        const o = (i * 5 + j) * 3;
        pos.set([pts[i].x + nx * w * s, pts[i].y + ny * w * s, -0.25], o);
        const a = Math.pow(k, 1.6) * pts[i].a * (1 - Math.abs(s)) ** 1.2 * (0.72 - 0.4 * clamp(f.look.bright, 0, 1));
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

  /**
   * The first use of a material takes a moment to build. Everything this look will need is built at the
   * start, not when the first rail or the first guitar comes into the picture.
   */
  private prepare(f: Frame3) {
    const rail = f.look.rail ?? "ladder";
    const kinds: StepsKind[] = f.look.step === "band" ? [0, 1, 2, 3, 4].map(bandKind) : f.look.step === "guitar" ? ["guitar", "drum"] : [f.look.step];
    const key = `${f.look.step}|${rail}|${f.look.wall}|${f.look.ball}|${!!f.look.decor}`;
    if (this.warm.has(key)) return;
    this.warm.add(key);
    for (const kind of kinds)
      if (!this.steps.get(kind)?.length) {
        const s = makeStep(kind);
        s.root.visible = false;
        this.steps.set(kind, [s]);
        this.scene.add(s.root);
      }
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
  private live(): number {
    const p = this.pace;
    const now = performance.now();
    const gap = now - p.last;
    p.last = now;
    // Not playing: a single picture, drawn at full size.
    if (gap > 400) {
      p.gaps = [];
      return 1;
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

  draw(f: Frame3): CanvasImageSource | null {
    if (this.lost || this.gl.getContext().isContextLost()) {
      // Never a video that is flat from the middle on.
      if (f.best) throw new Error("The phone needed its graphics memory for something else. Close other apps and export again.");
      return null;
    }
    this.frame++;
    const { gl, camera, scene } = this;
    const scale = f.best ? 1 : this.live();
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
    this.key.position.set(cam.x + 7.6, cam.y + 6.4, 9.2);
    this.key.target.position.set(cam.x, cam.y, WALL3);
    const s = this.key.shadow;
    const size = f.best ? SHADOW.best : SHADOW.live;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    const wide = cam.view * 0.72;
    Object.assign(s.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: 32 });
    s.camera.updateProjectionMatrix();

    this.wall(f);
    this.decor.set(f);
    this.story.set(f);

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
      const kind = `${look.rail ?? "ladder"}${f.ball?.r.toFixed(3) ?? ""}`;
      let made = this.rails.get(x.rail);
      if (made && f.ball && made.kind !== kind) {
        made.objects.forEach((o) => (scene.remove(o.root), o.dispose()));
        this.rails.delete(x.rail);
        made = undefined;
      }
      if (!made) this.rails.set(x.rail, (made = { objects: [], kind, used: 0 }));
      made.used = this.frame;
      if (!made.objects[x.part]) scene.add((made.objects[x.part] = makeRail(x, look.ballSize * 0.46, look.rail ?? "ladder")).root);
      made.objects[x.part].set(x);
    }
    for (const [k, x] of this.rails)
      if (this.frame - x.used > 240) {
        x.objects.forEach((o) => (scene.remove(o.root), o.dispose()));
        this.rails.delete(k);
      }

    this.ball(f);
    this.ribbon(f);
    this.prepare(f);
    gl.render(scene, camera);
    return gl.domElement;
  }
}
