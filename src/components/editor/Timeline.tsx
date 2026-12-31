"use client";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Copy,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  GripVertical,
  Headphones,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Music2,
  Plus,
  RefreshCw,
  Scissors,
  Shuffle,
  ArrowLeftToLine,
  ArrowRightToLine,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ListChecks,
  Zap,
} from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { cmd, withTalk } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { keyframeTimes, sourceTimeAt } from "@/lib/engine/keyframes";
import { LEVEL_HOP, levelAt } from "@/lib/engine/ai-talk";
import { FX_KINDS } from "@/lib/engine/labels";
import { TRACK_IDS } from "@/lib/engine/project";
import { baseBeatId, moveClip, snap, snapPoints, songPlacements, songTimeAt, swapContent, timelineBeats, timelineEnd, type TimelineBeat } from "@/lib/engine/timeline-ops";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { Asset, BeatInstrument, Clip, Project, Track } from "@/lib/engine/types";
import { BEAT_GROUPS, levelTier } from "@/lib/engine/beat-fill";
import { cn, IconButton, Menu, Tip } from "@/components/ui";
import { useIsMobile } from "@/lib/client/media-query";
import { usePrefs } from "@/lib/client/prefs";
import { beatPlan } from "@/lib/engine/beat-plan";
import { findBuildUps } from "@/lib/engine/buildups";

/** Width of the sticky track-name column: narrower on phones to leave room for clips. */
const useHeaderW = () => (useIsMobile() ? 60 : 150);
/** Height of the bottom time row. */
const RULER_H = 26;
const BEAT_H = 30;
/** Height of a row made small (empty rows are small until something is put on them). */
const SMALL_H = 16;

type DragPoint = { clientX: number; clientY: number; altKey: boolean };
/** Dragging within this many px of the timeline's left or right edge scrolls it, up to this fast (px per second). */
const EDGE_PX = 44;
const EDGE_SPEED = 700;
const isMainMedia = (c: Clip) => c.trackId === TRACK_IDS.main && c.type === "media";

