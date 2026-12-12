/**
 * Thin canvas abstraction so the same renderer runs in the browser (HTMLCanvasElement /
 * OffscreenCanvas) and in Node (@napi-rs/canvas) inside the export worker.
 */

export type Ctx = CanvasRenderingContext2D;

export interface Surface {
  canvas: CanvasImageSource & { width: number; height: number };
  ctx: Ctx;
  width: number;
  height: number;
  /**
   * Optional hard reset returning a fresh context. Needed for deferred (recording) canvases
   * such as Skia in Node, where clearRect keeps the command history and reuse would make
   * every frame replay all previous ones.
   */
  reset?: () => Ctx;
}

export type SurfaceFactory = (width: number, height: number) => Surface;

/** A pool of temporary full-frame surfaces, reused frame after frame. */
export class SurfacePool {
  private free: Surface[] = [];
  private used: Surface[] = [];
  constructor(
    private factory: SurfaceFactory,
    public width: number,
    public height: number,
  ) {}

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.free = [];
    this.used = [];
  }

  acquire(): Surface {
    const s = this.free.pop() ?? this.factory(this.width, this.height);
    resetSurface(s);
    this.used.push(s);
    return s;
  }

  release(s: Surface) {
    const i = this.used.indexOf(s);
    if (i >= 0) this.used.splice(i, 1);
    this.free.push(s);
  }

  /** Return everything to the pool (call at the end of each frame). */
  releaseAll() {
    this.free.push(...this.used);
    this.used = [];
  }
}

/**
 * Scratch surfaces of other sizes (small blurs, light masks), kept with the main pool so they
 * are reused frame after frame instead of made new each frame.
 */
const sidePools = new WeakMap<SurfacePool, Map<string, SurfacePool>>();

export function sideSurface(main: SurfacePool, factory: SurfaceFactory, width: number, height: number): Surface {
  let map = sidePools.get(main);
  if (!map) sidePools.set(main, (map = new Map()));
  const key = `${width}x${height}`;
  let pool = map.get(key);
  if (!pool) {
    if (map.size > 6) map.clear();
    map.set(key, (pool = new SurfacePool(factory, width, height)));
  }
  return pool.acquire();
}

export function releaseSide(main: SurfacePool) {
  const map = sidePools.get(main);
  if (map) for (const p of map.values()) p.releaseAll();
}

export function resetSurface(s: Surface) {
  if (s.reset) {
    s.ctx = s.reset();
    return;
  }
  const c = s.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.filter = "none";
  c.clearRect(0, 0, s.width, s.height);
}

export function resetCtx(c: Ctx) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.filter = "none";
}

/** Copy a surface onto a context with simple 2D transform options. */
export function drawSurface(
  ctx: Ctx,
  src: Surface,
  opts: {
    alpha?: number;
    x?: number; // px offset
    y?: number;
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number; // radians
    filter?: string;
    blend?: GlobalCompositeOperation;
  } = {},
) {
  const { width: W, height: H } = src;
  ctx.save();
  ctx.globalAlpha = (opts.alpha ?? 1) * ctx.globalAlpha;
  if (opts.blend) ctx.globalCompositeOperation = opts.blend;
  if (opts.filter) ctx.filter = opts.filter;
  const s = opts.scale ?? 1;
  ctx.translate(W / 2 + (opts.x ?? 0), H / 2 + (opts.y ?? 0));
  if (opts.rotation) ctx.rotate(opts.rotation);
  ctx.scale(s * (opts.scaleX ?? 1), s * (opts.scaleY ?? 1));
  ctx.drawImage(src.canvas, -W / 2, -H / 2, W, H);
  ctx.restore();
}

/** Smear along a direction by averaging offset copies (directional / motion blur). */
export function directionalSmear(ctx: Ctx, src: Surface, dx: number, dy: number, samples = 8, base?: { x?: number; y?: number; scale?: number; alpha?: number }) {
  const n = Math.max(1, samples);
  const alpha = base?.alpha ?? 1;
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1) - 0.5;
    // Running average: k-th sample drawn with alpha 1/k yields the mean.
    drawSurface(ctx, src, {
      x: (base?.x ?? 0) + dx * f,
      y: (base?.y ?? 0) + dy * f,
      scale: base?.scale,
      alpha: (i === 0 ? 1 : 1 / (i + 1)) * alpha,
    });
  }
}

/** Radial (zoom) blur by averaging scaled copies. */
export function radialSmear(ctx: Ctx, src: Surface, scale: number, amount: number, samples = 8, alpha = 1) {
  const n = Math.max(1, samples);
  for (let i = 0; i < n; i++) {
    const s = scale * (1 + amount * (i / Math.max(1, n - 1)));
    drawSurface(ctx, src, { scale: s, alpha: (i === 0 ? 1 : 1 / (i + 1)) * alpha });
  }
}

/** Fill a surface with only one colour channel group of `src` (for RGB split). */
function channelLayer(tmp: Surface, src: Surface, color: string) {
  const c = tmp.ctx;
  resetSurface(tmp);
  c.drawImage(src.canvas, 0, 0);
  c.globalCompositeOperation = "multiply";
  c.fillStyle = color;
  c.fillRect(0, 0, tmp.width, tmp.height);
  c.globalCompositeOperation = "destination-in";
  c.drawImage(src.canvas, 0, 0);
  c.globalCompositeOperation = "source-over";
}

/**
 * Chromatic aberration: red shifted one way, cyan the other. Draws onto ctx, replacing what
 * is in the region covered by src.
 */
export function rgbSplit(ctx: Ctx, src: Surface, offset: number, tmpA: Surface, tmpB: Surface, vertical = 0) {
  channelLayer(tmpA, src, "#ff0000");
  channelLayer(tmpB, src, "#00ffff");
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, src.width, src.height);
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(tmpA.canvas, -offset, -vertical);
  ctx.drawImage(tmpB.canvas, offset, vertical);
  ctx.restore();
}

export function vignette(ctx: Ctx, W: number, H: number, amount: number) {
  if (amount <= 0.001) return;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) / 2);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${Math.min(0.9, amount * 0.85).toFixed(3)})`);
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** Deterministic noise tile used for film grain. */
export function makeNoiseTile(factory: SurfaceFactory, size = 128, seed = 1): Surface {
  const s = factory(size, size);
  const img = s.ctx.createImageData(size, size);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < img.data.length; i += 4) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const v = (x >>> 0) % 256;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  s.ctx.putImageData(img, 0, 0);
  return s;
}
