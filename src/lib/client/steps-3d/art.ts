/** The pictures on the wall of the 3D "Beat Steps" scene: our own drawings and the user's photos, thick like stickers. */
import * as T from "three";
import { WALL3, type Art3, type Frame3 } from "@/lib/engine/beat-steps-3d";
import { canvas2d, fromCanvas, heartPath } from "./textures";

type C2 = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** The dark line around everything. */
const INK = "#2a1a24";

const line = (x: C2, w = 9, c = INK) => {
  x.strokeStyle = c;
  x.lineWidth = w;
  x.lineJoin = x.lineCap = "round";
  x.stroke();
};
const oval = (x: C2, a: number, b: number, rx: number, ry: number, fill: string, turn = 0, edge = true) => {
  x.beginPath();
  x.ellipse(a, b, rx, ry, turn, 0, TAU);
  x.fillStyle = fill;
  x.fill();
  if (edge) line(x);
};
const shape = (x: C2, pts: [number, number][], fill: string, w = 9) => {
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
  x.closePath();
  x.fillStyle = fill;
  x.fill();
  line(x, w);
};
const box = (x: C2, a: number, b: number, w: number, h: number, r: number, fill: string, edge = 9) => {
  x.beginPath();
  x.roundRect(a, b, w, h, r);
  x.fillStyle = fill;
  x.fill();
  if (edge) line(x, edge);
};
/** Two big shiny eyes, red cheeks and a laughing mouth, around x = 360. */
const face = (x: C2, y: number, mouth = true) => {
  for (const s of [-1, 1]) {
    oval(x, 360 + s * 92, y, 42, 50, INK, 0, false);
    oval(x, 360 + s * 92 + 14, y - 19, 16, 18, "#ffffff", 0, false);
    oval(x, 360 + s * 92 - 13, y + 20, 8, 9, "#ffffff", 0, false);
    oval(x, 360 + s * 152, y + 60, 29, 17, "#ff8f9e", 0, false);
  }
  if (!mouth) return;
  x.beginPath();
  x.moveTo(315, y + 77);
  x.quadraticCurveTo(360, y + 87, 405, y + 77);
  x.quadraticCurveTo(400, y + 152, 360, y + 152);
  x.quadraticCurveTo(320, y + 152, 315, y + 77);
  x.fillStyle = "#9c2440";
  x.fill();
  line(x);
  oval(x, 360, y + 135, 24, 13, "#ff7f95", 0, false);
};

