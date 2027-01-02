/** The things in the 3D "Beat Steps" scene that are built from shapes: every kind of step, its arms, the rails and what hangs on the wall. */
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { WALL3, type Block3, type Rail3 } from "@/lib/engine/beat-steps-3d";
import { PLATE_W, TUBE_R } from "@/lib/engine/beat-steps-path";
import type { Rgb } from "@/lib/engine/beat-steps-ball";
import type { StepsKind, StepsRail } from "@/lib/engine/types";
import { slowly } from "./names/work";
import { lightRow, planks, planksWork, rainbowMetal, softDot, windowView, type WallPaper } from "./textures";

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export const setColor = (to: T.Color, c: Rgb) => to.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, T.SRGBColorSpace);
const INK = new T.Color();
/** A colour that is `k` of the way from `from` to the step's own. */
const toward = (to: T.Color, from: number, c: Rgb, k: number) => to.set(from).lerp(setColor(INK, c), k);

const kept = new Map<string, T.BufferGeometry>();
function geo(key: string, make: () => T.BufferGeometry): T.BufferGeometry {
  let g = kept.get(key);
  if (!g) {
    if (kept.size > 260) {
      kept.forEach((x) => x.dispose());
      kept.clear();
    }
    kept.set(key, (g = make()));
  }
  return g;
}
const near = (v: number, step = 0.06) => Math.max(step, Math.round(v / step) * step);

const roundBox = (w: number, h: number, d: number, r: number) => geo(`box${near(w)},${near(h, 0.03)},${near(d)},${r}`, () => new RoundedBoxGeometry(near(w), near(h, 0.03), near(d), 3, Math.min(r, near(h, 0.03) * 0.49)));

/** A board whose ends are bent up a little. Its top is at y = h/2 in the middle. */
const board = (w: number, h: number, d: number) =>
  geo(`board${near(w)},${near(h, 0.03)},${near(d)}`, () => {
    const [W, H] = [near(w), near(h, 0.03)];
    // RoundedBoxGeometry has no points along its flat parts: a finer box is bent instead.
    const fine = new T.BoxGeometry(W, H, near(d), 14, 2, 4);
    const p = fine.attributes.position;
    const r = H * 0.42;
    for (let i = 0; i < p.count; i++) {
      let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      // Rounded corners seen from above and at the front.
      const [ex, ez] = [Math.max(0, Math.abs(x) - (W / 2 - 0.16)), Math.max(0, Math.abs(z) - (near(d) / 2 - 0.16))];
      const e = Math.hypot(ex, ez);
      if (e > 0.16) {
        x -= Math.sign(x) * ex * (1 - 0.16 / e);
        z -= Math.sign(z) * ez * (1 - 0.16 / e);
      }
      if (Math.abs(y) > H / 2 - 1e-4 && (Math.abs(p.getZ(i)) > near(d) / 2 - 1e-4 || Math.abs(p.getX(i)) > W / 2 - 1e-4)) y -= Math.sign(y) * r * 0.45;
      y += 0.1 * W * (p.getX(i) / W) ** 2;
      p.setXYZ(i, x, y, z);
    }
    fine.computeVertexNormals();
    return fine;
  });

const cylinder = (r: number, l: number, n = 24) => geo(`cyl${r.toFixed(3)},${near(l, 0.04)},${n}`, () => new T.CylinderGeometry(r, r, near(l, 0.04), n));

type Std = T.MeshStandardMaterial;
const std = (p: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial(p);

/** One step in the scene. The same object is used again for another step later. */
export interface StepObject {
  root: T.Group;
  set(b: Block3): void;
}

let holo: T.Texture | null = null;
let glowDot: T.Texture | null = null;
let woodPaper: WallPaper | null = null;
const wood = () => (woodPaper ??= planks(1));
/** Paints it between the live pictures, when it is needed only later. */
export async function woodSlowly(): Promise<void> {
  const paper = woodPaper ?? (await slowly(planksWork(1), 10));
  woodPaper ??= paper;
}

/** Dark metal all arms are made of: one material for the whole scene. */
const steel = () => (steelMat ??= std({ color: 0x4a4e5c, metalness: 0.9, roughness: 0.34 }));
let steelMat: Std | null = null;
const brass = () => (brassMat ??= std({ color: 0xffb62e, metalness: 1, roughness: 0.17 }));
let brassMat: Std | null = null;
/** Shiny black plastic. */
const black = () => (blackMat ??= new T.MeshPhysicalMaterial({ color: 0x060608, roughness: 0.14, clearcoat: 1, envMapIntensity: 0.7 }));
let blackMat: T.MeshPhysicalMaterial | null = null;
const silver = () => (silverMat ??= std({ color: 0xdfe5f0, metalness: 1, roughness: 0.14 }));
let silverMat: Std | null = null;

const shadow = <M extends T.Mesh>(m: M): M => {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

/** Two arms from the back of a step to the wall. */
function arms(): { group: T.Group; set(b: Block3, back: number, drop: number): void } {
  const group = new T.Group();
  const list = [-1, 1].map((side) => {
    const rod = shadow(new T.Mesh(undefined, steel()));
    const foot = shadow(new T.Mesh(cylinder(0.105, 0.08, 16), steel()));
    const knob = shadow(new T.Mesh(geo("knob", () => new T.SphereGeometry(0.075, 14, 10)), steel()));
    rod.rotation.x = foot.rotation.x = Math.PI / 2;
    group.add(rod, foot, knob);
    return { side, rod, foot, knob };
  });
  return {
    group,
    set(b, back, drop) {
      group.visible = b.arms;
      if (!b.arms) return;
      const x = b.len > 0.9 ? b.len * 0.27 : 0;
      const wall = WALL3 - b.z;
      const long = -back - wall;
      for (const a of list) {
        const on = a.side > 0 || x > 0;
        a.rod.visible = a.foot.visible = a.knob.visible = on;
        if (!on) continue;
        a.rod.geometry = cylinder(0.04, long, 12);
        a.rod.position.set(a.side * x, drop, wall + long / 2);
        a.foot.position.set(a.side * x, drop, wall + 0.04);
        a.knob.position.set(a.side * x, drop, -back);
      }
    },
  };
}

function guitarShape(): T.Shape {
  // Lying on its side: the big half in the middle, the neck to the right.
  const s = new T.Shape();
  const pts: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const a = 0.34 + (i / 40) * (TAU - 0.68);
    // A big and a small round half with a waist between them.
    const c = Math.cos(a);
    const x = 0.3 - 0.62 * (c < 0 ? 1 : 0.9) * -c - 0.3;
    const waist = 0.33 - 0.075 * c - 0.12 * Math.exp(-(((c - 0.22) / 0.3) ** 2));
    pts.push([x, waist * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.55)]);
  }
  s.setFromPoints(pts.map(([x, y]) => new T.Vector2(x, y)));
  return s;
}

