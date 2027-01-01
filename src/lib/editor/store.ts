"use client";
/**
 * Editor state. The project document is immutable (Immer); every edit goes through `update`, which
 * records undo history, marks the document dirty and schedules an autosave. Continuous gestures
 * (dragging a clip, scrubbing a slider) wrap their updates in begin()/commit() so they become a
 * single undo step.
 */
import { refreshWater, staleWater } from "@/lib/engine/water";
import { hasSubjects } from "@/lib/engine/shot-look";
import { addGlowLayer, glowClips, syncGlow } from "@/lib/engine/beat-glow";
import { syncTalk } from "@/lib/engine/talk-fit";
import { refreshSteps, staleSteps, stepsClips } from "@/lib/engine/beat-steps";
import { knowsPitch, withBands } from "@/lib/engine/beat-steps-heavy";
import { produce, type Draft } from "immer";
import { create } from "zustand";
import { api, ApiError, uploadFile } from "@/lib/client/api";
import { footageToDescribe, generateReel, type GenerateOptions } from "@/lib/engine/generator";
import { measureSubjects } from "@/lib/client/subject-scan";
import { saveReel, savesItself } from "@/lib/client/gallery";
import { markersFromAnalysis, migrateProject, TRACK_IDS, uid } from "@/lib/engine/project";
import { newSeed } from "@/lib/engine/random";
import { styleCandidates } from "@/lib/engine/styles";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { extractAudio, isVideoFile } from "@/lib/client/extract-audio";
import type { Asset, BeatAnalysis, Clip, Job, Project, ProjectVersion, StyleId } from "@/lib/engine/types";

export type SaveState = "saved" | "dirty" | "saving" | "error";
/** Which panel fills the lower half of the editor on phones. */
export type MobilePanel = "timeline" | "media" | "edit" | "more";
export type LeftTab = "media" | "music" | "styles" | "transitions" | "effects" | "text" | "versions";
/** The phone tool whose settings are open over the timeline (see components/editor/ClipTools.tsx). */
export type ClipTool =
  | "trim"
  | "sound"
  | "speed"
  | "volume"
  | "filter"
  | "adjust"
  | "fx"
  | "motion"
  | "transition"
  | "crop"
  | "rotate"
  | "position"
  | "bg"
  | "blur"
  | "opacity"
  | "cutout"
  | "chroma"
  | "steady"
  | "text"
  | "textStyle"
  | "textMotion"
  | "follow"
  | "effect"
  | "more";
export type InspectorTab = "clip" | "transform" | "animation" | "effects" | "fx" | "transition" | "audio" | "project";

export interface Upload {
  id: string;
  name: string;
  progress: number;
  error?: string;
  abort?: () => void;
}

export interface Notice {
  id: string;
  kind: "info" | "ok" | "error";
  text: string;
}

const HISTORY_LIMIT = 150;
const SAVE_DELAY = 1200;
const backupKey = (id: string) => `reel-backup:${id}`;

interface EditorState {
  project: Project | null;
  loadError: string | null;
  assets: Record<string, Asset>;
  past: Project[];
  future: Project[];
  txBase: Project | null;
  saveState: SaveState;
  saveError: string | null;
  lastSavedAt: number | null;
  recovery: { at: number; project: Project } | null;

  selection: string[];
  selectedKeyframe: { clipId: string; prop: string; id: string } | null;
  selectedBeats: string[];
  /** Timeline range (e.g. a song section) used by "regenerate section". */
  range: [number, number] | null;
  time: number;
  playing: boolean;
  loop: boolean;
  /** A short replay of the part being edited (a transition, effect or text); null when off. */
  editPreview: EditPreview | null;
  /** Preview playback speed (1 = real time). Export is unaffected. */
  playbackSpeed: number;
  zoom: number; // px per second
  snapping: boolean;
  rippleDelete: boolean;
  previewScale: number; // short side of the preview render, px
  leftTab: LeftTab;
  mobilePanel: MobilePanel;
  /** Version ids of the last "compare styles" batch, shown in the variant switcher. */
  variants: string[];
  inspectorTab: InspectorTab;
  /** Open tool of the phone's bottom bar, or null. */
  tool: ClipTool | null;
  /** Phone: each tap on a clip adds it to the selection or takes it out. */
  multi: boolean;
  /** The clip whose settings were copied, to paste on others. */
  copied: Clip | null;
  /** Waiting for a tap on the preview: the point a text/sticker should follow (motion tracking). */
  picking: { kind: "follow"; clipId: string } | null;
  /** Motion tracking under way (0..1), or null. */
  tracking: number | null;
  /** Auto captions under way, or null. */
  captioning: { phase: "download" | "listen"; progress: number } | null;
  /** Finding the song's words under way, or null. */
  lyricsJob: { phase: "download" | "listen"; progress: number; left?: number; engine?: "gpu" | "cpu"; since?: number } | null;
  /** Why the song's words couldn't be found (cleared when they are found). */
  lyricsError: string | null;
  /** Checking videos for shake (so shaky ones can be steadied), or null. */
  steadyJob: { done: number; total: number; name: string; progress: number } | null;
  /** Videos the shake check did not finish (failed, or stopped), so it is not started again by itself. */
  steadySkipped: Record<string, "failed" | "stopped">;
  /** Looking at the clips for people before Generate matches them to a reference reel, or null. */
  matchJob: { done: number; total: number; name: string; progress: number } | null;
  /** A sound added to an "AI Talk" reel: the user is asked what it is. */
  newSound: Asset | null;
  wizardOpen: boolean;
  exportOpen: boolean;
  shortcutsOpen: boolean;
  jobs: Record<string, Job>;
  uploads: Upload[];
  notices: Notice[];
  generating: boolean;
}

