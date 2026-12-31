"use client";
import { StepsSongPart } from "./BeatSteps";
import {
  AudioLines,
  Check,
  Clapperboard,
  Dices,
  Download,
  FolderOpen,
  History,
  Images,
  Music2,
  Plus,
  RefreshCw,
  Replace,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cmd } from "@/lib/editor/commands";
import { useEditor, type LeftTab } from "@/lib/editor/store";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { FX_KINDS } from "@/lib/engine/labels";
import { MOTIONS, MOTION_PRESETS } from "@/lib/engine/motion";
import { SURE } from "@/lib/engine/camera-motion";
import { newSeed } from "@/lib/engine/random";
import { applyStyleChoice, PLAIN_STYLE_IDS, SLOW_TEMPLATE_IDS, styleOf, TEMPLATE_IDS } from "@/lib/engine/styles";
import { useMyTemplates } from "@/lib/client/user-templates";
import { TRANSITIONS, TRANSITION_TYPES } from "@/lib/engine/transitions";
import type { BuildUpMode, ReelLength, StyleId, TextSpec } from "@/lib/engine/types";
import { BEAT_GROUPS, beatsInGroup, cutsOnBeats, fillMissingBeats, hasBeatSounds, inBeatGroup, type BeatGroup, type FillKind } from "@/lib/engine/beat-fill";
import { lightScene, transitionScene } from "@/lib/client/demo";
import { BackSection } from "./BackLight";
import { GlowSection } from "./BeatGlow";
import { FEEL_IDS, FEELS, lightsOn, speedOn } from "@/lib/engine/feel";
import { ATMOS_PRESETS, LIGHT_PRESETS, LOOK_PRESETS, type LightGroup } from "@/lib/engine/lights";
import type { LightSpec } from "@/lib/engine/types";
import { STICKERS } from "@/lib/engine/stickers";
import { CAPTION_LANGUAGES, CAPTION_STYLE_IDS, CAPTION_STYLES, type CaptionStyleId } from "@/lib/engine/captions";
import { CAPTION_MODELS, type CaptionModel } from "@/lib/client/captions";
import { captionClips, startBlur, type CaptionSource } from "@/lib/editor/commands";
import { AssetTile } from "@/components/library/AssetTile";
import { DropZone } from "@/components/library/DropZone";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { Badge, Button, cn, Empty, Field, IconButton, Modal, Progress, Section, Segmented, Select, Slider, Spinner, TextInput, Tip, Toggle } from "@/components/ui";
import { AppliedTick, CopyFromNeighbors, countBy, LookGrid } from "./Inspector";
import { TextTemplatePicker } from "./TextTemplatePicker";
import { BeatPlanCard } from "./BeatPlan";
import { askUsesFor, setUses, UsesBadge, removeFromReel } from "./MediaUses";
import { SongFromLink, SongPlayer } from "./SongTools";
import { TalkSoundPanel } from "./TalkSound";
import { LyricsPanel } from "./Lyrics";

/** What "Continue video" does (media order). */
const CONTINUE_HINT = "Each video plays from start to end, cut on the beats, then the next one (in the Media order). The reel is as long as your videos.";

const S = () => useEditor.getState();

const TABS: { value: LeftTab; label: string; icon: typeof Images }[] = [
  { value: "media", label: "Media", icon: Images },
  { value: "music", label: "Music", icon: Music2 },
  { value: "styles", label: "Style", icon: Wand2 },
  { value: "transitions", label: "Transitions", icon: Clapperboard },
  { value: "effects", label: "Effects", icon: Sparkles },
  { value: "text", label: "Text", icon: Type },
  { value: "versions", label: "Versions", icon: History },
];

export function LeftPanel() {
  const tab = useEditor((s) => s.leftTab);
  const steps = useEditor((s) => !!(s.project?.steps || s.project?.water));
  return (
    <div className="flex h-full w-full shrink-0 border-r border-line bg-panel md:h-auto md:w-auto">
      {/* On a phone these are in the bar at the bottom (PhonePanels.tsx). */}
      <nav className="hidden w-[60px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line py-2 md:flex">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            onClick={() => S().set({ leftTab: value })}
            className={cn(
              "flex w-[52px] flex-col items-center gap-1 rounded-lg py-2 text-[9.5px] font-medium transition-colors",
              tab === value ? "bg-accent-soft text-fg" : "text-muted hover:bg-panel-3 hover:text-fg",
            )}
          >
            <Icon size={17} className={tab === value ? "text-accent-2" : undefined} />
            {label}
          </button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col md:w-[300px] md:flex-none">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === "media" && <MediaTab />}
          {tab === "music" && <MusicTab />}
          {tab === "styles" && (steps ? <StepsStyleTab /> : <StyleTab />)}
          {tab === "transitions" && <TransitionsTab />}
          {tab === "effects" && <EffectsTab />}
          {tab === "text" && <TextTab />}
          {tab === "versions" && <VersionsTab />}
        </div>
        <UploadsBar />
      </div>
    </div>
  );
}