/** How far a tube stands out of the wall: the ball meets it a little behind its open end. */
const TUBE_L = 3.05;
/** Light that is added to the wall, without making a see-through picture less see-through. */
const addsLight = () => new T.MeshBasicMaterial({ map: (glowDot ??= softDot()), blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, transparent: true, depthWrite: false, toneMapped: false });

/** A tube that stands out of the wall with its open end to the front. Dark metal until its beat; then it is coloured light, also inside. */
function makeTube(): StepObject {
  const root = new T.Group();
  const tube = new T.Group();
  const R = TUBE_R;
  const shell = new T.MeshPhysicalMaterial({ roughness: 0.28, metalness: 0.5, clearcoat: 0.7, clearcoatRoughness: 0.2, envMapIntensity: 0.5 });
  const inside = new T.MeshBasicMaterial({ side: T.BackSide, toneMapped: false });
  const ground = new T.MeshBasicMaterial({ toneMapped: false });
  const out = shadow(new T.Mesh(geo("tube-out", () => new T.CylinderGeometry(R, R, TUBE_L, 44, 1, true).rotateX(Math.PI / 2)), shell));
  const inn = new T.Mesh(geo("tube-in", () => new T.CylinderGeometry(R * 0.9, R * 0.9, TUBE_L, 44, 1, true).rotateX(Math.PI / 2)), inside);
  out.position.z = inn.position.z = TUBE_L / 2;
  const back = new T.Mesh(geo("tube-back", () => new T.CircleGeometry(R * 0.9, 36)), ground);
  back.position.z = 0.02;
  const hole = new T.Mesh(geo("tube-hole", () => new T.CircleGeometry(R * 0.3, 28)), black());
  hole.position.z = 0.05;
  const rings = [0.04, TUBE_L].map((z) => {
    const m = shadow(new T.Mesh(geo("tube-ring", () => new T.TorusGeometry(R * 0.97, 0.034, 12, 52)), black()));
    m.position.z = z;
    return m;
  });
  const light = addsLight();
  const halo = new T.Mesh(geo("tube-halo", () => new T.PlaneGeometry(1, 1)), light);
  tube.add(out, inn, back, hole, ...rings);
  root.add(halo, tube);
  const [c, dark] = [new T.Color(), new T.Color()];
  return {
    root,
    set(b) {
      const size = Math.max(0.001, b.size);
      root.position.set(b.x, b.y, WALL3);
      const wide = (size * b.len) / (TUBE_R * 2);
      tube.scale.set(wide, wide, Math.max(0.001, size * (b.out ?? 1)));
      // Switched on at once, brighter in the first moment.
      const on = Math.min(1, b.lit * 4);
      setColor(c, b.c);
      shell.color.copy(dark.set(0x34363c)).lerp(INK.copy(c).multiplyScalar(0.3), on);
      shell.metalness = 0.55 * (1 - on);
      shell.emissive.copy(c).lerp(INK.set(0xffffff), 0.07);
      shell.emissiveIntensity = 0.72 * b.lit;
      inside.color.copy(dark.set(0x08090b)).lerp(INK.copy(c).multiplyScalar(0.3 + 0.78 * b.lit), on);
      ground.color.copy(dark.set(0x050507)).lerp(INK.copy(c).multiplyScalar(0.62 * b.lit), on);
      halo.visible = b.lit > 0.01;
      light.color.copy(c).multiplyScalar(0.34 * b.lit * size);
      // It falls on the wall below and around the tube.
      halo.scale.setScalar(4.1);
      halo.position.set(0, -0.22, 0.03);
    },
  };
}

/** Matt black, for the arms of the plates. */
const coal = () => (coalMat ??= std({ color: 0x0c0c0f, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.25 }));
let coalMat: Std | null = null;

/** A long plate with round corners, bent up at both long sides. Its middle lies at y = 0, its length along z. */
const plateShape = () =>
  geo("plate", () => {
    const [W, L, H, BEND, ROUND] = [PLATE_W / 2, 1.55, 0.03, 0.12, 0.16];
    const [N, M] = [16, 20];
    const pos: number[] = [];
    const idx: number[] = [];
    for (const side of [1, -1]) {
      const first = pos.length / 3;
      for (let j = 0; j <= M; j++) {
        const z = -L + (2 * L * j) / M;
        const e = Math.max(0, Math.abs(z) - (L - ROUND));
        const half = W - (ROUND - Math.sqrt(Math.max(0, ROUND * ROUND - e * e)));
        for (let i = 0; i <= N; i++) {
          const u = -1 + (2 * i) / N;
          const rim = Math.max(0, Math.abs(u) - 0.9) / 0.1;
          pos.push(u * half, BEND * ((u * half) / W) ** 2 + side * H * (1 - 0.35 * rim * rim), z);
        }
      }
      for (let j = 0; j < M; j++)
        for (let i = 0; i < N; i++) {
          const a = first + j * (N + 1) + i;
          const c = a + N + 1;
          if (side > 0) idx.push(a, c, a + 1, a + 1, c, c + 1);
          else idx.push(a, a + 1, c, a + 1, c + 1, c);
        }
    }
    // The rim between the two faces.
    const under = (M + 1) * (N + 1);
    const edge = (n: number, at: (i: number) => number) => {
      for (let i = 0; i < n; i++) {
        const [a, b] = [at(i), at(i + 1)];
        idx.push(a, b, a + under, b, b + under, a + under);
      }
    };
    edge(M, (i) => (M - i) * (N + 1) + N);
    edge(M, (i) => i * (N + 1));
    edge(N, (i) => M * (N + 1) + i);
    edge(N, (i) => N - i);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });

