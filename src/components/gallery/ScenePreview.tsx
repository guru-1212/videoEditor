"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { demoEnv, renderScene } from "@/lib/client/demo";
import type { RenderEnv } from "@/lib/engine/compositor";
import type { Project } from "@/lib/engine/types";
import { cn } from "@/components/ui";

type Scene = Pick<Project, "tracks" | "clips" | "settings">;

const envs = new Map<string, RenderEnv>();
function sharedEnv(W: number, H: number) {
  const k = `${W}x${H}`;
  let e = envs.get(k);
  if (!e) envs.set(k, (e = demoEnv(W, H)));
  return e;
}

/**
 * Small looping preview rendered with the real compositor. Animates on hover (or always with
 * `autoplay`) and only while on screen; otherwise shows a still at `still` seconds.
 */
export function ScenePreview({
  id,
  build,
  width = 162,
  height = 288,
  still = 1.2,
  autoplay,
  className,
  active,
}: {
  /** Stable identity of the scene (rebuilds when it changes). */
  id: string;
  build: () => { scene: Scene; length: number };
  width?: number;
  height?: number;
  still?: number;
  autoplay?: boolean;
  active?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(false);
  const [visible, setVisible] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const built = useMemo(() => (typeof document === "undefined" ? null : build()), [id]);
  const playing = (hover || autoplay || active) && visible;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const c = ref.current;
    if (!c || !visible || !built) return;
    const { scene, length } = built;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(width * dpr) & ~1;
    const H = Math.round(height * dpr) & ~1;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const env = sharedEnv(W, H);
    if (!playing) {
      renderScene(c, scene, Math.min(still, length - 0.01), env);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const t = (((now - t0) / 1000) % length) + 0.0001;
      renderScene(c, scene, t, env);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, visible, built, still, width, height]);

  return (
    <canvas
      ref={ref}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{ width, height }}
      className={cn("block rounded-lg bg-black", className)}
    />
  );
}
