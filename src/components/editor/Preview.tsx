"use client";
import { Expand, Loader2, Magnet, Pause, Play, Repeat, RotateCcw, Shrink, SkipBack, SkipForward, StepBack, StepForward, Volume2, VolumeX, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PreviewMedia, wrapCanvas } from "@/lib/client/preview";
import { load3D, uses3D } from "@/lib/client/steps-3d";
import { allMade, making, onMade } from "@/lib/client/steps-3d/making";
import { steps3D } from "@/lib/engine/beat-steps-3d";
import { loadWater, usesWater } from "@/lib/client/water-gl";
import { usePrefs } from "@/lib/client/prefs";
import { renderFrame, withoutLooks } from "@/lib/engine/compositor";
import { setReelSnapper, toJpeg } from "@/lib/ai/snapshot";
import { formatTime } from "@/lib/engine/formats";
import { upsertKeyframe, valueAt } from "@/lib/engine/keyframes";
import { timelineBeats, timelineEnd } from "@/lib/engine/timeline-ops";
import { ASPECT_RATIOS, frameSize, type AspectRatio, type Clip } from "@/lib/engine/types";
import { useEditor } from "@/lib/editor/store";
import { cmd } from "@/lib/editor/commands";
import { useView } from "@/lib/editor/view";
import { useIsMobile } from "@/lib/client/media-query";
import type { Ctx } from "@/lib/engine/canvas";
import { clipAtPoint, clipBox } from "@/lib/engine/hit-test";
import { TRACK_IDS, hasPicture } from "@/lib/engine/project";
import { Button, cn, IconButton, Segmented, Select, Tip } from "@/components/ui";
import { MakingName } from "./MakingName";
import { ReelZoom } from "./ReelZoom";
import { SnapButton } from "./Timeline";

const ASPECTS = Object.keys(ASPECT_RATIOS) as AspectRatio[];

