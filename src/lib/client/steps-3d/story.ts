/** The picture that the landings uncover, and the ground and ceiling of a floor of the tower, in the 3D "Beat Steps" scene. */
import * as T from "three";
import { setColor } from "./objects";
import { canvas2d, fromCanvas } from "./textures";
import { WALL3, type Frame3, type Panel3, type Slab3 } from "@/lib/engine/beat-steps-3d";

/** The longer side of the photo on the wall, in pixels. */
const SIDE = 1024;
const DARK = new T.Color(0x2c3048);

export class Story {
  readonly root = new T.Group();
  private panel = new T.Group();
  private tiles: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private dark: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  private made = "";
  private pic: { key: string; map: T.Texture } | null = null;
  private slabs: { root: T.Group; boxes: T.Mesh[]; lines: T.Mesh[]; light: T.MeshStandardMaterial }[] = [];

  constructor() {
    const plane = new T.PlaneGeometry(1, 1);
    const back = new T.Mesh(plane, new T.MeshStandardMaterial({ color: 0x12131d, roughness: 0.42, metalness: 0.45 }));
    back.receiveShadow = true;
    this.tiles = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    // The pieces that are still dark: tiles of polished stone.
    this.dark = new T.Mesh(this.tiles.geometry, new T.MeshStandardMaterial({ color: 0x343852, roughness: 0.5, metalness: 0.1 }));
    this.dark.receiveShadow = true;
    this.dark.position.z = 0.008;
    this.dark.frustumCulled = false;
    this.tiles.position.z = 0.012;
    this.tiles.frustumCulled = false;
    // The steps throw their shadows on the picture too.
    const shade = new T.Mesh(plane, new T.ShadowMaterial({ opacity: 0.4 }));
    shade.receiveShadow = true;
    shade.position.z = 0.024;
    this.panel.add(back, this.dark, this.tiles, shade);
    this.root.add(this.panel);
    const stone = new T.MeshStandardMaterial({ color: 0x232536, roughness: 0.4, metalness: 0.5 });
    for (let i = 0; i < 2; i++) {
      const root = new T.Group();
      const light = new T.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 });
      const box = new T.BoxGeometry(1, 1, 1);
      const boxes = [0, 1].map(() => {
        const m = new T.Mesh(box, stone);
        m.castShadow = m.receiveShadow = true;
        return m;
      });
      const lines = [0, 1, 2, 3].map(() => new T.Mesh(box, light));
      root.add(...boxes, ...lines);
      root.visible = false;
      this.root.add(root);
      this.slabs.push({ root, boxes, lines, light });
    }
  }

  set(f: Frame3) {
    this.panel.visible = !!f.panel;
    if (f.panel) this.picture(f.panel, f);
    this.slabs.forEach((s, i) => {
      const x = f.slabs?.[i];
      s.root.visible = !!x;
      if (x) this.slab(s, x, f.zoom < 1);
    });
  }

  private picture(p: Panel3, f: Frame3) {
    const { cols, rows, crop, lit } = p;
    if (p.pic && this.pic?.key !== p.key) {
      const [w, h] = crop.ratio > 1 ? [SIDE, Math.round(SIDE / crop.ratio)] : [Math.round(SIDE * crop.ratio), SIDE];
      const ctx = canvas2d(w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(p.pic, crop.x * p.picW, crop.y * p.picH, crop.w * p.picW, crop.h * p.picH, 0, 0, w, h);
      this.pic?.map.dispose();
      this.pic = { key: p.key, map: fromCanvas(ctx.canvas, true) };
      this.pic.map.wrapS = this.pic.map.wrapT = T.ClampToEdgeWrapping;
    }
    const map = p.pic ? this.pic!.map : null;
    if (this.tiles.material.map !== map) {
      this.tiles.material.map = map;
      this.tiles.material.needsUpdate = true;
    }
    const n = cols * rows;
    const key = `${cols}x${rows}`;
    if (this.made !== key) {
      this.made = key;
      const [pos, uv, idx] = [new Float32Array(n * 12), new Float32Array(n * 8), [] as number[]];
      const up = new Float32Array(n * 12).map((_, i) => (i % 3 === 2 ? 1 : 0));
      for (let i = 0; i < n; i++) {
        const [c, r] = [i % cols, Math.floor(i / cols)];
        const [x0, x1, y0, y1] = [c / cols, (c + 1) / cols, 1 - (r + 1) / rows, 1 - r / rows];
        const [a, b] = [0.012 / cols, 0.012 / rows];
        pos.set([x0 + a - 0.5, y0 + b - 0.5, 0, x1 - a - 0.5, y0 + b - 0.5, 0, x1 - a - 0.5, y1 - b - 0.5, 0, x0 + a - 0.5, y1 - b - 0.5, 0], i * 12);
        uv.set([x0 + a, y0 + b, x1 - a, y0 + b, x1 - a, y1 - b, x0 + a, y1 - b], i * 8);
        const o = i * 4;
        idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      this.tiles.geometry.dispose();
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(pos, 3));
      g.setAttribute("normal", new T.BufferAttribute(up, 3));
      g.setAttribute("uv", new T.BufferAttribute(uv, 2));
      g.setAttribute("color", new T.BufferAttribute(new Float32Array(n * 16), 4));
      g.setIndex(idx);
      this.tiles.geometry = this.dark.geometry = g;
    }
    // The dark pieces belong to the wall they hang on.
    setColor(this.dark.material.color, f.wall).multiplyScalar(0.35).lerp(DARK, 0.6);
    const col = this.tiles.geometry.getAttribute("color") as T.BufferAttribute;
    const c = new T.Color();
    for (let i = 0; i < n; i++) {
      const v = p.bright + lit[i * 2 + 1];
      if (map) c.setRGB(v, v, v);
      else setColor(c, f.colors[(i * 7) % f.colors.length]).multiplyScalar(v);
      for (let k = 0; k < 4; k++) col.setXYZW(i * 4 + k, c.r, c.g, c.b, lit[i * 2]);
    }
    col.needsUpdate = true;
    this.panel.position.set(p.x, p.y, p.z);
    this.panel.scale.set(p.w, p.h, 1);
  }

  private slab(s: Story["slabs"][number], x: Slab3, wide: boolean) {
    const [high, front, far] = [wide ? 16 : 6, 0.72, wide ? 24 : 9];
    const deep = front - WALL3;
    const dir = x.up ? 1 : -1;
    const z = (front + WALL3) / 2;
    [[-far, x.x - x.gap], [x.x + x.gap, far]].forEach(([a, b], i) => {
      s.boxes[i].position.set((a + b) / 2, x.y + (dir * high) / 2, z);
      s.boxes[i].scale.set(b - a, high, deep);
      // Light along the front edge, and around the hole.
      s.lines[i].position.set((a + b) / 2, x.y + dir * 0.05, front);
      s.lines[i].scale.set(b - a, 0.075, 0.06);
      s.lines[i + 2].position.set(i ? a : b, x.y + dir * 0.05, z);
      s.lines[i + 2].scale.set(0.075, 0.075, deep);
    });
    setColor(s.light.emissive, x.c);
    s.light.emissiveIntensity = 1.1 + 2.4 * x.lit;
  }
}