const bentArm = (key: string, pts: [number, number, number][], r: number) => geo(key, () => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)), false, "catmullrom", 0.35), 40, r, 12));
/** Where the middle of a plate is, in front of the ball's way. */
const PLATE_Z = 0.55;

/** A long curved plate on two bent black arms: nearly black until its beat, then one full colour. */
function makePlate(): StepObject {
  const root = new T.Group();
  const body = new T.Group();
  const mat = new T.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.1, clearcoatRoughness: 0.35, side: T.DoubleSide });
  const plate = shadow(new T.Mesh(plateShape(), mat));
  plate.position.z = PLATE_Z;
  const stand = new T.Group();
  const w = WALL3;
  const ways: [number, number, number][][] = [
    [[0, -0.5, w], [0, -0.5, w + 0.32], [0, -0.42, w + 0.75], [0, -0.2, -0.45], [0, -0.06, -0.3]],
    [[0, -0.3, w], [0, -0.34, w + 0.5], [0, -0.34, -0.2], [0, -0.28, 0.5], [0, -0.05, 0.85]],
  ];
  ways.forEach((pts, i) => {
    const foot = shadow(new T.Mesh(geo("plate-foot", () => new T.SphereGeometry(0.115, 18, 12)), coal()));
    foot.position.set(...pts[0]);
    foot.scale.z = 0.55;
    const end = pts[pts.length - 1];
    const knob = shadow(new T.Mesh(geo("plate-knob", () => new T.SphereGeometry(0.085, 16, 12)), coal()));
    knob.position.set(...end);
    const screw = new T.Mesh(cylinder(0.05, 0.1, 14), coal());
    screw.position.set(0, 0, end[2]);
    stand.add(shadow(new T.Mesh(bentArm(`plate-arm${i}`, pts, 0.048), coal())), foot, knob, screw);
  });
  const light = addsLight();
  const halo = new T.Mesh(geo("tube-halo", () => new T.PlaneGeometry(1, 1)), light);
  halo.scale.setScalar(6);
  halo.position.set(0, -0.1, WALL3 + 0.03);
  body.add(plate, stand);
  root.add(halo, body);
  const c = new T.Color();
  return {
    root,
    set(b) {
      setColor(c, b.c);
      const on = Math.min(1, b.lit * 4);
      root.position.set(b.x, b.y, 0);
      body.position.z = (1 - (b.out ?? 1)) * (WALL3 - 1.4);
      body.rotation.z = b.tilt;
      body.scale.setScalar(Math.max(0.001, b.size));
      // As wide as the step is, and its middle where the ball strikes.
      plate.scale.x = b.len / PLATE_W;
      plate.position.y = b.h / 2 - 0.05;
      stand.visible = b.arms;
      mat.envMapIntensity = 0.16 + 0.3 * on;
      mat.clearcoat = 0.35 * on;
      mat.emissive.copy(c);
      mat.emissiveIntensity = 0.6 * b.lit;
      mat.color.set(0x17181c).lerp(INK.copy(c).multiplyScalar(0.34), on);
      halo.visible = b.lit > 0.01;
      light.color.copy(c).multiplyScalar(0.06 * b.lit);
    },
  };
}

/** A small square tile on one short arm, struck from the side it looks to: dark until its beat, then it glows, and the wall behind it. */
function makeTile(): StepObject {
  const root = new T.Group();
  const body = new T.Group();
  const mat = new T.MeshPhysicalMaterial({ roughness: 0.38, metalness: 0.05, clearcoat: 0.5, clearcoatRoughness: 0.25, envMapIntensity: 0.6 });
  const plate = shadow(new T.Mesh(undefined, mat));
  const metal = std({ metalness: 0.75, roughness: 0.38 });
  const screw = std({ color: 0x2a1410, metalness: 0.5, roughness: 0.5 });
  const stand = new T.Group();
  const foot = shadow(new T.Mesh(geo("tile-foot", () => new T.SphereGeometry(0.1, 18, 12)), metal));
  foot.position.set(0, -0.34, WALL3 + 0.02);
  const knob = shadow(new T.Mesh(geo("tile-knob", () => new T.SphereGeometry(0.062, 14, 10)), metal));
  knob.position.set(0, -0.09, -0.1);
  stand.add(shadow(new T.Mesh(bentArm("tile-arm", [[0, -0.34, WALL3], [0, -0.34, WALL3 + 0.5], [0, -0.3, -0.42], [0, -0.05, -0.1]], 0.036), metal)), foot, knob);
  const screws = [-1, 1].map((side) => ({ side, m: new T.Mesh(cylinder(0.036, 0.16, 12), screw) }));
  const light = addsLight();
  const halo = new T.Mesh(geo("tube-halo", () => new T.PlaneGeometry(1, 1)), light);
  halo.scale.setScalar(4.4);
  halo.position.set(0, -0.1, WALL3 + 0.03);
  body.add(plate, stand, ...screws.map((s) => s.m));
  root.add(halo, body);
  const [c, dark] = [new T.Color(), new T.Color()];
  let shape = "";
  return {
    root,
    set(b) {
      const is = `tile${near(b.len, 0.03)},${near(b.h, 0.03)},${near(b.d, 0.03)}`;
      if (is !== shape) {
        shape = is;
        plate.geometry = geo(is, () => new RoundedBoxGeometry(near(b.len, 0.03), near(b.h, 0.03), near(b.d, 0.03), 4, 0.035));
        for (const s of screws) s.m.position.set(s.side * b.len * 0.24, 0, s.side * b.d * 0.1);
      }
      root.position.set(b.x, b.y, 0);
      body.position.z = b.z + (1 - (b.out ?? 1)) * (WALL3 - 0.5);
      body.rotation.z = b.tilt;
      body.scale.setScalar(Math.max(0.001, b.size));
      stand.visible = b.arms;
      for (const s of screws) s.m.visible = b.arms;
      setColor(c, b.c);
      const on = Math.min(1, b.lit * 4);
      if (b.dark) setColor(dark, b.dark);
      else dark.copy(c).multiplyScalar(0.16);
      mat.color.copy(dark).lerp(INK.copy(c).multiplyScalar(0.3), on);
      mat.emissive.copy(c);
      mat.emissiveIntensity = 0.66 * b.lit;
      setColor(metal.color, b.metal ?? SILVER);
      // (The shape at the end stands close together: there the glow would add up.)
      halo.visible = b.lit > 0.01 && b.arms;
      setColor(light.color, b.shine ?? b.c).multiplyScalar(0.085 * b.lit);
    },
  };
}
const SILVER: Rgb = [142, 153, 179];