export function Preview() {
  const project = useEditor((s) => s.project);
  const assets = useEditor((s) => s.assets);
  const playing = useEditor((s) => s.playing);
  const loop = useEditor((s) => s.loop);
  const previewScale = usePrefs((s) => s.previewScale);
  const safeZones = usePrefs((s) => s.safeZones);
  const volume = useView((s) => s.volume);
  const muted = useView((s) => s.muted);
  const mobile = useIsMobile();
  const [fullscreen, setFullscreen] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [loadingMedia, setLoadingMedia] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [media] = useState(() => new PreviewMedia());
  const dirty = useRef(true);
  /** "Hold to compare": while pressed, the preview shows the reel without looks, lights and effects. */
  const holding = useView((s) => s.before);
  useEffect(() => {
    dirty.current = true;
  }, [holding]);

  useEffect(() => {
    media.configure({ onChange: () => (dirty.current = true) });
    return () => media.dispose();
  }, [media]);

  useEffect(() => {
    media.configure({ assets });
    dirty.current = true;
  }, [assets, media]);

  useEffect(() => {
    media.configure({ volume: muted ? 0 : volume });
  }, [volume, muted, media]);

  const playbackSpeed = useEditor((s) => s.playbackSpeed);
  useEffect(() => {
    media.configure({ rate: playbackSpeed });
  }, [playbackSpeed, media]);

  // Fit the stage into the available space.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const aspect = project?.settings.aspectRatio ?? "9:16";
  const { w: aw, h: ah } = ASPECT_RATIOS[aspect];
  const scale = Math.min(box.w / aw, box.h / ah);
  const stageW = Math.max(0, Math.floor(aw * scale));
  const beside = box.w - stageW >= 88;
  const stageH = Math.max(0, Math.floor(ah * scale));
  const { width: RW, height: RH } = frameSize(aspect, previewScale);

  useEffect(() => {
    dirty.current = true;
  }, [project, RW, RH]);

  const in3D = useEditor((s) => !!s.project && uses3D(s.project.clips));
  useEffect(() => {
    if (in3D) void load3D().then(() => (dirty.current = true));
  }, [in3D]);
  // A 3D name or object is ready: a picture that stands still is drawn once more.
  useEffect(() => onMade(() => (dirty.current = true)), []);
  const reel = project?.id;
  useEffect(() => steps3D()?.forget?.(), [reel]);
  const wet = useEditor((s) => !!s.project && usesWater(s.project.clips));
  useEffect(() => {
    if (!wet) return;
    loadWater(() => (dirty.current = true));
    dirty.current = true;
  }, [wet]);

  // Render / playback loop.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastTime = -1;
    let [drawn, pause] = [0, 0];
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const st = useEditor.getState();
      const p = st.project;
      const canvas = canvasRef.current;
      if (!p || !canvas) return;
      const elapsed = (now - last) / 1000;
      const dt = Math.min(0.1, elapsed);
      last = now;
      let t = st.time;
      const end = timelineEnd(p.clips);
      if (st.playing) {
        t += dt * st.playbackSpeed;
        // A long frame (slow device, video decoding) can leave the clock far behind the music.
        const music = media.masterTime(p, t, 1 + elapsed * st.playbackSpeed);
        if (music !== null) {
          // Ease towards the music (its clock can update in coarse steps); snap after a stall.
          const gap = music - t;
          t = Math.abs(gap) > 0.15 ? music : t + gap * 0.2;
        }
        const ep = st.editPreview;
        if (ep && t >= ep.to - 1e-3) {
          // Replaying an edit: go round again, then stop on the edited moment.
          if (ep.plays > 1) {
            t = ep.from;
            useEditor.setState({ editPreview: { ...ep, plays: ep.plays - 1 } });
          } else {
            t = ep.at;
            useEditor.setState({ playing: false });
          }
        } else if (t >= end) {
          if (st.loop && end > 0) t = 0;
          else {
            t = end;
            useEditor.setState({ playing: false });
          }
        }
        useEditor.setState({ time: t });
      }
      media.sync(p, t, useEditor.getState().playing);
      if (!st.playing && !dirty.current && t === lastTime) return;
      // (Fewer pictures while the first name is made leave the phone time for it. The song goes on.)
      if (st.playing && making().name && performance.now() - drawn < pause) return;
      const begun = performance.now();
      dirty.current = false;
      lastTime = t;
      if (canvas.width !== RW || canvas.height !== RH) {
        canvas.width = RW;
        canvas.height = RH;
      }
      try {
        renderFrame(wrapCanvas(canvas), useView.getState().before ? withoutLooks(p) : p, Math.min(t, Math.max(0, end - 1e-4)), media.env(RW, RH));
      } catch (e) {
        console.error("render failed", e);
      }
      drawn = performance.now();
      pause = Math.min(150, 1.5 * (drawn - begun));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [RW, RH, media]);

  useEffect(() => {
    if (!playing) media.pauseAll();
  }, [playing, media]);

  // The AI editor looks at the reel through the preview: go to the moment, wait for its frames,
  // and take a small picture of exactly what is drawn (filters, effects and text included).
  useEffect(() => {
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    setReelSnapper(async (t) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      useEditor.setState({ playing: false });
      useEditor.getState().setTime(Math.max(0, t));
      dirty.current = true;
      // Settled for two frames in a row: the right frames are loaded, not just between seeks.
      for (let i = 0, calm = 0; i < 120; i++) {
        await frame();
        calm = media.settled() ? calm + 1 : 0;
        if (i >= 3 && calm >= 2) break;
      }
      // A 3D name that is just being made belongs to the picture.
      await frame();
      await allMade(15000);
      // Give the settled frame a moment to be drawn.
      await new Promise((r) => setTimeout(r, 120));
      dirty.current = true;
      await frame();
      await frame();
      return toJpeg(canvas, canvas.width, canvas.height);
    });
    return () => setReelSnapper(null);
  }, [media]);

  // Spinner while visible media is still loading (first frames).
  useEffect(() => {
    const t = setInterval(() => {
      const p = useEditor.getState().project;
      if (!p) return;
      const time = useEditor.getState().time;
      const pending = p.clips.some((c) => c.type === "media" && c.assetId && time >= c.start && time < c.start + c.duration && assets[c.assetId]?.status === "processing");
      setLoadingMedia(pending);
    }, 500);
    return () => clearInterval(t);
  }, [assets]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.closest<HTMLElement>("[data-preview-root]")?.requestFullscreen();
  };

  /** The clip seen at a point of the canvas. */
  const clipUnder = (e: React.PointerEvent) => {
    const st = useEditor.getState();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!st.project || !canvas || !ctx) return null;
    const r = canvas.getBoundingClientRect();
    return clipAtPoint(wrapCanvas(canvas).ctx, st.project, st.assets, st.time, ((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height, canvas.width, canvas.height);
  };

  /* A tap on the picture selects what is there; a drag moves the selected clip (writes a keyframe if the clip is animated). */
  const press = useRef<{ x: number; y: number; far: boolean } | null>(null);
  const drag = useRef<{ clip: Clip; x0: number; y0: number; bx: number; by: number; lt: number; on: boolean } | null>(null);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    const st = useEditor.getState();
    const p = st.project;
    if (st.picking) {
      // Motion tracking: this tap is the thing to follow.
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      void cmd.followAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      return;
    }
    press.current = { x: e.clientX, y: e.clientY, far: false };
    if (!p || st.playing) return;
    const clip = p.clips.find((c) => st.selection.includes(c.id) && (c.type === "media" || c.type === "text" || !!c.fx?.light) && st.time >= c.start && st.time < c.start + c.duration);
    if (!clip || clip.locked) return;
    const lt = st.time - clip.start;
    // A light layer: the drag moves where the light comes from.
    const light = clip.fx?.light;
    drag.current = { clip, x0: e.clientX, y0: e.clientY, bx: light ? light.x : valueAt(clip, "x", lt), by: light ? light.y : valueAt(clip, "y", lt), lt, on: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, []);
  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const from = press.current;
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > (e.pointerType === "touch" ? 8 : 3)) from.far = true;
      const d = drag.current;
      if (!d || !from?.far) return;
      if (!d.on) {
        d.on = true;
        useEditor.getState().begin();
      }
      const nx = Math.round((d.bx + (e.clientX - d.x0) / stageW) * 1000) / 1000;
      const ny = Math.round((d.by + (e.clientY - d.y0) / stageH) * 1000) / 1000;
      useEditor.getState().update((draft) => {
        const c = draft.clips.find((x) => x.id === d.clip.id);
        if (!c) return;
        if (c.fx?.light) {
          c.fx.light.x = Math.max(-0.2, Math.min(1.2, nx));
          c.fx.light.y = Math.max(-0.2, Math.min(1.2, ny));
          return;
        }
        for (const [prop, v] of [["x", nx], ["y", ny]] as const) {
          if (c.keyframes[prop]?.length) c.keyframes = upsertKeyframe(c.keyframes, prop, { t: Math.round(d.lt * 1000) / 1000, v, easing: "easeInOut" });
          else c.transform[prop] = v;
        }
      });
    },
    [stageW, stageH],
  );
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    const from = press.current;
    drag.current = null;
    press.current = null;
    if (d?.on) return useEditor.getState().commit();
    if (!from || from.far || e.type === "pointercancel") return;
    const st = useEditor.getState();
    // A finger on a playing reel stops it; the next tap picks something.
    if (st.playing) return mobile ? st.setPlaying(false) : undefined;
    const clip = clipUnder(e);
    if (!clip) return st.set({ selection: [], tool: null });
    if (!st.selection.includes(clip.id) || st.selection.length > 1) st.select([clip.id]);
    if (st.mobilePanel !== "timeline") st.set({ mobilePanel: "timeline" });
  };

  if (!project) return null;
  const empty = !hasPicture(project.clips);

  return (
    <div data-preview-root className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-bg", fullscreen && "bg-black")}>
      {!mobile && (
        <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-line px-3 py-1.5">
          <ShapePicker />
          <div className="flex items-center gap-1.5">
            <BeforeButton />
            <Tip label="Show areas covered by app buttons and captions">
              <Button size="sm" variant={safeZones ? "secondary" : "ghost"} onClick={() => usePrefs.getState().set({ safeZones: !safeZones })}>
                Safe zones
              </Button>
            </Tip>
            <PreviewQuality className="h-7 w-24 text-xs" />
          </div>
        </div>
      )}

      <div ref={wrapRef} className="relative min-h-0 flex-1 p-2 md:p-4">
        <div className="absolute inset-2 flex items-center justify-center md:inset-4">
          <div ref={stageRef} className="relative overflow-hidden rounded-md bg-black shadow-2xl ring-1 ring-line" style={{ width: stageW, height: stageH }}>
            <canvas
              ref={canvasRef}
              className="block h-full w-full touch-none"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDoubleClick={() => !mobile && useEditor.getState().setPlaying(!useEditor.getState().playing)}
            />
            <MakingName />
            <SelectedBox w={stageW} h={stageH} />
            {safeZones && <SafeZones aspect={aspect} />}
            {loadingMedia && (
              <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-[11px] text-white/80">
                <Loader2 size={12} className="animate-spin" /> Processing media…
              </div>
            )}
            {holding && (
              <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-white" data-compare-badge>
                Before: no looks, lights or effects
              </div>
            )}
            {empty && <EmptyStage />}
            <MatchProgress />
            <EditPreviewChip />
            <FollowOverlay />
          </div>
        </div>
        {/* Beside the picture. Where there is no room it lies flat, and is away while the reel plays. */}
        {!fullscreen && !empty && (beside || !playing) && <ReelZoom upright={beside && box.h >= 120} className="absolute bottom-2 right-1.5 md:bottom-4 md:right-4" />}
      </div>

      {mobile ? <PhoneTransport fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} /> : <Transport fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} loop={loop} />}
    </div>
  );
}