/** Tracks in the user's own row order (track ids in `order` first, the rest after, as they were). */
export function orderTracks(tracks: Track[], order: string[]): Track[] {
  const rank = (t: Track, i: number) => {
    const k = order.indexOf(t.id);
    return k < 0 ? order.length + i : k;
  };
  return tracks
    .map((t, i) => ({ t, r: rank(t, i) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.t);
}
/** Put row `id` where row `over` is now (hidden empty rows keep their place too). */
function putRowAt(tracks: Track[], id: string, over: string) {
  const p = usePrefs.getState();
  const ids = orderTracks(tracks, p.trackOrder).map((t) => t.id);
  const to = ids.indexOf(over);
  ids.splice(ids.indexOf(id), 1);
  ids.splice(to, 0, id);
  p.set({ trackOrder: ids });
}
const TRACK_H: Record<string, number> = { [TRACK_IDS.text]: 30, [TRACK_IDS.fx]: 28, [TRACK_IDS.light]: 28, [TRACK_IDS.grade]: 24, [TRACK_IDS.overlay]: 40, [TRACK_IDS.main]: 58, [TRACK_IDS.music]: 44, [TRACK_IDS.audio2]: 34 };
/** Phones hide the empty rows, so the ones in use can be taller. */
const TRACK_H_PHONE: Record<string, number> = { [TRACK_IDS.text]: 36, [TRACK_IDS.fx]: 34, [TRACK_IDS.light]: 34, [TRACK_IDS.grade]: 32, [TRACK_IDS.overlay]: 52, [TRACK_IDS.main]: 76, [TRACK_IDS.music]: 44, [TRACK_IDS.audio2]: 38 };
const trackH = (id: string, phone: boolean) => (phone ? TRACK_H_PHONE : TRACK_H)[id] ?? 36;
/** Which effect row a clip (or row id) belongs to: colour layers, lights and beat effects each keep their own. */
function fxHome(x: Clip | string): string {
  if (typeof x === "string") return x === TRACK_IDS.grade || x === TRACK_IDS.light ? x : TRACK_IDS.fx;
  return x.fx?.kind === "adjust" ? TRACK_IDS.grade : x.fx?.kind === "light" || x.fx?.kind === "aiTalk" || x.fx?.kind === "beatSteps" || x.fx?.kind === "water" || x.fx?.kind === "beatGlow" ? TRACK_IDS.light : TRACK_IDS.fx;
}

const SECTION_COLORS: Record<string, string> = {
  intro: "#3b82f6",
  verse: "#64748b",
  chorus: "#a855f7",
  drop: "#f97316",
  bridge: "#14b8a6",
  breakdown: "#0ea5e9",
  outro: "#6366f1",
  silence: "#334155",
};

const CLIP_STYLE: Record<string, { bg: string; border: string }> = {
  image: { bg: "#2b2247", border: "#8b5cf6" },
  video: { bg: "#1b2a47", border: "#3b82f6" },
  audio: { bg: "#0f2f27", border: "#10b981" },
  fx: { bg: "#3a2414", border: "#f97316" },
  text: { bg: "#3a1830", border: "#ec4899" },
  grade: { bg: "#262631", border: "#9a80ff" },
  light: { bg: "#3a3212", border: "#facc15" },
};

type Drag =
  | { kind: "move"; ids: string[]; primary: string; x0: number; y0: number; scroll0: number; starts: Record<string, number>; dt: number; trackId: string | null; moved: boolean; alt: boolean; swapTarget: string | null; /** Picked up by a held finger. */ held: boolean }
  /** Dragging an edge of `id` (and of the other selected clips): `from` is the reel before the drag, `line0` the playhead then. */
  | { kind: "trim"; id: string; ids: string[]; edge: "start" | "end"; x0: number; scroll0: number; from: Clip[]; line0: number; by: number }
  | { kind: "marquee"; x0: number; y0: number; x1: number; y1: number; cx0: number; cy0: number; cx1: number; cy1: number; additive: boolean; base: string[] }
  | { kind: "beat"; id: string; x0: number; scroll0: number; t0: number; t: number; moved: boolean }
  | { kind: "scrub" }
  | { kind: "row"; id: string; overId: string | null };

function niceStep(zoom: number): { major: number; minor: number } {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  const major = steps.find((s) => s * zoom >= 70) ?? 120;
  const minor = major >= 1 ? major / (major === 15 || major === 30 ? 3 : major === 2 || major === 120 ? 4 : 5) : major / 5;
  return { major, minor };
}

function fmtRuler(t: number, step: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const sStr = step < 1 ? s.toFixed(step < 0.5 ? 2 : 1) : String(Math.round(s));
  return m > 0 ? `${m}:${sStr.padStart(step < 1 ? 4 : 2, "0")}` : `${sStr}s`;
}

/**
 * Where the timeline was scrolled. On the phone the timeline closes while the Media & style or Edit
 * panel is open, so this brings you back to the same place (and the white line) afterwards.
 */
let savedScroll: { projectId: string; left: number; top: number; time: number } | null = null;

/**
 * On a phone the line stays in the middle and a swipe moves the reel under it. `compact` shows only
 * the row of the selected clip: the strip above an open tool.
 */
export function Timeline({ compact = false }: { compact?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const zoom = useEditor((s) => s.zoom);
  const selection = useEditor((s) => s.selection);
  const selectedBeats = useEditor((s) => s.selectedBeats);
  const range = useEditor((s) => s.range);
  const snapping = useEditor((s) => s.snapping);
  const rippleDelete = useEditor((s) => s.rippleDelete);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const [dropHint, setDropHint] = useState<{ trackId: string; t: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  useLayoutEffect(() => {
    dragRef.current = drag;
  });
  const [view, setView] = useState({ w: 1200, left: 0, h: 0 });
  const HEADER_W = useHeaderW();
  const isMobile = useIsMobile();
  /** Phone: empty room before the reel starts, so its first picture can sit under the line in the middle. */
  const lead = isMobile ? Math.max(0, Math.floor((view.w - HEADER_W) / 2)) : 0;
  /** Where 0 s is, in px from the left of the content. */
  const X0 = HEADER_W + lead;

  /* Phone multi-select: a long-press adds a clip to the selection (keeping the others) and turns on
     "select mode", where each tap adds or removes a clip. */
  const multi = useEditor((s) => s.multi) && selection.length > 0;
  const setMulti = (v: boolean) => useEditor.getState().set({ multi: v });
  // Select mode ends when nothing is selected any more.
  useEffect(
    () =>
      useEditor.subscribe((s) => {
        if (!s.selection.length && s.multi) useEditor.getState().set({ multi: false });
      }),
    [],
  );
  /** Select every clip on a row (e.g. all photos and videos on Main, to give them one motion). */
  const selectRow = (trackId: string) => {
    const st = useEditor.getState();
    const ids = (st.project?.clips ?? []).filter((c) => c.trackId === trackId).map((c) => c.id);
    if (!ids.length) return;
    st.select(ids);
    if (isMobile) setMulti(true);
    navigator.vibrate?.(15);
  };
  const lastPointer = useRef<string>("mouse");
  /** Set when a clip drag really moved, so the click that ends it isn't taken as a tap. */
  const dragMoved = useRef(false);
  const press = useRef<{ timer: number; stop: () => void } | null>(null);
  /** The clip just long-pressed: the click that follows the finger lifting must not unselect it. */
  const longFired = useRef<string | null>(null);
  const cancelPress = () => {
    press.current?.stop();
    press.current = null;
  };
  /** A held clip or beat that a finger may now drag: the timeline must not scroll with it. */
  const armed = useRef(false);
  /** Hold a clip: then drag to move it, or let go to select it together with the others. */
  const longPress = (clipId: string) => {
    cancelPress();
    if (dragRef.current) return; // already dragging or trimming
    const st = useEditor.getState();
    const isLocked = (c?: Clip) => !c || c.locked || !!st.project?.tracks.find((t) => t.id === c.trackId)?.locked;
    const clipOf = (id: string) => st.project?.clips.find((c) => c.id === id);
    longFired.current = clipId;
    navigator.vibrate?.(15);
    const ids = (st.selection.includes(clipId) ? st.selection : [clipId]).filter((id) => !isLocked(clipOf(id)));
    if (isLocked(clipOf(clipId))) return selectMore(clipId);
    armed.current = true;
    const at = pointer.current;
    setDrag({ kind: "move", ids, primary: clipId, x0: at.clientX, y0: at.clientY, scroll0: scroller.current?.scrollLeft ?? 0, starts: Object.fromEntries(ids.map((id) => [id, clipOf(id)!.start])), dt: 0, trackId: null, moved: false, alt: false, swapTarget: null, held: true });
  };
  const selectMore = (clipId: string) => {
    const st = useEditor.getState();
    st.select([...new Set([...st.selection, clipId])]);
    setMulti(true);
    window.setTimeout(() => longFired.current === clipId && (longFired.current = null), 500);
  };
  /** Calls `fire` when the finger stays where it is for a moment. */
  const startPress = (e: React.PointerEvent, fire: () => void) => {
    cancelPress();
    grab(e);
    const x = e.clientX;
    const y = e.clientY;
    const onMove = (ev: PointerEvent) => Math.hypot(ev.clientX - x, ev.clientY - y) > 10 && cancelPress();
    /* On a busy phone the finger's moves arrive late, while this timer is on time: a swipe would look
       like a finger held still. The browser hands over waiting moves before it draws, so look after that. */
    let frame = 0;
    const timer = window.setTimeout(() => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(fire);
      });
    }, 350);
    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cancelPress);
      window.removeEventListener("pointercancel", cancelPress);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cancelPress);
    window.addEventListener("pointercancel", cancelPress);
    press.current = { timer, stop };
  };
  /** A finger tap on a clip: in select mode it adds/removes it, otherwise it selects just that clip. */
  const onClipTap = (clipId: string) => {
    if (lastPointer.current !== "touch") return;
    if (longFired.current === clipId) return; // the release after a long-press
    if (dragMoved.current) return; // the end of a drag, not a tap
    const st = useEditor.getState();
    // The line stays where it is, so Split cuts at the place that was found before the tap.
    if (st.multi) st.select([clipId], true);
    else if (st.selection.length !== 1 || st.selection[0] !== clipId) st.select([clipId]);
  };

  const end = timelineEnd(project.clips);
  const beats = useMemo(() => timelineBeats(project), [project]);
  // Phone: the last picture can come under the line and no further (a dragged clip gets room to go on).
  const contentW = isMobile ? (end + (drag ? 10 : 0)) * zoom : Math.max(end + 10, 30) * zoom;
  const tail = isMobile ? Math.max(0, view.w - HEADER_W - lead) : 0;
  const songOffset = useMemo(() => {
    const music = project.clips.find((c) => c.type === "audio" && c.assetId === project.audioAssetId);
    return music ? music.start - music.sourceIn : -(project.generation?.songStart ?? 0);
  }, [project]);

  const trackOrder = usePrefs((s) => s.trackOrder);
  const rowSize = usePrefs((s) => s.rowSize);
  const usedTracks = useMemo(() => new Set(project.clips.map((c) => c.trackId)), [project.clips]);
  // Phones: rows with nothing on them stay hidden, so the clips get the room.
  const hideEmpty = usePrefs((s) => !s.showEmptyRows) && isMobile;
  const emptyRow = useCallback((id: string) => id !== TRACK_IDS.main && !usedTracks.has(id) && rowSize[id] !== "big", [usedTracks, rowSize]);
  const empties = project.tracks.filter((t) => emptyRow(t.id)).length;
  const picked = compact ? project.clips.filter((c) => selection.includes(c.id)) : [];
  const compactRow = (picked.find(isMainMedia) ?? picked[0])?.trackId;
  // Rows from the top; the beats and the time row sit under them.
  const rows = useMemo(() => {
    const out: { track: Track; y: number; h: number; small: boolean }[] = [];
    let y = 0;
    for (const t of orderTracks(project.tracks, trackOrder)) {
      if (compactRow ? t.id !== compactRow : hideEmpty && emptyRow(t.id)) continue;
      const small = !compactRow && (rowSize[t.id] ?? (usedTracks.has(t.id) ? "big" : "small")) === "small";
      const h = small ? SMALL_H : trackH(t.id, isMobile);
      out.push({ track: t, y, h, small });
      y += h;
    }
    return out;
  }, [project.tracks, trackOrder, rowSize, usedTracks, hideEmpty, emptyRow, compactRow, isMobile]);
  const tracksH = rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : 0;
  const plan = useMemo(() => beatPlan(project, assets), [project, assets]);

  const byTrack = useMemo(() => {
    const m = new Map<string, Clip[]>();
    for (const c of project.clips) {
      let l = m.get(c.trackId);
      if (!l) m.set(c.trackId, (l = []));
      l.push(c);
    }
    return m;
  }, [project.clips]);

  /* -------------------------- coordinates -------------------------- */
  const timeAt = useCallback(
    (clientX: number) => {
      const r = content.current!.getBoundingClientRect();
      return Math.max(0, (clientX - r.left - X0) / zoom);
    },
    [zoom, X0],
  );
  const rowAt = useCallback(
    (clientY: number) => {
      const r = content.current!.getBoundingClientRect();
      const y = clientY - r.top;
      return rows.find((row) => y >= row.y && y < row.y + row.h) ?? null;
    },
    [rows],
  );

  const snapT = useCallback(
    (t: number, exclude: Set<string>) => {
      if (!snapping) return t;
      const pts = snapPoints({ beats: beats.map((b) => b.t), clips: project.clips, playhead: useEditor.getState().time, excludeIds: exclude, useBeats: true, useClips: true });
      return snap(t, pts, 8 / zoom).t;
    },
    [snapping, beats, project.clips, zoom],
  );

  /* -------------------------- drag handling -------------------------- */
  /** Where the finger or mouse is, so the drag goes on while the timeline scrolls under it. */
  const pointer = useRef<DragPoint>({ clientX: 0, clientY: 0, altKey: false });
  /** Where the drag began: only a move towards an edge scrolls, not a grab that starts near one. */
  const pressX = useRef(0);
  const grab = (e: React.PointerEvent) => {
    pointer.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
    pressX.current = e.clientX;
  };
  const moveRef = useRef<(e: DragPoint) => void>(() => {});
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: DragPoint) => {
      const d = dragRef.current;
      if (!d) return;
      pointer.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
      const st = useEditor.getState();
      /** Seconds the finger moved along the reel, counting what the timeline scrolled meanwhile. */
      const moved = (x0: number, scroll0: number) => (e.clientX - x0 + (scroller.current?.scrollLeft ?? scroll0) - scroll0) / zoom;
      if (d.kind === "scrub") return st.setTime(timeAt(e.clientX));
      if (d.kind === "move") {
        const p = st.project!;
        const prim = p.clips.find((c) => c.id === d.primary)!;
        let dt = moved(d.x0, d.scroll0);
        if (!d.moved && Math.abs(e.clientX - d.x0) <= 3 && Math.abs(e.clientY - d.y0) <= 3) return;
        const exclude = new Set(d.ids);
        const s0 = d.starts[prim.id];
        const sStart = snapT(s0 + dt, exclude);
        const sEnd = snapT(s0 + dt + prim.duration, exclude);
        const dS = Math.abs(sStart - (s0 + dt));
        const dE = Math.abs(sEnd - (s0 + dt + prim.duration));
        if (sStart !== s0 + dt && (dS <= dE || sEnd === s0 + dt + prim.duration)) dt = sStart - s0;
        else if (sEnd !== s0 + dt + prim.duration) dt = sEnd - prim.duration - s0;
        dt = Math.max(dt, -Math.min(...d.ids.map((id) => d.starts[id])));
        // Vertical move to a compatible track (single clip only).
        let trackId: string | null = null;
        const row = rowAt(e.clientY);
        const fromTrack = p.tracks.find((t) => t.id === prim.trackId)!;
        if (d.ids.length === 1 && row && row.track.id !== prim.trackId && row.track.kind === fromTrack.kind && !row.track.locked && (fromTrack.kind !== "fx" || fxHome(prim) === fxHome(row.track.id))) trackId = row.track.id;
        // Alt-drop onto another main-track clip swaps content but keeps the beat slots.
        let swapTarget: string | null = null;
        if (e.altKey && prim.type === "media") {
          const t = timeAt(e.clientX);
          const target = p.clips.find((c) => c.trackId === prim.trackId && c.id !== prim.id && c.type === "media" && t >= c.start && t < c.start + c.duration && !c.locked);
          swapTarget = target?.id ?? null;
        }
        setDrag({ ...d, dt, trackId, moved: true, alt: e.altKey, swapTarget });
      } else if (d.kind === "trim") {
        const orig = d.from.find((c) => c.id === d.id)!;
        const edge0 = d.edge === "start" ? orig.start : orig.start + orig.duration;
        let by = moved(d.x0, d.scroll0);
        // On the main row the cut itself finds its beat (see trimClips); other rows snap here, not
        // to the playhead, which follows the edge.
        if (snapping && !isMainMedia(orig)) {
          const pts = snapPoints({ beats: beats.map((b) => b.t), clips: d.from, playhead: d.line0, excludeIds: new Set(d.ids), useBeats: true, useClips: true });
          by = snap(edge0 + by, pts, 8 / zoom).t - edge0;
        }
        if (Math.abs(by - d.by) < 1e-4) return;
        cmd.trimTo(d.from, d.ids, d.edge, by);
        // The preview shows the picture at the edge: the clip's new first or last frame.
        const now = useEditor.getState().project!.clips.find((c) => c.id === d.id);
        if (now) st.setTime(d.edge === "start" ? now.start : Math.max(now.start, now.start + now.duration - 1 / 30));
        setDrag({ ...d, by });
      } else if (d.kind === "marquee") {
        const cr = content.current!.getBoundingClientRect();
        setDrag({ ...d, x1: e.clientX, y1: e.clientY, cx1: e.clientX - cr.left, cy1: e.clientY - cr.top });
        const from = Math.max(0, (d.cx0 - X0) / zoom);
        const t0 = Math.min(from, timeAt(e.clientX));
        const t1 = Math.max(from, timeAt(e.clientX));
        const r = content.current!.getBoundingClientRect();
        const y0 = Math.min(d.y0, e.clientY) - r.top;
        const y1 = Math.max(d.y0, e.clientY) - r.top;
        const tracksHit = rows.filter((row) => row.y < y1 && row.y + row.h > y0).map((row) => row.track.id);
        const ids = st.project!.clips.filter((c) => tracksHit.includes(c.trackId) && c.start < t1 && c.start + c.duration > t0).map((c) => c.id);
        st.set({ selection: d.additive ? [...new Set([...d.base, ...ids])] : ids });
      } else if (d.kind === "beat") {
        const t = Math.max(0, d.t0 + moved(d.x0, d.scroll0));
        setDrag({ ...d, t, moved: true });
      } else if (d.kind === "row") {
        const row = rowAt(e.clientY);
        if (row && row.track.id !== d.overId) setDrag({ ...d, overId: row.track.id });
      }
    };
    const onUp = () => {
      const d = dragRef.current;
      armed.current = false;
      setDrag(null);
      if (!d) return;
      const st = useEditor.getState();
      if (d.kind === "move" && d.held && !d.moved) return selectMore(d.primary);
      if (d.kind === "move" && d.moved) {
        dragMoved.current = true;
        if (d.held && !d.ids.every((id) => st.selection.includes(id))) st.select(d.ids);
      }
      if (d.kind === "row") {
        if (d.overId && d.overId !== d.id) {
          putRowAt(st.project!.tracks, d.id, d.overId);
        }
        return;
      }
      if (d.kind === "move" && d.moved) {
        if (d.alt && d.swapTarget) {
          st.setClips((clips) => swapContent(clips, d.primary, d.swapTarget!));
          return;
        }
        if (Math.abs(d.dt) < 1e-4 && !d.trackId) return;
        // Main row: the drop picks a new place in the order; the clips stay back to back on the beats.
        const p = st.project!;
        const isMain = (id: string) => p.clips.some((c) => c.id === id && isMainMedia(c));
        if (!d.trackId && d.ids.every(isMain)) {
          const prim = p.clips.find((c) => c.id === d.primary)!;
          const centre = d.starts[prim.id] + d.dt + prim.duration / 2;
          const index = p.clips.filter((c) => isMain(c.id) && !d.ids.includes(c.id) && c.start + c.duration / 2 < centre).length;
          cmd.reorderMain(d.ids, index);
          return;
        }
        st.setClips((clips) => {
          let out = clips;
          // Move in an order that doesn't let moved clips overwrite each other.
          const order = [...d.ids].sort((a, b) => (d.dt > 0 ? d.starts[b] - d.starts[a] : d.starts[a] - d.starts[b]));
          for (const id of order) out = moveClip(out, id, d.starts[id] + d.dt, d.trackId ?? undefined);
          return withTalk(clips, out, { how: "ends" });
        });
      } else if (d.kind === "trim") {
        dragMoved.current = true;
        cmd.endTrim(d.from, d.ids, d.edge);
      } else if (d.kind === "beat" && d.moved) {
        const songT = songTimeAt(st.project!, d.t);
        st.update((p) => {
          const b = p.beats.find((x) => x.id === baseBeatId(d.id));
          if (b) {
            b.time = songT;
            b.manual = true;
            b.locked = true;
          }
          p.beats.sort((a, b2) => a.time - b2.time);
        });
      }
    };
    const onCancel = () => {
      if (dragRef.current?.kind === "trim") useEditor.getState().cancelTx();
      armed.current = false;
      setDrag(null);
    };
    moveRef.current = onMove;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectMore only reads refs and the store
  }, [drag, zoom, rows, snapT, snapping, beats, timeAt, rowAt, songOffset, X0]);

  /* Held near the left or right edge, a drag scrolls the timeline: the nearer, the faster. */
  const scrolls = drag != null && drag.kind !== "row" && (drag.kind !== "move" || drag.moved);
  useEffect(() => {
    if (!scrolls) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const el = scroller.current;
      if (el) {
        const r = el.getBoundingClientRect();
        const x = pointer.current.clientX;
        const near = (d: number) => Math.min(1, Math.max(0, 1 - d / EDGE_PX));
        const towards = x - pressX.current;
        const speed = towards > 8 ? near(r.right - x) : towards < -8 ? -near(x - r.left - HEADER_W) : 0;
        const was = el.scrollLeft;
        if (speed) el.scrollLeft = was + speed * EDGE_SPEED * Math.min(0.15, (now - last) / 1000);
        if (el.scrollLeft !== was) moveRef.current(pointer.current);
      }
      last = now;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [scrolls, HEADER_W]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, left: el.scrollLeft, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* -------------------------- zoom & autoscroll -------------------------- */
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const st = useEditor.getState();
      const r = el.getBoundingClientRect();
      const mouseT = (e.clientX - r.left - HEADER_W + el.scrollLeft) / st.zoom;
      const z = Math.max(8, Math.min(600, st.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      st.set({ zoom: z });
      if (isMobile) return; // the line keeps its moment (see "The line in the middle")
      requestAnimationFrame(() => (el.scrollLeft = mouseT * z - (e.clientX - r.left - HEADER_W)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    // Two-finger pinch zooms the timeline (the page itself doesn't zoom here): on a phone around the
    // line, on a wide touch screen around the fingers.
    let pinch: { d: number; z: number; t: number } | null = null;
    const touchInfo = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      const r = el.getBoundingClientRect();
      const cx = (a.clientX + b.clientX) / 2 - r.left - HEADER_W;
      return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), cx };
    };
    const onTouchStart = (e: TouchEvent) => {
      // A finger on the timeline stops the playing: from here the finger moves the reel.
      if (isMobile && useEditor.getState().playing) useEditor.getState().setPlaying(false);
      if (e.touches.length !== 2) return;
      cancelPress();
      const { d, cx } = touchInfo(e);
      const z = useEditor.getState().zoom;
      pinch = { d, z, t: (cx + el.scrollLeft) / z };
    };
    const onTouchMove = (e: TouchEvent) => {
      // A held clip follows the finger; the timeline stays.
      if (armed.current && e.cancelable) e.preventDefault();
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const { d, cx } = touchInfo(e);
      const z = Math.max(8, Math.min(600, pinch.z * (d / Math.max(1, pinch.d))));
      useEditor.getState().set({ zoom: z });
      if (isMobile) return;
      const t = pinch.t;
      requestAnimationFrame(() => (el.scrollLeft = t * z - cx));
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [HEADER_W, isMobile]);

  /* ----------------------- phone: the line in the middle ----------------------- */
  /** The scroll place set by the app itself: another place means a finger moved the timeline. */
  const placed = useRef(0);
  /** The time is being set from the scroll, so it must not scroll back. */
  const fromFinger = useRef(false);
  const place = useCallback((time: number) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = time * useEditor.getState().zoom;
    placed.current = el.scrollLeft;
  }, []);
  /** The time under the line becomes the reel's time. */
  const readLine = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    placed.current = el.scrollLeft;
    fromFinger.current = true;
    useEditor.getState().setTime(el.scrollLeft / useEditor.getState().zoom);
    fromFinger.current = false;
  }, []);
  // Zoomed, resized, or the reel got longer or shorter: the same moment stays under the line.
  const dragging = drag != null;
  const wasDragging = useRef(false);
  useLayoutEffect(() => {
    if (!isMobile || dragging) {
      wasDragging.current = dragging;
      return;
    }
    // After a trim or a move nothing jumps: the line stays where it is and takes the time under it.
    if (wasDragging.current) readLine();
    else place(useEditor.getState().time);
    wasDragging.current = false;
  }, [isMobile, zoom, lead, end, dragging, place, readLine]);

  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        const el = scroller.current;
        if (!el || s.time === prev.time) return;
        if (isMobile) {
          if (!fromFinger.current && !dragRef.current) place(s.time);
          return;
        }
        const x = s.time * s.zoom;
        const viewW = el.clientWidth - HEADER_W;
        if (s.playing && (x > el.scrollLeft + viewW * 0.85 || x < el.scrollLeft)) el.scrollLeft = Math.max(0, x - viewW * 0.15);
      }),
    [HEADER_W, isMobile, place],
  );

  // Coming back to the timeline: same scroll as before. Only if the white line moved meanwhile
  // (e.g. an edit preview played) and is now out of view, centre it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const st = useEditor.getState();
    const viewW = el.clientWidth - HEADER_W;
    const x = st.time * st.zoom;
    const saved = savedScroll?.projectId === project.id ? savedScroll : null;
    if (saved) el.scrollTop = saved.top;
    if (isMobile) place(st.time);
    const left = saved?.left ?? 0;
    const lineMoved = !saved || Math.abs(saved.time - st.time) > 0.01;
    if (!isMobile) el.scrollLeft = !lineMoved || (x >= left && x <= left + viewW) ? left : Math.max(0, x - viewW / 2);
    setView({ w: el.clientWidth, left: el.scrollLeft, h: el.clientHeight });
    const id = project.id;
    return () => {
      // The timeline closes (Media & style / Edit opened): note where the white line is now; the
      // scroll position itself is kept by onScroll.
      const time = useEditor.getState().time;
      savedScroll = savedScroll?.projectId === id ? { ...savedScroll, time } : { projectId: id, left: 0, top: 0, time };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the timeline opens
  }, []);

  /* -------------------------- event starters -------------------------- */
  const startClipDrag = (e: React.PointerEvent, clip: Clip, mode: "move" | "start" | "end") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setMenu(null);
    const st = useEditor.getState();
    lastPointer.current = e.pointerType;
    dragMoved.current = false;
    // A finger: a swipe scrolls, a tap selects (onClipTap), a hold picks the clip up (longPress).
    if (e.pointerType === "touch" && mode === "move") {
      longFired.current = null;
      return startPress(e, () => longPress(clip.id));
    }
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    let sel = st.selection;
    if (additive) {
      st.select([clip.id], true);
      sel = useEditor.getState().selection;
    } else if (!sel.includes(clip.id)) {
      st.select([clip.id]);
      sel = [clip.id];
    }
    const track = project.tracks.find((t) => t.id === clip.trackId);
    if (clip.locked || track?.locked) return;
    grab(e);
    const scroll0 = scroller.current?.scrollLeft ?? 0;
    if (mode === "move") {
      const ids = sel.filter((id) => {
        const c = project.clips.find((x) => x.id === id);
        return c && !c.locked && !project.tracks.find((t) => t.id === c.trackId)?.locked;
      });
      const starts: Record<string, number> = {};
      for (const id of ids) starts[id] = project.clips.find((c) => c.id === id)!.start;
      setDrag({ kind: "move", ids, primary: clip.id, x0: e.clientX, y0: e.clientY, scroll0, starts, dt: 0, trackId: null, moved: false, alt: e.altKey, swapTarget: null, held: false });
    } else {
      const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id));
      // Several clips selected: the same edge of each one moves along.
      const ids = project.clips.filter((c) => sel.includes(c.id) && !c.locked && !locked.has(c.trackId)).map((c) => c.id);
      st.setPlaying(false);
      st.begin();
      setDrag({ kind: "trim", id: clip.id, ids, edge: mode, x0: e.clientX, scroll0, from: project.clips, line0: st.time, by: 0 });
    }
  };

  const onLaneDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setMenu(null);
    // On touch an empty-lane swipe scrolls; a tap there clears the selection (see onEmptyTap).
    if (e.pointerType === "touch") return;
    const st = useEditor.getState();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!additive) st.set({ selection: [], selectedBeats: [] });
    const cr = content.current!.getBoundingClientRect();
    const cx = e.clientX - cr.left;
    const cy = e.clientY - cr.top;
    grab(e);
    setDrag({ kind: "marquee", x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, cx0: cx, cy0: cy, cx1: cx, cy1: cy, additive, base: st.selection });
  };

  /** A finger tap anywhere on the timeline but on a clip, a button or a row's name: nothing is selected, the tools close. */
  const onEmptyTap = (e: React.MouseEvent) => {
    if ((e.nativeEvent as PointerEvent).pointerType !== "touch" || dragMoved.current) return;
    if ((e.target as HTMLElement).closest("[data-clip],[data-trim-handle],[data-beat],[data-row-head],button")) return;
    const st = useEditor.getState();
    if (st.selection.length || st.selectedBeats.length) st.set({ selection: [], selectedBeats: [], tool: null });
  };

  const startScrub = (e: React.PointerEvent) => {
    grab(e);
    setDrag({ kind: "scrub" });
  };

  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (isMobile && e.pointerType === "touch")) return;
    useEditor.getState().setTime(timeAt(e.clientX));
    if (!isMobile) startScrub(e);
  };

  /* -------------------------- drop from media bin -------------------------- */
  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("application/x-reel-asset")) return;
    e.preventDefault();
    const row = rowAt(e.clientY);
    if (row) setDropHint({ trackId: row.track.id, t: snapT(timeAt(e.clientX), new Set()) });
  };
  const onDrop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData("application/x-reel-asset");
    setDropHint(null);
    if (!id) return;
    e.preventDefault();
    const st = useEditor.getState();
    const asset = st.assets[id];
    if (!asset || asset.status !== "ready") return st.notify("That file is still processing");
    const row = rowAt(e.clientY);
    const t = snapT(timeAt(e.clientX), new Set());
    const wantKind = asset.kind === "audio" ? "audio" : "video";
    // Dropping a photo/video onto an existing clip replaces its content but keeps the beat slot.
    if (row && wantKind === "video" && row.track.kind === "video") {
      const target = project.clips.find((c) => c.trackId === row.track.id && c.type === "media" && t >= c.start && t < c.start + c.duration);
      if (target && !target.locked) {
        cmd.replaceMediaOf(target.id, asset);
        st.select([target.id]);
        return;
      }
    }
    const trackId = row && row.track.kind === wantKind && !row.track.locked ? row.track.id : asset.kind === "audio" ? TRACK_IDS.audio2 : TRACK_IDS.main;
    cmd.insertAsset(asset, t, trackId);
  };

  /* -------------------------- render -------------------------- */
  const { major, minor } = niceStep(zoom);
  const viewport = view.w;
  const scrollLeft = view.left;
  const visibleRange: [number, number] = [Math.max(0, (scrollLeft - lead - 200) / zoom), (scrollLeft + viewport + 200) / zoom];

  const sel = new Set(selection);
  const marquee =
    drag?.kind === "marquee" ? { left: Math.min(drag.cx0, drag.cx1), top: Math.min(drag.cy0, drag.cy1), width: Math.abs(drag.cx1 - drag.cx0), height: Math.abs(drag.cy1 - drag.cy0) } : null;

  const trimmed = drag?.kind === "trim" ? project.clips.find((c) => c.id === drag.id) : undefined;
  const standing = drag?.kind === "trim" && drag.edge === "start" && drag.by && trimmed && isMainMedia(trimmed) ? new Map(drag.from.map((c) => [c.id, c])) : null;
  const displayClip = (c: Clip): Clip => {
    if (!drag) return c;
    if (drag.kind === "move" && drag.ids.includes(c.id) && drag.moved && !drag.swapTarget) return { ...c, start: drag.starts[c.id] + drag.dt, trackId: drag.trackId ?? c.trackId };
    // A main-row clip's start edge stays under the finger and everything else stands still until it
    // is let go; then the clip and the ones after it move up.
    const was = standing?.get(c.id);
    if (drag.kind !== "trim" || !was) return c;
    return drag.ids.includes(c.id) ? { ...c, start: was.start + was.duration - c.duration } : was;
  };
  /** Clips being dragged stay drawn even when scrolled out of view, so the finger keeps hold of them. */
  const held = new Set(drag?.kind === "move" || drag?.kind === "trim" ? drag.ids : []);

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-line bg-panel">
      {!isMobile && <Toolbar viewport={viewport} rippleDelete={rippleDelete} />}
      {isMobile && multi && !compact && <SelectionBar />}
      <div className="relative flex min-h-0 flex-1 flex-col">
      {drag?.kind === "trim" && trimmed && <TrimBadge clip={trimmed} before={drag.from.find((c) => c.id === drag.id)!} count={drag.ids.length} />}
      <div
        ref={scroller}
        className={cn("relative min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto", isMobile && "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden")}
        onPointerDownCapture={() => void (dragMoved.current = false)}
        onClick={onEmptyTap}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (isMobile && !dragRef.current && !useEditor.getState().playing && Math.abs(el.scrollLeft - placed.current) > 0.6) readLine();
          setView({ w: el.clientWidth, left: el.scrollLeft, h: el.clientHeight });
          savedScroll = { projectId: project.id, left: el.scrollLeft, top: el.scrollTop, time: useEditor.getState().time };
        }}
        onDragOver={onDragOver}
        onDragLeave={() => setDropHint(null)}
        onDrop={onDrop}
      >
        <div ref={content} className="no-select relative flex flex-col" style={{ width: X0 + contentW + tail, minHeight: compact ? undefined : Math.max(view.h, tracksH + BEAT_H + RULER_H) }}>
          {/* Beat grid behind tracks */}
          <svg className="pointer-events-none absolute" style={{ left: X0, top: 0, width: contentW, height: tracksH }}>
            {beats
              .filter((b) => b.t >= visibleRange[0] && b.t <= visibleRange[1] && (b.downbeat || zoom > 40))
              .map((b) => (
                <line key={b.id} x1={b.t * zoom} x2={b.t * zoom} y1={0} y2="100%" stroke={b.downbeat ? "#f5c54226" : "#ffffff0d"} strokeWidth={1} />
              ))}
          </svg>

          {/* Tracks */}
          {rows.map(({ track, h, small }) => (
            <div
              key={track.id}
              data-row={track.id}
              data-row-small={small ? "1" : "0"}
              className={cn("flex shrink-0", drag?.kind === "row" && drag.id === track.id && "opacity-50", drag?.kind === "row" && drag.overId === track.id && drag.id !== track.id && "ring-2 ring-inset ring-accent")}
              style={{ height: h }}
            >
              <TrackHeader
                track={track}
                h={h}
                small={small}
                index={rows.findIndex((r) => r.track.id === track.id)}
                count={rows.length}
                onGrip={() => setDrag({ kind: "row", id: track.id, overId: track.id })}
                onSelectRow={() => selectRow(track.id)}
                onMove={(dir) => {
                  const next = rows[rows.findIndex((r) => r.track.id === track.id) + dir];
                  if (next) putRowAt(project.tracks, track.id, next.track.id);
                }}
              />
              <div
                style={{ marginLeft: lead }}
                className={cn("relative isolate flex-1 border-b border-line/70", track.id === TRACK_IDS.main ? "bg-[#ffffff05]" : "", dropHint?.trackId === track.id && "bg-accent/10")}
                onPointerDown={onLaneDown}
                onDoubleClick={(e) => track.kind === "text" && (useEditor.getState().setTime(timeAt(e.clientX)), cmd.addText())}
              >
                {(byTrack.get(track.id) ?? [])
                  .map(displayClip)
                  .filter((c) => held.has(c.id) || (c.start <= visibleRange[1] && c.start + c.duration >= visibleRange[0]))
                  .map((c) => (
                    <Fragment key={c.id}>
                    <ClipView
                      clip={c}
                      asset={c.assetId ? assets[c.assetId] : undefined}
                      zoom={zoom}
                      h={h}
                      selected={sel.has(c.id)}
                      multi={multi}
                      trackLocked={track.locked}
                      swapTarget={drag?.kind === "move" && drag.swapTarget === c.id}
                      onDown={startClipDrag}
                      onTap={onClipTap}
                      onMenu={(e) => {
                        e.preventDefault();
                        // A finger long-press picks the clip up instead (see startPress).
                        if (lastPointer.current === "touch") {
                          if (press.current) longPress(c.id);
                          return;
                        }
                        if (!sel.has(c.id)) useEditor.getState().select([c.id]);
                        setMenu({ x: e.clientX, y: e.clientY, clipId: c.id });
                      }}
                    />
                    {sel.has(c.id) && !multi && !c.locked && !track.locked && <TrimHandles clip={c} zoom={zoom} h={h} room={lead} next={sel.size > 1 ? selectedNextTo(byTrack.get(track.id) ?? [], c, sel) : NO_NEXT} onDown={startClipDrag} />}
                    </Fragment>
                  ))}
                {track.id === TRACK_IDS.main && !small && !drag && !multi && <CutButtons clips={byTrack.get(track.id) ?? []} zoom={zoom} h={h} range={visibleRange} skip={isMobile ? sel : NONE} phone={isMobile} />}
                {drag?.kind === "move" && drag.trackId === track.id && <div className="pointer-events-none absolute inset-0 bg-accent/10 ring-1 ring-inset ring-accent/40" />}
                {dropHint?.trackId === track.id && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent" style={{ left: dropHint.t * zoom }} />}
              </div>
            </div>
          ))}

          {isMobile && !compact && empties > 0 && (
            <div className="flex shrink-0 border-b border-line/70">
              <button
                type="button"
                data-empty-rows={hideEmpty ? "hidden" : "shown"}
                onClick={() => usePrefs.getState().set({ showEmptyRows: hideEmpty })}
                className="sticky left-0 px-2 py-1 text-[10px] text-faint"
              >
                {hideEmpty ? `Show ${empties} empty row${empties > 1 ? "s" : ""}` : "Hide empty rows"}
              </button>
            </div>
          )}
          <div className="flex-1" />
          {!compact && (
          <>
          {/* Beat lane */}
          <div data-beat-row className="sticky z-20 flex shrink-0 bg-panel" style={{ height: BEAT_H, bottom: RULER_H }}>
            <div
              data-row-head
              className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-t border-line bg-panel px-2"
              style={{ width: HEADER_W }}
              title={plan ? `${plan.beats} beats · ${plan.shots} shots${project.analysis ? ` · ${Math.round(project.analysis.bpm)} BPM` : ""}` : undefined}
            >
              {!isMobile && <Music2 size={12} className="shrink-0 text-beat" />}
              <span className="min-w-0 leading-tight">
                <span className="block text-[11px] font-medium">Beats</span>
                {plan && (
                  <span data-beat-count className="block truncate text-[9px] tabular-nums text-faint">
                    {plan.beats} · {plan.shots} shots
                  </span>
                )}
              </span>
              {project.analysis && !isMobile && <span className="ml-auto text-[10px] tabular-nums text-faint">{Math.round(project.analysis.bpm)} BPM</span>}
            </div>
            <div className="shrink-0" style={{ width: lead }} />
            <BeatLane
              phone={isMobile}
              project={project}
              beats={beats}
              zoom={zoom}
              songOffset={songOffset}
              selectedBeats={selectedBeats}
              range={visibleRange}
              dragBeat={drag?.kind === "beat" ? { id: drag.id, t: drag.t } : null}
              onBeatDown={(e, b) => {
                e.stopPropagation();
                const st = useEditor.getState();
                const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                const id = baseBeatId(b.id);
                const pick = () => {
                  st.set({ selectedBeats: additive ? [...new Set([...st.selectedBeats, id])] : [id], selection: [] });
                  setDrag({ kind: "beat", id: b.id, x0: pointer.current.clientX, scroll0: scroller.current?.scrollLeft ?? 0, t0: b.t, t: b.t, moved: false });
                };
                // A finger swipes over the beats; hold one to pick it up.
                if (e.pointerType === "touch")
                  return startPress(e, () => {
                    cancelPress();
                    armed.current = true;
                    navigator.vibrate?.(15);
                    pick();
                  });
                grab(e);
                pick();
              }}
              onBeatTap={(b) => useEditor.getState().set({ selectedBeats: [baseBeatId(b.id)], selection: [] })}
              onAdd={(t) => {
                const songT = songTimeAt(project, t);
                useEditor.getState().update((d) => {
                  d.beats.push({ id: `beat_${Date.now().toString(36)}`, time: songT, strength: 0.8, downbeat: false, locked: true, manual: true });
                  d.beats.sort((a, b) => a.time - b.time);
                });
              }}
              onSection={(a, b) => {
                const st = useEditor.getState();
                const same = st.range && Math.abs(st.range[0] - a) < 0.01 && Math.abs(st.range[1] - b) < 0.01;
                st.set({ range: same ? null : [a, b] });
              }}
            />
          </div>

          {/* Ruler */}
          <div data-time-row className="sticky bottom-0 z-20 flex shrink-0" style={{ height: RULER_H }}>
            <div data-row-head className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-t border-line bg-panel px-2 text-[9px] font-semibold uppercase tracking-wider text-faint" style={{ width: HEADER_W }}>
              Time
            </div>
            <div className="shrink-0 border-t border-line bg-panel-2" style={{ width: lead }} />
            <div className={cn("relative flex-1 border-t border-line bg-panel-2", !isMobile && "cursor-col-resize touch-none")} onPointerDown={onRulerDown}>
              <Ruler zoom={zoom} major={major} minor={minor} from={visibleRange[0]} to={isMobile ? visibleRange[1] : Math.min(visibleRange[1], contentW / zoom)} />
              {range && <div className="absolute inset-y-0 bg-accent/20 ring-1 ring-inset ring-accent/60" style={{ left: range[0] * zoom, width: (range[1] - range[0]) * zoom }} />}
              {!isMobile && <PlayheadHandle zoom={zoom} onDown={startScrub} />}
            </div>
          </div>
          </>
          )}

          {marquee && <div className="pointer-events-none absolute z-30 border border-accent bg-accent/10" style={marquee} />}
          {!isMobile && <Playhead zoom={zoom} />}
        </div>
      </div>
      {/* Phone: the line itself never moves. While an edge is dragged the preview shows that edge instead. */}
      {isMobile && drag?.kind !== "trim" && (
        <div data-playhead="middle" className="pointer-events-none absolute inset-y-0 z-30 -ml-px w-0.5 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.9)]" style={{ left: X0 }}>
          <span className="absolute -left-[3px] top-0 h-2 w-2 rounded-full bg-white" />
        </div>
      )}
      </div>
      {menu && <ClipMenu x={menu.x} y={menu.y} clipId={menu.clipId} onClose={() => setMenu(null)} onSelectRow={selectRow} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const Ruler = memo(function Ruler({ zoom, major, minor, from, to }: { zoom: number; major: number; minor: number; from: number; to: number }) {
  const ticks: React.ReactNode[] = [];
  const start = Math.floor(from / minor) * minor;
  for (let t = start; t <= to; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const x = t * zoom;
    ticks.push(
      <div key={t.toFixed(3)} className="absolute bottom-0" style={{ left: x }}>
        <div className={cn("w-px", isMajor ? "h-2.5 bg-muted/70" : "h-1.5 bg-line-2")} />
        {isMajor && <span className="absolute -top-[13px] left-1 whitespace-nowrap text-[10px] tabular-nums text-muted">{fmtRuler(t, major)}</span>}
      </div>,
    );
  }
  return <>{ticks}</>;
});

/** The blue line through every row. Its handle lives in the time row at the bottom. */
function Playhead({ zoom }: { zoom: number }) {
  const HEADER_W = useHeaderW();
  const time = useEditor((s) => s.time);
  return (
    <div data-playhead className="pointer-events-none absolute inset-y-0 z-30" style={{ left: HEADER_W + time * zoom }}>
      <div className="absolute inset-y-0 left-0 w-px bg-accent shadow-[0_0_6px] shadow-accent" />
    </div>
  );
}

/** Handle of the blue line, pointing up from the bottom time row: drag it to move through the reel. */
function PlayheadHandle({ zoom, onDown }: { zoom: number; onDown: (e: React.PointerEvent) => void }) {
  const time = useEditor((s) => s.time);
  return (
    <div
      data-playhead-handle
      className="absolute bottom-[2px] z-10 -ml-[8px] h-[16px] w-[17px] cursor-col-resize touch-none rounded-sm bg-accent [clip-path:polygon(50%_0,100%_40%,100%_100%,0_100%,0_40%)]"
      style={{ left: time * zoom }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onDown(e);
      }}
    />
  );
}

function BeatLane({
  phone,
  project,
  beats,
  zoom,
  songOffset,
  selectedBeats,
  range,
  dragBeat,
  onBeatDown,
  onBeatTap,
  onAdd,
  onSection,
}: {
  phone: boolean;
  project: Project;
  beats: TimelineBeat[];
  zoom: number;
  songOffset: number;
  selectedBeats: string[];
  range: [number, number];
  dragBeat: { id: string; t: number } | null;
  onBeatDown: (e: React.PointerEvent, b: TimelineBeat) => void;
  onBeatTap: (b: TimelineBeat) => void;
  onAdd: (t: number) => void;
  onSection: (a: number, b: number) => void;
}) {
  const sections = project.analysis?.sections ?? [];
  const buildUps = useMemo(() => findBuildUps(project.analysis), [project.analysis]);
  const energy = project.analysis?.energy;
  const status = project.analysisStatus;
  const lane = useRef<HTMLDivElement>(null);
  // Nothing of the song is drawn before its clip starts (like its beats), e.g. under the talk that opens an "Ask ChatGPT" reel.
  const from = Math.max(0, songPlacements(project)[0].lo);

  // Energy curve (song time → timeline).
  const energyPath = useMemo(() => {
    if (!energy?.values.length) return "";
    const hop = energy.hop;
    const pts: string[] = [];
    const t0 = Math.max(0, Math.max(from, range[0]) - songOffset);
    const t1 = range[1] - songOffset;
    const i0 = Math.max(0, Math.floor(t0 / hop));
    const i1 = Math.min(energy.values.length - 1, Math.ceil(t1 / hop));
    const step = Math.max(1, Math.floor(1 / (hop * zoom) * 2));
    for (let i = i0; i <= i1; i += step) pts.push(`${((i * hop + songOffset) * zoom).toFixed(1)},${(BEAT_H - 2 - energy.values[i] * (BEAT_H - 12)).toFixed(1)}`);
    return pts.length > 1 ? `M${pts.join("L")}` : "";
  }, [energy, range, songOffset, zoom, from]);

  return (
    <div
      ref={lane}
      className="relative flex-1 border-b border-line bg-[#0e0e13]"
      onDoubleClick={(e) => {
        const r = lane.current!.getBoundingClientRect();
        onAdd((e.clientX - r.left) / zoom);
      }}
    >
      {status === "pending" && <div className="absolute inset-0 flex items-center px-3 text-[11px] text-muted animate-pulse-soft">Detecting beats…</div>}
      {status === "error" && <div className="absolute inset-0 flex items-center px-3 text-[11px] text-bad">Beat analysis failed — see Music panel</div>}
      {status === "none" && !project.audioAssetId && <div className="absolute inset-0 flex items-center px-3 text-[11px] text-faint">Add music to see beats</div>}
      {sections.map((s, i) => {
        const a = Math.max(from, s.start + songOffset);
        const b = s.end + songOffset;
        if (b <= from || b < range[0] || a > range[1]) return null;
        return (
          <Tip key={i} label={`${s.label} · click to select for “Regenerate section”`}>
            <button
              type="button"
              data-section={s.label}
              onClick={() => onSection(a, b)}
              className="absolute top-0 h-[7px] overflow-hidden rounded-b-sm opacity-80 transition-opacity hover:opacity-100"
              style={{ left: a * zoom + 1, width: Math.max(2, (b - a) * zoom - 2), background: SECTION_COLORS[s.label] ?? "#555" }}
            >
              <span className="sr-only">{s.label}</span>
            </button>
          </Tip>
        );
      })}
      {sections.map((s, i) => {
        const a = Math.max(from, s.start + songOffset);
        if ((s.end + songOffset) * zoom - a * zoom < 40 || a > range[1]) return null;
        return (
          <span key={`l${i}`} className="pointer-events-none absolute top-[8px] text-[9px] font-semibold uppercase tracking-wide" style={{ left: a * zoom + 4, color: SECTION_COLORS[s.label] ?? "#888" }}>
            {s.label}
          </span>
        );
      })}
      {buildUps.map((b, i) => {
        const a = Math.max(from, b.start + songOffset);
        const e = b.end + songOffset;
        if (e <= from || e < range[0] || a > range[1]) return null;
        return (
          <Tip key={`bu${i}`} label={`Build-up (${b.kind === "roll" ? "drum roll" : "rising"}) · tap to shake + zoom this part until the drop`}>
            <button
              type="button"
              data-buildup={i}
              onClick={(ev) => {
                ev.stopPropagation();
                cmd.addBuildUp(a, e);
                useEditor.getState().notify("Shake + zoom added over this build-up, with a punch on the drop. Undo removes it.", "ok");
              }}
              className="absolute bottom-0 top-[7px] rounded-sm border-2 border-[#fb923c] opacity-80 hover:opacity-100"
              style={{
                left: a * zoom,
                width: Math.max(4, (e - a) * zoom),
                // Stripes, so it does not look like the orange "drop" section bar above it.
                background: "repeating-linear-gradient(135deg, rgba(251,146,60,0.45) 0 5px, rgba(251,146,60,0.08) 5px 10px)",
              }}
            >
              <span className="sr-only">Build-up</span>
            </button>
          </Tip>
        );
      })}
      {energyPath && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <path d={energyPath} fill="none" stroke="#f5c54240" strokeWidth={1.2} />
        </svg>
      )}
      {beats
        .filter((b) => b.t >= range[0] && b.t <= range[1])
        .map((b) => {
          const t = dragBeat?.id === b.id ? dragBeat.t : b.t;
          // A song used more than once on the music row: each copy of a beat is the song's own beat.
          const selected = selectedBeats.includes(baseBeatId(b.id));
          return (
            <div
              key={b.id}
              onPointerDown={(e) => onBeatDown(e, b)}
              onClick={() => phone && onBeatTap(b)}
              data-beat=""
              data-bass={b.bass ? "" : undefined}
              data-inst={b.inst}
              data-level={levelTier(b.level) ?? undefined}
              title={`${b.downbeat ? "Downbeat" : "Beat"}${b.inst ? ` · ${INST_LABEL[b.inst]}` : b.bass ? " · bass hit" : ""}${levelTier(b.level) ? ` · ${levelTier(b.level)}` : ""} · ${b.t.toFixed(2)}s${b.locked ? " · locked" : ""}${b.manual ? " · manual" : ""}`}
              className={cn("absolute bottom-0 -ml-[3px] w-[7px] cursor-ew-resize pointer-coarse:-ml-[8px] pointer-coarse:w-[17px]", !phone && "touch-none")}
              style={{ left: t * zoom, height: b.downbeat ? 18 : 11 }}
            >
              <div
                className={cn("mx-auto h-full rounded-t-sm", b.downbeat ? "w-[3px]" : "w-[2px]", selected ? "bg-accent-2" : b.locked ? "bg-[#ff6b9d]" : levelTier(b.level) ? "" : "bg-beat")}
                // Loudness: red = loud, yellow = medium, green = soft (songs analysed before: yellow as before).
                style={{
                  opacity: selected ? 1 : levelTier(b.level) ? 0.95 : 0.35 + b.strength * 0.65,
                  ...(!selected && !b.locked && levelTier(b.level) ? { backgroundColor: LEVEL_COLOR[levelTier(b.level)!] } : {}),
                }}
              />
              {/* Instrument: blue = kick / bass, pink = snare / clap, white = hi-hat. */}
              {(b.inst || b.bass) && (
                <div className="pointer-events-none absolute -top-[5px] left-1/2 h-[5px] w-[5px] -translate-x-1/2 rounded-full" style={{ backgroundColor: INST_COLOR[b.inst ?? "kick"] }} />
              )}
            </div>
          );
        })}
    </div>
  );
}