export function makeStep(kind: StepsKind): StepObject {
  if (kind === "tube") return makeTube();
  if (kind === "plate") return makePlate();
  if (kind === "tile") return makeTile();
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);
  const arm = arms();
  root.add(arm.group);
  const place = (b: Block3, back: number, drop: number) => {
    root.position.set(b.x, b.y, b.z);
    root.rotation.z = b.tilt;
    root.scale.setScalar(Math.max(0.001, b.size));
    arm.set(b, back, drop);
  };
  /** Light strip along the front and the back of a board. */
  const strips = (mat: Std) => [1, -1].map((side) => {
    const m = new T.Mesh(undefined, mat);
    body.add(m);
    return { side, m };
  });

  if (kind === "glass" || kind === "chrome" || kind === "rainbow" || kind === "wood") {
    const mat =
      kind === "rainbow"
        ? new T.MeshPhysicalMaterial({ map: (holo ??= rainbowMetal()), metalness: 0.9, roughness: 0.2, iridescence: 1, iridescenceIOR: 1.9, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 520 })
        : std(kind === "glass" ? { transparent: true, opacity: 0.86, roughness: 0.08, metalness: 0.25 } : kind === "chrome" ? { metalness: 1, roughness: 0.13 } : { map: wood().map, bumpMap: wood().bump, bumpScale: 1, roughness: 0.5 });
    const led = std({ roughness: 0.4 });
    const m = shadow(new T.Mesh(undefined, mat));
    body.add(m);
    const edge = strips(led);
    const screws = [-1, 1].map((side) => {
      const s = new T.Mesh(cylinder(0.05, 0.04, 12), steel());
      body.add(s);
      return { side, s };
    });
    return {
      root,
      set(b) {
        place(b, b.d * 0.36, -b.h * 0.2);
        const flat = b.words || b.small;
        m.geometry = flat ? roundBox(b.len, b.h, b.d * 0.86, b.small ? 0.05 : 0.07) : board(b.len, b.h * 0.8, b.d * 0.86);
        m.position.y = flat ? 0 : b.h * 0.1;
        toward(mat.color, kind === "wood" ? 0xc98a52 : kind === "rainbow" ? 0xffffff : kind === "chrome" ? 0xc8ceda : 0x35364a, b.c, kind === "glass" ? 0.72 : kind === "chrome" ? 0.16 + 0.4 * b.lit : 0.12);
        setColor(mat.emissive, b.c);
        mat.emissiveIntensity = b.lit * (kind === "glass" ? 1.5 : kind === "wood" ? 0.45 : 0.8);
        toward(led.color, 0x222222, b.c, 0.7);
        setColor(led.emissive, b.c);
        led.emissiveIntensity = 0.55 + 3.2 * b.lit;
        for (const e of edge) {
          e.m.visible = !b.small && (e.side > 0 || kind !== "wood");
          e.m.geometry = roundBox(b.len * 0.8, 0.045, 0.05, 0.02);
          e.m.position.set(0, -b.h * (flat ? 0.5 : 0.36), e.side * b.d * 0.4);
        }
        for (const s of screws) {
          s.s.visible = !b.small && b.len > 0.9;
          s.s.position.set(s.side * b.len * 0.27, b.h * 0.5 + 0.1 * b.len * 0.073, -b.d * 0.12);
        }
      },
    };
  }
  if (kind === "neon" || kind === "laser") {
    const mat = std({ roughness: 0.35 });
    const tube = new T.Mesh(undefined, mat);
    tube.castShadow = true;
    body.add(tube);
    const plate = new T.Mesh(undefined, std({ color: 0x0c0d16, roughness: 0.2, metalness: 0.5, transparent: true, opacity: 0.55 }));
    plate.castShadow = plate.receiveShadow = true;
    if (kind === "neon") body.add(plate);
    return {
      root,
      set(b) {
        place(b, kind === "neon" ? b.d * 0.42 : 0.02, b.h * 0.2);
        const [w, d] = [near(b.len), near(b.d * 0.9)];
        const r = b.small ? 0.035 : 0.055;
        if (kind === "neon")
          tube.geometry = geo(`frame${w},${d},${r}`, () => {
            const k = Math.min(w, d) * 0.3;
            const pts: T.Vector3[] = [];
            for (const [sx, sz, q] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
              for (let i = 0; i <= 4; i++) {
                const a = ((q + i / 4) * Math.PI) / 2;
                pts.push(new T.Vector3(sx * (w / 2 - k) + Math.cos(a) * k, 0, sz * (d / 2 - k) + Math.sin(a) * k));
              }
            return new T.TubeGeometry(new T.CatmullRomCurve3(pts, true, "catmullrom", 0.2), 72, r, 10, true);
          });
        else {
          tube.geometry = geo(`stick${w},${r}`, () => new T.CapsuleGeometry(r * 1.25, Math.max(0.01, w - r * 2), 6, 14));
          tube.rotation.z = Math.PI / 2;
        }
        tube.position.y = b.h / 2 - r;
        plate.geometry = roundBox(b.len * 0.92, 0.05, b.d * 0.8, 0.02);
        plate.position.y = b.h / 2 - r - 0.02;
        toward(mat.color, 0x111111, b.c, 0.8);
        setColor(mat.emissive, b.c);
        mat.emissiveIntensity = 1.1 + 4 * b.lit;
      },
    };
  }
  if (kind === "disc" || kind === "drum") {
    const drum = kind === "drum";
    const shell = std({ metalness: drum ? 0.55 : 0.8, roughness: drum ? 0.22 : 0.3 });
    const skin = std({ roughness: 0.55 });
    const ring = std({ roughness: 0.4 });
    const side = shadow(new T.Mesh(undefined, shell));
    const top = shadow(new T.Mesh(undefined, skin));
    const rims = [1, -1].map((s) => ({ s, m: shadow(new T.Mesh(undefined, drum ? silver() : ring)) }));
    const lugs = drum ? Array.from({ length: 8 }, (_, i) => ({ i, m: shadow(new T.Mesh(cylinder(0.026, 0.4, 8), silver())) })) : [];
    body.add(side, top, ...rims.map((r) => r.m), ...lugs.map((l) => l.m));
    return {
      root,
      set(b) {
        const R = near(b.small ? b.len * 0.46 : b.up ? b.len * 0.5 : Math.max(0.42, Math.min(0.72, b.len * 0.42)), 0.03);
        const high = drum ? (b.small || b.up ? b.h : 0.56) : b.h * 0.7;
        place(b, R * 0.8, b.h / 2 - high * 0.6);
        side.geometry = cylinder(R, high, 40);
        side.position.y = b.h / 2 - near(high, 0.04) / 2 - 0.01;
        top.geometry = cylinder(R * 0.95, 0.04, 40);
        top.position.y = b.h / 2 - 0.015;
        toward(shell.color, 0x20222e, b.c, drum ? 0.92 : 0.35);
        setColor(shell.emissive, b.c);
        shell.emissiveIntensity = 0.5 * b.lit;
        toward(skin.color, drum ? 0xf4f0e6 : 0x30313f, b.c, drum ? 0.12 : 0.6);
        setColor(skin.emissive, b.c);
        skin.emissiveIntensity = (drum ? 0.02 : 0.3) + (drum ? 1.3 : 2.4) * b.lit;
        toward(ring.color, 0x111111, b.c, 0.7);
        setColor(ring.emissive, b.c);
        ring.emissiveIntensity = 0.9 + 3 * b.lit;
        const tr = b.small ? 0.02 : 0.035;
        for (const r of rims) {
          r.m.visible = drum || r.s > 0;
          r.m.geometry = geo(`rim${R},${tr}`, () => new T.TorusGeometry(R, tr, 10, 44));
          r.m.rotation.x = Math.PI / 2;
          r.m.position.y = r.s > 0 ? b.h / 2 - 0.02 : b.h / 2 - high + 0.02;
        }
        for (const l of lugs) {
          const a = (l.i / 8) * TAU + 0.2;
          l.m.visible = !b.small;
          l.m.scale.y = Math.min(1, high / 0.5);
          l.m.position.set(Math.cos(a) * (R + 0.02), b.h / 2 - high / 2, Math.sin(a) * (R + 0.02));
        }
      },
    };
  }
  if (kind === "piano" || kind === "bars") {
    const n = 5;
    const isPiano = kind === "piano";
    const keys = Array.from({ length: n }, (_, i) => {
      const mat = std(isPiano ? { color: 0xf6f3ee, roughness: 0.16 } : { metalness: 0.55, roughness: 0.2 });
      const m = shadow(new T.Mesh(undefined, mat));
      body.add(m);
      return { i, m, mat };
    });
    const black = std({ color: 0x0b0b10, roughness: 0.14 });
    const sharps = isPiano ? Array.from({ length: 4 }, (_, i) => ({ i, m: shadow(new T.Mesh(undefined, black)) })) : [];
    const led = std({ roughness: 0.4 });
    const base = shadow(new T.Mesh(undefined, isPiano ? led : std({ map: wood().map, color: 0x8a5a34, roughness: 0.5 })));
    body.add(base, ...sharps.map((s) => s.m));
    return {
      root,
      set(b) {
        place(b, b.d * 0.5, -b.h * 0.25);
        const count = b.small ? 1 : b.up ? 3 : b.len > 1.5 ? 5 : b.len > 0.9 ? 3 : b.len > 0.7 ? 2 : 1;
        const w = b.len / count;
        const mid = (count - 1) / 2;
        for (const k of keys) {
          k.m.visible = k.i < count;
          if (!k.m.visible) continue;
          const hot = Math.abs(k.i - mid) < 0.6 ? 1 : 0.22;
          const deep = isPiano ? b.d * 1.05 : b.d * (1.15 - 0.09 * k.i);
          k.m.geometry = roundBox(w * 0.94, isPiano ? b.h : b.h * 0.6, deep, 0.035);
          k.m.position.set((k.i - mid) * w, (isPiano ? 0 : b.h * 0.2) - (hot === 1 ? 0.05 * b.lit : 0), 0);
          if (!isPiano) toward(k.mat.color, 0xffffff, b.c, 0.55 + 0.1 * k.i);
          setColor(k.mat.emissive, b.c);
          k.mat.emissiveIntensity = b.lit * hot * (isPiano ? 1.1 : 1.3);
        }
        for (const s of sharps) {
          s.m.visible = s.i < count - 1;
          s.m.geometry = roundBox(w * 0.5, b.h * 0.7, b.d * 0.5, 0.035);
          s.m.position.set((s.i - mid + 0.5) * w, b.h * (b.up ? 0.3 : 0.62), -b.d * 0.3);
        }
        base.geometry = roundBox(b.len * (isPiano ? 1 : 1.04), isPiano ? 0.05 : b.h * 0.4, isPiano ? 0.05 : 0.14, 0.02);
        base.position.set(0, isPiano ? -b.h / 2 - 0.03 : -b.h * 0.3, isPiano ? b.d * 0.5 : 0.2);
        toward(led.color, 0x222222, b.c, 0.7);
        setColor(led.emissive, b.c);
        led.emissiveIntensity = 0.6 + 3 * b.lit;
      },
    };
  }
  if (kind === "crystal") {
    const mat = std({ flatShading: true, roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.88 });
    const stones = Array.from({ length: 7 }, (_, i) => {
      const m = shadow(new T.Mesh(geo("stone", () => new T.OctahedronGeometry(1, 0)), mat));
      body.add(m);
      return { i, m };
    });
    return {
      root,
      set(b) {
        place(b, 0.1, -b.h * 0.2);
        const count = b.small ? 1 : Math.max(3, Math.min(7, Math.round(b.len * 4)));
        // Struck from every side they stand close together, all within the step's own size.
        for (const s of stones) {
          s.m.visible = s.i < count;
          const q = (k: number) => Math.abs(Math.sin((b.n * 7 + s.i) * 12.9 + k * 78.2) * 43758.5) % 1;
          const x = count > 1 ? s.i / (count - 1) - 0.5 : 0;
          const r = b.small ? b.len * 0.42 : b.up ? b.len * (0.2 + 0.05 * q(1)) : (b.len / count) * (0.62 + 0.25 * q(1));
          const high = b.small ? b.h * 0.6 : b.up ? b.h * (0.5 + 0.06 * q(2)) : 0.2 + 0.24 * q(2);
          s.m.scale.set(r, high, b.small ? b.d * 0.4 : 0.26 + 0.16 * q(3));
          s.m.rotation.set(0, q(4) * (b.up ? 0.4 : 3), b.up ? 0 : x * -0.5);
          s.m.position.set(x * b.len * (b.up ? 0.5 : 0.86), b.h / 2 - high * (0.95 + 0.1 * q(5)), b.small ? 0 : (q(6) - 0.5) * 0.35);
        }
        toward(mat.color, 0xffffff, b.c, 0.62);
        setColor(mat.emissive, b.c);
        mat.emissiveIntensity = 0.12 + 1.7 * b.lit;
      },
    };
  }
  // A guitar lying on its side.
  const face = std({ map: wood().map, roughness: 0.28 });
  const dark = std({ color: 0x2a160c, roughness: 0.4 });
  const halo = std({ roughness: 0.4 });
  const g = new T.Group();
  body.add(g);
  const box = shadow(new T.Mesh(geo("guitar", () => new T.ExtrudeGeometry(guitarShape(), { depth: 0.26, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 24 })), face));
  box.position.z = -0.13;
  const hole = new T.Mesh(cylinder(0.12, 0.04, 28), dark);
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0.16, 0, 0.165);
  const rose = new T.Mesh(geo("rose", () => new T.TorusGeometry(0.135, 0.018, 8, 32)), halo);
  rose.position.set(0.16, 0, 0.17);
  const neck = shadow(new T.Mesh(new RoundedBoxGeometry(0.86, 0.1, 0.08, 2, 0.02), dark));
  neck.position.set(0.86, 0, 0.12);
  const head = shadow(new T.Mesh(new RoundedBoxGeometry(0.26, 0.17, 0.07, 2, 0.025), face));
  head.position.set(1.36, 0, 0.1);
  const bridge = new T.Mesh(new T.BoxGeometry(0.05, 0.24, 0.04), dark);
  bridge.position.set(-0.28, 0, 0.17);
  g.add(box, hole, rose, neck, head, bridge);
  for (let i = 0; i < 4; i++) {
    const s = new T.Mesh(new T.BoxGeometry(1.52, 0.006, 0.006), silver());
    s.position.set(0.48, (i - 1.5) * 0.024, 0.19);
    g.add(s);
    const peg = new T.Mesh(cylinder(0.022, 0.08, 8), silver());
    peg.position.set(1.28 + (i % 2) * 0.12, i < 2 ? 0.11 : -0.11, 0.1);
    g.add(peg);
  }
  return {
    root,
    set(b) {
      if (b.up) {
        // Lying on its back: struck on its face, from wherever that looks.
        // (From the end of its body to its head it is 2.15 long.)
        const s = b.len / 2.15;
        place(b, 0.18 * s, -b.h / 2);
        // A little fuller than a big one, like a ukulele.
        g.scale.set(s, 1.35 * s, 1.3 * s);
        g.rotation.x = -Math.PI / 2;
        g.position.set(-0.42 * s, b.h / 2 - 0.19 * 1.3 * s, 0);
      }
      const s = b.small ? b.len * 0.62 : Math.max(0.72, Math.min(1.05, b.len * 0.72));
      if (!b.up) {
        place(b, 0.12 * s, b.h / 2 - 0.36 * s);
        g.scale.setScalar(s);
        g.rotation.x = 0;
        // The top of the big half is where the ball lands.
        g.position.set(b.small ? -0.2 * s : 0.3 * s, b.h / 2 - 0.4 * s, 0);
      }
      toward(face.color, 0xe09a4e, b.c, 0.42);
      setColor(face.emissive, b.c);
      face.emissiveIntensity = 0.75 * b.lit;
      toward(halo.color, 0x222222, b.c, 0.8);
      setColor(halo.emissive, b.c);
      halo.emissiveIntensity = 0.7 + 3 * b.lit;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Rails                                                               */
/* ------------------------------------------------------------------ */

export interface RailObject {
  root: T.Group;
  set(r: Rail3): void;
  dispose(): void;
}

const DOTS = 64;

export function makeRail(r: Rail3, radius: number, kind: StepsRail, tone?: Rgb): RailObject {
  const root = new T.Group();
  const p = r.rail.parts[r.part];
  const long = Math.max(0.2, (p.b - p.a) * r.rail.length);
  const n = Math.max(8, Math.round(long / 0.14));
  /** The ball's middle, and the way from it to the rail. */
  const at = (i: number) => {
    const q = r.rail.at(lerp(p.a, p.b, i));
    return { x: q.x, y: q.y, nx: p.side * q.hy, ny: -p.side * q.hx };
  };
  const row = lightRow(DOTS);
  const bright = std({ metalness: 0.4, roughness: 0.3, emissiveMap: row });
  const metal = kind === "pipe" ? std({ color: 0x3a3f55, metalness: 0.85, roughness: 0.2, side: T.DoubleSide, transparent: true, opacity: 0.94 }) : std({ color: 0xc4cad8, metalness: 1, roughness: 0.18, emissiveMap: row });
  const made: T.BufferGeometry[] = [];
  const extra: T.Material[] = [];
  const add = (g: T.BufferGeometry, m: T.Material) => {
    made.push(g);
    const mesh = shadow(new T.Mesh(g, m));
    root.add(mesh);
    return mesh;
  };
  const line = (off: number, z: number, thick: number, mat: T.Material) => {
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const q = at(i / n);
      return new T.Vector3(q.x + q.nx * off, q.y + q.ny * off, z);
    });
    add(new T.TubeGeometry(new T.CatmullRomCurve3(pts), n * 2, thick, 9), mat);
  };
  const pins = Math.max(2, Math.round(long / 1.3) + 1);
  const pin = (off: number, z: number) => {
    const g = new T.CylinderGeometry(0.036, 0.036, z - WALL3, 10);
    made.push(g);
    const m = shadow(new T.InstancedMesh(g, steel(), pins));
    const M = new T.Matrix4();
    const turn = new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0));
    for (let i = 0; i < pins; i++) {
      const q = at((i + 0.5) / pins);
      m.setMatrixAt(i, M.compose(new T.Vector3(q.x + q.nx * off, q.y + q.ny * off, (z + WALL3) / 2), turn, new T.Vector3(1, 1, 1)));
    }
    root.add(m);
  };
  if (kind === "pipe") {
    // Half a pipe around the ball, open to the front, with glowing edges.
    const R = radius + 0.07;
    const [from, to] = [-1.75, 0.62];
    const around = 14;
    const [pos, uv, idx]: [number[], number[], number[]] = [[], [], []];
    for (let i = 0; i <= n; i++) {
      const q = at(i / n);
      for (let j = 0; j <= around; j++) {
        const a = lerp(from, to, j / around);
        pos.push(q.x + q.nx * Math.cos(a) * R, q.y + q.ny * Math.cos(a) * R, Math.sin(a) * R);
        uv.push(i / n, j / around);
        if (i < n && j < around) {
          const k = i * (around + 1) + j;
          idx.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1);
        }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, metal);
    line(Math.cos(from) * R, Math.sin(from) * R, 0.045, bright);
    line(Math.cos(to) * R, Math.sin(to) * R, 0.045, bright);
    pin(R * 0.5, -R * 0.85);
  } else if (kind === "curve") {
    // Two thin rods on a pin near each end, with round feet on the wall.
    if (tone) setColor(metal.color, tone);
    metal.metalness = 0.8;
    metal.roughness = 0.3;
    const off = radius + 0.02;
    line(off, 0.17, 0.03, metal);
    line(off, -0.19, 0.03, metal);
    const between = Math.max(1, Math.round(long / 2.2));
    for (let i = 0; i <= between; i++) {
      const q = at(0.1 + (0.8 * i) / between);
      const [x, y] = [q.x + q.nx * (off + 0.05), q.y + q.ny * (off + 0.05)];
      add(new T.CylinderGeometry(0.032, 0.032, 0.17 - WALL3, 10).rotateX(Math.PI / 2).translate(x, y, (0.17 + WALL3) / 2), metal);
      add(new T.SphereGeometry(0.1, 16, 12).scale(1, 1, 0.6).translate(x, y, WALL3 + 0.02), metal);
      add(new T.SphereGeometry(0.055, 12, 10).translate(x, y, 0.17), metal);
    }
  } else if (kind === "pins") {
    // Two thin rods, and behind the ball a row of needles whose heads light up as it passes.
    metal.color.set(0x8a8e98);
    const off = radius + 0.02;
    line(off, 0.17, 0.021, metal);
    line(off, -0.19, 0.021, metal);
    pin(off, -0.19);
    const count = Math.max(3, Math.round(long / 0.52));
    const head = -(radius + 0.16);
    const z = -(radius + 0.16);
    const stick = new T.CylinderGeometry(0.01, 0.01, off - head, 7);
    const bead = new T.SphereGeometry(0.066, 18, 14);
    const dot = new T.PlaneGeometry(0.72, 0.72);
    made.push(stick, bead, dot);
    const sticks = shadow(new T.InstancedMesh(stick, metal, count));
    const skin = new T.MeshBasicMaterial({ toneMapped: false });
    const shine = addsLight();
    extra.push(skin, shine);
    const beads = new T.InstancedMesh(bead, skin, count);
    beads.castShadow = true;
    const halos = new T.InstancedMesh(dot, shine, count);
    const [M, turn, up] = [new T.Matrix4(), new T.Quaternion(), new T.Vector3(0, 1, 0)];
    const one = new T.Vector3(1, 1, 1);
    for (let i = 0; i < count; i++) {
      const q = at((i + 0.5) / count);
      const mid = (off + head) / 2;
      turn.setFromUnitVectors(up, new T.Vector3(-q.nx, -q.ny, 0));
      sticks.setMatrixAt(i, M.compose(new T.Vector3(q.x + q.nx * mid, q.y + q.ny * mid, z), turn, one));
      turn.identity();
      beads.setMatrixAt(i, M.compose(new T.Vector3(q.x + q.nx * head, q.y + q.ny * head, z), turn, one));
      halos.setMatrixAt(i, M.compose(new T.Vector3(q.x + q.nx * head, q.y + q.ny * head, z + 0.1), turn, one));
    }
    root.add(sticks, beads, halos);
    root.userData.beads = { beads, halos, count };
  } else {
    const off = radius + 0.05;
    line(off, 0.27, 0.05, metal);
    line(off, -0.27, 0.05, metal);
    const rungs = Math.max(2, Math.round(long / 0.34));
    const g = new T.CylinderGeometry(0.032, 0.032, 0.54, 9);
    made.push(g);
    const m = shadow(new T.InstancedMesh(g, std({ color: 0xffffff, metalness: 0.3, roughness: 0.4 }), rungs + 1));
    const [M, turn] = [new T.Matrix4(), new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0))];
    for (let i = 0; i <= rungs; i++) {
      const q = at(i / rungs);
      m.setMatrixAt(i, M.compose(new T.Vector3(q.x + q.nx * off, q.y + q.ny * off, 0), turn, new T.Vector3(1, 1, 1)));
    }
    root.add(m);
    root.userData.rungs = { m, rungs };
    pin(off, -0.27);
  }
  const C = new T.Color();
  return {
    root,
    set(f) {
      root.visible = f.out > 0.01;
      if (!root.visible) return;
      root.position.z = (1 - f.out) * (WALL3 - 0.5);
      const d = row.image.data as Uint8Array;
      for (let i = 0; i < DOTS; i++) {
        const v = f.lit(lerp(p.a, p.b, (i + 0.5) / DOTS));
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(255, 255 * (kind === "pipe" && !f.dark ? 0.22 + 0.78 * v : v));
      }
      row.needsUpdate = true;
      for (const m of [bright, metal]) if (m.emissiveMap) setColor(m.emissive, f.c);
      toward(bright.color, 0x222222, f.c, 0.7);
      bright.emissiveIntensity = 3.4;
      metal.emissiveIntensity = kind === "pipe" ? 0 : kind === "curve" ? 0.16 : 1.6;
      const n = root.userData.beads as { beads: T.InstancedMesh; halos: T.InstancedMesh; count: number } | undefined;
      if (n) {
        metal.emissiveIntensity = 0.12;
        for (let i = 0; i < n.count; i++) {
          // The ball has passed: its light stays on.
          const v = f.lit(lerp(p.a, p.b, (i + 0.5) / n.count));
          const on = Math.min(1, v * 2.6);
          setColor(C, f.c);
          n.beads.setColorAt(i, INK.set(0x0b0b0f).lerp(C, on * 0.9));
          n.halos.setColorAt(i, C.multiplyScalar(0.34 * on * (0.5 + 0.5 * v)));
        }
        n.beads.instanceColor!.needsUpdate = n.halos.instanceColor!.needsUpdate = true;
      }
      const u = root.userData.rungs as { m: T.InstancedMesh; rungs: number } | undefined;
      if (u) {
        for (let i = 0; i <= u.rungs; i++) {
          const v = f.lit(lerp(p.a, p.b, i / u.rungs));
          setColor(C, f.c).multiplyScalar(1 + 3 * v);
          u.m.setColorAt(i, new T.Color(0x767c8c).lerp(C, Math.min(1, v * 1.2)));
        }
        u.m.instanceColor!.needsUpdate = true;
      }
    },
    dispose() {
      made.forEach((g) => g.dispose());
      extra.forEach((m) => m.dispose());
      row.dispose();
      bright.dispose();
      metal.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* On the wall                                                         */
/* ------------------------------------------------------------------ */

/** A window with a sill and a plant, or a pair of round lamps. */
export function makeDecor(kind: "window" | "lamps", night: boolean, seed: number): T.Group {
  const g = new T.Group();
  if (kind === "lamps") {
    // A string of warm little bulbs, hanging in two bows.
    const wide = 2.5;
    const at = (k: number) => new T.Vector3((k - 0.5) * 2 * wide, 0.35 - 0.75 * Math.sin(((k * 2) % 1) * Math.PI) + (seed % 2 ? 0.25 : -0.25) * (k - 0.5), 0.1);
    const wire = Array.from({ length: 41 }, (_, i) => at(Math.min(0.9999, i / 40)));
    g.add(shadow(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(wire), 80, 0.014, 6), std({ color: 0x15151c, roughness: 0.7 }))));
    const bulb = std({ color: 0xffe3b0, emissive: 0xffb84d, emissiveIntensity: 2.6 });
    const halo = new T.MeshBasicMaterial({ map: (glowDot ??= softDot()), color: 0xb8651f, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, transparent: true, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 13; i++) {
      const q = at((i + 0.5) / 13);
      const m = new T.Mesh(geo("bulb", () => new T.SphereGeometry(0.075, 14, 10)), bulb);
      m.scale.y = 1.35;
      m.position.set(q.x, q.y - 0.11, 0.12);
      const l = new T.Mesh(geo("bulb-halo", () => new T.PlaneGeometry(0.95, 0.95)), halo);
      l.position.set(q.x, q.y - 0.11, 0.03);
      g.add(m, l);
    }
    return g;
  }
  const frame = std({ color: 0xf0e6d6, roughness: 0.5 });
  const [w, h] = [2, 2.7];
  const view = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: windowView(night, seed), toneMapped: false, color: night ? 0xb0b0b0 : 0xe8e8e8 }));
  view.position.z = 0.012;
  g.add(view);
  const bar = (W: number, H: number, x: number, y: number, d = 0.2) => {
    const m = shadow(new T.Mesh(new RoundedBoxGeometry(W, H, d, 2, 0.03), frame));
    m.position.set(x, y, d / 2);
    g.add(m);
  };
  bar(0.14, h + 0.14, -w / 2, 0);
  bar(0.14, h + 0.14, w / 2, 0);
  bar(w + 0.14, 0.14, 0, h / 2);
  bar(0.07, h, 0, 0, 0.12);
  bar(w, 0.07, 0, 0.3, 0.12);
  bar(w + 0.5, 0.16, 0, -h / 2, 0.62);
  // The plant.
  const pot = shadow(new T.Mesh(new T.CylinderGeometry(0.21, 0.15, 0.32, 20), std({ color: 0xff8a3c, roughness: 0.45 })));
  pot.position.set(-0.45, -h / 2 + 0.24, 0.36);
  g.add(pot);
  const leaf = std({ color: 0x3fae5a, roughness: 0.5, side: T.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + seed;
    const m = shadow(new T.Mesh(geo("leaf", () => new T.SphereGeometry(1, 10, 8)), leaf));
    m.scale.set(0.085, 0.3, 0.035);
    m.position.set(-0.45 + Math.cos(a) * 0.15, -h / 2 + 0.6 + 0.09 * (i % 3), 0.36 + Math.sin(a) * 0.13);
    m.rotation.set(Math.sin(a) * 0.6, a, -Math.cos(a) * 0.65);
    g.add(m);
  }
  return g;
}
