"use client";
/** The reel as it will be, playing in a loop inside the guided setup, with the song when the user wants to hear it. */
import { Loader2, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { making } from "@/lib/client/steps-3d/making";
import { PreviewMedia, wrapCanvas } from "@/lib/client/preview";
import { useEditor } from "@/lib/editor/store";
import { renderFrame } from "@/lib/engine/compositor";
import { ASPECT_RATIOS, type Project } from "@/lib/engine/types";
import { Button, cn } from "@/components/ui";
import { MakingName } from "./MakingName";

/** `mute`: the same reel without its sound. */
export type LoopScene = { project: Project; mute: Project; length: number };

/** `scene`: null while it is being made ready. `clock`: where it is; can be set from outside. `children`: buttons beside "Hear it". */
export function LoopPreview({ name, scene, clock, children }: { name: string; scene: LoopScene | null; clock: React.RefObject<{ t: number }>; children?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shape = useEditor((s) => s.project!.settings.aspectRatio);
  const [sound, setSound] = useState(false);
  const { w, h } = ASPECT_RATIOS[shape];
  const small = typeof window !== "undefined" && window.innerWidth < 640;
  const high = small ? 236 : 400;
  const height = w > h ? Math.round((Math.min(small ? 300 : 320, (high * w) / h) * h) / w) : high;
  const most = Math.round((height * w) / h);
  // Phones: the buttons beside it need their room too.
  const width = small && w <= h ? Math.min(most, Math.round(window.innerWidth * 0.95) - 184) : most;
  const tall = Math.round((width * h) / w);
  const media = useRef<PreviewMedia | null>(null);
  useEffect(() => {
    const m = (media.current = new PreviewMedia());
    return () => m.dispose();
  }, []);
  const live = useRef({ scene, sound });
  useEffect(() => {
    live.current = { scene, sound };
  }, [scene, sound]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(width * dpr);
    el.height = Math.round(tall * dpr);
    const target = wrapCanvas(el);
    let raf = 0;
    let shown = performance.now();
    let [drawn, pause] = [0, 0];
    const draw = (at: number) => {
      raf = requestAnimationFrame(draw);
      const { scene: s, sound: on } = live.current;
      const m = media.current;
      // 30 pictures a second are enough here, and leave the phone cool.
      // (Fewer while a 3D name is made: that needs the phone's time.)
      if (!s || !m || at - shown < 30 || (making().name && performance.now() - drawn < pause)) return;
      const c = clock.current;
      // The picture follows the song that is heard, never the other way round.
      const heard = on ? m.masterTime(s.project, c.t) : null;
      c.t = heard ?? c.t + Math.min(0.1, (at - shown) / 1000);
      shown = at;
      if (c.t >= s.length - 0.02) c.t = 0;
      m.configure({ assets: useEditor.getState().assets });
      m.sync(on ? s.project : s.mute, c.t, true);
      if (!on) m.pauseSounds();
      const begun = performance.now();
      renderFrame(target, s.project, c.t, m.env(el.width, el.height));
      drawn = performance.now();
      pause = Math.min(150, 1.5 * (drawn - begun));
    };
    raf = requestAnimationFrame(draw);
    // The phone is locked or another app is opened: frames stop by themselves, the song doesn't.
    const onHide = () => document.hidden && media.current?.pauseAll();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [width, tall, clock]);
  return (
    <div className={cn("flex items-center justify-center gap-3 sm:flex-col", w > h && "flex-col")}>
      <div className="relative shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-line" style={{ width, height: tall }}>
        <canvas ref={canvas} className="h-full w-full" {...{ [`data-${name}-preview`]: scene ? "on" : "off" }} />
        <MakingName />
        {!scene && <Loader2 size={22} className="absolute inset-0 m-auto animate-spin text-accent-2" />}
      </div>
      <div className={cn("flex gap-1.5 sm:max-w-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-center", w > h ? "flex-row flex-wrap items-center justify-center" : "flex-col")}>
        <Button size="sm" variant={sound ? "primary" : "secondary"} className="h-9" icon={sound ? <Volume2 size={15} /> : <VolumeX size={15} />} aria-pressed={sound} {...{ [`data-${name}-sound`]: "" }} onClick={() => setSound(!sound)}>
          {sound ? "Sound on" : "Hear it"}
        </Button>
        {children}
      </div>
    </div>
  );
}