const INST_LABEL: Record<BeatInstrument, string> = { kick: "kick / bass", snare: "snare / clap", hat: "hi-hat" };
const INST_COLOR: Record<BeatInstrument, string> = Object.fromEntries(BEAT_GROUPS.slice(0, 3).map((g) => [g.id, g.color])) as Record<BeatInstrument, string>;
const LEVEL_COLOR: Record<"loud" | "medium" | "soft", string> = Object.fromEntries(BEAT_GROUPS.slice(3).map((g) => [g.id, g.color])) as Record<"loud" | "medium" | "soft", string>;

/** Make a row small or big (remembered on this device). */
function setRowSize(id: string, size: "small" | "big") {
  const p = usePrefs.getState();
  p.set({ rowSize: { ...p.rowSize, [id]: size } });
}

function TrackHeader({
  track,
  h,
  small: collapsed,
  index,
  count,
  onGrip,
  onMove,
  onSelectRow,
}: {
  track: Track;
  h: number;
  small: boolean;
  index: number;
  count: number;
  onGrip: () => void;
  onMove: (dir: -1 | 1) => void;
  onSelectRow: () => void;
}) {
  const clipCount = useEditor((s) => s.project?.clips.filter((c) => c.trackId === track.id).length ?? 0);
  const toggle = (k: "locked" | "muted" | "solo" | "hidden") =>
    useEditor.getState().update((d) => {
      const t = d.tracks.find((x) => x.id === track.id);
      if (t) t[k] = !t[k];
    });
  const color = track.kind === "audio" ? "bg-audio" : track.kind === "text" ? "bg-text" : track.kind === "fx" ? "bg-fx" : "bg-video";
  const small = h < 32;
  const HEADER_W = useHeaderW();
  const hasOrder = usePrefs((s) => s.trackOrder.length > 0);
  /** Hold and drag up or down to put the row somewhere else. */
  const grip = (
    <span
      data-row-grip
      aria-label={`Drag to move the ${track.name} row`}
      className="flex h-full shrink-0 cursor-grab touch-none items-center px-0.5 text-faint active:cursor-grabbing"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onGrip();
      }}
    >
      <GripVertical size={collapsed ? 9 : 12} />
    </span>
  );
  const layoutItems = [
    collapsed
      ? { label: "Make row bigger", icon: <ChevronsUpDown size={14} />, onSelect: () => setRowSize(track.id, "big") }
      : { label: "Make row small", icon: <ChevronsDownUp size={14} />, onSelect: () => setRowSize(track.id, "small") },
    ...(index > 0 ? [{ label: "Move row up", icon: <ArrowUp size={14} />, onSelect: () => onMove(-1) }] : []),
    ...(index < count - 1 ? [{ label: "Move row down", icon: <ArrowDown size={14} />, onSelect: () => onMove(1) }] : []),
    ...(hasOrder ? [{ label: "Reset row order", icon: <RefreshCw size={14} />, onSelect: () => usePrefs.getState().set({ trackOrder: [] }) }] : []),
  ];
  if (HEADER_W < 100) {
    const flags = [track.hidden && "hidden", track.muted && "muted", track.solo && "solo", track.locked && "locked"].filter(Boolean).join(" · ");
    return (
      <div data-row-head className="sticky left-0 z-10 flex shrink-0 items-center border-b border-r border-line bg-panel" style={{ width: HEADER_W }}>
        {grip}
        <Menu
          trigger={
            <button type="button" data-row-name={track.id} className="flex h-full w-full min-w-0 items-center gap-1 pr-1 text-left">
              <span className={cn("w-1 shrink-0 rounded-full", collapsed ? "h-2" : "h-4", color)} />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-medium", collapsed ? "text-[8px] leading-none" : small ? "text-[9px]" : "text-[10px]", track.hidden && "text-faint line-through")}>{track.name}</span>
                {flags && !small && <span className="block truncate text-[8px] text-beat">{flags}</span>}
              </span>
            </button>
          }
          items={[
            ...(clipCount > 0 ? [{ label: `Select whole row (${clipCount})`, icon: <ListChecks size={14} />, onSelect: onSelectRow }] : []),
            ...layoutItems,
            ...(track.kind !== "audio" ? [{ label: track.hidden ? "Show track" : "Hide track", icon: track.hidden ? <EyeOff size={14} /> : <Eye size={14} />, onSelect: () => toggle("hidden") }] : []),
            ...(track.kind === "audio" || track.kind === "video" ? [{ label: track.muted ? "Unmute" : "Mute", icon: track.muted ? <VolumeX size={14} /> : <Volume2 size={14} />, onSelect: () => toggle("muted") }] : []),
            { label: track.solo ? "Unsolo" : "Solo", icon: <Headphones size={14} />, onSelect: () => toggle("solo") },
            { label: track.locked ? "Unlock track" : "Lock track", icon: track.locked ? <Lock size={14} /> : <LockOpen size={14} />, onSelect: () => toggle("locked") },
          ]}
        />
      </div>
    );
  }
  if (collapsed) {
    return (
      <div data-row-head className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-b border-r border-line bg-panel pr-1" style={{ width: HEADER_W }}>
        {grip}
        <button type="button" data-row-name={track.id} onClick={() => setRowSize(track.id, "big")} className="flex min-w-0 flex-1 items-center gap-1 text-left" title="Make row bigger">
          <span className={cn("h-2 w-1 shrink-0 rounded-full", color)} />
          <span className="truncate text-[9px] font-medium leading-none text-muted">{track.name}</span>
          <ChevronsUpDown size={10} className="ml-auto shrink-0 text-faint" />
        </button>
      </div>
    );
  }
  return (
    <div data-row-head className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-b border-r border-line bg-panel pr-1" style={{ width: HEADER_W }}>
      {grip}
      <span className={cn("h-4 w-1 shrink-0 rounded-full", color)} />
      <span className={cn("min-w-0 flex-1 truncate pl-1 font-medium", small ? "text-[10px]" : "text-[11px]", track.hidden && "text-faint line-through")}>{track.name}</span>
      {clipCount > 0 && (
        <IconButton size="sm" label={`Select whole row (${clipCount})`} onClick={onSelectRow}>
          <ListChecks size={12} />
        </IconButton>
      )}
      <IconButton size="sm" label="Make row small" onClick={() => setRowSize(track.id, "small")}>
        <ChevronsDownUp size={12} />
      </IconButton>
      {track.kind !== "audio" ? (
        <IconButton size="sm" label={track.hidden ? "Show track" : "Hide track"} onClick={() => toggle("hidden")} active={track.hidden}>
          {track.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
        </IconButton>
      ) : null}
      {(track.kind === "audio" || track.kind === "video") && (
        <IconButton size="sm" label={track.muted ? "Unmute" : "Mute"} onClick={() => toggle("muted")} active={track.muted}>
          {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
        </IconButton>
      )}
      <IconButton size="sm" label="Solo" onClick={() => toggle("solo")} active={track.solo}>
        <Headphones size={12} />
      </IconButton>
      <IconButton size="sm" label={track.locked ? "Unlock track" : "Lock track"} onClick={() => toggle("locked")} active={track.locked}>
        {track.locked ? <Lock size={12} /> : <LockOpen size={12} />}
      </IconButton>
    </div>
  );
}

const ClipView = memo(function ClipView({
  clip,
  asset,
  zoom,
  h,
  selected,
  multi,
  trackLocked,
  swapTarget,
  onDown,
  onTap,
  onMenu,
}: {
  clip: Clip;
  asset?: Asset;
  zoom: number;
  h: number;
  selected: boolean;
  multi: boolean;
  trackLocked: boolean;
  swapTarget: boolean;
  onDown: (e: React.PointerEvent, c: Clip, mode: "move" | "start" | "end") => void;
  onTap: (clipId: string) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const x = clip.start * zoom;
  const w = Math.max(3, clip.duration * zoom);
  const kind = clip.type === "media" ? (asset?.kind ?? "image") : clip.type === "fx" ? (clip.fx?.kind === "adjust" ? "grade" : clip.fx?.kind === "light" || clip.fx?.kind === "aiTalk" || clip.fx?.kind === "beatSteps" || clip.fx?.kind === "water" || clip.fx?.kind === "beatGlow" ? "light" : "fx") : clip.type;
  const st = CLIP_STYLE[kind] ?? CLIP_STYLE.fx;
  const missing = (clip.type === "media" || clip.type === "audio") && !asset;
  const tr = clip.transitionIn && clip.transitionIn.type !== "cut" ? clip.transitionIn : null;
  const label =
    clip.type === "text"
      ? clip.text?.content
      : clip.type === "fx"
        ? clip.fx?.kind === "adjust"
          ? `Grade · ${clip.fx.look ?? "custom"}`
          : clip.fx?.kind === "light"
            ? `${clip.fx.off ? "Off · " : ""}${clip.label ?? FX_KINDS.light.label}`
            : FX_KINDS[clip.fx?.kind ?? "flash"]?.label
        : (clip.label ?? asset?.name);
  const kfs = selected && clip.type !== "audio" ? keyframeTimes(clip.keyframes) : [];
  const editable = !clip.locked && !trackLocked;
  const level = useEditor((s) => (clip.type === "audio" ? s.project?.talk?.voices.find((v) => v.assetId === clip.assetId)?.level : undefined));

  return (
    <div
      data-clip={clip.id}
      data-clip-type={clip.type}
      data-track={clip.trackId}
      className={cn(
        "group absolute top-[3px] overflow-hidden rounded-md border text-[10px] text-white/90",
        selected ? "z-10 ring-2 ring-white/90" : "",
        swapTarget && "ring-2 ring-beat",
        missing && "border-bad bg-bad/30",
        editable ? "cursor-grab active:cursor-grabbing" : "cursor-default",
        "[-webkit-touch-callout:none]",
      )}
      // A swipe over a clip scrolls the timeline; a held clip is dragged (see startPress).
      style={{ left: x, width: w, height: h - 6, background: missing ? undefined : st.bg, borderColor: missing ? undefined : st.border, touchAction: "pan-x pan-y" }}
      onPointerDown={(e) => onDown(e, clip, "move")}
      onClick={() => onTap(clip.id)}
      onContextMenu={onMenu}
      onDoubleClick={(e) => {
        e.stopPropagation();
        useEditor.getState().set({ inspectorTab: clip.type === "media" ? "transform" : "clip" });
      }}
    >
      {clip.type === "media" && asset && h > 34 && <Thumbs asset={asset} clip={clip} zoom={zoom} h={h - 8} />}
      {clip.type === "audio" && asset && (asset.files.waveform || level) && <Waveform asset={asset} level={level} clip={clip} zoom={zoom} h={h - 8} />}
      <div className="relative flex h-full items-start gap-1 px-1.5 pt-0.5">
        {clip.locked && <Lock size={9} className="mt-[2px] shrink-0 text-beat" />}
        {w > 26 && <span className="truncate font-medium drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">{missing ? "Missing media" : label}</span>}
        {clip.speed !== 1 && w > 60 && <span className="ml-auto shrink-0 rounded bg-black/50 px-1 text-[9px]">{clip.speed}×</span>}
      </div>
      {tr && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-white/25 to-transparent"
          style={{ width: Math.min(w, (tr.duration / 2) * zoom) }}
          title={TRANSITIONS[tr.type].label}
        />
      )}
      {tr && w > 30 && (
        <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[8px] font-semibold uppercase tracking-wide text-accent-2">{TRANSITIONS[tr.type].label}</span>
      )}
      {multi && (
        <span
          data-multi-check={selected ? "on" : "off"}
          className={cn(
            "pointer-events-none absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full border text-[10px] font-bold",
            selected ? "border-white bg-accent text-white" : "border-white/70 bg-black/40",
          )}
        >
          {selected ? "✓" : ""}
        </span>
      )}
      {kfs.map((t) => (
        <span key={t} className="pointer-events-none absolute bottom-[2px] h-[7px] w-[7px] -translate-x-1/2 rotate-45 border border-black/50 bg-beat" style={{ left: t * zoom }} />
      ))}
      {editable && !multi && (
        <>
          <div className={cn("absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/40 pointer-coarse:hidden")} onPointerDown={(e) => onDown(e, clip, "start")} />
          <div className={cn("absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/40 pointer-coarse:hidden")} onPointerDown={(e) => onDown(e, clip, "end")} />
        </>
      )}
    </div>
  );
});

const NONE = new Set<string>();

/** How far a finger's trim handle reaches outside and inside the clip's edge (px). */
const HANDLE_OUT = 18;
const HANDLE_IN = 10;

const NO_NEXT = { left: false, right: false };
/** Is the clip right before / after `c` on its row selected too? */
function selectedNextTo(row: Clip[], c: Clip, sel: Set<string>) {
  const touches = (a: Clip, b: Clip) => Math.abs(a.start + a.duration - b.start) < 0.05;
  return { left: row.some((x) => sel.has(x.id) && x.id !== c.id && touches(x, c)), right: row.some((x) => sel.has(x.id) && x.id !== c.id && touches(c, x)) };
}

/** Finger-sized trim handles on both edges of a selected clip. A mouse uses the clip's own edges. */
function TrimHandles({ clip, zoom, h, room, next, onDown }: { clip: Clip; zoom: number; h: number; /** Empty px before 0 s. */ room: number; next: { left: boolean; right: boolean }; onDown: (e: React.PointerEvent, c: Clip, mode: "start" | "end") => void }) {
  const x = clip.start * zoom;
  const right = x + Math.max(3, clip.duration * zoom);
  // At the very start of the reel there is no room outside the clip; beside another selected clip
  // each keeps its handle on its own side.
  const inside = x + room < HANDLE_OUT || next.left;
  const grip = (
    <span className="flex h-full w-3.5 items-center justify-center rounded-[4px] bg-white shadow-md">
      <span className="h-4 w-[2px] rounded-full bg-black/50" />
    </span>
  );
  const box = "absolute top-[2px] z-20 hidden cursor-ew-resize touch-none pointer-coarse:flex";
  const size = { width: HANDLE_OUT + HANDLE_IN, height: h - 4 };
  return (
    <>
      <div data-trim-handle="start" aria-label="Drag to trim the start" className={cn(box, inside ? "justify-start" : "justify-end pr-[10px]")} style={{ ...size, left: inside ? Math.max(0, x) : x - HANDLE_OUT }} onPointerDown={(e) => onDown(e, clip, "start")}>
        {grip}
      </div>
      <div data-trim-handle="end" aria-label="Drag to trim the end" className={cn(box, next.right ? "justify-end" : "justify-start pl-[10px]")} style={{ ...size, left: right - (next.right ? size.width : HANDLE_IN) }} onPointerDown={(e) => onDown(e, clip, "end")}>
        {grip}
      </div>
    </>
  );
}

/** While an edge is dragged: how long the clip is now, and how much was cut or added. */
function TrimBadge({ clip, before, count }: { clip: Clip; before: Clip; count: number }) {
  const by = clip.duration - before.duration;
  return (
    <div data-trim-badge className="pointer-events-none absolute left-1/2 top-1 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-3 py-1 text-[13px] font-semibold tabular-nums text-black shadow-lg">
      {clip.duration.toFixed(2)} s{" "}
      <span className={by < 0 ? "text-red-600" : "text-green-700"}>
        {by < 0 ? "−" : "+"}
        {Math.abs(by).toFixed(2)}
      </span>
      {count > 1 && <span className="font-normal text-black/60"> · {count} clips</span>}
    </div>
  );
}

/** A small button on every cut of the main row: + adds a transition there, or opens the one it has. */
function CutButtons({ clips, zoom, h, range, skip, phone }: { clips: Clip[]; zoom: number; h: number; range: [number, number]; skip: Set<string>; phone: boolean }) {
  const row = clips.filter((c) => c.type === "media").sort((a, b) => a.start - b.start);
  return (
    <>
      {row.map((c, i) => {
        const prev = row[i - 1];
        if (!prev || Math.abs(prev.start + prev.duration - c.start) > 0.05 || c.start < range[0] || c.start > range[1]) return null;
        // Too narrow for a button, or the selected clip's trim handle is there.
        if (Math.min(prev.duration, c.duration) * zoom < 40 || skip.has(c.id) || skip.has(prev.id)) return null;
        const tr = c.transitionIn && c.transitionIn.type !== "cut" ? c.transitionIn : null;
        return (
          <button
            key={c.id}
            type="button"
            data-cut-add={c.id}
            aria-label={tr ? `Change the transition here: ${TRANSITIONS[tr.type].label}` : "Add a transition here"}
            title={tr ? `Transition: ${TRANSITIONS[tr.type].label}` : "Add a transition"}
            className="absolute z-20 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center"
            style={{ left: c.start * zoom, top: h / 2 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              useEditor.getState().select([c.id]);
              useEditor.getState().set(phone ? { tool: "transition" } : { inspectorTab: "transition" });
            }}
          >
            <span className={cn("grid h-5 w-5 place-items-center rounded-md shadow-md", tr ? "bg-accent text-white" : "bg-white text-black")}>{tr ? <ArrowLeftRight size={12} /> : <Plus size={13} strokeWidth={2.5} />}</span>
          </button>
        );
      })}
    </>
  );
}

const strips = new Map<string, Promise<HTMLImageElement | null>>();
function loadStrip(key: string) {
  let p = strips.get(key);
  if (!p) {
    p = new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = fileUrl(key);
    });
    strips.set(key, p);
  }
  return p;
}

