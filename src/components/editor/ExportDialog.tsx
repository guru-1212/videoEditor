"use client";
import { WatermarkFields } from "./WatermarkFields";
import { AlertTriangle, CheckCircle2, Download, Film, Loader2, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, fileUrl } from "@/lib/client/api";
import { saveReel, savesItself, useSaving } from "@/lib/client/gallery";
import { useEditor } from "@/lib/editor/store";
import { autoName, exportName } from "@/lib/engine/file-name";
import { androidBridge, LOCAL_MODE } from "@/lib/local/mode";
import { formatBytes, formatTime } from "@/lib/engine/formats";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { ASPECT_RATIOS, frameSize, type AspectRatio, type ExportQuality, type ExportSettings, type Job } from "@/lib/engine/types";
import { Button, cn, Field, Modal, Progress, Segmented, Select, Slider, TextInput } from "@/components/ui";
import type { ExportTiming } from "@/lib/local/render";

const PRESETS: { id: string; label: string; hint: string; s: Partial<ExportSettings> }[] = [
  { id: "reels", label: "Reels · TikTok · Shorts", hint: "9:16 · 1080p · 30 fps", s: { aspectRatio: "9:16", resolution: 1080, fps: 30, quality: "high" } },
  { id: "reels60", label: "Smooth 60 fps", hint: "9:16 · 1080p · 60 fps", s: { aspectRatio: "9:16", resolution: 1080, fps: 60, quality: "high" } },
  { id: "feed", label: "Instagram feed", hint: "4:5 · 1080p · 30 fps", s: { aspectRatio: "4:5", resolution: 1080, fps: 30, quality: "high" } },
  { id: "square", label: "Square", hint: "1:1 · 1080p · 30 fps", s: { aspectRatio: "1:1", resolution: 1080, fps: 30, quality: "high" } },
  { id: "youtube", label: "YouTube", hint: "16:9 · 1080p · 30 fps", s: { aspectRatio: "16:9", resolution: 1080, fps: 30, quality: "high" } },
  { id: "max", label: "Maximum quality", hint: "1440p · best encoder settings", s: { resolution: 1440, quality: "max" } },
  { id: "draft", label: "Quick draft", hint: "720p · fastest", s: { resolution: 720, fps: 30, quality: "draft" } },
];

const QUALITY: { value: ExportQuality; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "standard", label: "Standard" },
  { value: "high", label: "High" },
  { value: "max", label: "Max" },
];

function eta(sec?: number | null) {
  if (sec == null || !Number.isFinite(sec)) return "estimating…";
  if (sec < 60) return `${Math.max(1, Math.round(sec))}s left`;
  return `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s left`;
}

