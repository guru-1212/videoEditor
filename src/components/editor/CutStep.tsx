"use client";
import { Check, Scissors, Sparkles } from "lucide-react";
import { create } from "zustand";
import { fileUrl } from "@/lib/client/api";
import { useMediaQuery } from "@/lib/client/media-query";
import { useEditor } from "@/lib/editor/store";
import { EXERCISE_SECONDS } from "@/lib/engine/ask";
import { challengeVideo, CLOSEUP_SECONDS } from "@/lib/engine/challenge";
import { suggestCut, validCut } from "@/lib/engine/cuts";
import { ASPECT_RATIOS, type Asset, type MediaItem, type Project } from "@/lib/engine/types";
import { Button, cn } from "@/components/ui";
import { VideoCutter } from "./VideoCutter";
import { Hero } from "./WizardParts";

const S = () => useEditor.getState();

/** Which video is open in the Cut step (kept outside, so the wizard's Next goes through them). */
export const useCutAt = create<{ at: number }>()(() => ({ at: 0 }));

/** The reel's videos that can be cut, in reel order. */
export function cuttable(project: Project, assets: Record<string, Asset>): { m: MediaItem; asset: Asset }[] {
  return project.media.map((m) => ({ m, asset: assets[m.assetId] })).filter(({ asset }) => asset?.kind === "video" && asset.status === "ready" && (asset.duration ?? 0) > 1);
}

export function StepCut() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const list = cuttable(project, assets);
  const at = Math.min(useCutAt((s) => s.at), Math.max(0, list.length - 1));
  const narrow = useMediaQuery("(max-width: 639px)");
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const ask = project.ask;
  const cur = list[at];
  const set = (id: string, fn: (m: MediaItem) => void) =>
    S().update((d) => {
      const m = d.media.find((x) => x.assetId === id);
      if (m) fn(m);
    });
  const ch = ask?.challenge;
  const main = ch ? challengeVideo(project.media, assets)?.asset.id : undefined;
  const isMain = !!main && cur?.asset.id === main;
  const best = ch ? CLOSEUP_SECONDS : EXERCISE_SECONDS;
  const text = isMain
    ? "Start at the first rep. End about 2 seconds after the last one, so the result fits. The reel shows the best parts of it."
    : ask
    ? "Pick the part that plays. The app starts you on the best seconds; the end can move a little to land on a beat."
    : "Pick the part of each video to use, or leave it whole and tap Next. Only that part goes to the timeline.";
  if (!cur)
    return (
      <>
        <Hero icon={<Scissors size={20} />} title="Cut your videos" text={text} />
        <p className="rounded-xl border border-line bg-panel-2 p-3 text-sm text-muted">There are no videos to cut. Tap Next.</p>
      </>
    );
  const { m, asset } = cur;
  const whole = { in: 0, out: asset.duration ?? 0 };
  const cut = m.cut ? (validCut(m.cut, asset) ?? whole) : ask && !isMain ? suggestCut(asset, best) : whole;
  const place = project.media.indexOf(m);
  const nameOf = (i: number, a: Asset) => (ch ? (a.id === main ? "The whole challenge" : `Close-up ${i}`) : ask?.exercises[i]?.name || a.name);
  const name = nameOf(place, asset);
  return (
    <>
      <Hero icon={<Scissors size={20} />} title={`Cut: ${name}`} text={text} small />
      <div data-wizard-cut>
        {list.length > 1 && (
          <div className="-mx-1 mb-2 flex gap-2 sm:mb-4 overflow-x-auto px-1 py-1" role="tablist" aria-label="Your videos">
            {list.map(({ m: x, asset: a }, i) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                aria-selected={i === at}
                aria-label={nameOf(project.media.indexOf(x), a)}
                onClick={() => useCutAt.setState({ at: i })}
                className={cn("relative h-11 w-9 shrink-0 sm:h-14 sm:w-11 overflow-hidden rounded-md bg-panel-3 ring-2", i === at ? "ring-accent" : "ring-transparent opacity-70")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.files.thumb && <img src={fileUrl(a.files.thumb)} alt="" className="h-full w-full object-cover" />}
                <span className="absolute left-0.5 top-0.5 rounded bg-black/70 px-1 text-[10px] text-white">{i + 1}</span>
                {(x.cut || x.frame) && <Check size={13} strokeWidth={3} className="absolute bottom-0.5 right-0.5 rounded-full bg-ok p-px text-black" />}
              </button>
            ))}
          </div>
        )}
        <VideoCutter
          key={asset.id}
          asset={asset}
          cut={cut}
          frame={m.frame}
          ratio={w / h}
          width={Math.round((narrow ? 150 : 230) * Math.min(1.3, Math.max(1, w / h)))}
          onCut={(c) => set(asset.id, (x) => void (x.cut = c))}
          onFrame={(f) => set(asset.id, (x) => void (x.frame = f))}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {!isMain && (
            <Button size="sm" variant="ghost" icon={<Sparkles size={13} />} onClick={() => set(asset.id, (x) => void (x.cut = suggestCut(asset, best)))}>
              Best {best} seconds
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => set(asset.id, (x) => void (x.cut = ask ? whole : undefined))}>
            Whole video
          </Button>
        </div>
      </div>
    </>
  );
}
