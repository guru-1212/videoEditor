"use client";
import { CheckCircle2, Cpu, HardDrive, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { usePrefs } from "@/lib/client/prefs";
import { STYLES, STYLE_IDS } from "@/lib/engine/styles";
import type { AspectRatio, ExportQuality, ReelLength, StyleId } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { PhoneData } from "@/components/settings/PhoneData";
import { Field, Section, Select, Spinner, Toggle } from "@/components/ui";

type Health = { workerOnline: boolean; worker: { python?: string; ffmpeg?: string; lanes?: { name: string; busy: boolean }[]; at?: number } | null; dataDir?: string };

export default function SettingsPage() {
  const prefs = usePrefs();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    api.health().then((h) => setHealth(h as unknown as Health)).catch(() => setHealth({ workerOnline: false, worker: null }));
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-4 py-5 md:px-8 md:py-8">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <p className="mb-6 text-sm text-muted">Defaults for new reels. Stored in this browser.</p>

      <div className="overflow-hidden rounded-xl border border-line bg-panel">
        {LOCAL_MODE && <PhoneData />}
        <Section title="New reels">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Default style">
              <Select<StyleId | "auto">
                value={prefs.styleId}
                onChange={(v) => prefs.set({ styleId: v })}
                options={[{ value: "auto", label: "Auto (match the music)" }, ...STYLE_IDS.map((id) => ({ value: id, label: STYLES[id].name }))]}
              />
            </Field>
            <Field label="Default aspect ratio">
              <Select<AspectRatio>
                value={prefs.aspectRatio}
                onChange={(v) => prefs.set({ aspectRatio: v })}
                options={[
                  { value: "9:16", label: "9:16 · Reels / TikTok / Shorts" },
                  { value: "4:5", label: "4:5 · Instagram feed" },
                  { value: "1:1", label: "1:1 · Square" },
                  { value: "16:9", label: "16:9 · YouTube" },
                ]}
              />
            </Field>
            <Field label="Default length">
              <Select<string>
                value={String(prefs.reelLength)}
                onChange={(v) => prefs.set({ reelLength: (v === "full" ? "full" : Number(v)) as ReelLength })}
                options={[
                  { value: "15", label: "15 seconds" },
                  { value: "30", label: "30 seconds" },
                  { value: "45", label: "45 seconds" },
                  { value: "60", label: "60 seconds" },
                  { value: "full", label: "Full song" },
                ]}
              />
            </Field>
            <div className="flex flex-col justify-end gap-3">
              <Toggle checked={prefs.showWizard} onChange={(v) => prefs.set({ showWizard: v })} label="Open the guided setup for empty projects" />
            </div>
            <Field label="Your name on new reels (watermark)">
              <input
                data-pref-watermark
                value={prefs.watermarkText}
                maxLength={40}
                placeholder="Your name or @handle (empty = none)"
                onChange={(e) => prefs.set({ watermarkText: e.target.value })}
                className="h-9 w-full rounded-lg border border-line bg-panel-2 px-3 text-sm outline-none focus:border-accent"
              />
            </Field>
            <div className="flex flex-col justify-end gap-3">
              <Toggle checked={prefs.watermarkOn} onChange={(v) => prefs.set({ watermarkOn: v })} label="Corner name + end card on new reels" />
            </div>
          </div>
        </Section>
        <Section title="Export defaults">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Resolution">
              <Select value={prefs.resolution} onChange={(v) => prefs.set({ resolution: v })} options={[720, 1080, 1440].map((r) => ({ value: r as 720 | 1080 | 1440, label: `${r}p` }))} />
            </Field>
            <Field label="Frame rate">
              <Select value={prefs.fps} onChange={(v) => prefs.set({ fps: v })} options={[30, 60].map((f) => ({ value: f as 30 | 60, label: `${f} fps` }))} />
            </Field>
            <Field label="Quality">
              <Select<ExportQuality>
                value={prefs.quality}
                onChange={(v) => prefs.set({ quality: v })}
                options={[
                  { value: "draft", label: "Draft (fastest)" },
                  { value: "standard", label: "Standard" },
                  { value: "high", label: "High" },
                  { value: "max", label: "Maximum (slowest)" },
                ]}
              />
            </Field>
          </div>
        </Section>
        <Section title="Editor">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Preview resolution" hint="lower = smoother on slow machines">
              <Select
                value={prefs.previewScale}
                onChange={(v) => prefs.set({ previewScale: v })}
                options={[
                  { value: 360, label: "360p (fast)" },
                  { value: 540, label: "540p (balanced)" },
                  { value: 720, label: "720p" },
                  { value: 1080, label: "1080p (sharpest)" },
                ]}
              />
            </Field>
            <div className="flex flex-col justify-end gap-3">
              <Toggle checked={prefs.snapping} onChange={(v) => prefs.set({ snapping: v })} label="Snap to beats & clips" />
              <Toggle checked={prefs.safeZones} onChange={(v) => prefs.set({ safeZones: v })} label="Show social safe zones" />
            </div>
          </div>
        </Section>
        <Section title="System">
          {!health ? (
            <Spinner />
          ) : (
            <div className="space-y-2.5 text-sm">
              <Row ok={health.workerOnline} label="Background worker" value={health.workerOnline ? `Online · ${health.worker?.lanes?.map((l) => `${l.name}${l.busy ? " (busy)" : ""}`).join(", ")}` : "Offline — run `npm run dev` or `npm run worker`"} />
              <Row icon={<Cpu size={15} />} label="FFmpeg" value={health.worker?.ffmpeg ?? "—"} />
              <Row icon={<Cpu size={15} />} label="Python analyzer" value={health.worker?.python ?? "—"} />
              <Row icon={<HardDrive size={15} />} label="Data folder" value={health.dataDir ?? "—"} />
              <p className="pt-2 text-xs text-faint">
                Everything — uploads, projects, analysis and renders — stays on this machine. No account, no cloud, no fees.
              </p>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

function Row({ ok, icon, label, value }: { ok?: boolean; icon?: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-muted">{ok === undefined ? icon : ok ? <CheckCircle2 size={15} className="text-ok" /> : <XCircle size={15} className="text-bad" />}</span>
      <span className="w-36 shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-all font-mono text-xs text-fg/85">{value}</span>
    </div>
  );
}