const DRAW: Record<string, [number, number, (x: C2) => void]> = {
  cat: [720, 760, (x) => {
    x.beginPath();
    x.moveTo(520, 640);
    x.bezierCurveTo(690, 640, 690, 450, 610, 440);
    line(x, 58);
    line(x, 42, "#ff9a3d");
    oval(x, 360, 590, 185, 140, "#ff9a3d");
    oval(x, 360, 620, 110, 98, "#fff0dc", 0, false);
    shape(x, [[165, 215], [150, 55], [300, 125]], "#ff9a3d");
    shape(x, [[555, 215], [570, 55], [420, 125]], "#ff9a3d");
    x.fillStyle = "#ffb7c4";
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(360 + s * 168, 178);
      x.lineTo(360 + s * 182, 95);
      x.lineTo(360 + s * 105, 135);
      x.fill();
    }
    oval(x, 360, 290, 222, 188, "#ff9a3d");
    oval(x, 360, 355, 130, 92, "#fff0dc", 0, false);
    for (const d of [-48, 0, 48]) {
      x.beginPath();
      x.moveTo(360 + d, 118);
      x.lineTo(360 + d * 0.8, 170);
      line(x, 17, "#e0701c");
    }
    face(x, 285);
    shape(x, [[342, 328], [378, 328], [360, 346]], "#ff6f86");
    // Headphones.
    x.beginPath();
    x.arc(360, 265, 236, Math.PI * 1.08, Math.PI * 1.92);
    line(x, 46);
    line(x, 28, "#4cc9ff");
    for (const s of [-1, 1]) {
      oval(x, 360 + s * 226, 290, 40, 70, "#4cc9ff");
      oval(x, 360 + s * 238, 290, 18, 44, "#ffffff", 0, false);
      oval(x, 360 + s * 92, 690, 58, 38, "#fff0dc");
    }
  }],
  panda: [720, 740, (x) => {
    for (const s of [-1, 1]) oval(x, 360 + s * 165, 560, 62, 110, "#33303c", s * -0.5);
    oval(x, 360, 575, 180, 140, "#fbf7f2");
    for (const s of [-1, 1]) {
      oval(x, 360 + s * 170, 125, 74, 70, "#33303c");
      oval(x, 360 + s * 105, 672, 74, 46, "#33303c");
    }
    oval(x, 360, 285, 228, 192, "#fbf7f2");
    for (const s of [-1, 1]) oval(x, 360 + s * 96, 290, 66, 78, "#33303c", s * 0.45, false);
    for (const s of [-1, 1]) {
      oval(x, 360 + s * 90, 286, 32, 38, "#ffffff", 0, false);
      oval(x, 360 + s * 88, 290, 24, 30, INK, 0, false);
      oval(x, 360 + s * 88 + 8, 278, 9, 10, "#ffffff", 0, false);
      oval(x, 360 + s * 160, 372, 29, 17, "#ffa3b0", 0, false);
    }
    oval(x, 360, 350, 24, 16, INK, 0, false);
    x.beginPath();
    x.moveTo(318, 388);
    x.quadraticCurveTo(339, 416, 360, 388);
    x.quadraticCurveTo(381, 416, 402, 388);
    line(x);
    // A leaf of bamboo.
    x.beginPath();
    x.moveTo(470, 640);
    x.lineTo(590, 430);
    line(x, 30);
    line(x, 16, "#6fc46a");
    for (const [a, b, r] of [[612, 440, -0.3], [560, 395, -1.5]]) oval(x, a, b, 56, 22, "#7ed477", r);
  }],
  bear: [720, 760, (x) => {
    for (const s of [-1, 1]) {
      oval(x, 360 + s * 165, 120, 76, 72, "#c98a5a");
      oval(x, 360 + s * 165, 124, 42, 40, "#ffc9b0", 0, false);
      oval(x, 360 + s * 120, 690, 78, 52, "#c98a5a");
    }
    oval(x, 360, 585, 190, 150, "#c98a5a");
    oval(x, 360, 280, 218, 188, "#c98a5a");
    oval(x, 360, 352, 104, 78, "#ffe6cc", 0, false);
    face(x, 262, false);
    oval(x, 360, 322, 28, 20, INK, 0, false);
    x.beginPath();
    x.moveTo(322, 368);
    x.quadraticCurveTo(341, 394, 360, 368);
    x.quadraticCurveTo(379, 394, 398, 368);
    line(x);
    // It holds a heart.
    heartPath(x, 360, 575, 118);
    x.fillStyle = "#ff5f8f";
    x.fill();
    line(x, 11);
    oval(x, 300, 530, 26, 16, "#ffd0de", -0.6, false);
    for (const s of [-1, 1]) oval(x, 360 + s * 158, 590, 56, 46, "#c98a5a", s * 0.4);
  }],
  letter: [660, 500, (x) => {
    box(x, 30, 70, 600, 400, 30, "#fff4ea", 12);
    x.beginPath();
    x.moveTo(40, 455);
    x.lineTo(260, 265);
    x.moveTo(620, 455);
    x.lineTo(400, 265);
    line(x, 9, "#e0c4b4");
    shape(x, [[38, 88], [330, 310], [622, 88]], "#ffdfd4", 12);
    heartPath(x, 330, 280, 82);
    x.fillStyle = "#ff4f7f";
    x.fill();
    line(x, 11);
    oval(x, 292, 248, 18, 12, "#ffd0de", -0.6, false);
  }],
  radio: [720, 560, (x) => {
    x.beginPath();
    x.moveTo(190, 170);
    x.lineTo(190, 70);
    x.quadraticCurveTo(190, 40, 220, 40);
    x.lineTo(500, 40);
    x.quadraticCurveTo(530, 40, 530, 70);
    x.lineTo(530, 170);
    line(x, 46);
    line(x, 26, "#ffd166");
    box(x, 30, 140, 660, 380, 56, "#ff6f91", 13);
    box(x, 250, 190, 220, 90, 18, "#fff0dc");
    x.beginPath();
    for (const [i, h] of [18, 34, 24, 44, 30, 20].entries()) {
      x.moveTo(282 + i * 31, 235 - h / 2);
      x.lineTo(282 + i * 31, 235 + h / 2);
    }
    line(x, 12, "#8a6bff");
    for (const a of [160, 560]) {
      oval(x, a, 340, 108, 108, "#3a3346");
      oval(x, a, 340, 66, 66, "#8a6bff");
      oval(x, a, 340, 26, 26, "#fff0dc", 0, false);
    }
    for (const [i, c] of ["#4cc9ff", "#ffd166", "#7fd0b0"].entries()) oval(x, 300 + i * 60, 420, 21, 21, c);
  }],
  rocket: [520, 760, (x) => {
    for (const [w, h, c] of [[86, 190, "#ff8a3c"], [50, 120, "#ffe27a"]] as const) {
      x.beginPath();
      x.moveTo(260 - w, 560);
      x.quadraticCurveTo(260 - w, 560 + h * 0.5, 260, 560 + h);
      x.quadraticCurveTo(260 + w, 560 + h * 0.5, 260 + w, 560);
      x.closePath();
      x.fillStyle = c;
      x.fill();
      if (w > 60) line(x, 11);
    }
    for (const s of [-1, 1]) shape(x, [[260 + s * 110, 360], [260 + s * 220, 520], [260 + s * 205, 590], [260 + s * 105, 540]], "#ff5f7f", 12);
    x.beginPath();
    x.moveTo(260, 25);
    x.bezierCurveTo(440, 170, 430, 400, 370, 570);
    x.lineTo(150, 570);
    x.bezierCurveTo(90, 400, 80, 170, 260, 25);
    x.fillStyle = "#f4f2fb";
    x.fill();
    x.save();
    x.clip();
    x.fillStyle = "#ff5f7f";
    x.fillRect(0, 0, 520, 158);
    x.fillRect(0, 508, 520, 80);
    x.restore();
    line(x, 12);
    oval(x, 260, 300, 74, 74, "#4cc9ff");
    oval(x, 234, 274, 20, 14, "#e6f8ff", -0.7, false);
  }],
  planet: [760, 560, (x) => {
    oval(x, 380, 280, 185, 185, "#8f7cf0");
    x.save();
    x.beginPath();
    x.arc(380, 280, 180, 0, TAU);
    x.clip();
    oval(x, 380, 210, 240, 30, "#a898ff", -0.28, false);
    oval(x, 380, 370, 240, 34, "#7763dd", -0.28, false);
    x.restore();
    oval(x, 318, 190, 46, 26, "#d8ceff", -0.6, false);
    // The ring passes behind it at the top.
    x.beginPath();
    x.ellipse(380, 290, 335, 78, -0.28, -0.52, Math.PI + 0.52);
    line(x, 52);
    line(x, 30, "#ffc861");
  }],
  paw: [380, 360, (x) => {
    oval(x, 190, 245, 100, 82, "#ffb37a");
    for (const [a, b, r] of [[68, 155, -0.5], [145, 78, -0.15], [238, 78, 0.15], [314, 155, 0.5]]) oval(x, a, b, 42, 54, "#ffb37a", r);
    oval(x, 160, 220, 26, 15, "#ffe0c8", -0.5, false);
  }],
  heart: [360, 340, (x) => {
    x.beginPath();
    x.moveTo(180, 305);
    x.bezierCurveTo(-60, 140, 70, -10, 180, 90);
    x.bezierCurveTo(290, -10, 420, 140, 180, 305);
    x.fillStyle = "#ff5f8f";
    x.fill();
    line(x, 11);
    oval(x, 112, 105, 26, 17, "#ffd0de", -0.6, false);
  }],
  star: [380, 370, (x) => {
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const [a, r] = [(i / 10) * TAU - Math.PI / 2, i % 2 ? 84 : 158];
      x.lineTo(190 + Math.cos(a) * r, 196 + Math.sin(a) * r);
    }
    x.closePath();
    line(x, 44);
    x.fillStyle = "#ffd257";
    x.fill();
    line(x, 24, "#ffd257");
    for (const s of [-1, 1]) {
      oval(x, 190 + s * 36, 190, 12, 16, INK, 0, false);
      oval(x, 190 + s * 66, 220, 14, 9, "#ff9f6a", 0, false);
    }
    x.beginPath();
    x.arc(190, 208, 20, 0.35, Math.PI - 0.35);
    line(x, 8);
  }],
  flower: [380, 380, (x) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      oval(x, 190 + Math.cos(a) * 98, 190 + Math.sin(a) * 98, 70, 54, "#ff9ec4", a);
    }
    oval(x, 190, 190, 62, 62, "#ffd257");
    oval(x, 170, 170, 16, 11, "#fff3c4", -0.7, false);
  }],
  note: [360, 400, (x) => {
    const c = "#4cc9ff";
    x.beginPath();
    x.moveTo(120, 300);
    x.lineTo(120, 85);
    x.lineTo(295, 45);
    x.lineTo(295, 262);
    line(x, 52);
    line(x, 32, c);
    x.beginPath();
    x.moveTo(120, 110);
    x.lineTo(295, 70);
    line(x, 74);
    line(x, 54, c);
    oval(x, 86, 312, 58, 44, c, -0.3);
    oval(x, 261, 274, 58, 44, c, -0.3);
  }],
  disc: [380, 380, (x) => {
    oval(x, 190, 190, 172, 172, "#35313f");
    for (const r of [142, 116]) {
      x.beginPath();
      x.arc(190, 190, r, 0, TAU);
      line(x, 5, "#55506a");
    }
    for (const s of [0, Math.PI]) {
      x.beginPath();
      x.arc(190, 190, 129, s - 0.9, s - 0.35);
      line(x, 20, "rgba(255,255,255,0.22)");
    }
    oval(x, 190, 190, 74, 74, "#ff8a5c");
    oval(x, 190, 190, 16, 16, "#fff0dc", 0, false);
  }],
  moon: [360, 380, (x) => {
    x.beginPath();
    x.arc(180, 190, 155, 0.55, TAU - 0.95);
    x.arc(250, 160, 122, TAU - 1.1, 0.9, true);
    x.closePath();
    x.fillStyle = "#ffe08a";
    x.fill();
    line(x, 12);
    oval(x, 84, 176, 11, 15, INK, 0, false);
    oval(x, 96, 222, 18, 11, "#ffb27a", 0, false);
    x.beginPath();
    x.arc(66, 212, 15, -0.2, 1.7);
    line(x, 7);
  }],
};

