"use client";
import { useState } from "react";
import { clipEffectScene, fxScene, lightScene, lookScene, motionScene } from "@/lib/client/demo";
import { ATMOS_PRESETS, LIGHT_PRESETS, LOOK_PRESETS } from "@/lib/engine/lights";
import { CLIP_EFFECTS, CLIP_EFFECT_IDS, FX_KINDS, FX_KIND_IDS } from "@/lib/engine/labels";
import { LOOKS, LOOK_IDS } from "@/lib/engine/looks";
import { MOTIONS, MOTION_PRESETS } from "@/lib/engine/motion";
import type { FxSpec } from "@/lib/engine/types";
import { Badge, Segmented, Toggle } from "@/components/ui";
import { ScenePreview } from "@/components/gallery/ScenePreview";

type Tab = "motion" | "looks" | "lights" | "beatfx" | "clipfx";

const TABS: { value: Tab; label: string; blurb: string }[] = [
  { value: "motion", label: "Motion", blurb: "Keyframed camera moves. The generator picks them by shot shape, energy and direction, and you can apply any preset to any clip." },
  { value: "looks", label: "Colour looks", blurb: "Grades applied per clip or to the whole reel through an adjustment layer." },
  { value: "lights", label: "Lights", blurb: "Cinematic light, neon and atmosphere (smoke, fog, dust) drawn on the phone. Add them from Effects › Light & atmosphere; every value stays editable." },
  { value: "beatfx", label: "Beat effects", blurb: "Short hits placed on strong beats and drops, on their own FX track so you can move or delete each one." },
  { value: "clipfx", label: "Clip effects", blurb: "Effects that stay on a clip for its whole duration." },
];

export default function EffectsPage() {
  const [tab, setTab] = useState<Tab>("motion");
  const [autoplay, setAutoplay] = useState(false);
  const cards: { id: string; title: string; text: string; badge?: string; build: () => ReturnType<typeof motionScene>; still?: number }[] =
    tab === "motion"
      ? MOTION_PRESETS.filter((m) => m !== "none").map((m) => ({ id: `mo-${m}`, title: MOTIONS[m].label, text: MOTIONS[m].description, badge: MOTIONS[m].energy, build: () => motionScene(m), still: 1.6 }))
      : tab === "looks"
        ? LOOK_IDS.map((l) => ({ id: `lk-${l}`, title: LOOKS[l].label, text: LOOKS[l].description, build: () => lookScene(l) }))
        : tab === "lights"
          ? [...LOOK_PRESETS.map((l) => ({ ...l, badge: "reference" })), ...LIGHT_PRESETS.map((p) => ({ ...p, description: p.group, badge: p.group })), ...ATMOS_PRESETS.map((p) => ({ ...p, description: "atmosphere", badge: "atmosphere" }))].map((p) => ({
              id: `li-${p.id}`,
              title: p.label,
              text: p.description,
              badge: p.badge,
              build: () => lightScene(p.light, p.intensity ?? 1, p.light.kind === "neon" || p.light.kind === "rim" || p.light.kind === "border" || p.light.kind === "rgb" ? 2 : p.light.kind === "back" || p.light.kind === "silhouette" ? 3 : 0),
              still: 1.4,
            }))
          : tab === "beatfx"
          ? FX_KIND_IDS.filter((k) => k !== "light" && k !== "aiTalk" && k !== "beatSteps" && k !== "water" && k !== "beatGlow").map((k) => {
              const fx: FxSpec = k === "adjust" ? { kind: k, intensity: 1, look: "tealOrange" } : k === "letterbox" ? { kind: k, intensity: 1, letterbox: 1 } : { kind: k, intensity: 1 };
              return { id: `fx-${k}`, title: FX_KINDS[k].label, text: FX_KINDS[k].description, badge: FX_KINDS[k].beat ? "beat" : "layer", build: () => fxScene(fx), still: 1.05 };
            })
          : CLIP_EFFECT_IDS.map((e) => ({ id: `ce-${e}`, title: CLIP_EFFECTS[e].label, text: CLIP_EFFECTS[e].description, build: () => clipEffectScene(e) }));

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight">Effects</h1>
          <p className="text-sm text-muted">{TABS.find((t) => t.value === tab)!.blurb}</p>
        </div>
        <div className="flex items-center gap-4">
          <Toggle checked={autoplay} onChange={setAutoplay} label="Play all" />
          <Segmented value={tab} onChange={setTab} options={TABS.map(({ value, label }) => ({ value, label }))} />
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {cards.map((c) => (
          <div key={c.id} className="rounded-xl border border-line bg-panel p-2.5">
            <ScenePreview id={c.id} build={c.build} width={130} height={231} still={c.still ?? 1.2} autoplay={autoplay} className="mx-auto" />
            <div className="mt-2 px-0.5">
              <div className="flex items-center justify-between gap-1">
                <p className="truncate text-sm font-medium">{c.title}</p>
                {c.badge && <Badge>{c.badge}</Badge>}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{c.text}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