interface EditorActions {
  load(id: string): Promise<void>;
  reset(): void;
  update(recipe: (d: Draft<Project>) => void, opts?: { history?: boolean }): void;
  setClips(fn: (clips: Clip[]) => Clip[]): void;
  /** Look for the people in the pictures a beat light needs them for. */
  placeLights(): void;
  begin(): void;
  commit(): void;
  cancelTx(): void;
  undo(): void;
  redo(): void;
  saveNow(): Promise<void>;
  acceptRecovery(): void;
  dismissRecovery(): void;

  select(ids: string[], additive?: boolean): void;
  setTime(t: number): void;
  setPlaying(p: boolean): void;
  set(partial: Partial<EditorState>): void;
  notify(text: string, kind?: Notice["kind"]): void;

  refreshAssets(ids?: string[]): Promise<void>;
  upload(files: File[], opts?: { asMusic?: boolean; /** Keep only the sound of a picked video, without making it the song. */ soundOnly?: boolean; addToProject?: boolean; folder?: string | null }): Promise<Asset[]>;
  addMedia(ids: string[]): void;
  setMusic(asset: Asset): void;
  analyze(): Promise<void>;
  trackJob(job: Job): void;

  /**
   * Play the moment `at` with `before`/`after` seconds around it, `plays` times, then stop on
   * it. Waits until edits pause (typing, slider drags), so it is safe to call on every change.
   */
  previewEdit(o: { at: number; before: number; after: number; label: string; plays?: number; stopAt?: number }): void;
  generate(opts?: Partial<GenerateOptions>): boolean;
  saveVersion(name?: string): void;
  restoreVersion(id: string): void;
  deleteVersion(id: string): void;
  makeAlternatives(n?: number): void;
  /** Show one of the compared variants and adopt its style and seed. */
  applyVariant(versionId: string): void;
}

export type Editor = EditorState & EditorActions;

export interface EditPreview {
  from: number;
  to: number;
  /** Where playback stops when the replays are done. */
  at: number;
  label: string;
  /** Replays left, counting the one playing now. */
  plays: number;
}

const initial: EditorState = {
  project: null,
  loadError: null,
  assets: {},
  past: [],
  future: [],
  txBase: null,
  saveState: "saved",
  saveError: null,
  lastSavedAt: null,
  recovery: null,
  selection: [],
  selectedKeyframe: null,
  selectedBeats: [],
  range: null,
  time: 0,
  playing: false,
  loop: false,
  editPreview: null,
  playbackSpeed: 1,
  zoom: 80,
  snapping: true,
  rippleDelete: false,
  previewScale: 540,
  leftTab: "media",
  mobilePanel: "timeline",
  variants: [],
  inspectorTab: "clip",
  tool: null,
  multi: false,
  copied: null,
  picking: null,
  tracking: null,
  captioning: null,
  lyricsJob: null,
  steadyJob: null,
  steadySkipped: {},
  matchJob: null,
  newSound: null,
  lyricsError: null,
  wizardOpen: false,
  exportOpen: false,
  shortcutsOpen: false,
  jobs: {},
  uploads: [],
  notices: [],
  generating: false,
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** The person finder couldn't run on this device: reels are made in the user's order (not tried again). */
let describeFailed = false;
/** Clips that couldn't be looked at (an unreadable file): made without matching, not tried again. */
const describeSkip = new Set<string>();

/** Look at each clip for people, one at a time, keeping the result with it (see client/subject-scan.ts). */
async function describeFootage(list: Asset[]) {
  const S = useEditor.getState;
  const ac = new AbortController();
  useEditor.setState({ generating: true });
  try {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const job = (progress: number) => useEditor.setState({ matchJob: { done: i, total: list.length, name: a.name, progress } });
      job(0);
      try {
        const subjects = await measureSubjects(a, job, ac.signal);
        const saved = await api.updateAsset(a.id, { subjects }).catch(() => null);
        const now = S().assets[a.id] ?? saved ?? a;
        useEditor.setState({ assets: { ...S().assets, [a.id]: { ...now, subjects } } });
      } catch (e) {
        console.warn("[match]", a.name, e);
        describeSkip.add(a.id);
        if (/couldn.t start/i.test((e as Error).message)) {
          describeFailed = true;
          S().notify("Couldn't look at your clips for people on this device: the reel uses your order.", "info");
          break;
        }
      }
    }
  } finally {
    useEditor.setState({ matchJob: null, generating: false });
  }
}
let backupTimer: ReturnType<typeof setTimeout> | null = null;
let editPreviewTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
const pollers = new Map<string, ReturnType<typeof setTimeout>>();
/** Exports that are still running: they are followed to the end, also when another reel is opened. */
const exporting = new Set<string>();
/** Finished exports that were told about and saved already. */
const exported = new Set<string>();