/** The reel's screen shape: 9:16, 16:9, 1:1 or 4:5. */
export function ShapePicker({ className }: { className?: string }) {
  const aspect = useEditor((s) => s.project!.settings.aspectRatio);
  return (
    <Segmented
      size="sm"
      className={className}
      value={aspect}
      onChange={(v) =>
        useEditor.getState().update((d) => {
          d.settings.aspectRatio = v;
          d.exportSettings.aspectRatio = v;
        })
      }
      options={ASPECTS.map((a) => ({ value: a, label: a, title: ASPECT_RATIOS[a].label }))}
    />
  );
}

export function PreviewQuality({ className }: { className?: string }) {
  const previewScale = usePrefs((s) => s.previewScale);
  return (
    <Select
      aria-label="Preview quality"
      className={className}
      value={previewScale}
      onChange={(v) => usePrefs.getState().set({ previewScale: v })}
      options={[
        { value: 360, label: "360p" },
        { value: 540, label: "540p" },
        { value: 720, label: "720p" },
        { value: 1080, label: "1080p" },
      ]}
    />
  );
}

/** Held down, the preview shows the reel without looks, lights and effects. */
export function BeforeButton({ className }: { className?: string }) {
  const holding = useView((s) => s.before);
  const hold = (before: boolean) => useView.setState({ before });
  return (
    <Tip label="Hold to see the reel without looks, lights and effects">
      <Button
        size="sm"
        variant={holding ? "secondary" : "ghost"}
        data-hold-compare
        className={cn("select-none [-webkit-touch-callout:none]", className)}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          hold(true);
        }}
        onPointerUp={() => hold(false)}
        onPointerCancel={() => hold(false)}
        onLostPointerCapture={() => hold(false)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => (e.key === " " || e.key === "Enter") && hold(true)}
        onKeyUp={() => hold(false)}
        onBlur={() => hold(false)}
      >
        Hold: before
      </Button>
    </Tip>
  );
}

