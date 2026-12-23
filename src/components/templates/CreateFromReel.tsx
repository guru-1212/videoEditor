"use client";
import { AlertTriangle, Check, Clapperboard, Film, Gauge, Link2, Move, Music2, Palette, ScanFace, Sparkles, Upload, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { downloadLink, findLink, linkDownloadAvailable, useLinkDownloads } from "@/lib/client/link-download";
import { scanReference } from "@/lib/client/reference-scan";
import { newUserStyleId, useUserTemplates, type UserTemplate } from "@/lib/client/user-templates";
import { MOVE_LABELS, type MoveTag } from "@/lib/engine/camera-motion";
import { LOOKS } from "@/lib/engine/looks";
import { FRAMING_LABEL, type Framing } from "@/lib/engine/shot-look";
import { buildReferenceTemplate, everyBeats, patternText, type ReferenceReport, type ReferenceScan, type RefMusic, type ShotInfo, type TemplateEdits } from "@/lib/engine/reference";
import { styleScene } from "@/lib/client/demo";
import type { CutRecipe, StylePreset } from "@/lib/engine/styles";
import type { UserStyleId } from "@/lib/engine/types";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { ShotEditor } from "@/components/templates/ShotEditor";
import { Button, Field, Modal, Progress, Segmented, TextInput, Toggle } from "@/components/ui";

/** How a template cuts, in words. */
export function recipeLabel(r: CutRecipe): string {
  const every = everyBeats;
  if (r.holdIntro) return `Holds the first shot, then cuts ${every(r.main)} from the drop`;
  if (every(r.intro) === every(r.main)) return `A cut ${every(r.main)}`;
  return `Cuts ${every(r.intro)} until the drop, then ${every(r.main)}`;
}

/** Follow the reference cut for cut, or only its feel. */
export function ExactChoice({ value, onChange, size = "md", className }: { value: boolean; onChange: (v: boolean) => void; size?: "sm" | "md"; className?: string }) {
  return (
    <Segmented
      size={size}
      className={className}
      value={value ? "exact" : "feel"}
      onChange={(v) => onChange(v === "exact")}
      options={[
        { value: "exact", label: <span className="whitespace-nowrap">Exact copy</span>, title: "Same song: the same cuts at the same moments. Another song: the same shots, beat for beat." },
        { value: "feel", label: <span className="whitespace-nowrap">Same feel</span>, title: "Shots of about the same length, chosen to fit your song." },
      ]}
    />
  );
}

type Phase = "pick" | "working" | "review" | "error";

interface Draft {
  preset: StylePreset & { id: UserStyleId };
  report: ReferenceReport;
  thumb: string | null;
  source: UserTemplate["source"];
  warnings: string[];
  /** What was measured, to build the template again after a correction. */
  scan: ReferenceScan;
  music: RefMusic;
  shots: ShotInfo[];
  edits: TemplateEdits;
  /** The reference reel, to play next to the copy. */
  video: string;
  /** Copy the reel's colour onto the user's media. */
  colour: boolean;
}

const shortLink = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\.|^m\./, "")}${u.pathname.length > 1 ? u.pathname.slice(0, 28) : ""}`;
  } catch {
    return url.slice(0, 40);
  }
};
const niceName = (raw: string, fallback: string) => {
  const s = raw.replace(/\s*#\S+/g, "").replace(/\s+/g, " ").trim();
  return (s.length > 40 ? `${s.slice(0, 38).trim()}…` : s) || fallback;
};
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/**
 * Make a template from a reference reel: paste a YouTube / Instagram link (Android app) or pick a
 * downloaded video. The reel is measured on the phone and only the measurements are kept.
 */
export function CreateFromReel({ open, onOpenChange, initialLink, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; initialLink?: string | null; onSaved?: (id: UserStyleId) => void }) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [link, setLink] = useState(initialLink ?? "");
  const [progress, setProgress] = useState({ f: 0, msg: "" });
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [name, setName] = useState("");
  const abort = useRef<AbortController | null>(null);
  const mount = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const add = useUserTemplates((s) => s.add);
  const count = useUserTemplates((s) => s.templates.length);
  const canLink = useLinkDownloads();
  /** Frees the reference reel once the review is over. */
  const release = useRef<(() => void) | null>(null);
  const free = () => {
    release.current?.();
    release.current = null;
  };

  const reset = () => {
    free();
    abort.current?.abort();
    abort.current = null;
    setPhase("pick");
    setDraft(null);
    setError("");
    setProgress({ f: 0, msg: "" });
  };

  const run = async (src: { kind: "link"; url: string } | { kind: "video"; file: File }) => {
    free();
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setPhase("working");
    setError("");
    setProgress({ f: 0, msg: src.kind === "link" ? "Starting the download" : "Opening the video" });
    let cleanup = () => {};
    try {
      let video: Blob;
      let audio: Blob | null = null;
      let title: string;
      let label: string;
      let base = 0;
      if (src.kind === "link") {
        const d = await downloadLink(src.url, (f, msg) => setProgress({ f: f * 0.4, msg }), ac.signal);
        ({ video, audio, title, cleanup } = d);
        label = shortLink(src.url);
        base = 0.4;
      } else {
        video = src.file;
        title = src.file.name.replace(/\.[^.]+$/, "");
        label = src.file.name;
      }
      await nextFrame();
      const scan = await scanReference(video, audio, (f, msg) => setProgress({ f: base + f * (1 - base), msg }), ac.signal, mount.current);
      const id = newUserStyleId();
      const built = buildReferenceTemplate(scan.scan, scan.music, { id, name: niceName(title, `My template ${count + 1}`), source: label });
      const url = URL.createObjectURL(video);
      const done = cleanup;
      cleanup = () => {};
      release.current = () => {
        URL.revokeObjectURL(url);
        done();
      };
      setDraft({ preset: { ...built.preset, id }, report: built.report, thumb: scan.thumb, source: { kind: src.kind, label }, warnings: [...scan.warnings, ...built.report.warnings], scan: scan.scan, music: scan.music, shots: built.shots, edits: {}, video: url, colour: true });
      setName(built.preset.name);
      setPhase("review");
    } catch (e) {
      if (ac.signal.aborted) return;
      setError((e as Error).message || "Something went wrong.");
      setPhase("error");
    } finally {
      cleanup();
      if (abort.current === ac) abort.current = null;
    }
  };

  // Opened from a shared link: start right away.
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !initialLink || started.current === initialLink) return;
    const t = setTimeout(() => {
      started.current = initialLink;
      setLink(initialLink);
      if (linkDownloadAvailable()) void run({ kind: "link", url: initialLink });
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialLink]);

  const startLink = () => {
    const url = findLink(link);
    if (!url) {
      setError("Paste a link that starts with https://");
      setPhase("error");
      return;
    }
    void run({ kind: "link", url });
  };

  const save = () => {
    if (!draft) return;
    const preset = { ...draft.preset, name: name.trim() || draft.preset.name };
    if (!draft.colour) delete preset.tone;
    add({ preset, createdAt: new Date().toISOString(), source: draft.source, thumb: draft.thumb, report: draft.report });
    onSaved?.(preset.id);
    reset();
    onOpenChange(false);
  };

  /** Build the template again with what the user corrected. */
  const correct = (edits: TemplateEdits) => {
    if (!draft) return;
    const { id, exact } = draft.preset;
    const built = buildReferenceTemplate(draft.scan, draft.music, { id, name: draft.preset.name, source: draft.source.label }, edits);
    setDraft({ ...draft, edits, preset: { ...built.preset, id, exact }, report: built.report, shots: built.shots });
  };

  const close = (o: boolean) => {
    if (!o) reset();
    onOpenChange(o);
  };

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title="Make a template from a reel"
      description="We copy how the reel is edited: the cut pattern, the drop, the effects, the colour and the camera moves (zoom, pan, turn, shake). It then fits any song you add."
      footer={
        phase === "review" ? (
          <>
            <Button variant="ghost" onClick={reset}>
              Try another
            </Button>
            <Button variant="primary" icon={<Check size={15} />} onClick={save} data-testid="save-template">
              Save template
            </Button>
          </>
        ) : phase === "working" ? (
          <Button variant="ghost" onClick={reset}>
            Cancel
          </Button>
        ) : phase === "error" ? (
          <Button variant="primary" onClick={reset}>
            Back
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5 p-5">
        {phase === "pick" && (
          <>
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Link2 size={15} /> Paste a YouTube or Instagram link
              </p>
              {canLink ? (
                <>
                  <div className="flex gap-2">
                    <TextInput
                      value={link}
                      inputMode="url"
                      placeholder="https://youtube.com/shorts/…"
                      onChange={(e) => setLink(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") startLink();
                      }}
                      className="h-10"
                    />
                    <Button variant="primary" className="h-10 shrink-0" disabled={!link.trim()} onClick={startLink}>
                      Go
                    </Button>
                  </div>
                  <p className="text-[11px] text-faint">Tip: in YouTube or Instagram tap Share → Reel Studio. Private reels can’t be downloaded; save those and pick the video below.</p>
                </>
              ) : (
                <p className="rounded-lg border border-line bg-panel-2 p-3 text-xs text-muted">Links work in the Android app. Here, download the reel first and pick the video file below.</p>
              )}
            </div>
            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wide text-faint">
              <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
            </div>
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Film size={15} /> Pick a video you saved
              </p>
              <input
                ref={fileInput}
                type="file"
                accept="video/*,.mp4,.mov,.webm,.mkv"
                className="hidden"
                data-testid="reference-file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void run({ kind: "video", file: f });
                }}
              />
              <Button icon={<Upload size={15} />} className="h-10 w-full" onClick={() => fileInput.current?.click()}>
                Choose video
              </Button>
              <p className="text-[11px] text-faint">A screen recording or a downloaded reel works. Keep its sound on: the template counts the cuts in its beats.</p>
            </div>
          </>
        )}

        {phase === "working" && (
          <div className="flex flex-col items-center gap-4">
            <div ref={mount} className="flex h-64 w-36 items-center justify-center overflow-hidden rounded-xl border border-line bg-black">
              <Clapperboard size={28} className="text-faint" />
            </div>
            <div className="w-full space-y-2">
              <Progress value={progress.f} />
              <p className="text-center text-sm text-muted" data-testid="reference-progress">
                {progress.msg || "Working"} · {Math.round(progress.f * 100)}%
              </p>
              <p className="text-center text-[11px] text-faint">Keep the app open. A 30-second reel takes about half a minute.</p>
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200" data-testid="reference-error">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        {phase === "review" && draft && <Review draft={draft} name={name} onName={setName} onExact={(exact) => setDraft({ ...draft, preset: { ...draft.preset, exact } })} onEdits={correct} onColour={(colour) => setDraft({ ...draft, colour })} />}
      </div>
    </Modal>
  );
}

/** "8 of 10 shots read clearly: 4 zoom in, 2 pan left, 1 shake". */
function movesSummary(m: ReferenceReport["moves"] | undefined): string {
  if (!m) return "Not measured";
  if (!m.sure) return `No clear camera moves (${m.total} shots): your photos get moves that match its pace`;
  const parts = (Object.entries(m.tags) as [MoveTag, number][])
    .filter(([t]) => t !== "still")
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${n} ${MOVE_LABELS[t]}`);
  return `${m.sure} of ${m.total} shots read clearly${parts.length ? `: ${parts.join(", ")}` : " (camera still)"} · copied onto your photos`;
}