export const useEditor = create<Editor>()((set, get) => {
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void get().saveNow(), SAVE_DELAY);
    if (backupTimer) clearTimeout(backupTimer);
    backupTimer = setTimeout(() => {
      const p = get().project;
      if (!p) return;
      try {
        localStorage.setItem(backupKey(p.id), JSON.stringify({ at: Date.now(), project: p }));
      } catch {
        /* storage full or unavailable: the server save still runs */
      }
    }, 300);
  }

  /** "Beat Glow" hangs its light where the person is: videos not looked at yet are looked at now, quietly. */
  let placing = false;
  function placeLights() {
    const p = get().project;
    if (placing || describeFailed || !p || !(p.style.glow || glowClips(p.clips).length)) return;
    const ids = [...p.clips.map((c) => (c.type === "media" && c.trackId === TRACK_IDS.main ? c.assetId : undefined)), ...(p.style.glow ? p.media.map((m) => m.assetId) : [])];
    const next = ids.map((id) => (id ? get().assets[id] : undefined)).find((a) => a?.status === "ready" && !hasSubjects(a.subjects) && !describeSkip.has(a.id));
    if (!next) return;
    placing = true;
    measureSubjects(next, () => {}, new AbortController().signal)
      .then(async (subjects) => {
        const saved = await api.updateAsset(next.id, { subjects }).catch(() => null);
        set((s) => ({ assets: { ...s.assets, [next.id]: { ...(s.assets[next.id] ?? saved ?? next), subjects } } }));
      })
      .catch((e) => {
        console.warn("[glow]", next.name, e);
        describeSkip.add(next.id);
      })
      .finally(() => {
        placing = false;
        placeLights();
      });
  }

  function commitProject(next: Project, history: boolean) {
    const { project, txBase, past } = get();
    if (!project || next === project) return;
    if (history && !txBase) set({ past: [...past, project].slice(-HISTORY_LIMIT), future: [] });
    set({ project: next, saveState: "dirty" });
    scheduleSave();
  }

  /** After undo or redo brought back another song whose beats were never found (or were still being found). */
  function hearAgain(before: Project) {
    const p = get().project;
    if (p?.audioAssetId && p.audioAssetId !== before.audioAssetId && !p.analysis) void get().analyze();
  }

  /** A "Beat Steps" reel whose song was listened to before the app could hear every note: the job that listens again. */
  let noteJob: { id: string; asset: string } | null = null;
  /** Being asked for, and songs where it didn't work (they are tried again when the app is opened the next time). */
  let hearing = false;
  /** Goes up when a reel is left: an answer for the one before isn't taken for the next. */
  let opened = 0;
  const notHeard = new Set<string>();
  /** Every note is known, and for "Heavy" also how deep or high each of them is. */
  const allHeard = (p: Project) => !!p.analysis?.notes && (p.steps?.on !== "heavy" || !p.analysis.notes.length || knowsPitch(p.analysis.notes));
  async function hearNotes() {
    const p = get().project;
    if (hearing || noteJob || !(p?.steps || p?.water) || !p.audioAssetId || p.analysisStatus !== "done" || !p.analysis || allHeard(p) || !get().assets[p.audioAssetId] || notHeard.has(p.audioAssetId)) return;
    hearing = true;
    const now = opened;
    try {
      const job = await api.analyze(p.id, p.audioAssetId, p.beatSettings.sensitivity, p.beatSettings.manualBpm);
      if (now !== opened) return;
      noteJob = { id: job.id, asset: p.audioAssetId };
      get().trackJob(job);
    } catch {
      /* The reel works as before; it is tried again when it is opened the next time. */
      notHeard.add(p.audioAssetId);
    } finally {
      if (now === opened) hearing = false;
    }
  }
  /** Only the notes are taken over: beats moved, added or deleted by hand stay as they are. */
  function applyNotes(job: Job, asset: string) {
    noteJob = null;
    const p = get().project;
    const notes = (job.result?.analysis as BeatAnalysis | undefined)?.notes;
    if (!notes || (notes.length && !knowsPitch(notes))) notHeard.add(asset);
    // Another song by now: that one may have to be listened to as well.
    if (p && p.audioAssetId !== asset) return void hearNotes();
    if (!notes || !(p?.steps || p?.water) || !p.analysis) return;
    if (p.analysis.notes) {
      // Only their pitch was missing: the notes themselves stay as they were, and so does the reel with every other choice.
      if (!p.analysis.notes.length || knowsPitch(p.analysis.notes)) return;
      get().update((d) => void (d.analysis!.notes = withBands(p.analysis!.notes!, notes)), { history: false });
      if (p.steps?.on === "heavy" && knowsPitch(get().project!.analysis!.notes)) get().notify("Your song is ready: deep and high sounds can be told apart now", "ok");
      return;
    }
    const count = (x: Project | null) => (x ? stepsClips(x.clips)[0]?.fx?.steps?.song.hits.length : undefined) ?? 0;
    const before = count(p);
    get().update((d) => void (d.analysis!.notes = notes), { history: false });
    const more = count(get().project) - before;
    if (more > 0) get().notify(`The ball now lands on ${more} more notes of your song`, "ok");
  }

  /** Apply a finished analysis job to the project (the server never edits project.json itself). */
  function applyAnalysis(job: Job) {
    if (noteJob?.id === job.id) return applyNotes(job, noteJob.asset);
    const p = get().project;
    if (!p || p.analysisJobId !== job.id) return;
    if (job.status === "done") {
      const analysis = job.result?.analysis as BeatAnalysis | undefined;
      if (!analysis) return;
      get().update((d) => {
        d.analysis = analysis as Draft<BeatAnalysis>;
        d.analysisStatus = "done";
        d.analysisError = undefined;
        d.beats = markersFromAnalysis(analysis, p.beats);
      }, { history: false });
      // A falling ball made for another song: made again for this one.
      const now = get().project;
      if (now && !get().wizardOpen && (staleSteps(now) || staleWater(now))) get().generate({ mode: "full", seed: newSeed() });
      void get().refreshAssets(p.audioAssetId ? [p.audioAssetId] : undefined);
      get().notify(`Found ${analysis.beats.length} beats · ${analysis.bpm} BPM`, "ok");
      // The song's words are only found when the user asks (Song words step or Text › Song lyrics).
    } else {
      get().update((d) => {
        d.analysisStatus = "error";
        d.analysisError = job.error || (job.status === "canceled" ? "Analysis cancelled" : "Analysis failed");
      }, { history: false });
    }
  }

  return {
    ...initial,

    async load(id) {
      get().reset();
      try {
        const [raw, assets] = await Promise.all([api.getProject(id), api.listAssets()]);
        const project = syncTalk(migrateProject(raw));
        const byId: Record<string, Asset> = {};
        for (const a of assets) byId[a.id] = a;
        let recovery: EditorState["recovery"] = null;
        try {
          const b = localStorage.getItem(backupKey(id));
          if (b) {
            const parsed = JSON.parse(b) as { at: number; project: Project };
            if (parsed.at > Date.parse(project.updatedAt) + 1000) recovery = { at: parsed.at, project: migrateProject(parsed.project) };
            else localStorage.removeItem(backupKey(id));
          }
        } catch {
          /* ignore corrupt backup */
        }
        set({ project, assets: byId, recovery, wizardOpen: project.clips.length === 0, loadError: null });
        // Resume tracking an analysis that was still running when the page was closed.
        if (project.analysisStatus === "pending" && project.analysisJobId) {
          api.job(project.analysisJobId).then((j) => get().trackJob(j)).catch(() => {
            get().update((d) => {
              d.analysisStatus = "error";
              d.analysisError = "The analysis job was lost. Please analyze again.";
            }, { history: false });
          });
        }
        // A song taken over from the last reel: find its beats now.
        if (project.audioAssetId && project.analysisStatus === "none" && byId[project.audioAssetId]) void get().analyze();
        void hearNotes();
        const processing = assets.filter((a) => a.status === "processing").map((a) => a.id);
        if (processing.length) void get().refreshAssets(processing);
        api.jobs({ projectId: id, type: "render" }).then((jobs) => {
          for (const j of jobs) if (j.status === "queued" || j.status === "running") get().trackJob(j);
        }).catch(() => {});
      } catch (e) {
        set({ loadError: (e as Error).message });
      }
    },

    reset() {
      for (const [id, t] of pollers)
        if (!exporting.has(id)) {
          clearTimeout(t);
          pollers.delete(id);
        }
      // (The song of this reel is listened to again when it is opened the next time.)
      noteJob = null;
      hearing = false;
      opened++;
      if (saveTimer) clearTimeout(saveTimer);
      set({ ...initial });
    },

    update(recipe, opts) {
      const p = get().project;
      if (!p) return;
      let next = produce(p, recipe);
      // The falling ball lands on the song's beats and words: when they change, so do its steps.
      if (next.steps && (next.beats !== p.beats || next.lyrics !== p.lyrics || next.analysis !== p.analysis) && next.analysis) next = { ...next, clips: refreshSteps(next) };
      // So do the drops on a photo.
      if (next.water && (next.beats !== p.beats || next.analysis !== p.analysis) && next.analysis) next = { ...next, clips: refreshWater(next) };
      if (next.talk && next.clips !== p.clips) next = syncTalk(next);
      // The light behind the person follows the song and lasts as long as the reel.
      next = syncGlow(next, p);
      commitProject(next, opts?.history !== false);
      if (next.clips !== p.clips) placeLights();
      if (next.steps?.on === "heavy" && next.steps !== p.steps) void hearNotes();
    },

    setClips(fn) {
      get().update((d) => {
        d.clips = fn(d.clips as Clip[]) as Draft<Clip>[];
      });
    },

    placeLights,

    begin() {
      const p = get().project;
      if (p && !get().txBase) set({ txBase: p });
    },
    commit() {
      const { txBase, project, past } = get();
      if (!txBase) return;
      if (project && project !== txBase) set({ past: [...past, txBase].slice(-HISTORY_LIMIT), future: [] });
      set({ txBase: null });
    },
    cancelTx() {
      const { txBase } = get();
      if (txBase) set({ project: txBase, txBase: null });
    },

    undo() {
      const { past, project, future } = get();
      if (!past.length || !project) return;
      const prev = past[past.length - 1];
      set({ past: past.slice(0, -1), future: [project, ...future].slice(0, HISTORY_LIMIT), project: heardAgain(keepVolatile(prev, project), prev), saveState: "dirty" });
      pruneSelection();
      hearAgain(project);
      scheduleSave();
    },
    redo() {
      const { past, project, future } = get();
      if (!future.length || !project) return;
      const next = future[0];
      set({ future: future.slice(1), past: [...past, project], project: heardAgain(keepVolatile(next, project), next), saveState: "dirty" });
      pruneSelection();
      hearAgain(project);
      scheduleSave();
    },

    async saveNow() {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      if (saving) await saving;
      const p = get().project;
      if (!p || get().saveState === "saved") return;
      set({ saveState: "saving" });
      saving = (async () => {
        try {
          const { updatedAt } = await api.saveProject(p);
          // Only mark saved if nothing changed while the request was in flight.
          if (get().project === p) {
            set({ saveState: "saved", saveError: null, lastSavedAt: Date.now() });
            try {
              localStorage.removeItem(backupKey(p.id));
            } catch {
              /* ignore */
            }
          } else set({ saveState: "dirty" });
          set((s) => (s.project && s.project.id === p.id ? { project: { ...s.project, updatedAt } } : {}));
          if (get().saveState === "dirty") scheduleSave();
        } catch (e) {
          set({ saveState: "error", saveError: (e as Error).message });
          if (saveTimer) clearTimeout(saveTimer);
          saveTimer = setTimeout(() => void get().saveNow(), 5000); // retry
        } finally {
          saving = null;
        }
      })();
      await saving;
    },

    acceptRecovery() {
      const r = get().recovery;
      if (!r) return;
      set({ recovery: null });
      commitProject({ ...r.project, updatedAt: get().project?.updatedAt ?? r.project.updatedAt }, true);
      get().notify("Recovered your unsaved changes", "ok");
    },
    dismissRecovery() {
      const p = get().project;
      if (p)
        try {
          localStorage.removeItem(backupKey(p.id));
        } catch {
          /* ignore */
        }
      set({ recovery: null });
    },

    select(ids, additive) {
      const cur = get().selection;
      if (!additive) return set({ selection: ids, selectedKeyframe: null });
      const s = new Set(cur);
      for (const id of ids) {
        if (s.has(id)) s.delete(id);
        else s.add(id);
      }
      set({ selection: [...s], selectedKeyframe: null });
    },
    setTime(t) {
      const p = get().project;
      const end = p ? timelineEnd(p.clips) : 0;
      set({ time: Math.max(0, Math.min(t, Math.max(end, 0))), editPreview: null });
    },
    setPlaying(playing) {
      const p = get().project;
      if (get().editPreview) set({ editPreview: null });
      if (playing && p && get().time >= timelineEnd(p.clips) - 0.02) set({ time: 0 });
      set({ playing });
    },
    set: (partial) => set(partial),
    notify(text, kind = "info") {
      const id = uid("n");
      set((s) => ({ notices: [...s.notices.slice(-3), { id, kind, text }] }));
      setTimeout(() => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })), kind === "error" ? 7000 : 3500);
    },

    async refreshAssets(ids) {
      try {
        const list = await api.listAssets(ids);
        set((s) => {
          const assets = ids ? { ...s.assets } : {};
          for (const a of list) assets[a.id] = a;
          return { assets };
        });
        const pending = list.filter((a) => a.status === "processing").map((a) => a.id);
        if (pending.length) setTimeout(() => void get().refreshAssets(pending), 1000);
      } catch {
        if (ids?.length) setTimeout(() => void get().refreshAssets(ids), 3000);
      }
    },

    async upload(files, opts = {}) {
      // In the order the files were picked (they finish in any order), so the media list keeps it.
      const finished: (Asset | undefined)[] = [];
      if ((opts.asMusic || opts.soundOnly) && files.some(isVideoFile)) {
        // A video picked as music (or as a recording): only its sound is used.
        get().notify("Taking the sound out of the video…");
        const out: File[] = [];
        for (const f of files) {
          if (!isVideoFile(f)) out.push(f);
          else
            try {
              out.push(await extractAudio(f, f.name));
            } catch (e) {
              get().notify(`${f.name}: ${(e as Error).message}`, "error");
            }
        }
        files = out;
      }
      await Promise.all(
        files.map(async (file, i) => {
          const id = uid("up");
          const h = uploadFile(file, {
            folder: opts.folder,
            onProgress: (f) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, progress: f } : u)) })),
          });
          set((s) => ({ uploads: [...s.uploads, { id, name: file.name, progress: 0, abort: h.abort }] }));
          try {
            const asset = await h.promise;
            finished[i] = asset;
            set((s) => ({ assets: { ...s.assets, [asset.id]: asset }, uploads: s.uploads.filter((u) => u.id !== id) }));
          } catch (e) {
            set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, error: (e as Error).message } : u)) }));
            setTimeout(() => set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) })), 8000);
            get().notify(`${file.name}: ${(e as Error).message}`, "error");
          }
        }),
      );
      const done = finished.filter((a): a is Asset => !!a);
      if (done.length) void get().refreshAssets(done.map((a) => a.id));
      const visual = done.filter((a) => a.kind !== "audio");
      if (opts.addToProject !== false && visual.length) get().addMedia(visual.map((a) => a.id));
      const audio = done.find((a) => a.kind === "audio");
      if (audio && !opts.soundOnly && (opts.asMusic || !get().project?.audioAssetId || get().project?.talk)) get().setMusic(audio);
      return done;
    },

    addMedia(ids) {
      get().update((d) => {
        for (const id of ids) if (!d.media.some((m) => m.assetId === id)) d.media.push({ assetId: id, selected: true });
      });
    },

    setMusic(asset) {
      // It would take the place of the two AIs: ask what it is.
      if (get().project?.talk) return set({ newSound: asset });
      get().update((d) => {
        if (d.steps && d.audioAssetId !== asset.id) {
          // The correction of the landings and the chosen part belong to the last song.
          delete d.steps.look.shift;
          for (const c of d.clips) if (c.fx?.steps) delete c.fx.steps.shift;
          d.style.songStart = null;
        }
        if (d.water && d.audioAssetId !== asset.id) d.style.songStart = null;
        d.audioAssetId = asset.id;
        d.analysis = null;
        d.analysisStatus = "none";
        d.beats = [];
        d.clips = d.clips.filter((c) => !(c.trackId === TRACK_IDS.music && c.type === "audio"));
      });
      void get().analyze();
    },

    async analyze() {
      const p = get().project;
      if (!p?.audioAssetId) return;
      try {
        const job = await api.analyze(p.id, p.audioAssetId, p.beatSettings.sensitivity, p.beatSettings.manualBpm);
        get().update((d) => {
          d.analysisStatus = "pending";
          d.analysisJobId = job.id;
          d.analysisError = undefined;
        }, { history: false });
        get().trackJob(job);
      } catch (e) {
        get().update((d) => {
          d.analysisStatus = "error";
          d.analysisError = (e as Error).message;
        }, { history: false });
      }
    },

    trackJob(job) {
      set((s) => ({ jobs: { ...s.jobs, [job.id]: job } }));
      if (pollers.has(job.id)) clearTimeout(pollers.get(job.id)!);
      const finished = job.status === "done" || job.status === "error" || job.status === "canceled";
      if (job.type === "render") {
        if (!finished) exporting.add(job.id);
        else {
          exporting.delete(job.id);
          pollers.delete(job.id);
          if (exported.has(job.id)) return;
          exported.add(job.id);
        }
      }
      if (finished) {
        pollers.delete(job.id);
        if (job.type === "analyze") applyAnalysis(job);
        if (job.type === "render") {
          const key = job.status === "done" && job.result?.file ? String(job.result.file) : null;
          if (key && savesItself()) {
            get().notify("Export ready: saving it to your gallery", "ok");
            void saveReel(key).then((said) => get().notify(said ?? "The reel is ready, but saving it didn't work. Open Export to try again.", said ? "ok" : "error"));
          } else if (job.status === "done") get().notify("Export ready — open Export to download", "ok");
          else if (job.status === "error") get().notify(`Export failed: ${job.error ?? "unknown error"}`, "error");
        }
        return;
      }
      pollers.set(
        job.id,
        setTimeout(async () => {
          try {
            get().trackJob(await api.job(job.id));
          } catch (e) {
            if (e instanceof ApiError && e.status === 404) {
              pollers.delete(job.id);
              exporting.delete(job.id);
              if (noteJob?.id === job.id) {
                notHeard.add(noteJob.asset);
                noteJob = null;
                set((s) => ({ jobs: { ...s.jobs, [job.id]: { ...job, status: "canceled" } } }));
              }
            }
            else get().trackJob(job); // transient: keep polling
          }
        }, 700),
      );
    },

    previewEdit({ at, before, after, label, plays = 2, stopAt }) {
      if (editPreviewTimer) clearTimeout(editPreviewTimer);
      editPreviewTimer = setTimeout(() => {
        editPreviewTimer = null;
        const p = get().project;
        if (!p) return;
        const end = timelineEnd(p.clips);
        if (end <= 0) return;
        const point = Math.max(0, Math.min(at, end));
        const from = Math.max(0, point - before);
        const to = Math.min(end, point + after);
        if (to - from < 0.2) return;
        const stop = Math.max(from, Math.min(stopAt ?? point + 0.05, to));
        set({ editPreview: { from, to, at: stop, label, plays: Math.max(1, plays) }, time: from, playing: true });
      }, 450);
    },

    generate(opts = {}) {
      const p = get().project;
      if (!p) return false;
      const mode = opts.mode ?? "full";
      // A reel template whose shots were looked at for people: look at the clips first (once each).
      if (mode === "full" && !get().matchJob && !describeFailed) {
        const todo = footageToDescribe(p, get().assets).filter((a) => !describeSkip.has(a.id));
        if (todo.length) {
          void describeFootage(todo).then(() => get().generate(opts));
          return true;
        }
      }
      const seed = opts.seed ?? (mode === "full" ? p.style.seed : mode === "text" ? (p.generation?.seed ?? p.style.seed) : newSeed());
      try {
        set({ generating: true });
        const res = generateReel(p, get().assets, { styleId: p.style.presetId, ...opts, seed, mode });
        get().update((d) => {
          d.clips = res.clips as Draft<Clip>[];
          if (d.style.glow && mode === "full" && !glowClips(res.clips).length) d.clips = addGlowLayer({ ...p, clips: res.clips }, p.style.glow!, null).clips as Draft<Clip>[];
          if (mode === "full") {
            d.generation = res.generation as Draft<Project["generation"]>;
            d.style.seed = seed;
          }
        });
        if (mode === "full") set({ selection: [], time: 0 });
        if (mode !== "text") for (const w of res.warnings) get().notify(w, "info");
        return true;
      } catch (e) {
        get().notify((e as Error).message, "error");
        return false;
      } finally {
        set({ generating: false });
      }
    },

    saveVersion(name) {
      const p = get().project;
      if (!p || !p.clips.length) return;
      const v: ProjectVersion = {
        id: uid("ver"),
        name: name || `Version ${p.versions.length + 1}${p.generation ? ` · ${p.generation.styleId} · ${p.generation.seed}` : ""}`,
        createdAt: new Date().toISOString(),
        generation: p.generation,
        tracks: p.tracks,
        clips: p.clips,
      };
      get().update((d) => {
        d.versions.unshift(v as Draft<ProjectVersion>);
        d.versions.splice(12);
      });
    },
    restoreVersion(id) {
      const v = get().project?.versions.find((x) => x.id === id);
      if (!v) return;
      get().update((d) => {
        d.clips = v.clips as Draft<Clip>[];
        d.tracks = v.tracks as Draft<Project["tracks"]>;
        d.generation = v.generation as Draft<Project["generation"]>;
      });
      set({ selection: [] });
    },
    deleteVersion(id) {
      get().update((d) => {
        d.versions = d.versions.filter((x) => x.id !== id);
      });
    },

    /**
     * Generate n variants in different styles (the chosen style first, then others that suit the
     * music), keep them as versions and show the first.
     */
    makeAlternatives(n = 3) {
      const p = get().project;
      if (!p) return;
      if (p.clips.length) get().saveVersion(`Before variants · ${new Date().toLocaleTimeString()}`);
      const values = p.analysis?.energy.values ?? [];
      const meanE = values.length ? values.reduce((x, y) => x + y, 0) / values.length : 0.5;
      const candidates = styleCandidates(p.analysis?.bpm ?? 0, meanE, newSeed());
      const styles: StyleId[] = (p.style.presetId === "auto" ? candidates : [p.style.presetId, ...candidates.filter((s) => s !== p.style.presetId)]).slice(0, n);
      const created: ProjectVersion[] = [];
      for (let i = 0; i < styles.length; i++) {
        const seed = newSeed();
        try {
          const cur = get().project!;
          const res = generateReel(cur, get().assets, { seed, styleId: styles[i], mode: "full" });
          created.push({
            id: uid("ver"),
            name: `Variant ${String.fromCharCode(65 + i)} · ${res.generation.styleId} · ${seed}`,
            createdAt: new Date().toISOString(),
            generation: res.generation,
            tracks: cur.tracks,
            clips: res.clips,
          });
        } catch (e) {
          get().notify((e as Error).message, "error");
          return;
        }
      }
      get().update((d) => {
        d.versions.unshift(...(created as Draft<ProjectVersion>[]));
        d.versions.splice(12);
        d.clips = created[0].clips as Draft<Clip>[];
        d.generation = created[0].generation as Draft<Project["generation"]>;
        d.style.seed = created[0].generation!.seed;
        d.style.presetId = created[0].generation!.styleId;
      });
      set({ variants: created.map((v) => v.id), selection: [], time: 0 });
      get().notify(`Made ${created.length} variants in different styles — switch between them above the preview`, "ok");
    },

    applyVariant(versionId) {
      const v = get().project?.versions.find((x) => x.id === versionId);
      if (!v) return;
      get().update((d) => {
        d.clips = v.clips as Draft<Clip>[];
        d.tracks = v.tracks as Draft<Project["tracks"]>;
        d.generation = v.generation as Draft<Project["generation"]>;
        if (v.generation) {
          d.style.presetId = v.generation.styleId;
          d.style.seed = v.generation.seed;
        }
      });
      set({ selection: [], time: 0 });
    },
  };

  function pruneSelection() {
    const p = get().project;
    if (!p) return;
    const ids = new Set(p.clips.map((c) => c.id));
    set((s) => ({ selection: s.selection.filter((id) => ids.has(id)) }));
  }
});