/** The user's photo: cut out already (see-through corners) it is a sticker of its own; else an instant photo with a white edge. */
function photo(pic: NonNullable<Art3["pic"]>): HTMLCanvasElement {
  const [w, h] = [Math.max(1, pic.width), Math.max(1, pic.height)];
  const k = 620 / Math.max(w, h);
  const free = canvas2d(Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k)));
  const [W, H] = [free.canvas.width, free.canvas.height];
  free.drawImage(pic.image, 0, 0, W, H);
  try {
    const clear = [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2]].filter(([a, b]) => free.getImageData(a, b, 1, 1).data[3] < 40).length;
    if (clear >= 3) return free.canvas;
  } catch {
    /* Its pixels can't be read: shown as an instant photo. */
  }
  const x = canvas2d(620, 720);
  box(x, 8, 8, 604, 704, 26, "#f4f1ec", 0);
  x.beginPath();
  x.roundRect(40, 40, 540, 560, 14);
  x.clip();
  // A portrait keeps its upper part: that is where the face is.
  const f = Math.max(540 / w, 560 / h);
  x.drawImage(pic.image, 40 + (540 - w * f) / 2, 40 + (560 - h * f) * 0.28, w * f, h * f);
  return x.canvas;
}

/** Layers of its thickness, and how far it stands off the wall. */
const LAYERS = 6;
const THICK = 0.17;
const OFF = 0.16;

