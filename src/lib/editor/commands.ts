"use client";
/**
 * Editing commands shared by the toolbar, context menus and keyboard shortcuts.
 * Each reads the current state, applies a pure timeline operation and commits one undo step.
 */
import { BEAT_GROUPS, cutsOnBeats, fillMissingBeats, inBeatGroup, type BeatGroup, type FillKind } from "@/lib/engine/beat-fill";
import { DEFAULT_TEXT } from "@/lib/engine/compositor";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { valueAt, withSpeedOf } from "@/lib/engine/keyframes";
import { followPoint } from "@/lib/client/follow";
import { measureShake } from "@/lib/client/stabilize";
import { api } from "@/lib/client/api";
import { hearSong, hearWords, stopSpeech, StoppedError, type CaptionModel } from "@/lib/client/captions";
import { alignPasted, alignPastedDetailed, editLyricLine, lyricsFromWords } from "@/lib/engine/lyrics";
import { languageOf, linesFromLrc, linesFromTaps, shiftLines } from "@/lib/engine/lyric-sync";
import { lyricsPrefs, lyricsWindow, saveLyricsPrefs } from "./lyrics-prefs";
import { toRoman } from "@/lib/engine/translit";
import { CAPTION_STYLES, groupCaptions, type CaptionStyleId } from "@/lib/engine/captions";
import { addLightLayer, addLookLayer, lightSpan } from "@/lib/engine/light-ops";
import type { LightPreset, LookPreset } from "@/lib/engine/lights";
import { applySpeedEdit, type SpeedEdit } from "@/lib/engine/speed";
import { loadSegmenter, segmenterReady, segmenterState } from "@/lib/client/segmenter";
import { makeClip, TRACK_IDS, uid, hasPicture } from "@/lib/engine/project";
import { newSeed } from "@/lib/engine/random";
import {
  deleteClips,
  duplicateClips,
  localBeats,
  moveClip,
  normalizeTransitions,
  randomizeTransitions,
  replaceMedia,
  setTransition,
  songPlacements,
  songTimeAt,
  splitAt,
  swapContent,
  timelineBeats,
  timelineEnd,
  trackClips,
  baseBeatId,
} from "@/lib/engine/timeline-ops";
import { cropSound, followTalk, talkClips, talkIds, type TalkEdit } from "@/lib/engine/talk-fit";
import { addGlowLayer, glowClips, lookOf, newGlow, withGlowLook } from "@/lib/engine/beat-glow";
import { familyOf, pasteSettings } from "@/lib/engine/clip-settings";
import { deleteAndRefit, moveAndRefit, refitContext, setLengths, slowAndStretch, trimClips, type RefitOptions, type SlowLength } from "@/lib/engine/refit";
import { defaultTransitionDuration, TRANSITIONS } from "@/lib/engine/transitions";
import type { Asset, BeatGlowLook, Clip, LookId, MotionPreset, Project, TextSpec, TransitionType } from "@/lib/engine/types";
import { usePrefs } from "@/lib/client/prefs";
import { useEditor, type ClipTool } from "./store";

/** Set by Stop while the song's words are being found. */
let lyricsStop = false;
let steadyAbort: AbortController | null = null;

export type CaptionSource = "videos" | "music" | "voice";

/** The clips auto captions listen to. */
export function captionClips(p: Project, assets: Record<string, Asset>, source: CaptionSource): Clip[] {
  return p.clips
    .filter((c) => {
      const a = c.assetId ? assets[c.assetId] : undefined;
      if (!a) return false;
      if (source === "videos") return c.type === "media" && a.kind === "video" && !!a.hasAudio && c.volume > 0.001;
      if (source === "music") return c.type === "audio" && c.trackId === TRACK_IDS.music;
      return c.type === "audio" && c.trackId === TRACK_IDS.audio2;
    })
    .sort((a, b) => a.start - b.start);
}

/** Where new text sits: small captions low, text behind the person high (where the head usually is). */
function textY(spec: Partial<TextSpec>): number {
  if (spec.behind) return -0.2;
  return spec.size && spec.size < 0.05 ? 0.3 : 0;
}

const S = () => useEditor.getState();
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function trackLocked(p: Project, trackId: string) {
  return !!p.tracks.find((t) => t.id === trackId)?.locked;
}

/** Selected clips that may be edited (not locked, not on a locked track). */
export function editableSelection(): Clip[] {
  const { project, selection } = S();
  if (!project) return [];
  return project.clips.filter((c) => selection.includes(c.id) && !c.locked && !trackLocked(project, c.trackId));
}

/** Beats and media for re-fitting the main row after an edit; with beat snap off, clips keep their exact lengths. */
function refitOptions(clips?: Clip[]): RefitOptions {
  const { project, assets, snapping } = S();
  if (!project) return { beats: [], assets };
  return { ...refitContext(clips ? { ...project, clips } : project, assets), exact: !snapping };
}

/**
 * After a trim in "Continue video": the next pieces of the same video play on from the new cut,
 * and the user is told so (the trimmed part isn't lost).
 */
function tellContinued(before: Clip[], ids: string[], edge: "start" | "end") {
  const p = S().project;
  if (p?.style.orderMode !== "continue") return;
  const was = new Map(before.map((c) => [c.id, c.sourceIn]));
  const moved = p.clips.some((c) => !ids.includes(c.id) && c.trackId === TRACK_IDS.main && was.has(c.id) && Math.abs((was.get(c.id) ?? 0) - c.sourceIn) > 1e-3);
  if (moved) S().notify(edge === "end" ? "Continue video: the next clip now plays on from where this one ends, so no part of the video is skipped" : "Continue video: the next clips play on from this clip’s new end");
}

/** The steady Blur layer at the very start of the reel ("Blur the start"), if there is one. */
export function startBlur(p: Pick<Project, "clips">): Clip | undefined {
  return p.clips.find((c) => c.type === "fx" && c.fx?.kind === "blur" && c.start < 0.05);
}

export function beatPeriod(p: Project): number {
  return p.analysis?.bpm ? 60 / p.analysis.bpm : 0.5;
}

/**
 * In an "AI Talk" reel the picture, the ball and the words follow the talk; other reels are left
 * as they are. `before`: how the clips were.
 */
export function withTalk(before: Clip[], after: Clip[], edit: TalkEdit): Clip[] {
  const p = S().project;
  return p?.talk ? followTalk(before, after, talkIds({ clips: before, talk: p.talk }), edit) : after;
}
let toldTalk = false;
/** Once per visit: why the other rows changed too. */
function tellTalk(before: Clip[]) {
  const p = S().project;
  if (!p?.talk || toldTalk || Math.abs(timelineEnd(before) - timelineEnd(p.clips)) < 0.05) return;
  toldTalk = true;
  S().notify("The talk, picture, ball and words were cut together, so they stay matched");
}

