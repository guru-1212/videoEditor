"use client";
/** What only a "Water drops" reel has: how the water looks, with a live preview, and where the drops fall. */
import { Droplets, Undo2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { loadWater } from "@/lib/client/water-gl";
import { useEditor } from "@/lib/editor/store";
import { setWater, setWaterLook } from "@/lib/editor/water-look";
import { ASPECT_RATIOS, type WaterLook, type WaterSpot } from "@/lib/engine/types";
import { FREE_SPOTS, photoFit, previewWater, waterClips, waterPhotos } from "@/lib/engine/water";
import { Button, cn, Field, Segmented, Slider, Toggle } from "@/components/ui";
import { LoopPreview } from "./LoopPreview";
import { Hero } from "./WizardParts";

const S = () => useEditor.getState();
const percent = (v: number) => `${Math.round(v * 100)}%`;
const FLOATS: { value: number; label: string; title: string }[] = [
  { value: 0, label: "Off", title: "The photo is perfectly still" },
  { value: 1, label: "Very slight", title: "It moves by a hair" },
  { value: 1.6, label: "Slight", title: "A little more" },
  { value: 2.5, label: "More", title: "Easy to see" },
];
/** At most this many places on one photo. */
const MOST = 6;

export function StepWaterLook() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const clock = useRef({ t: 0 });
  const { water, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media } = project;
  const scene = useMemo(() => {
    loadWater();
    const p = { ...S().project!, water, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media };
    const clips = previewWater(p, assets);
    const layer = waterClips(clips)[0];
    if (!layer) return null;
    const { song } = layer.fx!.water!;
    return { project: { ...p, clips }, mute: { ...p, clips: clips.filter((c) => c.type !== "audio") }, length: Math.max(1, layer.duration), best: song.drop == null || !water?.look.wave ? null : song.drop - song.from };
  }, [water, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media, assets]);
  const jump = (label: string, t: number) => (
    <button type="button" onClick={() => void (clock.current.t = Math.max(0, t))} className="h-9 rounded-md bg-panel-2 px-2.5 text-xs font-medium text-muted hover:text-fg">
      {label}
    </button>
  );
  const shape = settings.aspectRatio;
  return (
    <>
      <Hero icon={<Droplets size={20} />} small title="Water on your photo" text="The photo stays still. Each beat drops a soft ring on it. Change it here and see it at once." />
      <div className="grid gap-5 sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
        {/* Phones: the preview stays at the top while the choices scroll under it. */}
        <div className="sticky -top-5 z-20 -mx-4 border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:self-start sm:border-0 sm:bg-transparent sm:p-0">
          <LoopPreview name="water" scene={scene} clock={clock}>
            {jump("Start", 0)}
            {scene?.best != null && jump("Big wave", scene.best - 1.6)}
          </LoopPreview>
        </div>
        <div className="min-w-0 space-y-5">
          <WaterControls look={water!.look} />
          <Field label="Shape">
            <Segmented
              className="w-full [&>button]:h-9"
              value={shape}
              onChange={(v) =>
                S().update((d) => {
                  d.settings.aspectRatio = v;
                  d.exportSettings.aspectRatio = v;
                })
              }
              options={(
                [
                  ["9:16", "Reel"],
                  ["4:5", "Post"],
                  ["1:1", "Square"],
                  ["16:9", "YouTube"],
                ] as const
              ).map(([value, label]) => ({ value, label }))}
            />
          </Field>
        </div>
      </div>
    </>
  );
}