/** What every copy of a picture on the wall shares. */
interface Print {
  tall: number;
  hang(): { root: T.Group; dispose(): void };
  dispose(): void;
}

function print(c: HTMLCanvasElement): Print {
  const map = fromCanvas(c, true);
  map.wrapS = map.wrapT = T.ClampToEdgeWrapping;
  map.anisotropy = 8;
  const tall = c.height / c.width;
  const plane = new T.PlaneGeometry(1, tall);
  const side = new T.MeshStandardMaterial({ map, color: 0x553f44, alphaTest: 0.5, roughness: 0.6, envMapIntensity: 0.35 });
  const face = new T.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.6, envMapIntensity: 0.35, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.24 });
  const mask = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.5 });
  return {
    tall,
    hang() {
      const root = new T.Group();
      const edge = new T.InstancedMesh(plane, side, LAYERS);
      const M = new T.Matrix4();
      for (let i = 0; i < LAYERS; i++) edge.setMatrixAt(i, M.makeTranslation(0, 0, OFF + (i / LAYERS) * THICK));
      const top = new T.Mesh(plane, face);
      top.position.z = OFF + THICK;
      top.castShadow = top.receiveShadow = true;
      top.customDepthMaterial = mask;
      root.add(edge, top);
      return { root, dispose: () => void edge.dispose() };
    },
    dispose: () => [map, plane, side, face, mask].forEach((x) => x.dispose()),
  };
}