export const cmd = {
  splitAtPlayhead() {
    const { project, time, selection } = S();
    if (!project) return;
    let ids = editableSelection().map((c) => c.id);
    if (!ids.length) ids = project.clips.filter((c) => !c.locked && !trackLocked(project, c.trackId) && time > c.start && time < c.start + c.duration && (project.talk ? c.trackId === TRACK_IDS.main || talkClips([c], talkIds(project)).length > 0 : c.type !== "audio")).map((c) => c.id);
    if (!ids.length) return S().notify("Move the line over a clip, then tap Split");
    // Nothing to cut: say so instead of doing nothing.
    if (splitAt(project.clips, ids, time).length === project.clips.length) return S().notify(selection.length ? "The line isn’t inside the selected clip. Move it there, then tap Split" : "The line is right on a cut. Move it a little, then tap Split");
    const before = new Set(project.clips.map((c) => c.id));
    S().setClips((clips) => splitAt(clips, ids, time));
    const created = S().project!.clips.filter((c) => !before.has(c.id)).map((c) => c.id);
    // The part after the line stays selected, so Delete takes only that part.
    if (selection.length) S().select(created);
  },

  /**
   * Delete the selected clips. On the main row the later clips move up and onto the beats, and
   * their text and effects come along ("refit", the default); "gap" leaves an empty space and
   * "ripple" (other rows) pulls later clips left.
   */
  deleteSelected(how?: "refit" | "gap" | "ripple") {
    const sel = editableSelection();
    if (!sel.length) return;
    const ids = sel.map((c) => c.id);
    const onMain = sel.some((c) => c.trackId === TRACK_IDS.main && c.type === "media");
    const mode = how ?? (onMain ? "refit" : S().rippleDelete ? "ripple" : "gap");
    const before = S().project!.clips;
    S().setClips((clips) => {
      const out = mode === "refit" ? deleteAndRefit(clips, ids, refitOptions()) : deleteClips(clips, ids, mode);
      // Not when a gap was asked for.
      return how === "gap" ? out : withTalk(clips, out, { how: "cut", of: ids });
    });
    tellTalk(before);
    S().select([]);
  },

  /** Drag-and-drop on the main row: play these clips at `index` among the others, all on the beats. */
  reorderMain(ids: string[], index: number) {
    const p = S().project;
    if (!p || trackLocked(p, TRACK_IDS.main)) return;
    S().setClips((clips) => moveAndRefit(clips, ids, index, refitOptions()));
  },

  /**
   * Cut away the part before ("start") or after ("end") the playhead: of the selected clips it is
   * in, else of the main-row clip there. On the main row the clips after it move up.
   */
  trimMainAtPlayhead(edge: "start" | "end") {
    const { project, time } = S();
    if (!project) return;
    const inside = (x: Clip) => time > x.start + 0.15 && time < x.start + x.duration - 0.15;
    const picked = editableSelection().filter(inside);
    const under = project.clips.find((x) => x.trackId === TRACK_IDS.main && x.type === "media" && inside(x));
    const cut = picked.length ? picked : under ? [under] : [];
    if (!cut.length) return S().notify("Move the white line inside the clip first (not right on its edge)");
    if (cut.every((c) => c.locked || trackLocked(project, c.trackId))) return S().notify("That clip is locked");
    const ids = cut.map((c) => c.id);
    S().setClips((clips) => withTalk(clips, cut.reduce((all, c) => trimClips(all, [c.id], edge, time - (edge === "start" ? c.start : c.start + c.duration), refitOptions), clips), { how: "cut", of: ids, edge }));
    tellTalk(project.clips);
    tellContinued(project.clips, cut.map((c) => c.id), edge);
    const lead = S().project?.clips.find((c) => c.id === cut[0].id);
    if (lead) S().setTime(edge === "start" ? lead.start : Math.min(time, lead.start + lead.duration - 0.03));
  },

  /**
   * While an edge is dragged: these clips trimmed by `by` seconds from how they were (`from`).
   * Call begin() first and endTrim() when the finger lifts, so the whole drag is one undo step.
   */
  trimTo(from: Clip[], ids: string[], edge: "start" | "end", by: number) {
    S().setClips(() => (Math.abs(by) < 1e-3 ? from : withTalk(from, trimClips(from, ids, edge, by, refitOptions), { how: "ends" })));
  },

  /** The edge was moved by a button, not dragged. */
  nudgeEdge(ids: string[], edge: "start" | "end", by: number) {
    const from = S().project!.clips;
    S().setClips((clips) => withTalk(clips, trimClips(clips, ids, edge, by, refitOptions), { how: "cut", of: ids, edge }));
    tellTalk(from);
  },

  /** Use only the seconds [from, to] of a sound's file. */
  cropSound(id: string, from: number, to: number) {
    const p = S().project;
    if (!p) return;
    S().setClips((clips) => cropSound(clips, id, from, to, S().assets, p.talk ? talkIds(p) : new Set()));
    tellTalk(p.clips);
  },

  endTrim(from: Clip[], ids: string[], edge: "start" | "end") {
    const p = S().project;
    if (p?.talk && p.clips !== from) {
      S().setClips((clips) => withTalk(from, clips, { how: "cut", of: ids, edge }));
      const first = S().project!.clips.find((c) => c.id === ids[0]);
      if (first) S().setTime(edge === "start" ? first.start : first.start + first.duration - 1 / 30);
    }
    S().commit();
    tellTalk(from);
    tellContinued(from, ids, edge);
  },

  /** Give each of these clips the same length. */
  setLength(ids: string[], seconds: number) {
    S().setClips((clips) => withTalk(clips, setLengths(clips, ids, seconds, refitOptions), { how: "cut", of: ids, edge: "end" }));
  },

  /** Beat snap: on, cuts land on the beats; off, clips end exactly where you let go. Remembered. */
  setSnapping(on: boolean) {
    S().set({ snapping: on });
    usePrefs.getState().set({ snapping: on });
    S().notify(on ? "Snap on: cuts land on beats" : "Snap off: cuts stay where you let go");
  },

  /** Phone: open a tool's panel, with the line on the clip so the change is seen. Trim and Volume leave the line alone. */
  openTool(tool: ClipTool) {
    const { project, selection, time, setTime, set } = S();
    const clips = project?.clips.filter((c) => selection.includes(c.id)) ?? [];
    set({ tool, mobilePanel: "timeline" });
    if (!clips.length || tool === "trim" || tool === "sound" || tool === "volume" || tool === "more") return;
    if (tool === "transition" && clips.length === 1) return setTime(clips[0].start);
    if (clips.some((c) => time >= c.start && time < c.start + c.duration)) return;
    const c = clips[0];
    setTime(time < c.start ? c.start + Math.min(0.1, c.duration / 2) : c.start + c.duration - Math.min(0.1, c.duration / 2));
  },

  /** Remember a clip's settings (look, effects, motion, sound…) to paste them on others. */
  copySettings() {
    const { project, selection } = S();
    const c = project?.clips.find((x) => selection.includes(x.id));
    if (!c) return S().notify("Tap a clip first");
    S().set({ copied: structuredClone(c) });
    S().notify("Settings copied. Select other clips and tap Paste style.", "ok");
  },

  pasteSettings() {
    const { project, copied, assets, selection } = S();
    if (!project || !copied) return S().notify("Copy a clip’s style first");
    const ids = new Set(project.clips.filter((c) => selection.includes(c.id) && c.id !== copied.id && familyOf(c) === familyOf(copied)).map((c) => c.id));
    if (!ids.size) return S().notify("Select other clips of the same kind to paste on");
    const beats = timelineBeats(project).map((b) => b.t);
    const sound = !!(copied.assetId && assets[copied.assetId]?.hasAudio);
    S().setClips((clips) => normalizeTransitions(clips.map((c) => (ids.has(c.id) ? pasteSettings(copied, c, localBeats(beats, c), sound) : c))));
    S().notify(`Style pasted on ${ids.size} clip${ids.size > 1 ? "s" : ""}`, "ok");
  },

  /** Lift main-row clips onto the Overlay row, over the picture that then plays there. */
  toOverlay() {
    const p = S().project;
    if (!p) return;
    const up = editableSelection().filter((c) => c.trackId === TRACK_IDS.main && c.type === "media");
    if (!up.length) return S().notify("Select a clip on the main row first");
    if (trackLocked(p, TRACK_IDS.overlay)) return S().notify("The Overlay row is locked");
    const ids = up.map((c) => c.id);
    if (trackClips(p.clips, TRACK_IDS.main).every((c) => ids.includes(c.id))) return S().notify("Keep at least one clip on the main row");
    S().setClips((clips) => {
      let out = deleteAndRefit(clips, ids, refitOptions());
      const over = timelineEnd(trackClips(out, TRACK_IDS.main));
      // Smaller than the frame, so the main picture shows around it; never past the main row's end.
      for (const c of up) out = moveClip([...out, { ...c, trackId: TRACK_IDS.overlay, transitionIn: null, transform: { ...c.transform, scaleX: c.transform.scaleX * 0.5, scaleY: c.transform.scaleY * 0.5 }, motion: null, keyframes: withSpeedOf({}, c.keyframes) }], c.id, Math.max(0, Math.min(c.start, over - c.duration)));
      return out;
    });
    S().select(ids);
  },

  /** Delete and let the neighbour fill the hole: later cuts stay on their beats. */
  deleteFill() {
    const ids = editableSelection().map((c) => c.id);
    if (!ids.length) return;
    S().setClips((clips) => deleteClips(clips, ids, "extend"));
    S().select([]);
  },

  duplicateSelected() {
    const ids = editableSelection().map((c) => c.id);
    if (!ids.length) return;
    let newIds: string[] = [];
    S().setClips((clips) => {
      const r = duplicateClips(clips, ids);
      newIds = r.newIds;
      return withTalk(clips, r.clips, { how: "ends" });
    });
    S().select(newIds);
  },

  toggleLock() {
    const { project, selection } = S();
    if (!project || !selection.length) return;
    const sel = project.clips.filter((c) => selection.includes(c.id));
    const lock = sel.some((c) => !c.locked);
    S().update((d) => {
      for (const c of d.clips) if (selection.includes(c.id)) c.locked = lock;
    });
    S().notify(lock ? "Locked — regeneration keeps these clips" : "Unlocked");
  },

  selectAll() {
    const p = S().project;
    if (p) S().select(p.clips.map((c) => c.id));
  },

  nudge(dt: number) {
    const sel = editableSelection();
    if (!sel.length) return;
    S().setClips((clips) => {
      let out = clips;
      for (const c of sel) out = moveClip(out, c.id, c.start + dt);
      return withTalk(clips, out, { how: "ends" });
    });
  },

  swapWith(dir: 1 | -1) {
    const { project, selection } = S();
    if (!project || selection.length !== 1) return;
    const c = project.clips.find((x) => x.id === selection[0]);
    if (!c || c.type !== "media") return;
    const list = trackClips(project.clips, c.trackId).filter((x) => x.type === "media");
    const i = list.findIndex((x) => x.id === c.id);
    const other = list[i + dir];
    if (!other || other.locked || c.locked) return;
    S().setClips((clips) => swapContent(clips, c.id, other.id));
    S().select([other.id]);
  },

  replaceMediaOf(clipId: string | string[], asset: Asset) {
    S().setClips((clips) => [clipId].flat().reduce((all, id) => replaceMedia(all, id, asset), clips));
  },

  setTransition(type: TransitionType, ids?: string[], duration?: number) {
    const p = S().project;
    if (!p) return;
    let targets = ids ?? editableSelection().filter((c) => c.type === "media").map((c) => c.id);
    if (!targets.length && !S().selection.length) {
      // Nothing selected: the cut nearest to the line gets it, and is played so it is seen.
      const { time } = S();
      const near = trackClips(p.clips, TRACK_IDS.main).filter((c, i) => i > 0 && !c.locked).sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0];
      if (near) {
        targets = [near.id];
        S().previewEdit({ at: near.start, before: 1.2, after: 1.2, label: TRANSITIONS[type].label, plays: 1 });
      }
    }
    if (!targets.length) return S().notify("A transition needs two clips next to each other");
    const d = type === "cut" ? 0 : duration ?? defaultTransitionDuration(type, beatPeriod(p));
    S().setClips((clips) => setTransition(clips, targets, type === "cut" ? null : { type, duration: r3(d), easing: TRANSITIONS[type].easing, intensity: 1 }));
  },

  transitionAll(type: TransitionType) {
    const p = S().project;
    if (!p) return;
    const ids = trackClips(p.clips, TRACK_IDS.main).filter((c, i) => i > 0 && !c.locked).map((c) => c.id);
    cmd.setTransition(type, ids);
  },

  randomizeTransitions(all: boolean) {
    const p = S().project;
    if (!p) return;
    const ids = all ? trackClips(p.clips, TRACK_IDS.main).filter((c, i) => i > 0 && !c.locked).map((c) => c.id) : editableSelection().map((c) => c.id);
    if (!ids.length) return;
    S().setClips((clips) => randomizeTransitions(clips, ids, newSeed()));
  },

  applyMotion(preset: MotionPreset, intensity = 1, ids?: string[]) {
    const p = S().project;
    if (!p) return;
    const beats = timelineBeats(p).map((b) => b.t);
    const targets = ids ?? editableSelection().filter((c) => c.type === "media").map((c) => c.id);
    if (!targets.length) return S().notify("Select clips to apply motion to");
    S().update((d) => {
      for (const c of d.clips) {
        if (!targets.includes(c.id)) continue;
        // A copied move keeps its measured path (only a clip that already has one can take it).
        if (preset === "copied" && c.motion?.preset !== "copied") continue;
        c.motion = preset === "none" ? null : { preset, intensity, focusX: c.motion?.focusX, focusY: c.motion?.focusY, ...(preset === "copied" ? { path: c.motion?.path } : {}) };
        c.keyframes = withSpeedOf(preset === "none" ? {} : buildMotionKeyframes(c.motion!, { duration: c.duration, beats: localBeats(beats, c as Clip), seed: c.id }), c.keyframes as Clip["keyframes"]);
      }
    });
  },

  /**
   * Copy motion, look, colour and effects from the neighbouring clip on the same row: the one to
   * the left (side -1) or right (+1). Several selected clips in a row each copy from their
   * neighbour in turn, so the style carries along the run.
   */
  copyFromNeighbor(side: -1 | 1, ids?: string[]) {
    const p = S().project;
    if (!p) return;
    const targets = new Set(ids ?? editableSelection().filter((c) => c.type === "media").map((c) => c.id));
    if (!targets.size) return S().notify("Select a clip first");
    const beats = timelineBeats(p).map((b) => b.t);
    const tracks = new Set(p.clips.filter((c) => targets.has(c.id)).map((c) => c.trackId));
    let copied = 0;
    S().update((d) => {
      for (const trackId of tracks) {
        const row = d.clips.filter((c) => c.trackId === trackId && c.type === "media").sort((a, b) => a.start - b.start);
        const order = side < 0 ? row : row.reverse();
        for (let i = 1; i < order.length; i++) {
          const c = order[i];
          const src = order[i - 1];
          if (!targets.has(c.id)) continue;
          c.look = src.look;
          c.color = { ...src.color };
          c.effects = src.effects.map((e) => ({ ...e, id: uid("fx") }));
          if (src.motion) {
            c.motion = { ...src.motion, focusX: c.motion?.focusX, focusY: c.motion?.focusY };
            c.keyframes = withSpeedOf(buildMotionKeyframes(c.motion, { duration: c.duration, beats: localBeats(beats, c as Clip), seed: c.id }), c.keyframes as Clip["keyframes"]);
          } else {
            c.motion = null;
            c.keyframes = withSpeedOf(JSON.parse(JSON.stringify(src.keyframes)), c.keyframes as Clip["keyframes"]);
          }
          copied++;
        }
      }
    });
    const from = side < 0 ? "left" : "right";
    S().notify(copied ? `Copied motion, look and effects from the ${from} clip${copied > 1 ? ` (${copied} clips)` : ""}` : `There is no clip to the ${from}`);
  },

  applyLook(look: LookId, ids?: string[]) {
    const targets = ids ?? editableSelection().filter((c) => c.type === "media").map((c) => c.id);
    if (!targets.length) return cmd.applyGlobalLook(look);
    S().update((d) => {
      for (const c of d.clips) if (targets.includes(c.id)) c.look = look;
    });
  },

  /** Whole-reel look via the adjustment-layer clip on the grade track. */
  applyGlobalLook(look: LookId) {
    const p = S().project;
    if (!p) return;
    const end = Math.max(1, timelineEnd(p.clips));
    S().update((d) => {
      d.style.look = look; // Generate keeps the filter the user picked
      const g = d.clips.find((c) => c.trackId === TRACK_IDS.grade && c.type === "fx" && c.fx?.kind === "adjust");
      if (look === "none") {
        d.clips = d.clips.filter((c) => c !== g);
        return;
      }
      if (g) {
        g.fx!.look = look;
        g.start = 0;
        g.duration = r3(end);
      } else d.clips.push(makeClip({ trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: r3(end), fx: { kind: "adjust", intensity: 1, look }, label: "Grade" }));
    });
    S().notify("Applied to the whole reel (adjustment layer)");
  },

  addText(spec: Partial<TextSpec> = {}, duration = 2.5) {
    const { project, time } = S();
    if (!project) return;
    const clip = makeClip({
      trackId: TRACK_IDS.text,
      type: "text",
      start: r3(time),
      duration,
      fadeIn: 0,
      text: { ...DEFAULT_TEXT, ...spec },
      transform: { x: 0, y: textY(spec), scaleX: 1, scaleY: 1, rotation: 0, rotateY: 0, opacity: 1, blur: 0 },
    });
    S().update((d) => {
      d.clips.push(clip);
    });
    S().select([clip.id]);
    S().set({ inspectorTab: "clip" });
    if (spec.behind) cmd.personFinder();
  },

  /**
   * Auto captions: listen to the videos with sound (or the music / voice row), and put short
   * caption lines on the Titles row that highlight the word being said. Earlier auto captions
   * are replaced; everything else stays.
   */
  async autoCaptions(o: { source: CaptionSource; language: string; model: CaptionModel; style: CaptionStyleId }) {
    const st = S();
    const p = st.project;
    if (!p || st.captioning) return;
    if (st.lyricsJob) return S().notify("One moment: the song's words are being found. Try again when that's done.");
    const clips = captionClips(p, st.assets, o.source);
    if (!clips.length) return S().notify(o.source === "videos" ? "No video with sound on the timeline." : o.source === "music" ? "No music on the timeline." : "Nothing on the Audio 2 row.");
    S().set({ captioning: { phase: "download", progress: 0 } });
    try {
      const words = await hearWords(clips, st.assets, { model: o.model, language: o.language }, (pr) => S().set({ captioning: pr }));
      const lines = groupCaptions(words);
      if (!lines.length) return S().notify("No speech found. Try another language, or the Better model.");
      const style = CAPTION_STYLES[o.style].spec;
      const made = lines.map((l) =>
        makeClip({
          trackId: TRACK_IDS.text,
          type: "text",
          start: r3(l.start),
          duration: r3(Math.max(0.2, l.end - l.start)),
          fadeIn: 0,
          label: "Caption",
          caption: true,
          text: { ...DEFAULT_TEXT, ...style, content: l.text, words: l.words },
          // Low on the screen, above Instagram's caption and buttons.
          transform: { x: 0, y: 0.22, scaleX: 1, scaleY: 1, rotation: 0, rotateY: 0, opacity: 1, blur: 0 },
        }),
      );
      S().update((d) => {
        d.clips = d.clips.filter((c) => !c.caption);
        d.clips.push(...made);
      });
      S().notify(`${made.length} captions added. Tap one to fix a word.`);
    } catch (e) {
      S().notify(e instanceof Error ? e.message : "Couldn't make captions.");
    } finally {
      S().set({ captioning: null });
    }
  },

  /**
   * Find the song's words (lyrics) with the speech model, on the phone: only when the user asks
   * (Song words step, Text › Song lyrics). Listens to the part of the song the reel uses. The
   * language, model and writing are remembered for next time.
   */
  async findLyrics(o: { language?: string; model?: CaptionModel } = {}) {
    const st = S();
    const p = st.project;
    if (!p?.audioAssetId || st.lyricsJob || st.captioning) return;
    const assetId = p.audioAssetId;
    const asset = st.assets[assetId];
    if (!asset?.files.original) return;
    const prefs = lyricsPrefs();
    const language = o.language ?? prefs.language;
    const model = o.model ?? prefs.model ?? (language === "english" ? "better" : "best");
    saveLyricsPrefs({ language, model });
    const win = lyricsWindow(p);
    lyricsStop = false;
    S().set({ lyricsJob: { phase: "download", progress: 0 }, lyricsError: null });
    try {
      const words = await hearSong(asset, { model, language, from: win?.from, to: win?.to, gpu: lyricsPrefs().gpu !== false }, (pr) => S().set({ lyricsJob: pr }), () => lyricsStop);
      if (S().project?.audioAssetId !== assetId) return; // the song changed meanwhile
      const native = lyricsFromWords(words);
      const roman = prefs.script === "roman" && native.some((l) => toRoman(l.text, language) !== l.text);
      const lines = roman ? native.map((l) => ({ ...l, text: toRoman(l.text, language) })) : native;
      S().update(
        (d) => {
          d.lyrics = { assetId, language, lines, from: win?.from, to: win?.to, script: roman ? "roman" : null, native: roman ? native : null };
          if (lines.length) d.style.lyrics = { look: "karaoke", ...(d.style.lyrics ?? {}), on: true };
        },
        { history: false },
      );
      if (!lines.length) {
        S().set({ lyricsError: "No singing was found in this part of the song." });
        S().notify("No singing was found. If the song has words, check its language and try again, or paste the words.");
        return;
      }
      S().notify(`Found the song's words: ${lines.length} lines.`, "ok");
      cmd.refreshLyrics();
    } catch (e) {
      if (e instanceof StoppedError) return S().notify("Stopped finding the words.");
      const m = e instanceof Error ? e.message : "Couldn't find the song's words.";
      S().set({ lyricsError: m });
      S().notify(m, "error");
    } finally {
      S().set({ lyricsJob: null });
    }
  },

  /**
   * The user's own words, timed by listening to the song: the speech model hears the singing (its
   * spelling may be poor, its times are good), and each pasted line is matched to it by how the
   * words sound. The words stay exactly as pasted. Says how many lines were matched.
   */
  async matchPastedLyrics(text: string, o: { language?: string; model?: CaptionModel } = {}) {
    const st = S();
    const p = st.project;
    if (!p?.audioAssetId || st.lyricsJob || st.captioning) return;
    if (!text.trim()) return S().notify("Paste the song's words first: one line of the song per line.");
    const assetId = p.audioAssetId;
    const asset = st.assets[assetId];
    if (!asset?.files.original) return;
    const prefs = lyricsPrefs();
    let language = o.language ?? prefs.language;
    // "Detect" is the weakest choice; the letters of the pasted words tell Hindi, Telugu and so on.
    const told = languageOf(text);
    if (language === "auto" && told !== "english") language = told;
    const model = o.model ?? prefs.model ?? (language === "english" ? "better" : "best");
    saveLyricsPrefs({ language, model });
    const win = lyricsWindow(p);
    lyricsStop = false;
    S().set({ lyricsJob: { phase: "download", progress: 0 }, lyricsError: null });
    try {
      const words = await hearSong(asset, { model, language, from: win?.from, to: win?.to, gpu: lyricsPrefs().gpu !== false }, (pr) => S().set({ lyricsJob: pr }), () => lyricsStop);
      if (S().project?.audioAssetId !== assetId) return; // the song changed meanwhile
      const heard = lyricsFromWords(words);
      const from = win?.from ?? 0;
      const to = win?.to ?? p.analysis?.duration ?? asset.duration ?? 30;
      const { lines, matched, total } = alignPastedDetailed(text, heard, from, to, language);
      if (!lines.length) return S().notify("Paste the song's words first: one line of the song per line.");
      S().update((d) => {
        d.lyrics = { assetId, language, lines, from, to, pasted: true, heard: heard.length ? heard : null };
        d.style.lyrics = { look: "karaoke", ...(d.style.lyrics ?? {}), on: true };
      });
      cmd.refreshLyrics();
      if (matched >= Math.max(2, Math.ceil(total * 0.5))) S().notify(`Your words are timed to the singing: ${matched} of ${total} lines matched. Check them, and use “Words early or late?” to nudge.`, "ok");
      else
        S().notify(
          matched
            ? `Only ${matched} of ${total} lines could be matched to the singing; the rest are spread between them. For an exact fit use “Tap along”.`
            : "The singing could not be matched to your words, so they are spread out evenly. Try the Best model, or use “Tap along”.",
          "error",
        );
    } catch (e) {
      if (e instanceof StoppedError) return S().notify("Stopped matching the words.");
      const m = e instanceof Error ? e.message : "Couldn't match the words to the song.";
      S().set({ lyricsError: m });
      S().notify(m, "error");
    } finally {
      S().set({ lyricsJob: null });
    }
  },

  /** Stop finding the song's words, at once (the speech model is ended). */
  stopLyrics() {
    lyricsStop = true;
    if (S().lyricsJob) stopSpeech();
  },

  /** Show the words in Roman letters (Hinglish) or in their own letters. Remembered for next time. */
  setLyricsWriting(script: "roman" | "native") {
    const ly = S().project?.lyrics;
    saveLyricsPrefs({ script });
    if (!ly || ly.pasted) return;
    if (script === "roman" && ly.script !== "roman") {
      const native = ly.lines;
      S().update((d) => void (d.lyrics = { ...ly, script: "roman", native, lines: native.map((l) => ({ ...l, text: toRoman(l.text, ly.language) })) }));
    } else if (script === "native" && ly.script === "roman" && ly.native) {
      const native = ly.native;
      S().update((d) => void (d.lyrics = { ...ly, script: null, native: null, lines: native }));
    } else return;
    cmd.refreshLyrics();
  },

  /**
   * Use words the user pasted (one line per line), timed with the words the app heard (if it
   * listened already), otherwise spread over the reel's part of the song.
   */
  pasteLyrics(text: string) {
    const p = S().project;
    if (!p?.audioAssetId) return;
    const ly = p.lyrics && p.lyrics.assetId === p.audioAssetId ? p.lyrics : null;
    const heard = !ly ? [] : ly.pasted ? (ly.heard ?? []) : (ly.native ?? ly.lines);
    const win = lyricsWindow(p) ?? { from: 0, to: p.analysis?.duration ?? 30 };
    const lines = alignPasted(text, heard, ly?.from ?? win.from, ly?.to ?? win.to, ly?.language ?? lyricsPrefs().language);
    if (!lines.length) return S().notify("Paste the song's words first: one line of the song per line.");
    const assetId = p.audioAssetId;
    S().update((d) => {
      d.lyrics = { assetId, language: ly?.language ?? lyricsPrefs().language, lines, from: ly?.from ?? win.from, to: ly?.to ?? win.to, pasted: true, heard: heard.length ? heard : null };
      d.style.lyrics = { look: "karaoke", ...(d.style.lyrics ?? {}), on: true };
    });
    S().set({ lyricsError: null });
    S().notify(heard.length ? `Using your words: ${lines.length} lines, timed to the singing.` : `Using your words: ${lines.length} lines, spread over the reel. Tap "Find the words" too to time them to the singing.`, "ok");
    cmd.refreshLyrics();
  },

  /**
   * Use timed words from the online library. A song of the same length is taken as the same copy;
   * otherwise (a cut piece, a reel's audio) the user taps one line to match them.
   */
  useLibraryLyrics(hit: { title: string; artist: string; duration: number; synced: string }) {
    const p = S().project;
    if (!p?.audioAssetId) return;
    const assetId = p.audioAssetId;
    const native = linesFromLrc(hit.synced);
    if (!native.length) return S().notify("Those words have no times. Use “Tap along” for them.", "error");
    const language = languageOf(native.map((l) => l.text).join(" "));
    const roman = lyricsPrefs().script === "roman" && native.some((l) => toRoman(l.text, language) !== l.text);
    const length = p.analysis?.duration ?? S().assets[assetId]?.duration ?? 0;
    const unsynced = !length || !hit.duration || Math.abs(length - hit.duration) > 4;
    S().update((d) => {
      d.lyrics = {
        assetId,
        language,
        lines: roman ? native.map((l) => ({ ...l, text: toRoman(l.text, language) })) : native,
        script: roman ? "roman" : null,
        native: roman ? native : null,
        library: [hit.title, hit.artist].filter(Boolean).join(" · "),
        unsynced,
      };
      d.style.lyrics = { look: "karaoke", ...(d.style.lyrics ?? {}), on: true };
    });
    S().set({ lyricsError: null });
    S().notify(unsynced ? "Got the words. Now play your song and tap the line you hear." : `Got the words: ${native.length} lines.`, "ok");
    cmd.refreshLyrics();
  },

  /** All lines `by` seconds later (negative: earlier). */
  shiftLyrics(by: number) {
    if (!S().project?.lyrics || !by) return;
    S().update((d) => {
      if (!d.lyrics) return;
      d.lyrics.lines = shiftLines(d.lyrics.lines, by);
      if (d.lyrics.native) d.lyrics.native = shiftLines(d.lyrics.native, by);
      d.lyrics.unsynced = false;
    });
    cmd.refreshLyrics();
  },

  /** Line `index` is heard at `time` (seconds of the user's song): move every line to fit. */
  syncLyricLine(index: number, time: number) {
    const l = S().project?.lyrics?.lines[index];
    if (!l) return;
    // A tap comes a moment after the ear hears the line.
    const by = Math.max(0, time - 0.2) - l.start;
    if (Math.abs(by) < 0.01) return S().update((d) => void (d.lyrics && (d.lyrics.unsynced = false)));
    cmd.shiftLyrics(by);
  },

  /** Words the user timed by tapping along with the song. */
  setTappedLyrics(rows: string[], taps: number[]) {
    const p = S().project;
    if (!p?.audioAssetId) return;
    const lines = linesFromTaps(rows, taps);
    if (!lines.length) return;
    const assetId = p.audioAssetId;
    S().update((d) => {
      d.lyrics = { assetId, language: languageOf(rows.join(" ")), lines, pasted: true };
      d.style.lyrics = { look: "karaoke", ...(d.style.lyrics ?? {}), on: true };
    });
    S().set({ lyricsError: null });
    S().notify(`Your words are on the reel: ${lines.length} lines.`, "ok");
    cmd.refreshLyrics();
  },

  /** Rebuild the lyric text on the reel (after the words or their look changed). */
  refreshLyrics() {
    const p = S().project;
    // A falling ball has the words on its steps: the store puts new ones there by itself.
    if (!p || p.steps || !p.clips.some((c) => c.trackId === TRACK_IDS.main)) return;
    const shown = p.clips.some((c) => c.gen?.reason === "lyrics");
    if (p.style.lyrics?.on || shown) S().generate({ mode: "text" });
  },

  /** Turn the song's words on or off, or change their look or font. */
  setLyricsStyle(change: Partial<NonNullable<Project["style"]["lyrics"]>>) {
    S().update((d) => {
      d.style.lyrics = { on: false, look: "karaoke", ...(d.style.lyrics ?? {}), ...change };
    });
    cmd.refreshLyrics();
  },

  /** Fix the words of one line (empty text removes the line). */
  editLyric(index: number, text: string) {
    const ly = S().project?.lyrics;
    if (!ly?.lines[index]) return;
    S().update((d) => {
      if (!d.lyrics) return;
      if (!text.trim()) d.lyrics.lines.splice(index, 1);
      else d.lyrics.lines[index] = editLyricLine(ly.lines[index], text);
    });
    cmd.refreshLyrics();
  },

  removeCaptions() {
    const n = S().project?.clips.filter((c) => c.caption).length ?? 0;
    if (!n) return;
    S().update((d) => {
      d.clips = d.clips.filter((c) => !c.caption);
    });
    S().notify(`${n} captions removed.`);
  },

  /** Motion tracking, step 1: wait for a tap on the preview (the thing this text should follow). */
  startFollow(clipId: string) {
    const { project, time } = S();
    const c = project?.clips.find((x) => x.id === clipId);
    if (!c) return;
    S().setPlaying(false);
    if (time < c.start || time >= c.start + c.duration) S().setTime(r3(c.start + Math.min(0.1, c.duration / 2)));
    S().set({ picking: { kind: "follow", clipId } });
  },

  cancelPick() {
    S().set({ picking: null });
  },

  /** Motion tracking, step 2: the tap (fx, fy: 0..1 of the preview). Tracks and writes x/y keyframes. */
  async followAt(fx: number, fy: number) {
    const st = S();
    const pick = st.picking;
    if (!pick || st.tracking !== null) return;
    S().set({ picking: null, tracking: 0 });
    const p = st.project;
    const text = p?.clips.find((c) => c.id === pick.clipId);
    try {
      if (!p || !text) return;
      const res = await followPoint(p, st.assets, text, st.time, fx, fy, (f) => S().set({ tracking: f }));
      S().update((d) => {
        const c = d.clips.find((x) => x.id === text.id);
        if (!c) return;
        c.keyframes = { ...c.keyframes, x: res.x, y: res.y };
        c.follow = true;
      });
      let msg = "It now follows that in the video. Drag it to adjust; Undo removes it.";
      if (res.kind === "photo") msg = "It now moves with the photo.";
      else if (res.sure < 0.55) msg = "Following, but parts of the video were hard to track: play it back and drag to fix any spot.";
      S().notify(msg);
    } catch (e) {
      S().notify(e instanceof Error ? e.message : "Couldn't follow that.");
    } finally {
      S().set({ tracking: null });
    }
  },

  /** Stop following: the text stays where it is now. */
  stopFollow(clipId: string) {
    const { time } = S();
    S().update((d) => {
      const c = d.clips.find((x) => x.id === clipId);
      if (!c) return;
      const lt = Math.max(0, Math.min(c.duration, time - c.start));
      c.transform.x = r3(valueAt(c, "x", lt));
      c.transform.y = r3(valueAt(c, "y", lt));
      const k = { ...c.keyframes };
      delete k.x;
      delete k.y;
      c.keyframes = k;
      delete c.follow;
    });
  },

  /** Make sure the person finder (for cut-outs and text behind the person) is ready, with a message. */
  personFinder() {
    if (segmenterReady()) return;
    const first = segmenterState().status !== "loading";
    void loadSegmenter().then((ok) => {
      if (!first) return;
      S().notify(ok ? "Person finder ready: it works offline from now on." : "Couldn't download the person finder. Check the internet and try again.");
    });
  },

  addBeatFx(kind: "flash" | "zoomPunch" | "shake" | "rgbSplit" | "blurPulse" | "strobe" | "letterbox" | "blur") {
    const { project, time } = S();
    if (!project) return;
    const dur = kind === "letterbox" ? 3 : kind === "blur" ? 2 : kind === "strobe" ? 0.5 : 0.3;
    const clip = makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: r3(time), duration: dur, fadeOut: kind === "blur" ? 0.5 : 0, fx: { kind, intensity: 1, ...(kind === "letterbox" ? { letterbox: 1 } : {}) } });
    S().update((d) => {
      d.clips.push(clip);
    });
    S().select([clip.id]);
  },

  /**
   * Blur the first `seconds` of the reel: one steady Blur layer on the FX row over every clip
   * there (text stays sharp). Tapping again changes that layer instead of adding another.
   * `clear`: the blur clears over its last part instead of stopping at once.
   */
  blurStart(seconds: number, strength = 1, clear = true) {
    const p = S().project;
    if (!p) return;
    const end = timelineEnd(p.clips.filter((c) => hasPicture([c])));
    if (end <= 0) return S().notify("Add photos or videos to the reel first");
    const dur = r3(Math.max(0.5, Math.min(seconds, end)));
    const fadeOut = clear ? r3(Math.min(0.8, dur * 0.4)) : 0;
    const old = startBlur(p);
    let id = old?.id;
    S().update((d) => {
      const c = old && d.clips.find((x) => x.id === old.id);
      if (c) {
        c.duration = dur;
        c.fadeOut = fadeOut;
        c.fx = { ...c.fx!, intensity: strength, off: false };
        return;
      }
      const clip = makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: 0, duration: dur, fadeOut, fx: { kind: "blur", intensity: strength }, label: "Blur" });
      id = clip.id;
      d.clips.push(clip);
    });
    if (id) S().select([id]);
    S().setTime(0);
    S().notify(`The first ${Math.round(dur * 10) / 10} s are blurred. Drag the Blur layer’s edge on the FX row to make it longer or shorter.`);
  },

  /** Take the blur off the start of the reel. */
  removeStartBlur() {
    const p = S().project;
    const old = p && startBlur(p);
    if (!old) return;
    S().update((d) => void (d.clips = d.clips.filter((c) => c.id !== old.id)));
    S().select([]);
  },

  /**
   * Slow motion / speed ramp / freeze on the selected video clips, built on their beats. Slow
   * motion on the main row can also make the clip longer ("longer"), or longer while the drop
   * stays where it is ("keepDrop"); "keep" leaves the length as it is.
   */
  applySpeedEdit(edit: SpeedEdit, length: "keep" | SlowLength = "keep") {
    const p = S().project;
    if (!p) return;
    const { assets } = S();
    const vids = editableSelection().filter((c) => c.type === "media" && c.assetId && assets[c.assetId]?.kind === "video");
    if (!vids.length) return S().notify("Select a video clip first.");
    let clips = p.clips;
    let stretched: string[] = [];
    if (edit === "slowmo" && length !== "keep") {
      const ids = vids.filter((c) => c.trackId === TRACK_IDS.main).map((c) => c.id);
      const r = slowAndStretch(clips, ids, length, refitOptions());
      if ("error" in r) return S().notify(r.error);
      clips = r.clips;
      stretched = r.stretched;
    }
    const beats = timelineBeats(p).map((b) => b.t);
    const chosen = new Set(vids.map((c) => c.id).filter((id) => !stretched.includes(id)));
    const next = clips.map((c) => {
      if (!chosen.has(c.id)) return c;
      const local = localBeats(beats, c);
      const done = applySpeedEdit(c, edit, assets[c.assetId!]?.duration, { beats: local, hit: local[0] });
      return { ...done, speedEdit: done.speedEdit };
    });
    S().setClips(() => next);
    const music = next.find((c) => c.type === "audio" && c.assetId === p.audioAssetId);
    const reelEnd = Math.max(0, ...next.filter((c) => c.trackId === TRACK_IDS.main).map((c) => c.start + c.duration));
    if (stretched.length && music && music.start + music.duration < reelEnd - 0.05) S().notify("The song ends before the reel does");
    else if (edit === "none" && vids.some((c) => c.stretched)) S().notify("Normal speed. The clip stays longer: use Undo to get the old length back");
  },

  /**
   * Check videos (the reel's own by default) for camera shake, one at a time, so shaky ones are
   * steadied. The result is kept with the video, so each is checked once.
   */
  async steadyVideos(ids?: string[]) {
    if (steadyAbort) return;
    const { project, assets } = S();
    if (!project) return;
    const list = (ids ?? project.media.map((m) => m.assetId)).map((id) => assets[id]).filter((a): a is Asset => !!a && a.kind === "video" && a.status === "ready" && !a.stab);
    if (!list.length) return;
    const ac = new AbortController();
    steadyAbort = ac;
    const skip = (id: string, why: "failed" | "stopped") => S().set({ steadySkipped: { ...S().steadySkipped, [id]: why } });
    // Asked for by name (a button): try again even if it failed before.
    if (ids) S().set({ steadySkipped: Object.fromEntries(Object.entries(S().steadySkipped).filter(([id]) => !ids.includes(id))) });
    try {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const job = (progress: number) => S().set({ steadyJob: { done: i, total: list.length, name: a.name, progress } });
        job(0);
        try {
          const stab = await measureShake(a, job, ac.signal);
          const saved = await api.updateAsset(a.id, { stab }).catch(() => null);
          const now = S().assets[a.id] ?? saved ?? a;
          S().set({ assets: { ...S().assets, [a.id]: { ...now, stab } } });
        } catch (e) {
          if (ac.signal.aborted) {
            for (const rest of list.slice(i)) skip(rest.id, "stopped");
            break;
          }
          console.warn("[steady]", e);
          skip(a.id, "failed");
          S().notify(`Couldn't check “${a.name}” for shake`, "error");
        }
      }
    } finally {
      steadyAbort = null;
      S().set({ steadyJob: null });
    }
  },

  stopSteady() {
    steadyAbort?.abort();
  },

  /** Steady shaky videos in this reel: on (Auto, only where shaky) or off for every video clip. */
  setSteady(on: boolean) {
    if (!S().project) return;
    const { assets } = S();
    S().update((d) => {
      d.style.stabilize = on;
      for (const c of d.clips) {
        if (c.type !== "media" || !c.assetId || assets[c.assetId]?.kind !== "video") continue;
        if (on) delete c.stabilize;
        else c.stabilize = "off";
      }
    });
  },

  /** A light or atmosphere over the selected photos (or the one at the playhead). */
  addLight(preset: LightPreset) {
    const { project, time, selection, assets } = S();
    if (!project) return;
    if (!hasPicture(project.clips)) return S().notify("Add photos or videos first, then add light.");
    const { clips, id } = addLightLayer(project, assets, preset, lightSpan(project, time, selection));
    S().update((d) => {
      d.clips = clips as typeof d.clips;
    });
    S().select([id]);
  },

  /** "Beat Glow" with a ready look: over the selected clips, else over the whole reel. On a reel that has it, the look changes. */
  addGlow(id: string) {
    const p = S().project;
    if (p) cmd.addGlowLook(withGlowLook(glowClips(p.clips)[0]?.fx?.glow ?? newGlow(), id));
  },
  /** The same with any look, also "Backlight". */
  addGlowLook(look: BeatGlowLook) {
    const { project, selection } = S();
    if (!project) return;
    if (!project.clips.some((c) => c.type === "media")) return S().notify("Add a photo or video first.");
    const picked = project.clips.filter((c) => selection.includes(c.id) && c.type === "media");
    const span = picked.length ? { start: Math.min(...picked.map((c) => c.start)), end: Math.max(...picked.map((c) => c.start + c.duration)) } : null;
    const now = glowClips(project.clips)[0]?.fx?.glow;
    const added = addGlowLayer(project, look, span);
    cmd.personFinder();
    S().update((d) => void (d.clips = added.clips as typeof d.clips));
    if (!project.audioAssetId) S().notify("Add a song and the light follows its beats. Until then it breathes slowly.");
    else if (!project.analysis) S().notify("The light follows the beats as soon as they are found.");
    if (!now && !picked.length) return;
    S().select([added.id]);
  },
  removeGlow() {
    S().update((d) => void (d.clips = d.clips.filter((c) => c.fx?.kind !== "beatGlow")));
  },
  /** The look of a "Beat Glow" reel in the setup, and on the timeline when it is there already. */
  setGlow(fn: (l: BeatGlowLook) => void) {
    S().update((d) => {
      const layer = d.clips.find((c) => c.fx?.kind === "beatGlow" && c.fx.glow)?.fx?.glow;
      const look = layer ? lookOf(layer) : (d.style.glow ?? newGlow());
      fn(look);
      d.style.glow = look;
      for (const c of d.clips) if (c.fx?.kind === "beatGlow" && c.fx.glow) Object.assign(c.fx.glow, look, { back: look.back && { ...look.back } });
    });
  },

  /** One of the reference looks (window sun, dark rim, golden smoke, text ending). */
  addLook(look: LookPreset) {
    const { project, time, selection, assets } = S();
    if (!project) return;
    if (!hasPicture(project.clips)) return S().notify("Add photos or videos first.");
    const { clips, id } = addLookLayer(project, assets, look, lightSpan(project, time, selection));
    S().update((d) => {
      d.clips = clips as typeof d.clips;
    });
    S().select([id]);
    if (look.ending) S().notify("Ending card added over the last 2 seconds. Tap the text to change it.", "ok");
  },

  /** An effect on every beat that has none on the Beat FX row ("match": follows the music). */
  fillBeats(kind: FillKind = "match") {
    const p = S().project;
    if (!p) return 0;
    if (!p.analysis || !p.beats.length) {
      S().notify("Add a song first, so the beats can be found.", "error");
      return 0;
    }
    const add = fillMissingBeats(p, kind);
    if (!add.length) {
      S().notify("Every beat already has an effect.");
      return 0;
    }
    S().update((d) => {
      d.clips.push(...add);
    });
    S().notify(`Added ${add.length} effect${add.length === 1 ? "" : "s"} on the empty beats. Undo removes them all.`, "ok");
    return add.length;
  },

  /** An effect on every beat of a group (e.g. all kick beats, or all loud beats) that has none yet. */
  effectsOnBeatGroup(group: BeatGroup, kind: FillKind = "match") {
    const p = S().project;
    if (!p) return 0;
    const add = fillMissingBeats(p, kind, (b) => inBeatGroup(b, group));
    const name = BEAT_GROUPS.find((g) => g.id === group)?.label.toLowerCase() ?? group;
    if (!add.length) {
      S().notify(`Every ${name} beat already has an effect (or there are none in the reel).`);
      return 0;
    }
    S().update((d) => {
      d.clips.push(...add);
    });
    S().notify(`Added ${add.length} effect${add.length === 1 ? "" : "s"} on the ${name} beats. Undo removes them all.`, "ok");
    return add.length;
  },

  /** A transition on every cut that lands on a beat of the group. */
  transitionOnBeatGroup(group: BeatGroup, type: TransitionType) {
    const p = S().project;
    if (!p) return 0;
    const ids = cutsOnBeats(p, group);
    const name = BEAT_GROUPS.find((g) => g.id === group)?.label.toLowerCase() ?? group;
    if (!ids.length) {
      S().notify(`No cut lands on a ${name} beat.`);
      return 0;
    }
    cmd.setTransition(type, ids);
    S().notify(`${TRANSITIONS[type].label} on ${ids.length} cut${ids.length === 1 ? "" : "s"} that land on ${name} beats.`, "ok");
    return ids.length;
  },

  /** Highlight a group's beats on the Beats row. */
  selectBeatGroup(group: BeatGroup) {
    const p = S().project;
    if (!p) return;
    const ids = new Set(p.beats.filter((b) => inBeatGroup(b, group)).map((b) => b.id));
    S().set({ selectedBeats: [...ids], selection: [] });
  },

  /** Growing shake + zoom from `start` to `end` (a build-up), with nothing else on the Beat FX row there. */
  addBuildUp(start: number, end: number) {
    const p = S().project;
    if (!p) return;
    // Never past the end of the reel (the last photo/video).
    const reelEnd = p.clips.filter((c) => c.trackId === TRACK_IDS.main).reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    if (reelEnd > 0) end = Math.min(end, reelEnd);
    if (end - start < 0.2) return;
    const mode = p.style.buildUps && p.style.buildUps !== "auto" && p.style.buildUps !== "off" ? p.style.buildUps : "both";
    const clip = makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: r3(start), duration: r3(end - start), fx: { kind: "buildUp", build: mode, intensity: 1 }, label: "Build-up" });
    const hasHit = end > reelEnd - 0.1 || p.clips.some((c) => c.trackId === TRACK_IDS.fx && Math.abs(c.start - end) < 0.05);
    const punch = hasHit ? null : makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: r3(end), duration: 0.3, fx: { kind: "zoomPunch", intensity: 1 }, label: "zoomPunch" });
    S().update((d) => {
      d.clips = d.clips.filter((c) => c.locked || !(c.trackId === TRACK_IDS.fx && c.start < end - 1e-3 && c.start + c.duration > start + 1e-3));
      d.clips.push(clip);
      if (punch) d.clips.push(punch);
    });
    S().select([clip.id]);
  },

  /** Insert a library asset onto a track at time t (overwrite). Images get 2 beats by default. */
  insertAsset(asset: Asset, t: number, trackId?: string) {
    const p = S().project;
    if (!p) return;
    const track = trackId ?? (asset.kind === "audio" ? TRACK_IDS.audio2 : TRACK_IDS.main);
    const period = beatPeriod(p);
    const dur = asset.kind === "image" ? r3(Math.max(1, period * 4)) : r3(Math.min(asset.duration ?? 5, asset.kind === "audio" ? 600 : 8));
    const clip = makeClip({
      trackId: track,
      type: asset.kind === "audio" ? "audio" : "media",
      assetId: asset.id,
      start: r3(Math.max(0, t)),
      duration: dur,
      volume: asset.kind === "video" ? 0 : 1,
      fit: "cover",
      label: asset.name,
    });
    if (clip.type === "media") {
      clip.motion = { preset: asset.kind === "image" ? "kenBurns" : "none", intensity: 0.6 };
      clip.keyframes = clip.motion.preset === "none" ? {} : buildMotionKeyframes(clip.motion, { duration: dur, seed: clip.id });
    }
    S().update((d) => {
      d.clips = moveClip([...(d.clips as Clip[]), clip], clip.id, clip.start) as typeof d.clips;
      if (asset.kind !== "audio" && !d.media.some((m) => m.assetId === asset.id)) d.media.push({ assetId: asset.id, selected: true });
    });
    S().select([clip.id]);
  },

  addBeatAtPlayhead() {
    const p = S().project;
    if (!p) return;
    const songT = songTimeAt(p, S().time);
    S().update((d) => {
      d.beats.push({ id: uid("beat"), time: songT, strength: 0.8, downbeat: false, locked: true, manual: true });
      d.beats.sort((a, b) => a.time - b.time);
    });
    S().notify("Beat added (locked) — regenerate to cut on it");
  },

  deleteSelectedBeats() {
    const ids = S().selectedBeats.map(baseBeatId);
    if (!ids.length) return false;
    S().update((d) => {
      d.beats = d.beats.filter((b) => !ids.includes(b.id));
    });
    S().set({ selectedBeats: [] });
    return true;
  },

  toggleBeatLock() {
    const ids = S().selectedBeats.map(baseBeatId);
    if (!ids.length) return;
    S().update((d) => {
      const lock = d.beats.some((b) => ids.includes(b.id) && !b.locked);
      for (const b of d.beats) if (ids.includes(b.id)) b.locked = lock;
    });
  },

  regenerateSelected() {
    const ids = editableSelection().filter((c) => c.type === "media").map((c) => c.id);
    if (!ids.length) return S().notify("Select clips to regenerate (locked clips are kept)");
    S().generate({ mode: "clips", clipIds: ids, reroll: { media: true, motion: true, transition: true } });
  },

  regenerateRange() {
    const { range, time } = S();
    const p = S().project;
    if (!p) return;
    const r = range ?? (() => {
      const sec = p.analysis?.sections;
      const offset = -songPlacements(p)[0].offset;
      const s = sec?.find((x) => time + offset >= x.start && time + offset < x.end);
      return s ? ([s.start - offset, s.end - offset] as [number, number]) : null;
    })();
    if (!r) return S().notify("Click a section in the beat lane first");
    S().generate({ mode: "section", range: r });
  },

  fitZoom(viewportPx: number) {
    const p = S().project;
    if (!p) return;
    const end = Math.max(5, timelineEnd(p.clips) + 1);
    S().set({ zoom: Math.max(8, Math.min(600, (viewportPx - 40) / end)) });
  },
};