/** Everything about the water: in the setup, and in its own panel on the timeline. */
export function WaterControls({ look }: { look: WaterLook }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const many = waterPhotos(project, assets).length > 1;
  const slider = (label: string, key: "strength" | "size", min: number, max: number, def: number) => (
    <Slider label={label} value={look[key]} min={min} max={max} step={0.01} defaultValue={def} format={percent} onStart={() => S().begin()} onEnd={() => S().commit()} onChange={(v) => setWaterLook((l) => void (l[key] = Math.round(v * 100) / 100))} />
  );
  const near = FLOATS.reduce((a, b) => (Math.abs(b.value - look.float) < Math.abs(a.value - look.float) ? b : a));
  return (
    <div className="space-y-4" data-water-look>
      {slider("Drop strength", "strength", 0, 1, 0.4)}
      {slider("Drop size", "size", 0.5, 1.5, 1)}
      <Field label="The photo floats" hint={near.title} group>
        <Segmented className="w-full [&>button]:h-9 [&>button]:px-1" value={near.value} onChange={(v) => setWaterLook((l) => void (l.float = v))} options={FLOATS} />
      </Field>
      <DropPlaces look={look} />
      <div className="space-y-3">
        <Toggle label="See the drop fall just before the beat" checked={look.fall} onChange={(v) => setWaterLook((l) => void (l.fall = v))} />
        <Toggle label="One big, slow wave at the song’s best moment" checked={look.wave} onChange={(v) => setWaterLook((l) => void (l.wave = v))} />
        <Toggle label="Start over without a jump" checked={look.loop} onChange={(v) => setWaterLook((l) => void (l.loop = v))} />
      </div>
      {many && project.water && (
        <Field label="The next photo" group>
          <Segmented
            className="w-full [&>button]:h-9"
            value={project.water.change}
            onChange={(v) => setWater((s) => void (s.change = v))}
            options={[
              { value: "ring", label: "Opens in a ring" },
              { value: "fade", label: "Fades in softly" },
            ]}
          />
        </Field>
      )}
    </div>
  );
}

/** The photo in the shape of the reel: tap it where drops should fall. */
function DropPlaces({ look }: { look: WaterLook }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const photos = waterPhotos(project, assets);
  const [picked, setPicked] = useState<string | null>(null);
  const photo = photos.find((p) => p.id === picked) ?? photos[0];
  if (!photo) return null;
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const own = look.spots[photo.id] ?? [];
  const put = (spots: WaterSpot[]) =>
    setWaterLook((l) => {
      if (spots.length) l.spots[photo.id] = spots;
      else delete l.spots[photo.id];
    });
  const url = fileUrl(photo.files.preview ?? photo.files.thumb ?? photo.files.original);
  const whole = photoFit(photo, project) === "blur";
  return (
    <div className="space-y-2" data-water-places>
      <div className="flex min-h-7 items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted">Where the drops fall</span>
        {own.length > 0 && (
          <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={() => put([])} data-water-auto>
            Let the app choose
          </Button>
        )}
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          aria-label="Tap the photo where drops should fall"
          data-water-photo={own.length}
          className="relative shrink-0 touch-manipulation overflow-hidden rounded-lg bg-black ring-1 ring-line"
          style={{ width: w > h ? 220 : 150, aspectRatio: `${w} / ${h}` }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            // From the keyboard there is no place: the middle.
            const at = e.detail ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } : { x: 0.5, y: 0.6 };
            const hit = own.findIndex((s) => Math.hypot((s.x - at.x) * r.width, (s.y - at.y) * r.height) < 18);
            if (hit >= 0) put(own.filter((_, i) => i !== hit));
            else put([...own.slice(own.length >= MOST ? 1 : 0), { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000 }]);
          }}
        >
          {whole && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" draggable={false} className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-md" />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" draggable={false} className={cn("absolute inset-0 h-full w-full", whole ? "object-contain" : "object-cover")} />
          {(own.length ? own : FREE_SPOTS).map((s, i) => (
            <span
              key={i}
              className={cn("pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2", own.length ? "h-6 w-6 border-white bg-accent/60 shadow-md" : "h-2.5 w-2.5 border-white/70 bg-white/25")}
              style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}
            />
          ))}
        </button>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[11px] leading-relaxed text-faint">{own.length ? "Tap a mark to take it away. With several, the drops take turns." : "The app keeps to the lower part, away from where a face usually is. To keep a face clear for sure, tap the photo where drops may fall."}</p>
          {photos.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {photos.map((p, i) => (
                <button key={p.id} type="button" aria-label={`Photo ${i + 1}`} aria-pressed={p.id === photo.id} onClick={() => setPicked(p.id)} className={cn("h-11 w-11 overflow-hidden rounded-md ring-2", p.id === photo.id ? "ring-accent" : "ring-transparent")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(p.files.thumb ?? p.files.preview ?? p.files.original)} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