/** A step back (or forward) to before the song's pitch was known: with it, "Heavy" lands on other sounds than it did then. */
const heardAgain = (now: Project, then: Project): Project =>
  now.steps?.on === "heavy" && now.analysis && now.analysis !== then.analysis && then.analysis ? { ...now, clips: refreshSteps(now) } : now;

/** Undo/redo must not roll back server-driven state (analysis results). */
function keepVolatile(target: Project, current: Project): Project {
  // Another song: its own beats belong to it.
  if (target.audioAssetId !== current.audioAssetId) return { ...target, updatedAt: current.updatedAt };
  return {
    ...target,
    analysis: current.analysis,
    analysisStatus: current.analysisStatus,
    analysisError: current.analysisError,
    analysisJobId: current.analysisJobId,
    beats: target.beats.length ? target.beats : current.beats,
    updatedAt: current.updatedAt,
  };
}

/** Flush pending changes when the tab is hidden or closed. */
export function installUnloadSave() {
  const flush = () => {
    const { project, saveState } = useEditor.getState();
    if (!project || saveState === "saved") return;
    // keepalive bodies are capped at 64 KB, so the local backup is the reliable path on close.
    try {
      localStorage.setItem(backupKey(project.id), JSON.stringify({ at: Date.now(), project }));
    } catch {
      /* ignore */
    }
    void api.saveProject(project, true).catch(() => {});
  };
  const onVis = () => document.visibilityState === "hidden" && flush();
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", onVis);
  const onBefore = (e: BeforeUnloadEvent) => {
    if (useEditor.getState().saveState !== "saved") e.preventDefault();
  };
  window.addEventListener("beforeunload", onBefore);
  return () => {
    window.removeEventListener("pagehide", flush);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("beforeunload", onBefore);
  };
}

/** Convenience selectors */
export const selectedClips = (s: Editor): Clip[] => (s.project ? s.project.clips.filter((c) => s.selection.includes(c.id)) : []);