/** Keeps every picture it made: the same one can hang on the wall several times. */
export class WallArt {
  readonly root = new T.Group();
  private made = new Map<string, { print: Print; hung: ReturnType<Print["hang"]>[] }>();
  private order: string[] = [];

  set(f: Frame3) {
    for (const { hung } of this.made.values()) for (const p of hung) p.root.visible = false;
    const used = new Map<string, number>();
    for (const a of f.art ?? []) {
      const mine = a.pic !== undefined;
      // A photo that isn't there yet (or was deleted) leaves its place empty.
      if ((mine && !a.pic) || (!mine && !DRAW[a.key]) || a.size < 0.01) continue;
      const key = mine ? `photo:${a.key}` : a.key;
      let it = this.made.get(key);
      if (!it) {
        this.made.set(key, (it = { print: print(mine ? photo(a.pic!) : drawing(a.key)), hung: [] }));
        this.order.push(key);
        this.tidy(f);
      }
      const i = used.get(key) ?? 0;
      used.set(key, i + 1);
      if (!it.hung[i]) this.root.add((it.hung[i] = it.print.hang()).root);
      const { root } = it.hung[i];
      const { tall } = it.print;
      root.visible = true;
      root.position.set(a.x, a.y, WALL3);
      root.rotation.z = a.turn;
      // `size` is the longer side, so a tall one doesn't get larger than its place.
      const s = a.size / Math.max(1, tall);
      root.scale.set(s, s, 1);
    }
  }

  /** Photos of reels from long ago don't stay in memory. */
  private tidy(f: Frame3) {
    const photos = this.order.filter((k) => k.startsWith("photo:"));
    const old = photos.length > 12 ? photos.find((k) => !f.art?.some((a) => `photo:${a.key}` === k)) : undefined;
    if (!old) return;
    const it = this.made.get(old)!;
    it.hung.forEach((p) => (this.root.remove(p.root), p.dispose()));
    it.print.dispose();
    this.made.delete(old);
    this.order = this.order.filter((k) => k !== old);
  }
}

/** One of the ready drawings. */
export function drawing(key: string): HTMLCanvasElement {
  const [w, h, draw] = DRAW[key];
  const x = canvas2d(w, h);
  draw(x);
  return x.canvas;
}

export const DRAWINGS = Object.keys(DRAW);
