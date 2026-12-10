"use client";
import { Clapperboard, Flame, Gauge, Sparkles, Type, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createReel } from "@/lib/client/actions";
import { styleScene } from "@/lib/client/demo";
import { LOOKS } from "@/lib/engine/looks";
import { PLAIN_STYLE_IDS, STYLES, TEMPLATE_IDS, type CutRecipe } from "@/lib/engine/styles";
import { getTextTemplate, TEXT_TEMPLATES } from "@/lib/engine/text-templates";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { LookId, StyleId, TransitionType } from "@/lib/engine/types";
import { Badge, Button, Spinner } from "@/components/ui";
import { ScenePreview } from "@/components/gallery/ScenePreview";

const top = <T extends string>(w: Partial<Record<T, number>>, n: number) =>
  (Object.entries(w) as [T, number][]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

/** How a template cuts, in words. */
function recipeLabel(r: CutRecipe): string {
  const span = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);
  if (r.holdIntro) return `Holds the first shot, then ${span(r.main)}-beat cuts from the drop`;
  if (span(r.intro) === span(r.main)) return `A cut every ${span(r.main)} beats`;
  return `${span(r.intro)}-beat cuts until the drop, then ${span(r.main)}`;
}

function paceLabel(target: number) {
  return target >= 3 ? "Slow" : target >= 1.8 ? "Medium" : target >= 1 ? "Fast" : "Very fast";
}

export default function TemplatesPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const use = async (styleId: StyleId | "auto", textTemplate?: string) => {
    setBusy(textTemplate ? `tpl:${textTemplate}` : styleId);
    try {
      router.push(await createReel({ styleId, textTemplate }));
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
          <p className="text-sm text-muted">Each card shows a sample edit made by the generator. Every generation is unique — the seed varies the details.</p>
        </div>
        <Button variant="primary" icon={busy === "auto" ? <Spinner /> : <Wand2 size={16} />} disabled={!!busy} onClick={() => use("auto")}>
          Let AI choose (Auto)
        </Button>
      </div>
      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Clapperboard size={18} /> Reel templates
        </h2>
        <p className="text-sm text-muted">Ready-made reel formats: the cuts follow your song’s beats, the big moment lands on the drop, and the text comes with it. Add your song and media, then generate.</p>
      </div>
      <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATE_IDS.map((id) => {
          const s = STYLES[id];
          const text = getTextTemplate(s.textTemplate);
          return (
            <div key={id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
              <ScenePreview id={`reel-tpl-${id}`} build={() => styleScene(id, `reel-tpl-${id}`, 10, "", s.textTemplate ?? "none")} width={126} height={224} still={2.6} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.accent }} />
                  <h3 className="font-semibold">{s.name}</h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
                <div className="mt-3 space-y-1.5 text-[11px] text-muted">
                  {s.recipe && (
                    <div className="flex items-center gap-1.5">
                      <Gauge size={12} className="shrink-0" /> {recipeLabel(s.recipe)}
                    </div>
                  )}
                  {text && (
                    <div className="flex items-center gap-1.5">
                      <Type size={12} className="shrink-0" /> Text: {text.name}
                    </div>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  className="mt-3 self-start"
                  disabled={!!busy}
                  icon={busy === id ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                  onClick={() => use(id)}
                >
                  Use template
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Wand2 size={18} /> Styles
        </h2>
        <p className="text-sm text-muted">The look and feel of the edit: pacing, camera motion, transitions, colour and beat effects.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {PLAIN_STYLE_IDS.map((id) => {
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

      <div className="mb-4 mt-10">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Type size={18} /> Text templates
        </h2>
        <p className="text-sm text-muted">Popular on-screen text formats. The text is timed to the music — it changes on the drop and lands on the beats. You type the words; the style below is only a suggestion.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEXT_TEMPLATES.filter((t) => t.id !== "none").map((t) => (
          <div key={t.id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
            <ScenePreview id={`tpl-text-${t.id}`} build={() => styleScene(t.suggestedStyle, `tpl-text-${t.id}`, 10, "", t.id)} width={126} height={224} still={1.2} />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{t.name}</h3>
                {t.trending && (
                  <Badge className="bg-orange-500/15 text-orange-300">
                    <Flame size={10} className="mr-0.5 inline" />
                    trending
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{t.description}</p>
              <p className="mt-2 text-[11px] text-faint">Suggested style: {STYLES[t.suggestedStyle].name}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-auto self-start"
                disabled={!!busy}
                icon={busy === `tpl:${t.id}` ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                onClick={() => use(t.suggestedStyle, t.id)}
              >
                Use {t.name}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
