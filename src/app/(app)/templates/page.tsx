"use client";
import { Gauge, Sparkles, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createReel } from "@/lib/client/actions";
import { styleScene } from "@/lib/client/demo";
import { LOOKS } from "@/lib/engine/looks";
import { STYLES, STYLE_IDS } from "@/lib/engine/styles";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { LookId, StyleId, TransitionType } from "@/lib/engine/types";
import { Badge, Button, Spinner } from "@/components/ui";
import { ScenePreview } from "@/components/gallery/ScenePreview";

const top = <T extends string>(w: Partial<Record<T, number>>, n: number) =>
  (Object.entries(w) as [T, number][]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

function paceLabel(target: number) {
  return target >= 3 ? "Slow" : target >= 1.8 ? "Medium" : target >= 1 ? "Fast" : "Very fast";
}

export default function TemplatesPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const use = async (styleId: StyleId | "auto") => {
    setBusy(styleId);
    try {
      router.push(await createReel({ styleId }));
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Templates & styles</h1>
          <p className="text-sm text-muted">Hover a card to watch a sample edit made by the generator in that style. Every generation is unique — the seed varies the details.</p>
        </div>
        <Button variant="primary" icon={busy === "auto" ? <Spinner /> : <Wand2 size={16} />} disabled={!!busy} onClick={() => use("auto")}>
          Let AI choose (Auto)
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {STYLE_IDS.map((id) => {
          const s = STYLES[id];
          return (
            <div key={id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
              <ScenePreview id={`style-${id}`} build={() => styleScene(id, `tpl-${id}`, 8, s.name)} width={126} height={224} still={2.1} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.accent }} />
                  <h2 className="font-semibold">{s.name}</h2>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
                <div className="mt-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center gap-1.5 text-muted">
                    <Gauge size={12} /> {paceLabel(s.pace.target)} pace · ~{s.pace.target.toFixed(1)}s shots
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {top(s.transitions as Partial<Record<TransitionType, number>>, 3).map((t) => (
                      <Badge key={t}>{TRANSITIONS[t].label}</Badge>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {top(s.looks as Partial<Record<LookId, number>>, 2).map((l) => (
                      <Badge key={l} color={LOOKS[l].swatch[0]}>
                        {LOOKS[l].label}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-auto self-start"
                  disabled={!!busy}
                  icon={busy === id ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                  onClick={() => use(id)}
                >
                  Use {s.name}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