function UploadsBar() {
  const uploads = useEditor((s) => s.uploads);
  if (!uploads.length) return null;
  return (
    <div className="space-y-1.5 border-t border-line p-3">
      {uploads.map((u) => (
        <div key={u.id} className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate">{u.name}</span>
            {u.error ? <span className="shrink-0 text-bad">failed</span> : <span className="shrink-0 tabular-nums text-muted">{Math.round(u.progress * 100)}%</span>}
            {!u.error && u.abort && (
              <button onClick={u.abort} aria-label="Cancel upload" className="text-faint hover:text-fg">
                <X size={12} />
              </button>
            )}
          </div>
          {!u.error && <Progress value={u.progress} />}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Media                                                               */
/* ------------------------------------------------------------------ */

function MediaTab() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const [libOpen, setLibOpen] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const items = project.media.map((m) => ({ ...m, asset: assets[m.assetId] })).filter((m) => m.asset);
  const selectedCount = items.filter((m) => m.selected).length;
  const used = useMemo(() => new Set(project.clips.map((c) => c.assetId)), [project.clips]);
  // Selected photo/video clips can have their content swapped by tapping a tile (no drag needed on touch).
  const selection = useEditor((s) => s.selection);
  const replaceTargets = project.clips.filter((c) => selection.includes(c.id) && c.type === "media" && !c.locked).map((c) => c.id);

  return (
    <>
      <Section help="media" title={`Project media · ${items.length}`} actions={<Button size="sm" variant="ghost" icon={<FolderOpen size={13} />} onClick={() => setLibOpen(true)}>Library</Button>}>
        <DropZone onFiles={(f) => void S().upload(f).then(askUsesFor)} accept={ACCEPT.all} compact title="Add photos & videos" hint={`${FORMATS.image.label} · ${FORMATS.video.label}`} />
        <BeatPlanCard />
        {items.length > 0 && (
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span>
              {selectedCount === items.length ? "All used for generation" : `${selectedCount} of ${items.length} used for generation`}
            </span>
            <button
              className="text-accent-2 hover:underline"
              onClick={() =>
                S().update((d) => {
                  const all = d.media.every((m) => m.selected);
                  d.media.forEach((m) => (m.selected = !all));
                })
              }
            >
              {selectedCount === items.length ? "Deselect all" : "Select all"}
            </button>
          </div>
        )}
        {items.length === 0 ? (
          <Empty icon={<Images size={22} />} title="No media yet">
            Drop photos and videos above. Drag them onto the timeline, or just hit Generate.
          </Empty>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {items.map((m, i) => (
              <div
                key={m.assetId}
                onDragOver={(e) => dragFrom.current !== null && e.preventDefault()}
                onDrop={(e) => {
                  if (dragFrom.current === null) return;
                  e.preventDefault();
                  const from = dragFrom.current;
                  dragFrom.current = null;
                  S().update((d) => {
                    const [x] = d.media.splice(from, 1);
                    d.media.splice(i, 0, x);
                  });
                }}
              >
                <AssetTile
                  asset={m.asset!}
                  selected={m.selected}
                  dim={!m.selected}
                  draggable={m.asset!.status === "ready"}
                  onDragStart={(e) => {
                    dragFrom.current = i;
                    e.dataTransfer.setData("application/x-reel-asset", m.assetId);
                    e.dataTransfer.effectAllowed = "copyMove";
                  }}
                  onSelectToggle={() =>
                    S().update((d) => {
                      const x = d.media.find((y) => y.assetId === m.assetId);
                      if (x) x.selected = !x.selected;
                    })
                  }
                  badge={used.has(m.assetId) ? <span className="rounded bg-black/60 px-1 text-[9px] text-ok">used</span> : undefined}
                  extra={m.asset!.kind !== "audio" ? <UsesBadge assetId={m.assetId} /> : undefined}
                  actions={
                    <>
                    {m.asset!.status === "ready" && (
                      <button
                        aria-label="Add to timeline at playhead"
                        title="Add to timeline at playhead"
                        onClick={(e) => {
                          e.stopPropagation();
                          cmd.insertAsset(m.asset!, S().time);
                        }}
                        className="rounded bg-black/70 p-0.5 text-white hover:bg-accent pointer-coarse:p-1.5"
                      >
                        <Plus size={11} />
                      </button>
                    )}
                    {m.asset!.status === "ready" && replaceTargets.length > 0 && (
                      <button
                        aria-label="Replace selected clip with this"
                        title="Replace the selected clip with this (keeps its beat slot)"
                        onClick={(e) => {
                          e.stopPropagation();
                          cmd.replaceMediaOf(replaceTargets, m.asset!);
                        }}
                        className="rounded bg-black/70 p-0.5 text-white hover:bg-accent pointer-coarse:p-1.5"
                      >
                        <Replace size={11} />
                      </button>
                    )}
                    <button
                      aria-label="Remove from project"
                      title="Remove from project (stays in library)"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromReel(m.assetId);
                      }}
                      className="rounded bg-black/70 p-0.5 text-white hover:bg-bad pointer-coarse:p-1.5"
                    >
                      <X size={11} />
                    </button>
                    </>
                  }
                />
              </div>
            ))}
          </div>
        )}
        {items.length > 0 && (
          <div data-uses-all className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="shrink-0">Use all</span>
            {([1, 2, 3] as const).map((v) => (
              <button key={v} type="button" data-uses-all-set={v} onClick={() => setUses(items.map((x) => x.assetId), v)} className="rounded bg-panel-3 px-2 py-0.5 font-semibold text-muted hover:text-fg">
                {v}×
              </button>
            ))}
            <span className="ml-auto text-faint">tap 1× on a photo to change it</span>
          </div>
        )}
        {items.length > 1 && <p className="text-[10px] text-faint">Drag to reorder (used by “Library order”) or onto the timeline to place — or tap + to add at the playhead. Unselected items are skipped when generating.</p>}
      </Section>
      <LibraryPicker open={libOpen} onOpenChange={setLibOpen} kind="visual" />
    </>
  );
}

/** Pick existing library files into the project (or as music). */
function LibraryPicker({ open, onOpenChange, kind }: { open: boolean; onOpenChange: (o: boolean) => void; kind: "visual" | "audio" }) {
  const assets = useEditor((s) => s.assets);
  const project = useEditor((s) => s.project)!;
  const [picked, setPicked] = useState<string[]>([]);
  const list = Object.values(assets)
    .filter((a) => (kind === "audio" ? a.kind === "audio" : a.kind !== "audio") && a.status !== "error")
    .sort((a, b) => a.order - b.order);
  const inProject = new Set(project.media.map((m) => m.assetId));
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (o) void S().refreshAssets();
        setPicked([]);
      }}
      title={kind === "audio" ? "Choose music from your library" : "Add from your library"}
      className="w-[min(760px,94vw)]"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!picked.length}
            onClick={() => {
              if (kind === "audio") S().setMusic(assets[picked[0]]);
              else S().addMedia(picked);
              onOpenChange(false);
            }}
          >
            {kind === "audio" ? "Use this song" : `Add ${picked.length || ""}`}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 p-4">
        {list.length === 0 && <p className="col-span-full py-8 text-center text-sm text-muted">Your library is empty.</p>}
        {list.map((a) => (
          <AssetTile
            key={a.id}
            asset={a}
            selected={picked.includes(a.id)}
            dim={kind === "visual" && inProject.has(a.id)}
            onClick={() => setPicked((p) => (kind === "audio" ? [a.id] : p.includes(a.id) ? p.filter((x) => x !== a.id) : [...p, a.id]))}
            badge={kind === "visual" && inProject.has(a.id) ? <span className="rounded bg-black/60 px-1 text-[9px] text-muted">in project</span> : undefined}
          />
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Music                                                               */
/* ------------------------------------------------------------------ */

const SECTION_COLORS: Record<string, string> = { intro: "#3b82f6", verse: "#64748b", chorus: "#a855f7", drop: "#f97316", bridge: "#14b8a6", breakdown: "#0ea5e9", outro: "#6366f1", silence: "#334155" };

function MusicTab() {
  const project = useEditor((s) => s.project)!;
  const music = useEditor((s) => (project.audioAssetId ? s.assets[project.audioAssetId] : undefined));
  const job = useEditor((s) => (project.analysisJobId ? s.jobs[project.analysisJobId] : undefined));
  const [libOpen, setLibOpen] = useState(false);
  const a = project.analysis;
  const status = project.analysisStatus;

  if (project.talk)
    return (
      <>
        <TalkSoundPanel onLibrary={() => setLibOpen(true)} />
        <LibraryPicker open={libOpen} onOpenChange={setLibOpen} kind="audio" />
      </>
    );
  return (
    <>
      <Section help="music" title="Music">
        {music ? (
          <div className="flex items-center gap-3 rounded-lg border border-line bg-panel-2 p-2.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-audio/15 text-audio">
              <AudioLines size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{music.name}</p>
              <p className="text-[11px] text-muted">{music.duration ? formatTime(music.duration) : music.status === "processing" ? "Processing…" : ""}</p>
            </div>
            <IconButton
              size="sm"
              label="Remove music"
              onClick={() =>
                S().update((d) => {
                  d.audioAssetId = null;
                  d.analysis = null;
                  d.analysisStatus = "none";
                  d.beats = [];
                  d.clips = d.clips.filter((c) => !(c.type === "audio" && c.assetId === music.id));
                })
              }
            >
              <Trash2 size={13} />
            </IconButton>
          </div>
        ) : null}
        {music && <SongPlayer asset={music} />}
        <DropZone onFiles={(f) => void S().upload(f.slice(0, 1), { asMusic: true, addToProject: false })} accept={ACCEPT.music} multiple={false} compact title={music ? "Replace music" : "Add a song"} hint={`${FORMATS.audio.label}, or a video: its sound is used`} />
        <SongFromLink compact />
        <Button size="sm" variant="ghost" className="w-full" icon={<FolderOpen size={13} />} onClick={() => setLibOpen(true)}>
          Choose from library
        </Button>
      </Section>

      {project.audioAssetId && (
        <Section help="beat-analysis" title="Beat analysis">
          {status === "pending" && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-muted">
                <Spinner className="h-3 w-3" /> {job?.message || "Waiting for the analyzer…"}
              </div>
              <Progress value={job?.progress ?? 0.02} />
              {job && (
                <Button size="sm" variant="ghost" onClick={() => void import("@/lib/client/api").then(({ api }) => api.cancelJob(job.id))}>
                  Cancel
                </Button>
              )}
            </div>
          )}
          {status === "error" && (
            <div className="space-y-2 rounded-lg bg-bad/10 p-3 text-xs text-bad">
              <p>{project.analysisError || "Analysis failed"}</p>
              <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => void S().analyze()}>
                Try again
              </Button>
            </div>
          )}
          {status === "done" && a && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat k="BPM" v={a.bpm.toFixed(0)} sub={`${Math.round(a.bpmConfidence * 100)}% sure`} />
                <Stat k="Beats" v={String(project.beats.length)} sub={`${a.meter}/4 time`} />
                <Stat k="Sections" v={String(a.sections.length)} sub={a.tempoChanges.length ? `${a.tempoChanges.length} tempo chg` : "steady tempo"} />
              </div>
              <div className="flex h-5 overflow-hidden rounded">
                {a.sections.map((s, i) => (
                  <Tip key={i} label={`${s.label} · ${formatTime(s.start)}–${formatTime(s.end)} · energy ${Math.round(s.energy * 100)}%`}>
                    <div className="h-full border-r border-bg/60 last:border-0" style={{ width: `${((s.end - s.start) / a.duration) * 100}%`, background: SECTION_COLORS[s.label] ?? "#555", opacity: 0.4 + s.energy * 0.6 }} />
                  </Tip>
                ))}
              </div>
              <p className="text-[11px] text-faint">Beats show above the timeline. Drag one to nudge it, double-click the lane to add one, Delete to remove. Moved or added beats are locked and always get a cut.</p>
              <Button
                size="sm"
                variant="ghost"
                className="w-full"
                icon={<Download size={13} />}
                onClick={() => {
                  // The detected analysis plus the beat markers as currently edited.
                  const data = { ...a, editedBeats: project.beats };
                  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
                  const link = Object.assign(document.createElement("a"), { href: url, download: "analysis.json" });
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Download analysis.json
              </Button>
            </div>
          )}
          <Slider
            label="Beat sensitivity"
            value={project.beatSettings.sensitivity}
            min={0}
            max={1}
            step={0.05}
            format={(v) => (v < 0.35 ? "strict" : v > 0.65 ? "loose" : "balanced")}
            onChange={(v) => S().update((d) => void (d.beatSettings.sensitivity = v), { history: false })}
          />
          <Field label="Manual BPM" hint="leave empty for auto">
            <TextInput
              type="number"
              min={30}
              max={300}
              placeholder="Auto"
              value={project.beatSettings.manualBpm ?? ""}
              onChange={(e) => S().update((d) => void (d.beatSettings.manualBpm = e.target.value ? Number(e.target.value) : null), { history: false })}
            />
          </Field>
          <Button size="sm" className="w-full" icon={<RefreshCw size={13} />} disabled={status === "pending"} onClick={() => void S().analyze()}>
            Re-analyse with these settings
          </Button>
        </Section>
      )}
      <LibraryPicker open={libOpen} onOpenChange={setLibOpen} kind="audio" />
    </>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel-2 px-1 py-2">
      <p className="text-lg font-bold leading-none">{v}</p>
      <p className="mt-1 text-[10px] uppercase tracking-wide text-muted">{k}</p>
      {sub && <p className="text-[9px] text-faint">{sub}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Style & generation                                                  */
/* ------------------------------------------------------------------ */

export const SONG_PARTS: { value: "start" | "best"; label: string; title: string }[] = [
  { value: "start", label: "From the start", title: "Play the song as is, from its beginning" },
  { value: "best", label: "Best part", title: "Use the most energetic part of the song (e.g. the drop)" },
];

export const LENGTHS: { value: string; label: string }[] = [
  { value: "10", label: "10s" },
  { value: "15", label: "15s" },
  { value: "30", label: "30s" },
  { value: "45", label: "45s" },
  { value: "60", label: "60s" },
  { value: "full", label: "Full" },
];

/** `compact`: the Style panel. "Simple" is only there: the guided setup of a new reel has its own way for it. */
export function StylePicker({ value, onChange, compact }: { value: StyleId | "auto"; onChange: (v: StyleId | "auto") => void; compact?: boolean }) {
  // The user's own templates (from reference reels), saved on this device.
  const mine = useMyTemplates();
  return (
    <div className="space-y-3">
      {mine.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">My templates</p>
          <StyleGrid ids={mine.map((t) => t.preset.id)} value={value} onChange={onChange} compact={compact} />
        </div>
      )}
      <div>
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">Slow motion</p>
        <StyleGrid ids={SLOW_TEMPLATE_IDS} value={value} onChange={onChange} compact={compact} />
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">Templates</p>
        <StyleGrid ids={TEMPLATE_IDS.filter((id) => !SLOW_TEMPLATE_IDS.includes(id))} value={value} onChange={onChange} compact={compact} />
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">Styles</p>
        <StyleGrid ids={["auto", ...(compact || value === "simple" ? (["simple"] as const) : []), ...PLAIN_STYLE_IDS]} value={value} onChange={onChange} compact={compact} />
      </div>
    </div>
  );
}

function StyleGrid({ ids, value, onChange, compact }: { ids: (StyleId | "auto")[]; value: StyleId | "auto"; onChange: (v: StyleId | "auto") => void; compact?: boolean }) {
  return (
    <div className={cn("grid gap-1.5", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
      {ids.map((id) => {
        const s = id === "auto" ? { name: "Auto", description: "Picks a style from the song’s tempo and energy", accent: "#7c5cff" } : styleOf(id);
        return (
          <Tip key={id} label={s.description}>
            <button
              type="button"
              onClick={() => onChange(id)}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                value === id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
              )}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.accent }} />
              <span className="truncate font-medium">{s.name}</span>
              {value === id && <Check size={12} className="ml-auto shrink-0 text-accent-2" />}
            </button>
          </Tip>
        );
      })}
    </div>
  );
}

/**
 * Puts text changes (text style, words, title) on the reel right away, without touching its cuts
 * or shots. Waits until typing pauses.
 */
function useLiveText() {
  const project = useEditor((s) => s.project)!;
  const st = project.style;
  const sig = JSON.stringify([st.textTemplate ?? "none", st.templateText ?? {}, st.title ?? ""]);
  const last = useRef(sig);
  useEffect(() => {
    if (sig === last.current) return;
    const t = setTimeout(() => {
      last.current = sig;
      const p = S().project;
      if (!p || !p.generation || !p.clips.length || p.analysisStatus === "pending" || !S().generate({ mode: "text" })) return;
      // Show the new words: a couple of seconds around the first text.
      const first = S().project?.clips.filter((c) => c.type === "text" && c.gen).sort((x, y) => x.start - y.start)[0];
      if (first) S().previewEdit({ at: first.start, before: 2.5, after: Math.min(first.duration, 3) + 2.5, label: "Your words", plays: 1, stopAt: first.start + Math.min(0.8, first.duration / 2) });
    }, 500);
    return () => clearTimeout(t);
  }, [sig]);
}

/** The Style panel of a "Beat Steps" reel: its song part, then make it again. */
function StepsStyleTab() {
  const project = useEditor((s) => s.project)!;
  const generating = useEditor((s) => s.generating);
  const ready = !!project.analysis && !generating;
  const make = (seed?: string) => {
    if (project.clips.length) S().saveVersion(`Before regenerate · ${new Date().toLocaleTimeString()}`);
    S().generate({ mode: "full", seed });
  };
  return (
    <Section title={project.water ? "Water drops" : "Falling ball"}>
      <p className="-mt-1 text-[11px] text-faint">{project.water ? "Strength, float and where the drops fall: tap “Water drops” on the timeline." : "Ball, steps, wall and ending: tap “Beat steps” on the timeline."}</p>
      <StepsSongPart />
      <Button variant="primary" size="lg" className="w-full" disabled={!ready} icon={generating ? <Spinner /> : <Wand2 size={17} />} onClick={() => make()}>
        {project.clips.length ? "Make it again" : "Make my reel"}
      </Button>
      {project.clips.length > 0 && (
        <Button size="sm" className="w-full" icon={<Dices size={13} />} disabled={!ready} onClick={() => make(newSeed())}>
          {project.water ? "New variation (drops in other places)" : "New variation (another way down)"}
        </Button>
      )}
    </Section>
  );
}

function StyleTab() {
  const project = useEditor((s) => s.project)!;
  const generating = useEditor((s) => s.generating);
  const st = project.style;
  useLiveText();
  const set = (fn: (d: typeof project.style) => void) => S().update((d) => fn(d.style as typeof project.style));
  const pending = project.analysisStatus === "pending";
  return (
    <>
      <Section help="style" title="Style">
        <StylePicker value={st.presetId} onChange={(v) => set((s) => applyStyleChoice(s, v))} compact />
      </Section>
      <Section help="text-template" title="Text on the reel">
        {project.clips.length > 0 && <p className="-mt-1 text-[11px] text-faint">Changes show on your reel right away; the cuts stay as they are.</p>}
        <TextTemplatePicker
          compact
          value={st.textTemplate ?? "none"}
          values={st.templateText ?? {}}
          onChange={(id) => set((s) => void (s.textTemplate = id))}
          onText={(k, v) => set((s) => void (s.templateText = { ...(s.templateText ?? {}), [k]: v }))}
        />
      </Section>
      <Section help="edit-settings" title="Edit settings">
        <Field help="reel-length" label="Reel length">
          <Segmented
            size="sm"
            className="w-full"
            value={String(st.reelLength)}
            onChange={(v) => set((s) => void (s.reelLength = (v === "full" ? "full" : Number(v)) as ReelLength))}
            options={LENGTHS}
          />
        </Field>
        <Field help="song-part" label="Song part" hint={st.reelLength === "full" ? "whole song" : undefined}>
          <Segmented
            size="sm"
            className="w-full"
            value={st.songPart ?? "start"}
            onChange={(v) => set((s) => void ((s.songPart = v), (s.songStart = null)))}
            options={SONG_PARTS}
          />
        </Field>
        <Field group help="cut-speed" label="Beats and shots">
          <BeatPlanCard />
        </Field>
        <Field help="media-order" label="Media order">
          <Segmented
            size="sm"
            className="w-full"
            value={st.orderMode}
            onChange={(v) => set((s) => void (s.orderMode = v))}
            options={[
              { value: "smart", label: "Smart", title: "Best shots on the drops, variety elsewhere" },
              { value: "library", label: "As ordered", title: "Keep the order of the media bin" },
              { value: "shuffle", label: "Shuffle" },
              { value: "continue", label: "Continue", title: CONTINUE_HINT },
            ]}
          />
          {st.orderMode === "continue" && <p data-continue-hint className="mt-1.5 text-[11px] text-muted">{CONTINUE_HINT}</p>}
        </Field>
        <Field group help="feel" label="Feel" hint={FEELS[st.feel ?? "auto"].description}>
          <div className="grid grid-cols-3 gap-1.5" data-feel-picker>
            {FEEL_IDS.map((f) => (
              <button
                key={f}
                type="button"
                data-feel={f}
                aria-pressed={(st.feel ?? "auto") === f}
                onClick={() => set((s) => void (s.feel = f))}
                className={cn("rounded-md border px-1.5 py-1.5 text-[11px] transition-colors", (st.feel ?? "auto") === f ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}
              >
                {FEELS[f].label}
              </button>
            ))}
          </div>
        </Field>
        <Toggle label="Light effects from the music (build-ups, drops, calm parts)" checked={lightsOn(st)} onChange={(v) => set((s) => void (s.autoLights = v))} />
        <Toggle label="Speed edits on videos (slow motion, speed ramps, freeze on the drop)" checked={speedOn(st)} onChange={(v) => set((s) => void (s.autoSpeed = v))} />
        <Slider label="Energy" value={st.intensity} min={0.5} max={1.5} step={0.05} defaultValue={1} format={(v) => (v < 0.85 ? "calmer" : v > 1.15 ? "wilder" : "as styled")} onChange={(v) => set((s) => void (s.intensity = v))} onStart={() => S().begin()} onEnd={() => S().commit()} />
        {st.beatRecipe ? (
          <p className="flex items-center justify-between gap-3 text-xs text-muted" data-own-beat-fx>
            Beat effects: your own (Guided setup › Style › More options)
            <Button size="sm" variant="ghost" onClick={() => set((s) => void (s.beatRecipe = null))}>
              Let the style choose
            </Button>
          </p>
        ) : (
          <Toggle label="Beat effects (flashes, punches, shakes)" checked={st.beatFx} onChange={(v) => set((s) => void (s.beatFx = v))} />
        )}
        <Field help="buildups" label="On build-ups (drum rolls, rising sound before the drop)" hint="orange on the Beats row">
          <Segmented
            size="sm"
            className="w-full"
            value={st.buildUps ?? "auto"}
            onChange={(v) => set((s) => void (s.buildUps = v))}
            options={BUILDUP_OPTIONS}
          />
        </Field>
        {st.custom?.camera && (
          <div data-help="copied-move" className="space-y-1">
            <Toggle
              label="Copy the reel's camera moves (zoom, pan, turn, shake)"
              checked={st.copyMoves !== false}
              onChange={(v) => set((s) => void (s.copyMoves = v))}
            />
            <p className="pl-1 text-[10px] text-faint">
              {st.custom.camera.shots.filter((c) => c.conf >= SURE).length} of {st.custom.camera.shots.length} shots read clearly. Regenerate to apply.
            </p>
          </div>
        )}
        {st.custom?.shots?.some((s) => s.look) && (
          <div data-help="shot-match" className="space-y-1">
            <Toggle
              label="Match my clips to the reel’s shots (close-ups, wide shots, movement)"
              checked={st.matchShots !== false}
              onChange={(v) => set((s) => void (s.matchShots = v))}
            />
            <p className="pl-1 text-[10px] text-faint">{st.orderMode === "continue" || st.orderMode === "shuffle" ? "Works with Best moments or As I ordered (Continue video keeps your order, cut to the reel’s beats)." : "Each shot gets your footage that looks like it. Regenerate to apply."}</p>
          </div>
        )}
        <Toggle label="Best moments from videos (skips dull or shaky parts)" checked={st.smartMoments !== false} onChange={(v) => set((s) => void (s.smartMoments = v))} />
        <Toggle label="Match colour and brightness between clips" checked={st.autoColor !== false} onChange={(v) => set((s) => void (s.autoColor = v))} />
        {(st.textTemplate ?? "none") === "none" && (
          <Field label="Title (optional)">
            <TextInput value={st.title} placeholder="e.g. Summer in Lisbon" onChange={(e) => set((s) => void (s.title = e.target.value))} />
          </Field>
        )}
        <Field help="seed" label="Seed" hint="same seed = same edit">
          <div className="flex gap-1.5">
            <TextInput value={st.seed} onChange={(e) => set((s) => void (s.seed = e.target.value || newSeed()))} className="font-mono" />
            <IconButton label="New random seed" onClick={() => set((s) => void (s.seed = newSeed()))}>
              <Dices size={15} />
            </IconButton>
          </div>
        </Field>
      </Section>
      <Section>
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={generating || pending}
          icon={generating ? <Spinner /> : <Wand2 size={17} />}
          onClick={() => {
            if (project.clips.some((c) => c.gen) && project.clips.length) S().saveVersion(`Before regenerate · ${new Date().toLocaleTimeString()}`);
            S().generate({ mode: "full" });
          }}
        >
          {pending ? "Waiting for beat analysis…" : project.clips.length ? "Regenerate with this seed" : "Generate my reel"}
        </Button>
        {project.clips.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              icon={<Dices size={13} />}
              disabled={generating || pending}
              onClick={() => {
                S().saveVersion(`Before new variation · ${new Date().toLocaleTimeString()}`);
                S().generate({ mode: "full", seed: newSeed() });
              }}
            >
              New variation
            </Button>
            <Button size="sm" icon={<History size={13} />} disabled={generating || pending} onClick={() => S().makeAlternatives(3)}>
              Compare 3 styles
            </Button>
          </div>
        )}
        <p className="text-[11px] text-faint">Locked clips are always kept. Your previous edit is saved in Versions first.</p>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Transitions / effects / text                                         */
/* ------------------------------------------------------------------ */

/** The selected photo/video clips, for showing which options they already use. */
export const BUILDUP_OPTIONS: { value: BuildUpMode; label: string; title: string }[] = [
  { value: "auto", label: "Auto", title: "Shake + zoom when the style has beat effects" },
  { value: "both", label: "Shake+zoom", title: "Shake and zoom in that grow until the drop" },
  { value: "shake", label: "Shake", title: "A shake that grows until the drop" },
  { value: "zoom", label: "Zoom", title: "A zoom in that grows until the drop" },
  { value: "off", label: "Off", title: "Nothing extra on build-ups" },
];

const FILL_OPTIONS: { value: FillKind; label: string; title: string }[] = [
  { value: "match", label: "Match the music", title: "Build-ups: growing shake + zoom; strong beats: flash or zoom punch; soft beats: a small pulse" },
  { value: "flash", label: "Flash", title: "A flash on every empty beat" },
  { value: "zoomPunch", label: "Zoom", title: "A zoom punch on every empty beat" },
  { value: "shake", label: "Shake", title: "A short shake on every empty beat" },
  { value: "rgbSplit", label: "RGB", title: "An RGB split on every empty beat" },
  { value: "blurPulse", label: "Blur", title: "A blur pulse on every empty beat" },
];

const BLUR_SECONDS = [2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} s` }));
const BLUR_STRENGTHS = [
  { value: "0.5", label: "Light" },
  { value: "1", label: "Medium" },
  { value: "1.5", label: "Strong" },
];

/** One tap: a steady blur over the first seconds of the reel (every clip there; text stays sharp). */
function BlurStart() {
  const layer = useEditor((s) => (s.project ? startBlur(s.project) : undefined));
  const [secs, setSecs] = useState(() => String(layer ? Math.min(5, Math.max(2, Math.round(layer.duration))) : 4));
  const [strength, setStrength] = useState(() => String(layer?.fx?.intensity ?? 1));
  const [clear, setClear] = useState(() => (layer ? layer.fadeOut > 0 : true));
  return (
    <div data-blur-start className="space-y-2">
      <p className="-mt-1 text-[11px] text-muted">Blurs every clip in the first seconds of the reel. Your text stays sharp.</p>
      <Field label="How long">
        <Segmented size="sm" className="w-full" value={secs} onChange={setSecs} options={BLUR_SECONDS} />
      </Field>
      <Field label="Strength">
        <Segmented size="sm" className="w-full" value={strength} onChange={setStrength} options={BLUR_STRENGTHS} />
      </Field>
      <Toggle label="Clear slowly at the end" checked={clear} onChange={setClear} />
      <div className="flex gap-1.5">
        <Button size="sm" variant="primary" className="flex-1" data-blur-start-go onClick={() => cmd.blurStart(Number(secs), Number(strength), clear)}>
          {layer ? "Update the blur" : `Blur the first ${secs} s`}
        </Button>
        {layer && (
          <Button size="sm" variant="ghost" data-blur-start-remove onClick={() => cmd.removeStartBlur()}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function FillBeats() {
  const [kind, setKind] = useState<FillKind>("match");
  const hasBeats = useEditor((s) => !!s.project?.analysis && !!s.project.beats.length);
  return (
    <div data-fill-beats className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {FILL_OPTIONS.map((o) => (
          <Tip key={o.value} label={o.title}>
            <button
              type="button"
              data-fill-kind={o.value}
              onClick={() => setKind(o.value)}
              className={cn("rounded-md px-2 py-1 text-[11px]", kind === o.value ? "bg-fx/25 text-fg ring-1 ring-fx/60" : "bg-panel-3 text-muted hover:text-fg")}
            >
              {o.label}
            </button>
          </Tip>
        ))}
      </div>
      <Button size="sm" variant="primary" className="w-full" data-fill-go disabled={!hasBeats} onClick={() => cmd.fillBeats(kind)}>
        Fill missing beats
      </Button>
      <p className="text-[10px] text-faint">{hasBeats ? "Adds an effect on every beat that has none on the Beat FX row. Your own effects stay." : "Add a song first."}</p>
    </div>
  );
}

/** Pick beats by instrument (kick, snare, hi-hat) or loudness, then put an effect or a transition on them. */
function BeatSounds() {
  const project = useEditor((s) => s.project);
  const [group, setGroup] = useState<BeatGroup>("kick");
  const [kind, setKind] = useState<FillKind>("zoomPunch");
  const info = useMemo(() => {
    if (!project?.analysis || !project.beats.length) return null;
    if (!hasBeatSounds(project)) return { known: false as const };
    const counts = Object.fromEntries(BEAT_GROUPS.map((g) => [g.id, beatsInGroup(project, g.id).length])) as Record<BeatGroup, number>;
    // Beats that already have an effect keep it: count only the ones that will get one.
    const free = fillMissingBeats(project, kind, (b) => inBeatGroup(b, group)).length;
    return { known: true as const, counts, free, cuts: cutsOnBeats(project, group).length };
  }, [project, group, kind]);
  if (!info) return <p className="text-[11px] text-faint">Add a song first.</p>;
  if (!info.known)
    return (
      <div className="space-y-1.5" data-beat-sounds="old">
        <p className="text-[11px] text-muted">This song was analysed before instruments were added. Analyse it again to see kick, snare and hi-hat beats.</p>
        <Button size="sm" className="w-full" icon={<RefreshCw size={13} />} onClick={() => void S().analyze()}>
          Analyse the song again
        </Button>
      </div>
    );
  const n = info.counts[group];
  const g = BEAT_GROUPS.find((x) => x.id === group)!;
  const kindLabel = FILL_OPTIONS.find((o) => o.value === kind)?.label ?? "";
  return (
    <div className="space-y-2" data-beat-sounds>
      <p className="text-[10px] text-faint">On the Beats row: the dot is the instrument, the line&rsquo;s colour is how loud the beat is.</p>
      <div className="grid grid-cols-3 gap-1">
        {BEAT_GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            data-beat-group={g.id}
            onClick={() => {
              setGroup(g.id);
              cmd.selectBeatGroup(g.id);
            }}
            className={cn("flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[11px]", group === g.id ? "bg-fx/25 text-fg ring-1 ring-fx/60" : "bg-panel-3 text-muted hover:text-fg")}
          >
            <span className={cn("shrink-0", g.id === "kick" || g.id === "snare" || g.id === "hat" ? "h-2 w-2 rounded-full" : "h-3 w-1 rounded-sm")} style={{ backgroundColor: g.color }} />
            <span className="min-w-0 flex-1 truncate" title={g.label}>
              {g.short}
            </span>
            <span className="text-[10px] tabular-nums text-faint">{info.counts[g.id]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        {FILL_OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            data-beat-sound-kind={o.value}
            onClick={() => setKind(o.value)}
            className={cn("rounded-md px-2 py-1 text-[11px]", kind === o.value ? "bg-fx/25 text-fg ring-1 ring-fx/60" : "bg-panel-3 text-muted hover:text-fg")}
          >
            {o.label}
          </button>
        ))}
      </div>
      <Button size="sm" variant="primary" className="w-full" data-beat-sound-go disabled={!info.free} onClick={() => cmd.effectsOnBeatGroup(group, kind)}>
        {!n ? `No ${g.short.toLowerCase()} beats in the reel` : info.free ? `${kindLabel === "Match the music" ? "Add effects" : `Add ${kindLabel}`} on ${info.free} ${g.short.toLowerCase()} beat${info.free === 1 ? "" : "s"}` : `All ${g.short.toLowerCase()} beats have an effect`}
      </Button>
      {n > info.free && info.free > 0 && <p className="-mt-1 text-[10px] text-faint">{n - info.free} of the {n} already have an effect and keep it.</p>}
      <Select
        value=""
        options={[{ value: "", label: info.cuts ? `Transition on the ${info.cuts} cut${info.cuts === 1 ? "" : "s"} on these beats…` : "No cut lands on these beats" }, ...TRANSITION_TYPES.filter((t) => t !== "cut").map((t) => ({ value: t, label: TRANSITIONS[t].label }))]}
        onChange={(v) => v && cmd.transitionOnBeatGroup(group, v as (typeof TRANSITION_TYPES)[number])}
      />
      <p className="text-[10px] text-faint">Beats that already have an effect keep it. Instruments are guessed from the sound, so a few beats can be off.</p>
    </div>
  );
}

function useSelectedMedia() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  return useMemo(() => (project ? project.clips.filter((c) => c.type === "media" && selection.includes(c.id)) : []), [project, selection]);
}

function TransitionsTab() {
  const selCount = useEditor((s) => s.selection.length);
  const media = useSelectedMedia();
  const used = countBy(media, (c) => (c.transitionIn && c.transitionIn.type !== "cut" ? c.transitionIn.type : null));
  return (
    <Section help="transitions" title="Transitions">
      <p className="-mt-1 text-[11px] text-muted">{selCount ? `Click to apply to the ${selCount} selected clip${selCount > 1 ? "s" : ""}.` : "Goes on the cut nearest to the line. For another cut, move the line there or select clips."}</p>
      <div className="grid grid-cols-3 gap-2">
        {TRANSITION_TYPES.filter((t) => t !== "cut").map((t) => (
          <button key={t} type="button" data-transition={t} onClick={() => cmd.setTransition(t)} className="group relative text-left">
            <AppliedTick n={used[t] ?? 0} of={media.length} className="absolute right-1 top-1 z-10" />
            <ScenePreview id={`lp-tr-${t}`} build={() => transitionScene(t, 0.9)} width={84} height={112} still={1.2} className="ring-1 ring-line transition group-hover:ring-accent" />
            <p className="mt-1 truncate text-[10px] text-muted group-hover:text-fg">{TRANSITIONS[t].label}</p>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button size="sm" onClick={() => cmd.setTransition("cut")} disabled={!selCount}>
          Hard cut
        </Button>
        <Button size="sm" icon={<Dices size={13} />} onClick={() => cmd.randomizeTransitions(selCount === 0)}>
          {selCount ? "Randomize selected" : "Randomize all"}
        </Button>
      </div>
    </Section>
  );
}

function EffectsTab() {
  const selCount = useEditor((s) => s.selection.length);
  const media = useSelectedMedia();
  const motions = countBy(media, (c) => c.motion?.preset);
  const wholeLook = useEditor((s) => s.project?.clips.find((c) => c.trackId === "grade" && c.fx?.kind === "adjust")?.fx?.look ?? "none");
  const atLine = (
    <Section help="beat-fx" title="Beat effects at the line">
      <div className="grid grid-cols-2 gap-1.5">
        {(["flash", "zoomPunch", "shake", "rgbSplit", "blurPulse", "blur", "strobe", "letterbox"] as const).map((k) => (
          <Tip key={k} label={FX_KINDS[k].description}>
            <button type="button" onClick={() => cmd.addBeatFx(k)} className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-left text-[11px] text-muted hover:border-fx/60 hover:text-fg max-md:py-2.5">
              + {FX_KINDS[k].label}
            </button>
          </Tip>
        ))}
      </div>
    </Section>
  );
  return (
    <>
      {media.length > 0 && (
        <Section title="Copy from a neighbour">
          <CopyFromNeighbors ids={media.map((c) => c.id)} />
        </Section>
      )}
      {!selCount && atLine}
      {/* Motion goes on clips: on a phone it is in the clip's own bar, so nothing here is greyed out. */}
      <Section help="motion-list" title="Motion" className={selCount ? undefined : "max-md:hidden"}>
        <p className="-mt-1 text-[11px] text-muted">{selCount ? "Applies to selected clips." : "Select clips first."}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {MOTION_PRESETS.map((m) => (
            <Tip key={m} label={MOTIONS[m].description}>
              <button
                type="button"
                data-motion={m}
                disabled={!selCount}
                onClick={() => cmd.applyMotion(m)}
                className="flex items-center justify-between gap-1 rounded-md border border-line bg-panel-2 px-2 py-1.5 text-left text-[11px] text-muted transition-colors hover:border-line-2 hover:text-fg disabled:opacity-40"
              >
                <span className="truncate">{MOTIONS[m].label}</span>
                {m !== "none" && <AppliedTick n={motions[m] ?? 0} of={media.length} />}
              </button>
            </Tip>
          ))}
        </div>
      </Section>
      <Section help="looks" title="Colour look">
        <p className="-mt-1 text-[11px] text-muted">{selCount ? "Applies to selected clips." : "Nothing selected: applies to the whole reel."}</p>
        <LookGrid value="" onPick={(l) => cmd.applyLook(l)} marks={media.length ? countBy(media, (c) => c.look) : { [wholeLook]: 1 }} of={media.length || 1} />
      </Section>
      <Section help="blur-start" title="Blur the start">
        <BlurStart />
      </Section>
      <BackSection />
      <GlowSection />
      <LightsSection />
      <Section help="fill-beats" title="Fill missing beats">
        <FillBeats />
      </Section>
      <Section help="beat-sounds" title="Effects by instrument & loudness">
        <BeatSounds />
      </Section>
      {selCount > 0 && atLine}
    </>
  );
}

const LIGHT_GROUPS: { id: LightGroup; title: string }[] = [
  { id: "natural", title: "Natural light" },
  { id: "cinematic", title: "Cinematic light" },
  { id: "neon", title: "Neon" },
];

function LightTile({ preset, onPick, id, still = 1.4 }: { preset: { label: string; light: LightSpec; intensity?: number }; onPick: () => void; id: string; still?: number }) {
  return (
    <button type="button" onClick={onPick} className="group relative text-left" data-light-preset={id}>
      <ScenePreview id={`lp-light-${id}`} build={() => lightScene(preset.light, preset.intensity ?? 1, LIGHT_IMAGE[preset.light.kind] ?? 0)} width={84} height={112} still={still} className="ring-1 ring-line transition group-hover:ring-accent" />
      <p className="mt-1 truncate text-[10px] text-muted group-hover:text-fg">{preset.label}</p>
    </button>
  );
}

/** Demo photo per light kind (darker pictures show neon and rim light better). */
const LIGHT_IMAGE: Partial<Record<LightSpec["kind"], number>> = { neon: 2, rim: 2, border: 2, rgb: 2, pulse: 2, silhouette: 3, back: 3, dark: 1 };

function LightsSection() {
  const selCount = useEditor((s) => s.selection.length);
  const layers = useEditor((s) => s.project?.clips.filter((c) => c.fx?.kind === "light").length ?? 0);
  return (
    <Section help="lights" title="Light & atmosphere">
      <p className="-mt-1 text-[11px] text-muted">
        {selCount ? "Adds over the selected photos." : "Adds over the photo at the playhead."} Tap another to switch it. Every value can be changed after: tap the yellow layer on the Light row.
        {layers > 0 && ` ${layers} on the timeline.`}
      </p>
      <p className="pt-1 text-[11px] font-medium text-fg">Looks from the reference reel</p>
      <div className="grid grid-cols-2 gap-2" data-look-presets>
        {LOOK_PRESETS.map((l) => (
          <button key={l.id} type="button" data-look-preset={l.id} onClick={() => cmd.addLook(l)} className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 p-1.5 text-left hover:border-accent/60">
            <ScenePreview id={`lp-look-${l.id}`} build={() => lightScene(l.light, l.intensity, l.id === "darkRim" ? 2 : l.id === "goldenSmoke" ? 3 : 0)} width={36} height={56} still={1.4} className="shrink-0 rounded ring-1 ring-line" />
            <span className="min-w-0">
              <span className="block truncate text-[11px] font-medium text-fg">{l.label}</span>
              <span className="line-clamp-2 block text-[10px] text-faint">{l.description}</span>
            </span>
          </button>
        ))}
      </div>
      {LIGHT_GROUPS.map((g) => (
        <div key={g.id} className="space-y-1.5 pt-1">
          <p className="text-[11px] font-medium text-fg">{g.title}</p>
          <div className="grid grid-cols-3 gap-2">
            {LIGHT_PRESETS.filter((p) => p.group === g.id).map((p) => (
              <LightTile key={p.id} id={p.id} preset={p} onPick={() => cmd.addLight(p)} />
            ))}
          </div>
        </div>
      ))}
      <div className="space-y-1.5 pt-1">
        <p className="text-[11px] font-medium text-fg">Atmosphere</p>
        <div className="grid grid-cols-3 gap-2">
          {ATMOS_PRESETS.map((p) => (
            <LightTile key={p.id} id={p.id} preset={p} onPick={() => cmd.addLight(p)} />
          ))}
        </div>
      </div>
    </Section>
  );
}

const TEXT_PRESETS: { name: string; spec: Partial<TextSpec>; duration: number }[] = [
  { name: "Bold title", spec: { content: "YOUR TITLE", font: "Anton", size: 0.09, weight: 400, uppercase: true, animation: "pop", letterSpacing: 0.02 }, duration: 2.5 },
  { name: "Cinematic", spec: { content: "A STORY", font: "Playfair Display", size: 0.055, weight: 500, uppercase: true, animation: "tracking", letterSpacing: 0.3 }, duration: 3 },
  { name: "Clean caption", spec: { content: "Caption text", font: "Inter", size: 0.035, weight: 600, animation: "fade", background: "#000000aa", shadow: false }, duration: 2.5 },
  { name: "Handwritten", spec: { content: "with love", font: "Dancing Script", size: 0.07, weight: 700, animation: "blurIn" }, duration: 2.5 },
  { name: "Typewriter", spec: { content: "day one.", font: "Montserrat", size: 0.045, weight: 700, animation: "typewriter" }, duration: 3 },
  { name: "Headline", spec: { content: "BIG NEWS", font: "Bebas Neue", size: 0.1, weight: 400, uppercase: true, animation: "slideUp", letterSpacing: 0.04 }, duration: 2 },
  { name: "Word by word", spec: { content: "one word at a time", font: "Montserrat", size: 0.05, weight: 900, animation: "wordByWord", animationOut: "none" }, duration: 2.5 },
  { name: "Letter wave", spec: { content: "good vibes", font: "Inter", size: 0.06, weight: 900, animation: "wave", animationOut: "slideUp" }, duration: 2.5 },
  { name: "Glitch", spec: { content: "GLITCH", font: "Anton", size: 0.09, weight: 400, uppercase: true, animation: "glitch", animationOut: "blurOut" }, duration: 2 },
  { name: "Behind the person", spec: { content: "DREAM", font: "Anton", size: 0.17, weight: 400, uppercase: true, animation: "pop", letterSpacing: 0.02, shadow: false, behind: true }, duration: 3 },
  { name: "Bounce caption", spec: { content: "no way!", font: "Inter", size: 0.04, weight: 800, color: "#111111", background: "#ffffff", shadow: false, animation: "bounce", animationOut: "shrink" }, duration: 2.5 },
];

/** Auto captions: words from the speech, timed, with the word being said highlighted. */
function AutoCaptions() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const busy = useEditor((s) => s.captioning);
  const [source, setSource] = useState<CaptionSource>("videos");
  const [language, setLanguage] = useState("auto");
  const [model, setModel] = useState<CaptionModel>("fast");
  const [style, setStyle] = useState<CaptionStyleId>("pop");
  const counts = { videos: captionClips(project, assets, "videos").length, music: captionClips(project, assets, "music").length, voice: captionClips(project, assets, "voice").length };
  const made = project.clips.filter((c) => c.caption).length;
  return (
    <Section help="captions" title="Auto captions">
      <p className="-mt-1 text-[11px] text-faint">Writes what’s said, on time, and lights up each word as it’s spoken.</p>
      <Field label="Listen to">
        <Segmented
          size="sm"
          className="w-full"
          value={source}
          onChange={setSource}
          options={[
            { value: "videos", label: `Videos (${counts.videos})`, title: "Videos with sound on the timeline" },
            { value: "voice", label: `Voice (${counts.voice})`, title: "Clips on the Audio 2 row (a voice-over)" },
            { value: "music", label: `Song (${counts.music})`, title: "The song's lyrics (works best with clear singing)" },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Language">
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className="h-8 w-full rounded-md border border-line bg-panel-2 px-2 text-xs" data-caption-language>
            {CAPTION_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Quality">
          <Segmented
            size="sm"
            className="w-full"
            value={model}
            onChange={setModel}
            options={(Object.keys(CAPTION_MODELS) as CaptionModel[]).map((m) => ({ value: m, label: CAPTION_MODELS[m].label, title: `One-time download: ${CAPTION_MODELS[m].size}` }))}
          />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-1.5" data-caption-styles>
        {CAPTION_STYLE_IDS.map((s) => {
          const sp = CAPTION_STYLES[s].spec;
          return (
            <button
              key={s}
              type="button"
              data-caption-style={s}
              aria-pressed={style === s}
              onClick={() => setStyle(s)}
              className={cn("flex h-12 items-center justify-center rounded-md border px-1 text-[11px]", style === s ? "border-accent bg-accent-soft" : "border-line bg-panel-2")}
              title={CAPTION_STYLES[s].label}
            >
              <span style={{ fontFamily: sp.font, fontWeight: sp.weight, color: sp.color, background: sp.background ?? undefined, textTransform: sp.uppercase ? "uppercase" : undefined, padding: "1px 4px", borderRadius: 3 }}>
                hey <span style={{ color: sp.highlight ?? sp.color }}>you</span>
              </span>
            </button>
          );
        })}
      </div>
      <Button
        variant="primary"
        className="w-full"
        disabled={!!busy}
        data-caption-go
        onClick={() => void cmd.autoCaptions({ source, language, model, style })}
      >
        {busy ? (busy.phase === "download" ? `Downloading the speech model… ${Math.round(busy.progress * 100)}%` : `Listening… ${Math.round(busy.progress * 100)}%`) : made ? "Make captions again" : "Make captions"}
      </Button>
      {busy && <Progress value={busy.progress} />}
      <p className="text-[10px] text-faint" data-caption-note>
        Free speech model: a one-time download ({CAPTION_MODELS[model].size}), then it works offline. Your audio never leaves the phone.
      </p>
      {made > 0 && !busy && (
        <button type="button" className="text-[11px] text-muted underline" onClick={() => cmd.removeCaptions()} data-caption-remove>
          Remove the {made} captions
        </button>
      )}
    </Section>
  );
}

function TextTab() {
  const project = useEditor((s) => s.project)!;
  const texts = project.clips.filter((c) => c.type === "text").sort((a, b) => a.start - b.start);
  return (
    <>
      <Section help="lyrics" title="Song lyrics">
        <LyricsPanel />
      </Section>
      <AutoCaptions />
      <Section help="add-text" title="Add text at playhead">
        <div className="grid grid-cols-2 gap-2">
          {TEXT_PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              data-text-preset={p.name}
              onClick={() => cmd.addText(p.spec, p.duration)}
              className="flex h-16 flex-col items-center justify-center rounded-lg border border-line bg-panel-2 px-2 transition-colors hover:border-accent/60"
            >
              <span className="truncate text-sm text-fg" style={{ fontFamily: p.spec.font, fontWeight: p.spec.weight, letterSpacing: `${(p.spec.letterSpacing ?? 0) * 0.5}em`, textTransform: p.spec.uppercase ? "uppercase" : undefined }}>
                {p.name}
              </span>
            </button>
          ))}
        </div>
      </Section>
      <Section help="stickers" title="Stickers">
        <p className="-mt-1 text-[11px] text-faint">Added at the white line. Drag to place; tap it › Follow makes it stick to something in the video.</p>
        <div className="grid grid-cols-6 gap-1.5" data-stickers>
          {STICKERS.filter((s) => s.spec.size! > 0.06).map((s) => (
            <Tip key={s.id} label={s.label}>
              <button type="button" data-sticker={s.id} onClick={() => cmd.addText(s.spec, s.duration)} className="flex h-11 items-center justify-center rounded-lg border border-line bg-panel-2 text-xl hover:border-accent/60">
                {s.show}
              </button>
            </Tip>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STICKERS.filter((s) => s.spec.size! <= 0.06).map((s) => (
            <button
              key={s.id}
              type="button"
              data-sticker={s.id}
              onClick={() => cmd.addText(s.spec, s.duration)}
              className="rounded-md px-2 py-1 text-[11px] font-extrabold uppercase"
              style={{ color: s.spec.color, background: s.spec.background ?? undefined }}
            >
              {s.show}
            </button>
          ))}
        </div>
      </Section>
      <Section title={`Text on timeline · ${texts.length}`}>
        {texts.length === 0 && <p className="text-xs text-faint">No text yet.</p>}
        {texts.map((c) => (
          <button
            key={c.id}
            onClick={() => {
              S().select([c.id]);
              S().setTime(c.start + 0.01);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-panel-3"
          >
            <Type size={12} className="text-text" />
            <span className="flex-1 truncate">{c.text?.content}</span>
            <span className="tabular-nums text-faint">{formatTime(c.start)}</span>
          </button>
        ))}
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Versions                                                            */
/* ------------------------------------------------------------------ */

function VersionsTab() {
  const project = useEditor((s) => s.project)!;
  const generating = useEditor((s) => s.generating);
  return (
    <>
      <Section help="versions" title="Versions & alternatives">
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" icon={<History size={13} />} disabled={!project.clips.length} onClick={() => S().saveVersion()}>
            Save current
          </Button>
          <Button size="sm" icon={generating ? <Spinner className="h-3 w-3" /> : <Dices size={13} />} disabled={generating || project.analysisStatus === "pending"} onClick={() => S().makeAlternatives(3)}>
            Compare 3 styles
          </Button>
        </div>
        <p className="text-[11px] text-faint">Compare makes three edits in different styles from the same music and media; switch between them above the preview. Restoring a version replaces the timeline (undo with Ctrl+Z).</p>
      </Section>
      <Section title={`Saved · ${project.versions.length}`}>
        {project.versions.length === 0 && <p className="text-xs text-faint">Nothing saved yet.</p>}
        <div className="space-y-1.5">
          {project.versions.map((v) => {
            const current = project.generation && v.generation && v.generation.seed === project.generation.seed && v.clips.length === project.clips.length;
            return (
              <div key={v.id} className={cn("rounded-lg border p-2.5", current ? "border-accent/60 bg-accent-soft" : "border-line bg-panel-2")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{v.name}</p>
                    <p className="text-[10px] text-faint">
                      {new Date(v.createdAt).toLocaleString()} · {v.clips.filter((c) => c.type === "media").length} shots
                    </p>
                  </div>
                  {current && <Badge className="bg-accent/20 text-accent-2">current</Badge>}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <Button size="sm" icon={<RotateCcw size={12} />} onClick={() => S().restoreVersion(v.id)}>
                    Restore
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => S().deleteVersion(v.id)}>
                    Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Section>
    </>
  );
}

