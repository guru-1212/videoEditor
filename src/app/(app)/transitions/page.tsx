"use client";
import { useMemo, useState } from "react";
import { transitionScene } from "@/lib/client/demo";
import { TRANSITIONS, TRANSITION_TYPES, type TransitionInfo } from "@/lib/engine/transitions";
import { Badge, Segmented, Toggle } from "@/components/ui";
import { ScenePreview } from "@/components/gallery/ScenePreview";

const CATS: { value: TransitionInfo["category"] | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "basic", label: "Basic" },
  { value: "zoom", label: "Zoom" },
  { value: "slide", label: "Slide" },
  { value: "motion", label: "Motion" },
  { value: "stylized", label: "Stylized" },
];

export default function TransitionsPage() {
  const [cat, setCat] = useState<(typeof CATS)[number]["value"]>("all");
  const [autoplay, setAutoplay] = useState(false);
  const list = useMemo(() => TRANSITION_TYPES.filter((t) => t !== "cut" && (cat === "all" || TRANSITIONS[t].category === cat)), [cat]);
  return (
    <div className="mx-auto max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Transitions</h1>
          <p className="text-sm text-muted">
            {TRANSITION_TYPES.length - 1} transitions, each centred on the cut so it lands exactly on the beat. Hover to preview. Apply them from the editor’s Transitions panel.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Toggle checked={autoplay} onChange={setAutoplay} label="Play all" />
          <Segmented value={cat} onChange={setCat} options={CATS} />
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {list.map((t) => {
          const info = TRANSITIONS[t];
          return (
            <div key={t} className="rounded-xl border border-line bg-panel p-2.5">
              <ScenePreview id={`tr-${t}`} build={() => transitionScene(t, 0.9)} width={130} height={231} still={1.2} autoplay={autoplay} className="mx-auto" />
              <div className="mt-2 px-0.5">
                <div className="flex items-center justify-between gap-1">
                  <p className="truncate text-sm font-medium">{info.label}</p>
                  <EnergyDots v={info.energy} />
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{info.description}</p>
                <Badge className="mt-1.5">{info.category}</Badge>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EnergyDots({ v }: { v: number }) {
  const n = Math.max(1, Math.round(v * 3 + 0.01));
  return (
    <span className="flex gap-0.5" title={`Energy ${Math.round(v * 100)}%`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < n ? "bg-fx" : "bg-line-2"}`} />
      ))}
    </span>
  );
}