/** The clip's own part of its video in small pictures, following its trims and speed. */
function Filmstrip({ asset, clip, zoom, h }: { asset: Asset; clip: Clip; zoom: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const src = asset.files.filmstrip!;
  useEffect(() => {
    let alive = true;
    void loadStrip(src).then((i) => alive && setImg(i));
    return () => {
      alive = false;
    };
  }, [src]);
  const { sourceIn, speed, keyframes, duration } = clip;
  const w = Math.max(2, Math.round(duration * zoom));
  useEffect(() => {
    const c = ref.current;
    if (!c || !img || !asset.duration) return;
    const n = asset.filmstripFrames ?? 10;
    const fw = img.naturalWidth / n;
    const tile = Math.max(8, (h * fw) / img.naturalHeight);
    const scale = Math.min(2, window.devicePixelRatio || 1, 16000 / w);
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext("2d")!;
    g.scale(c.width / w, c.height / h);
    const shown: number[] = [];
    for (let x = 0; x < w; x += tile) {
      const t = sourceTimeAt({ sourceIn, speed, keyframes, duration }, Math.min(duration, (x + tile / 2) / zoom));
      const i = Math.max(0, Math.min(n - 1, Math.round((t / asset.duration) * n)));
      shown.push(i);
      g.drawImage(img, i * fw, 0, fw, img.naturalHeight, x, 0, tile, h);
    }
    c.dataset.strip = shown.join(",");
  }, [img, asset.duration, asset.filmstripFrames, w, h, zoom, sourceIn, speed, keyframes, duration]);
  return <canvas ref={ref} data-strip="" className="pointer-events-none absolute inset-0 h-full w-full opacity-70" />;
}

function Thumbs({ asset, clip, zoom, h }: { asset: Asset; clip: Clip; zoom: number; h: number }) {
  if (asset.kind === "video" && asset.files.filmstrip && asset.duration) return <Filmstrip asset={asset} clip={clip} zoom={zoom} h={h} />;
  const src = asset.files.thumb;
  if (!src) return null;
  return (
    <div
      className="absolute inset-0 opacity-70"
      style={{ backgroundImage: `url(${fileUrl(src)})`, backgroundSize: "auto 100%", backgroundRepeat: "repeat-x", backgroundPosition: "left center" }}
    />
  );
}

const waveCache = new Map<string, Promise<{ peaks: number[]; peaksPerSecond: number } | null>>();
function loadWave(key: string) {
  let p = waveCache.get(key);
  if (!p) {
    p = fetch(fileUrl(key))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    waveCache.set(key, p);
  }
  return p;
}

/** `level`: how loud a recording of an "AI Talk" reel is (it has no wave file of its own). */
function Waveform({ asset, level, clip, zoom, h }: { asset: Asset; level?: string; clip: Clip; zoom: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [wave, setWave] = useState<{ peaks: number[]; peaksPerSecond: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const from = asset.files.waveform ? loadWave(asset.files.waveform) : Promise.resolve({ peaks: Array.from(level ?? "", (_, i) => levelAt({ level: level! }, i * LEVEL_HOP)), peaksPerSecond: 1 / LEVEL_HOP });
    void from.then((w) => alive && setWave(w));
    return () => {
      alive = false;
    };
  }, [asset.files.waveform, level]);
  const w = Math.min(16000, Math.max(2, Math.round(clip.duration * zoom)));
  useEffect(() => {
    const c = ref.current;
    if (!c || !wave) return;
    c.width = w;
    c.height = Math.max(4, h);
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#34d39999";
    const mid = c.height / 2;
    const scaleX = (clip.duration * zoom) / w;
    for (let x = 0; x < w; x++) {
      const t = clip.sourceIn + ((x * scaleX) / zoom) * clip.speed;
      const i = Math.floor(t * wave.peaksPerSecond);
      const v = wave.peaks[i] ?? 0;
      const vh = Math.max(0.5, v * mid * 0.95 * Math.min(1.5, clip.volume));
      g.fillRect(x, mid - vh, 1, vh * 2);
    }
  }, [wave, w, h, clip.sourceIn, clip.speed, clip.duration, clip.volume, zoom]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-x-0 top-1" style={{ width: "100%", height: h }} />;
}

/** Phone, while each tap adds or removes a clip: how many, the whole row, and done. */
function SelectionBar() {
  const selection = useEditor((s) => s.selection);
  const project = useEditor((s) => s.project)!;
  const chosen = project.clips.filter((c) => selection.includes(c.id));
  const trackIds = [...new Set(chosen.map((c) => c.trackId))];
  const rowName = trackIds.length === 1 ? (project.tracks.find((t) => t.id === trackIds[0])?.name ?? "row") : "these rows";
  const rowClips = project.clips.filter((c) => trackIds.includes(c.trackId));
  const wholeRow = rowClips.length > 0 && rowClips.every((c) => selection.includes(c.id));
  const btn = "h-10 shrink-0 rounded-md px-3 text-xs font-medium";
  return (
    <div data-selection-bar className="flex shrink-0 items-center gap-2 border-b border-line bg-panel-2 px-3">
      <span className="min-w-0 flex-1 truncate text-xs text-muted">
        <b data-selection-count className="text-fg">
          {selection.length} selected
        </b>{" "}
        · tap more clips
      </span>
      <button type="button" data-select-row disabled={wholeRow} onClick={() => useEditor.getState().select(rowClips.map((c) => c.id))} className={cn(btn, "text-accent-2 disabled:opacity-40")}>
        All on {rowName}
      </button>
    </div>
  );
}

/** Beat snap switch: on, cuts land on the beats; off, clips end exactly where they are let go. */
export function SnapButton() {
  const snapping = useEditor((s) => s.snapping);
  return (
    <button
      type="button"
      data-snap={snapping ? "on" : "off"}
      aria-pressed={snapping}
      title={snapping ? "Beat snap is on: cuts land on the beats" : "Beat snap is off: clips end exactly where you let go"}
      onClick={() => cmd.setSnapping(!snapping)}
      className={cn("flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium max-md:h-10", snapping ? "border-beat/60 bg-beat/15 text-beat" : "border-line text-muted")}
    >
      <Magnet size={14} /> Snap {snapping ? "on" : "off"}
    </button>
  );
}

function ZoomControls({ viewport }: { viewport: number }) {
  const HEADER_W = useHeaderW();
  const zoom = useEditor((s) => s.zoom);
  return (
    <div className="ml-auto flex min-w-0 items-center gap-1.5">
      <input
        type="range"
        min={Math.log(8)}
        max={Math.log(600)}
        step={0.01}
        value={Math.log(zoom)}
        aria-label="Timeline zoom"
        onChange={(e) => useEditor.getState().set({ zoom: Math.exp(Number(e.target.value)) })}
        className="w-20 min-w-0 shrink sm:w-28"
      />
      <IconButton label="Zoom to fit" onClick={() => cmd.fitZoom(viewport - HEADER_W)}>
        <Maximize2 size={14} />
      </IconButton>
    </div>
  );
}

function Toolbar({ viewport, rippleDelete }: { viewport: number; rippleDelete: boolean }) {
  const hasSel = useEditor((s) => s.selection.length > 0);
  const range = useEditor((s) => s.range);
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1">
      <SnapButton />
      <IconButton label="Split at playhead (S)" onClick={cmd.splitAtPlayhead}>
        <Scissors size={15} />
      </IconButton>
      <IconButton label="Duplicate (Ctrl+D)" onClick={cmd.duplicateSelected} disabled={!hasSel}>
        <Copy size={15} />
      </IconButton>
      <IconButton label="Trim start here: cut away the part of the clip before the white line (the next clips move up; the music and beat effects stay)" onClick={() => cmd.trimMainAtPlayhead("start")} data-trim-here="start">
        <ArrowRightToLine size={15} />
      </IconButton>
      <IconButton label="Trim end here: cut away the part of the clip after the white line (the next clips move up; the music and beat effects stay)" onClick={() => cmd.trimMainAtPlayhead("end")} data-trim-here="end">
        <ArrowLeftToLine size={15} />
      </IconButton>
      <IconButton label="Delete (Del): on the main row the next clips move up (the music and beat effects stay) · Shift+Del leaves a gap" onClick={() => cmd.deleteSelected()} disabled={!hasSel}>
        <Trash2 size={15} />
      </IconButton>
      <IconButton label="Lock / unlock selection (L) — locked clips survive regeneration" onClick={cmd.toggleLock} disabled={!hasSel}>
        <Unlock size={15} />
      </IconButton>
      <IconButton label="Swap with next clip (keeps beat slots)" onClick={() => cmd.swapWith(1)} disabled={!hasSel}>
        <ArrowLeftRight size={15} />
      </IconButton>
      <div className="mx-1 h-5 w-px bg-line" />
      <IconButton label="Add text at playhead (T)" onClick={() => cmd.addText()}>
        <Type size={15} />
      </IconButton>
      <IconButton label="Add flash at playhead" onClick={() => cmd.addBeatFx("flash")}>
        <Zap size={15} />
      </IconButton>
      <IconButton label="Add beat marker at playhead (B)" onClick={cmd.addBeatAtPlayhead}>
        <Plus size={15} />
      </IconButton>
      <div className="mx-1 h-5 w-px bg-line" />
      <IconButton label="Regenerate selected clips (R)" onClick={cmd.regenerateSelected} disabled={!hasSel}>
        <RefreshCw size={15} />
      </IconButton>
      <IconButton label={range ? "Regenerate the selected section" : "Regenerate the section under the playhead"} onClick={cmd.regenerateRange}>
        <Shuffle size={15} />
      </IconButton>
      <label className="ml-2 flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] text-muted">
        <input type="checkbox" checked={rippleDelete} onChange={(e) => useEditor.getState().set({ rippleDelete: e.target.checked })} className="accent-[var(--color-accent)]" />
        Close gaps on other rows
      </label>
      <p className="ml-3 hidden text-[10px] text-faint xl:block">Drag a main clip to a new place · edges to trim · Alt-drag onto a clip to swap · drop media onto a clip to replace · double-click beat lane to add a beat</p>
      <ZoomControls viewport={viewport} />
    </div>
  );
}

function ClipMenu({ x, y, clipId, onClose, onSelectRow }: { x: number; y: number; clipId: string; onClose: () => void; onSelectRow: (trackId: string) => void }) {
  const clip = useEditor((s) => s.project?.clips.find((c) => c.id === clipId));
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  // Long items wrap on phones: measure the menu and keep all of it on screen.
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) el.style.top = `${Math.max(8, window.innerHeight - 8 - r.height)}px`;
  });
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("blur", close);
    };
  }, [onClose]);
  if (!clip) return null;
  const row = (project?.clips ?? []).filter((c) => c.trackId === clip.trackId);
  const onMain = clip.trackId === TRACK_IDS.main && clip.type === "media";
  const rowName = project?.tracks.find((t) => t.id === clip.trackId)?.name ?? "row";
  const wholeRow = row.length > 0 && row.every((c) => selection.includes(c.id));
  const items: { label: string; onClick: () => void; danger?: boolean; hint?: string }[] = [
    ...(row.length > 1 && !wholeRow ? [{ label: `Select whole row: all ${row.length} on ${rowName}`, onClick: () => onSelectRow(clip.trackId) }] : []),
    { label: "Split at playhead", hint: "S", onClick: cmd.splitAtPlayhead },
    { label: "Duplicate", hint: "Ctrl+D", onClick: cmd.duplicateSelected },
    { label: clip.locked ? "Unlock" : "Lock (keep on regenerate)", hint: "L", onClick: cmd.toggleLock },
    ...(clip.type === "media"
      ? [
          { label: "Regenerate this clip", hint: "R", onClick: cmd.regenerateSelected },
          { label: "Swap with previous", onClick: () => cmd.swapWith(-1) },
          { label: "Swap with next", onClick: () => cmd.swapWith(1) },
          { label: "Copy motion & effects from left clip", onClick: () => cmd.copyFromNeighbor(-1) },
          { label: "Copy motion & effects from right clip", onClick: () => cmd.copyFromNeighbor(1) },
          { label: "Edit motion…", onClick: () => useEditor.getState().set({ inspectorTab: "animation" }) },
          { label: "Edit transition…", onClick: () => useEditor.getState().set({ inspectorTab: "transition" }) },
        ]
      : []),
    ...(onMain
      ? [
          { label: "Delete: next clips move up on the beats", hint: "Del", danger: true, onClick: () => cmd.deleteSelected("refit") },
          { label: "Delete, leave a gap", hint: "Shift+Del", danger: true, onClick: () => cmd.deleteSelected("gap") },
        ]
      : [
          { label: "Delete", hint: "Del", danger: true, onClick: () => cmd.deleteSelected() },
          { label: "Delete & close gap", danger: true, onClick: () => cmd.deleteSelected("ripple") },
        ]),
    ...(clip.type === "media" ? [{ label: "Delete & extend previous (keep beats)", danger: true, onClick: cmd.deleteFill }] : []),
  ];
  return (
    <div
      ref={box}
      className="fixed z-[80] max-h-[calc(100dvh-16px)] min-w-[220px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-xl border border-line-2 bg-panel-2 p-1 shadow-2xl"
      style={{ left: Math.max(8, Math.min(x, window.innerWidth - 240)), top: Math.max(8, Math.min(y, window.innerHeight - items.length * 34 - 12)) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          onClick={() => {
            it.onClick();
            onClose();
          }}
          className={cn("flex w-full items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-panel-3", it.danger ? "text-bad" : "text-fg")}
        >
          {it.label}
          {it.hint && <kbd className="text-[10px] text-faint">{it.hint}</kbd>}
        </button>
      ))}
    </div>
  );
}