/** "4 close-up, 3 medium, 1 wide shots · your clips are matched to them". */
function framingSummary(f: ReferenceReport["framing"] | undefined): string {
  if (!f) return "Not looked at: your clips fill the shots in your order";
  const parts = (["close", "medium", "wide", "none"] as Framing[]).filter((k) => f[k]).map((k) => `${f[k]} ${FRAMING_LABEL[k]}`);
  return parts.length ? `${parts.join(", ")} · each shot gets your footage that looks like it` : "No shots measured";
}

function Review({ draft, name, onName, onExact, onEdits, onColour }: { draft: Draft; name: string; onName: (v: string) => void; onExact: (v: boolean) => void; onEdits: (e: TemplateEdits) => void; onColour: (v: boolean) => void }) {
  const { report: r, preset } = draft;
  const fx: string[] = [];
  const n = (k: keyof ReferenceReport["transitions"]) => r.transitions[k] ?? 0;
  if (r.flashes) fx.push(`${r.flashes} flash${r.flashes > 1 ? "es" : ""}`);
  if (r.punches) fx.push(`${r.punches} zoom punch${r.punches > 1 ? "es" : ""}`);
  if (n("dissolve")) fx.push(`${n("dissolve")} dissolve${n("dissolve") > 1 ? "s" : ""}`);
  if (n("whip")) fx.push(`${n("whip")} whip${n("whip") > 1 ? "s" : ""}`);
  if (n("flashCut")) fx.push(`${n("flashCut")} flash cut${n("flashCut") > 1 ? "s" : ""}`);
  if (n("fadeBlack") + n("fadeWhite")) fx.push(`${n("fadeBlack") + n("fadeWhite")} fade${n("fadeBlack") + n("fadeWhite") > 1 ? "s" : ""}`);
  const rows: [React.ReactNode, string, string][] = [
    [<Clapperboard key="i" size={14} />, "Shots", `${r.shots} shots · about ${r.medianShot.toFixed(1)} s each${r.medianBeats ? ` (${r.medianBeats.toFixed(1)} beats)` : ""}`],
    [
      <Music2 key="i" size={14} />,
      "Music",
      r.bpm
        ? `${r.bpm} BPM · ${Math.round((r.onBeat ?? 0) * 100)}% of the cuts on the beat${Math.abs(r.lag ?? 0) >= 0.02 ? ` · picture ${Math.round(Math.abs(r.lag) * 1000)} ms ${r.lag > 0 ? "behind" : "ahead of"} the sound, fixed` : ""}`
        : "No beat found",
    ],
    [<Sparkles key="i" size={14} />, "Pattern", preset.recipe ? recipeLabel(preset.recipe) + (r.reveal != null ? ` (change at ${r.reveal.toFixed(1)} s)` : "") : `Shots of about ${preset.pace.target.toFixed(1)} s`],
    ...(r.pattern?.length ? ([[<Gauge key="i" size={14} />, "Beats", `Shot by shot: ${patternText(r.pattern, 16)}`]] as [React.ReactNode, string, string][]) : []),
    [<Zap key="i" size={14} />, "Effects", fx.length ? fx.join(", ") : "Plain cuts"],
    [<Palette key="i" size={14} />, "Look", `${LOOKS[r.look]?.label ?? r.look} colour · ${r.motion} camera motion${r.letterbox ? " · cinema bars" : ""}`],
    [<Move key="i" size={14} />, "Camera", movesSummary(r.moves)],
    [<ScanFace key="i" size={14} />, "People", framingSummary(r.framing)],
  ];
  return (
    <div className="space-y-4" data-testid="reference-review">
      <div className="flex gap-4">
        <ScenePreview id={`draft-${preset.id}`} build={() => styleScene(preset.id, `draft-${preset.id}`, 10, "", "none", {}, preset)} width={126} height={224} still={2.4} autoplay />
        <div className="min-w-0 flex-1 space-y-3">
          <Field label="Name">
            <TextInput value={name} onChange={(e) => onName(e.target.value)} maxLength={48} className="h-9" />
          </Field>
          {draft.thumb && (
            <div className="flex items-center gap-2 text-[11px] text-faint">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={draft.thumb} alt="" className="h-12 w-auto rounded border border-line" />
              <span className="min-w-0 truncate">From {draft.source.label}</span>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-muted">The preview shows sample photos. With the reel’s own song, the cuts land at the same moments. With another song, the same shots follow its beats, in the reel’s order.</p>
        </div>
      </div>
      <div className="space-y-2 rounded-lg border border-line bg-panel-2 p-3">
        {rows.map(([icon, k, v]) => (
          <div key={k} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5 text-muted">{icon}</span>
            <span className="w-16 shrink-0 text-muted">{k}</span>
            <span className="min-w-0 flex-1">{v}</span>
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <ExactChoice value={preset.exact !== false} onChange={onExact} className="w-full" />
        <p className="text-[11px] leading-relaxed text-faint" data-testid="exact-hint">
          {preset.exact !== false
            ? "Same song: the same cuts, effects and change at the same moments. Another song: these shots, beat for beat."
            : "Shots of about the same length, chosen to fit your song’s loud and quiet parts."}
        </p>
      </div>
      <Toggle label="Copy the reel’s colour onto your photos and videos" checked={draft.colour} onChange={onColour} />
      {preset.exact !== false && <ShotEditor video={draft.video} preset={draft.colour ? preset : { ...preset, tone: undefined }} music={draft.music} duration={r.duration} shots={draft.shots} edits={draft.edits} onEdits={onEdits} />}
      {draft.warnings.length > 0 && (
        <ul className="space-y-1 text-[11px] text-amber-300">
          {draft.warnings.map((w) => (
            <li key={w} className="flex gap-1.5">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