/** A thin frame around the selected text, sticker or overlay, so it is clear what a drag moves. */
function SelectedBox({ w, h }: { w: number; h: number }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const id = useEditor((s) => (s.selection.length === 1 && !s.playing ? s.selection[0] : null));
  const time = useEditor((s) => (id ? s.time : 0));
  const clip = id ? project.clips.find((c) => c.id === id) : undefined;
  const ctx = useMemo(() => (typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")), []);
  if (!clip || !ctx || !w || (clip.type !== "text" && clip.trackId !== TRACK_IDS.overlay) || time < clip.start || time >= clip.start + clip.duration) return null;
  // Measured at the size it is drawn in, so the box fits whatever the screen's size.
  const b = clipBox(ctx as unknown as Ctx, clip, clip.assetId ? assets[clip.assetId] : undefined, time - clip.start, w, h);
  if (!b) return null;
  const pad = clip.type === "text" ? 6 : 0;
  return (
    <div
      data-selected-box
      className="pointer-events-none absolute rounded border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
      style={{ left: b.x - b.w / 2 - pad, top: b.y - b.h / 2 - pad, width: b.w + pad * 2, height: b.h + pad * 2, transform: `rotate(${b.angle}deg)` }}
    />
  );
}

/** Phone: the one row between the picture and the clips. */
function PhoneTransport({ fullscreen, toggleFullscreen }: { fullscreen: boolean; toggleFullscreen: () => void }) {
  const playing = useEditor((s) => s.playing);
  const time = useEditor((s) => s.time);
  const project = useEditor((s) => s.project)!;
  const fps = project.settings.fps;
  return (
    <div data-phone-transport className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-t border-line bg-panel px-3">
      <span className="whitespace-nowrap font-mono text-[11px] tabular-nums">
        <span className="text-fg">{formatTime(time, true, fps)}</span>
        <span className="text-faint"> / {formatTime(timelineEnd(project.clips), true, fps)}</span>
      </span>
      <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={() => useEditor.getState().setPlaying(!playing)} className="grid h-11 w-14 place-items-center text-fg">
        {playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
      </button>
      <span className="flex items-center justify-end gap-1">
        <SnapButton />
        <IconButton size="lg" label={fullscreen ? "Exit full screen" : "Full screen preview (F)"} onClick={toggleFullscreen}>
          {fullscreen ? <Shrink size={17} /> : <Expand size={17} />}
        </IconButton>
      </span>
    </div>
  );
}

/** "Previewing: …" over the stage while an edit replays, with Replay and close. */
/** Motion tracking: "tap what to follow" while picking, a progress bar while tracking. */
function FollowOverlay() {
  const picking = useEditor((s) => s.picking);
  const tracking = useEditor((s) => s.tracking);
  if (!picking && tracking === null) return null;
  return (
    // Small and at the bottom, and taps go through it (except Cancel), so nothing in the picture is hidden from the tap.
    <div className="pointer-events-none absolute inset-x-1 bottom-1 flex justify-center" data-follow-overlay={picking ? "pick" : "tracking"}>
      <div className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-black/75 px-2 py-1 text-[11px] text-white shadow-lg ring-1 ring-white/15">
        {picking ? (
          <>
            <span>Tap what to follow</span>
            <button type="button" className="pointer-events-auto rounded bg-white/20 px-2 py-0.5 text-[11px]" onClick={() => cmd.cancelPick()} data-follow-cancel>
              Cancel
            </button>
          </>
        ) : (
          <>
            <Loader2 size={13} className="animate-spin" />
            <span>Following… {Math.round((tracking ?? 0) * 100)}%</span>
          </>
        )}
      </div>
    </div>
  );
}

function EditPreviewChip() {
  const ep = useEditor((s) => s.editPreview);
  const playing = useEditor((s) => s.playing);
  if (!ep) return null;
  return (
    <div className="absolute inset-x-2 top-2 flex justify-center max-md:bottom-2 max-md:top-auto">
      <div className="flex max-w-full items-center gap-1.5 rounded-full bg-black/75 py-1 pl-2.5 pr-1 text-[11px] text-white shadow-lg backdrop-blur" data-edit-preview>
        {playing ? <Play size={11} className="shrink-0 fill-current" /> : <Pause size={11} className="shrink-0 fill-current" />}
        <span className="min-w-0 truncate" title={`Preview of your edit: ${ep.label}`}>
          {ep.label}
        </span>
        <button
          type="button"
          className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 font-medium hover:bg-white/25"
          onClick={() => useEditor.setState({ editPreview: { ...ep, plays: 1 }, time: ep.from, playing: true })}
        >
          <RotateCcw size={11} /> Replay
        </button>
        <button type="button" aria-label="Close preview" className="shrink-0 rounded-full p-1 hover:bg-white/15" onClick={() => useEditor.setState({ editPreview: null })}>
          <X size={12} />
        </button>
      </div>
    </div>
  );
}

/** Looking at the clips for people before a reel template matches them to its shots. */
function MatchProgress() {
  const job = useEditor((s) => s.matchJob);
  if (!job) return null;
  const pct = Math.round(((job.done + job.progress) / Math.max(1, job.total)) * 100);
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 rounded-lg bg-black/80 px-3 py-2 text-white" data-match-progress>
      <div className="flex items-center gap-2 text-[11px] font-medium">
        <Loader2 size={12} className="animate-spin" />
        <span className="min-w-0 flex-1 truncate">
          Matching your clips to the reel’s shots · {job.done + 1}/{job.total} · {job.name}
        </span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded bg-white/20">
        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function EmptyStage() {
  const project = useEditor((s) => s.project)!;
  const generating = useEditor((s) => s.generating);
  const hasMedia = project.media.length > 0;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-panel-2 to-bg p-6 text-center">
      <Wand2 size={28} className="text-accent-2" />
      <p className="text-sm font-medium">{hasMedia ? "Ready when you are" : "Your reel appears here"}</p>
      <p className="max-w-[220px] text-xs text-muted">
        {hasMedia ? "Generate a beat-synced edit from your media and music." : "Add your clips and a song, and the app makes the reel."}
      </p>
      {hasMedia ? (
        <Button variant="primary" size="sm" disabled={generating || project.analysisStatus === "pending"} onClick={() => useEditor.getState().generate({ mode: "full" })} icon={<Wand2 size={14} />}>
          {project.analysisStatus === "pending" ? "Analysing music…" : "Generate my reel"}
        </Button>
      ) : (
        <Button size="sm" onClick={() => useEditor.getState().set({ wizardOpen: true })}>
          Open guided setup
        </Button>
      )}
    </div>
  );
}

function SafeZones({ aspect }: { aspect: AspectRatio }) {
  const vertical = aspect === "9:16";
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-x-0 top-0 border-b border-dashed border-white/40 bg-black/30" style={{ height: vertical ? "13%" : "8%" }}>
        <span className="absolute bottom-1 left-2 text-[9px] text-white/70">Header</span>
      </div>
      <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-white/40 bg-black/30" style={{ height: vertical ? "21%" : "12%" }}>
        <span className="absolute left-2 top-1 text-[9px] text-white/70">Caption & buttons</span>
      </div>
      {vertical && <div className="absolute bottom-[21%] right-0 top-[40%] w-[14%] border-l border-dashed border-white/40 bg-black/25" />}
      <div className="absolute inset-[6%] rounded border border-dashed border-accent/40" />
    </div>
  );
}

function Transport({
  fullscreen,
  toggleFullscreen,
  loop,
}: {
  fullscreen: boolean;
  toggleFullscreen: () => void;
  loop: boolean;
}) {
  const volume = useView((s) => s.volume);
  const muted = useView((s) => s.muted);
  const setMuted = (v: boolean) => useView.setState({ muted: v });
  const playing = useEditor((s) => s.playing);
  const speed = useEditor((s) => s.playbackSpeed);
  const time = useEditor((s) => s.time);
  const snapping = useEditor((s) => s.snapping);
  const project = useEditor((s) => s.project)!;
  const end = timelineEnd(project.clips);
  const fps = project.settings.fps;
  const st = useEditor.getState;

  const jumpBeat = (dir: 1 | -1) => {
    const beats = timelineBeats(project).map((b) => b.t);
    const t = st().time;
    const next = dir > 0 ? beats.find((b) => b > t + 1e-3) : [...beats].reverse().find((b) => b < t - 1e-3);
    if (next !== undefined) st().setTime(next);
  };

  return (
    <div className="flex items-center gap-2 border-t border-line bg-panel px-2 py-1.5 sm:gap-3 sm:px-3 sm:py-2">
      <div className="flex items-center gap-0.5">
        <IconButton label="Go to start (Home)" onClick={() => st().setTime(0)}>
          <SkipBack size={16} />
        </IconButton>
        <IconButton label="Previous frame (←)" onClick={() => st().setTime(st().time - 1 / fps)}>
          <StepBack size={16} />
        </IconButton>
        <button
          type="button"
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause (Space)" : "Play (Space)"}
          onClick={() => st().setPlaying(!playing)}
          className="mx-1 grid h-9 w-9 place-items-center rounded-full bg-fg text-bg transition-transform hover:scale-105"
        >
          {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
        </button>
        <IconButton label="Next frame (→)" onClick={() => st().setTime(st().time + 1 / fps)}>
          <StepForward size={16} />
        </IconButton>
        <IconButton label="Go to end (End)" onClick={() => st().setTime(end)}>
          <SkipForward size={16} />
        </IconButton>
      </div>
      <div className="hidden items-center gap-0.5 sm:flex">
        <IconButton label="Previous beat (↑)" size="sm" onClick={() => jumpBeat(-1)}>
          <span className="text-[10px] font-bold">‹♪</span>
        </IconButton>
        <IconButton label="Next beat (↓)" size="sm" onClick={() => jumpBeat(1)}>
          <span className="text-[10px] font-bold">♪›</span>
        </IconButton>
      </div>
      <div className="font-mono text-xs tabular-nums">
        <span className="text-fg">{formatTime(time, true, fps)}</span>
        <span className="text-faint"> / {formatTime(end, true, fps)}</span>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <Select
          className="hidden h-7 w-[68px] text-xs sm:block"
          value={speed}
          onChange={(v) => st().set({ playbackSpeed: v })}
          aria-label="Playback speed"
          options={[0.25, 0.5, 0.75, 1, 1.5, 2].map((v) => ({ value: v, label: `${v}×` }))}
        />
        <IconButton label="Loop playback" active={loop} onClick={() => st().set({ loop: !loop })}>
          <Repeat size={15} />
        </IconButton>
        <IconButton label="Snap to beats" className="hidden sm:inline-flex" active={snapping} onClick={() => cmd.setSnapping(!st().snapping)}>
          <Magnet size={15} />
        </IconButton>
        <IconButton label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
          {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </IconButton>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={muted ? 0 : volume}
          aria-label="Preview volume"
          onChange={(e) => useView.setState({ volume: Number(e.target.value), muted: false })}
          className="hidden w-20 sm:block"
        />
        <IconButton label={fullscreen ? "Exit full screen" : "Full screen preview (F)"} onClick={toggleFullscreen}>
          {fullscreen ? <Shrink size={15} /> : <Expand size={15} />}
        </IconButton>
      </div>
    </div>
  );
}