export function ExportDialog() {
  const router = useRouter();
  const open = useEditor((s) => s.exportOpen);
  const project = useEditor((s) => s.project)!;
  const jobs = useEditor((s) => s.jobs);
  const [history, setHistory] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const es = project.exportSettings;
  /** The export whose saving is shown: the one tapped last, else the newest. */
  const [tapped, setTapped] = useState<string | null>(null);
  const said = useSaving((s) => s.said);
  const busy = useSaving((s) => s.busy);

  /** Phone build: the file lives in device storage, so it's saved through the app (or a blob download). */
  const saveLocal = (e: React.MouseEvent, key: string) => {
    if (!LOCAL_MODE) return;
    e.preventDefault();
    setTapped(key);
    void saveReel(key);
  };
  /** Saves the reel, then opens the Post screen with this export chosen. */
  const postReel = async (key: string) => {
    await useEditor.getState().saveNow();
    useEditor.getState().set({ exportOpen: false });
    router.push(`/post?render=${encodeURIComponent(key)}`);
  };
  const set = (patch: Partial<ExportSettings>) => useEditor.getState().update((d) => void Object.assign(d.exportSettings, patch), { history: false });

  useEffect(() => {
    if (!open) return;
    api.jobs({ projectId: project.id, type: "render" }).then(setHistory).catch(() => {});
  }, [open, project.id]);

  const renders = useMemo(() => {
    const map = new Map<string, Job>();
    for (const j of history) map.set(j.id, j);
    for (const j of Object.values(jobs)) if (j.type === "render" && j.projectId === project.id) map.set(j.id, j);
    return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
  }, [history, jobs, project.id]);
  const active = renders.find((j) => j.status === "queued" || j.status === "running");
  const latest = renders[0];
  const file = latest?.status === "done" && latest.result?.file ? String(latest.result.file) : null;
  const saved = (tapped && said[tapped]) || (file && said[file]) || null;
  const inGallery = !!file && !!said[file]?.startsWith("Saved");

  const duration = timelineEnd(project.clips);
  const { width, height } = frameSize(es.aspectRatio, es.resolution);
  const missing = project.clips.filter((c) => (c.type === "media" || c.type === "audio") && c.assetId && !useEditor.getState().assets[c.assetId]).length;
  const processing = project.clips.some((c) => c.assetId && useEditor.getState().assets[c.assetId]?.status === "processing");

  const start = async () => {
    setError(null);
    setTapped(null);
    setStarting(true);
    try {
      await useEditor.getState().saveNow();
      const job = await api.render(useEditor.getState().project!, { ...es, fileName: exportName(useEditor.getState().project!, new Date()) });
      useEditor.getState().trackJob(job);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={(o) => useEditor.getState().set({ exportOpen: o })} title="Export video" description="H.264 MP4 with AAC audio — plays everywhere." className="w-[min(720px,95vw)]">
      <div className="grid gap-0 md:grid-cols-[1fr_260px]">
        <div className="space-y-5 p-5">
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Presets</p>
            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => set({ ...p.s, preset: p.id })}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left transition-colors",
                    es.preset === p.id ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2",
                  )}
                >
                  <p className="text-xs font-medium">{p.label}</p>
                  <p className="text-[10px] text-faint">{p.hint}</p>
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Resolution">
              <Segmented size="sm" className="w-full" value={es.resolution} onChange={(v) => set({ resolution: v, preset: "custom" })} options={[720, 1080, 1440].map((r) => ({ value: r as 720 | 1080 | 1440, label: `${r}p` }))} />
            </Field>
            <Field label="Frame rate">
              <Segmented size="sm" className="w-full" value={es.fps} onChange={(v) => set({ fps: v, preset: "custom" })} options={[30, 60].map((f) => ({ value: f as 30 | 60, label: `${f} fps` }))} />
            </Field>
            <Field label="Aspect ratio">
              <Select<AspectRatio> value={es.aspectRatio} onChange={(v) => set({ aspectRatio: v, preset: "custom" })} options={(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => ({ value: a, label: ASPECT_RATIOS[a].label }))} />
            </Field>
            <Field label="Quality">
              <Segmented size="sm" className="w-full" value={es.quality} onChange={(v) => set({ quality: v, preset: "custom" })} options={QUALITY} />
            </Field>
            <Field label="Bitrate" hint="optional, overrides quality">
              <TextInput type="number" placeholder="Auto" value={es.bitrate ?? ""} min={500} max={80000} onChange={(e) => set({ bitrate: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="File name" hint="empty = theme, date and time">
              <TextInput aria-label="File name" value={es.fileName} placeholder={autoName(project, new Date())} onChange={(e) => set({ fileName: e.target.value })} />
            </Field>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted">Your name (watermark)</p>
            <WatermarkFields />
          </div>
          <Slider label="Audio volume" value={es.audioVolume} min={0} max={2} step={0.05} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ audioVolume: v })} />
          {es.aspectRatio !== project.settings.aspectRatio && (
            <p className="flex items-start gap-2 rounded-lg bg-warn/10 p-2.5 text-[11px] text-warn">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              The editor is set to {project.settings.aspectRatio}. Shots will be re-framed to {es.aspectRatio} — preview it first by switching the aspect ratio above the canvas.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4 border-t border-line bg-panel-2/50 p-5 md:border-l md:border-t-0">
          <div className="space-y-1.5 text-xs">
            <Row k="Size" v={`${width} × ${height}`} />
            <Row k="Duration" v={formatTime(duration)} />
            <Row k="Frames" v={String(Math.ceil(duration * es.fps))} />
            <Row k="Codec" v="H.264 · AAC 192k" />
          </div>
          {missing > 0 && <p className="rounded-lg bg-bad/10 p-2.5 text-[11px] text-bad">{missing} clip(s) use media that was deleted. Replace or remove them first.</p>}
          {processing && <p className="rounded-lg bg-warn/10 p-2.5 text-[11px] text-warn">Some media is still processing.</p>}
          {error && <p className="rounded-lg bg-bad/10 p-2.5 text-[11px] text-bad">{error}</p>}

          {active ? (
            <div className="space-y-2 rounded-xl border border-accent/40 bg-accent-soft p-3">
              <div className="flex items-center gap-2 text-xs font-medium">
                <Loader2 size={14} className="animate-spin text-accent-2" />
                {active.status === "queued" ? "Queued…" : `${Math.round(active.progress * 100)}%`}
                <span className="ml-auto text-[11px] font-normal text-muted">{active.status === "running" ? eta(active.eta) : ""}</span>
              </div>
              <Progress value={active.progress} />
              <p className="truncate text-[11px] text-muted">{active.message}</p>
              <Button size="sm" variant="ghost" className="w-full" icon={<X size={13} />} onClick={() => void api.cancelJob(active.id)}>
                Cancel export
              </Button>
            </div>
          ) : (
            <Button variant="primary" size="lg" className="w-full" disabled={starting || duration <= 0 || missing > 0} onClick={() => void start()} icon={starting ? <Loader2 size={16} className="animate-spin" /> : <Film size={16} />}>
              Export MP4
            </Button>
          )}

          {latest?.status === "done" && latest.result?.file ? (
            <div className="space-y-2 rounded-xl border border-ok/40 bg-ok/10 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-ok">
                <CheckCircle2 size={14} /> Export ready · verified
              </p>
              <video src={fileUrl(String(latest.result.file))} controls className="max-h-48 w-full rounded-lg bg-black" />
              <p className="text-[11px] text-muted">
                {String(latest.result.width)}×{String(latest.result.height)} · {String(latest.result.fps)} fps · {formatBytes(Number(latest.result.size))}
              </p>
              {latest.result.timing ? <TimeReport t={latest.result.timing as ExportTiming} /> : null}
              <a href={fileUrl(String(latest.result.file), true)} download onClick={(e) => saveLocal(e, String(latest.result!.file))}>
                <Button variant={inGallery && savesItself() ? "secondary" : "primary"} size="sm" className="w-full" disabled={!!file && busy[file]} icon={<Download size={14} />}>
                  {savesItself() ? (inGallery ? "Save to gallery again" : "Save to gallery") : "Download"}
                </Button>
              </a>
              {saved && (
                <p data-save-status className={cn("break-words rounded-lg p-2.5 text-xs", saved.startsWith("Could not save") ? "bg-bad/10 text-bad" : "bg-panel-2 text-fg")}>
                  {saved}
                  {saved.startsWith("Saved to your gallery") && <span className="mt-1 block text-muted">Open your Gallery or Photos app, then the “Reel Studio” album.</span>}
                </p>
              )}
              {LOCAL_MODE && androidBridge() && (
                <Button size="sm" className="mt-1 w-full" data-post-reel icon={<Send size={14} />} onClick={() => void postReel(String(latest.result!.file))}>
                  Post to social media
                </Button>
              )}
            </div>
          ) : latest?.status === "error" ? (
            <p className="rounded-lg bg-bad/10 p-2.5 text-[11px] text-bad">Export failed: {latest.error}</p>
          ) : latest?.status === "canceled" ? (
            <p className="text-[11px] text-muted">Last export was cancelled.</p>
          ) : null}

          {renders.filter((j) => j.status === "done" && j !== latest).length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-muted">Earlier exports</p>
              {renders
                .filter((j) => j.status === "done" && j !== latest && j.result?.file)
                .map((j) => (
                  <a key={j.id} href={fileUrl(String(j.result!.file), true)} onClick={(e) => saveLocal(e, String(j.result!.file))} className="flex items-center gap-2 rounded px-1.5 py-1 text-[11px] text-muted hover:bg-panel-3 hover:text-fg">
                    <Download size={11} />
                    <span className="flex-1 truncate">{new Date(j.createdAt).toLocaleString()}</span>
                    <span>{formatBytes(Number(j.result!.size))}</span>
                  </a>
                ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

const secs = (s: number) => (s < 10 ? `${(Math.round(s * 10) / 10).toFixed(1)} s` : s < 90 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

/** "Where the time went": the parts of the export and a tip for the biggest one. */
function TimeReport({ t }: { t: ExportTiming }) {
  const parts: { k: string; v: number }[] = [
    { k: "Reading your videos", v: t.read },
    { k: "Drawing effects and text", v: t.draw },
    { k: "Video encoder", v: t.encode },
    { k: "Sound", v: t.audio },
    { k: "Getting ready", v: t.prepare },
    { k: "Writing the file", v: t.write },
  ];
  const top = parts.reduce((a, b) => (b.v > a.v ? b : a));
  const tips: string[] = [];
  if (t.readyVideos > 0) tips.push(`${t.readyVideos} 4K video${t.readyVideos === 1 ? "" : "s"} read from the ready copy (faster).`);
  if (top === parts[0] && t.bigVideos > 0)
    tips.push(
      `${t.bigVideos} video${t.bigVideos === 1 ? " is" : "s are"} 4K and read at full size: the ready copy isn't made yet, or the clip zooms in too far for it. Exports get faster once the copies are ready.`,
    );
  if (top === parts[0] && t.slowVideos > 0) tips.push(`${t.slowVideos} video${t.slowVideos === 1 ? " was" : "s were"} read the slower way (this phone can't decode ${t.slowVideos === 1 ? "it" : "them"} quickly).`);
  if (top === parts[1]) tips.push("Effects take the most time. The person cut-out, blur and smooth slow motion are the heaviest.");
  if (top === parts[2]) tips.push("The phone's video encoder is the limit. 30 fps (not 60) or 720p exports go faster.");
  return (
    <details className="rounded-lg bg-panel-2 p-2.5 text-[11px]" data-time-report>
      <summary className="cursor-pointer font-medium">
        Exported in {secs(t.total)} · where the time went
      </summary>
      <div className="mt-1.5 space-y-0.5">
        {parts
          .filter((p) => p.v >= 0.05)
          .map((p) => (
            <div key={p.k} className={cn("flex justify-between gap-3", p === top && "font-medium text-fg")}>
              <span className={p === top ? "" : "text-muted"}>{p.k}</span>
              <span className="tabular-nums">{secs(p.v)}</span>
            </div>
          ))}
        {tips.map((x) => (
          <p key={x} className="pt-1 text-muted">
            {x}
          </p>
        ))}
      </div>
    </details>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted">{k}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}
