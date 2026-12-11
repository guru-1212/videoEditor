"use client";
import { Music2 } from "lucide-react";
import { useMemo } from "react";
import { useEditor } from "@/lib/editor/store";
import { beatPlan } from "@/lib/engine/beat-plan";
import type { CutEvery } from "@/lib/engine/types";
import { cn, Segmented } from "@/components/ui";
import { fillWithUses } from "./MediaUses";

export const CUT_EVERY_OPTIONS: { value: string; label: string; title: string }[] = [
  { value: "auto", label: "Auto", title: "The style decides: slower in calm parts, faster on the drop" },
  { value: "1", label: "Every beat", title: "A new shot on every beat" },
  { value: "2", label: "Every 2", title: "A new shot every 2 beats" },
  { value: "4", label: "Every 4", title: "A new shot every 4 beats" },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Cut speed: how often the reel changes shot. Saved with the project's style. */
export function CutEveryField({ className }: { className?: string }) {
  const value = useEditor((s) => s.project?.style.cutEvery ?? "auto");
  return (
    <Segmented
      size="sm"
      className={cn("w-full", className)}
      value={String(value)}
      onChange={(v) =>
        useEditor.getState().update((d) => {
          d.style.cutEvery = (v === "auto" ? "auto" : Number(v)) as CutEvery;
        })
      }
      options={CUT_EVERY_OPTIONS}
    />
  );
}

/**
 * How many beats the reel has, how many shots that makes, and how many photos/videos to add so
 * nothing repeats (or so every beat gets its own).
 */
export function BeatPlanCard({ showCutSetting = true, className }: { showCutSetting?: boolean; className?: string }) {
  const project = useEditor((s) => s.project);
  const assets = useEditor((s) => s.assets);
  const plan = useMemo(() => (project ? beatPlan(project, assets) : null), [project, assets]);
  if (!project) return null;
  if (!plan) {
    return <p className={cn("rounded-lg border border-line bg-panel-2 p-2.5 text-[11px] text-muted", className)}>Add a song first: once its beats are found, you will see how many photos and videos the reel needs.</p>;
  }
  const each = plan.uses ? plan.shots / plan.uses : 0;
  const counted = plan.uses !== plan.media;
  return (
    <div data-beat-plan className={cn("space-y-2 rounded-lg border border-line bg-panel-2 p-2.5 text-[11px]", className)}>
      <div className="flex items-center gap-1.5 text-fg">
        <Music2 size={13} className="shrink-0 text-beat" />
        <span>
          Song part: <b data-plan-beats>{plural(plan.beats, "beat")}</b> · {Math.round(plan.seconds)} s → <b data-plan-shots>{plural(plan.shots, "shot")}</b>
          {!plan.fromEdit && <span className="text-faint"> (about)</span>}
        </span>
      </div>
      {plan.media === 0 ? (
        <p className="text-muted">
          Add <b className="text-fg">{plan.shots}</b> photos or videos for a new one on every shot (<b className="text-fg">{plan.beats}</b> for one on every beat).
        </p>
      ) : plan.forNoRepeats > 0 ? (
        <p data-plan-advice className="text-muted">
          You have <b className="text-fg">{plural(plan.media, "photo/video", "photos/videos")}</b>
          {counted ? (
            <>
              {" "}
              (with your 1×/2×/3× counts: <b className="text-fg">{plan.uses} shots</b>), so the rest repeat about <b className="text-fg">{Math.round(each * 10) / 10}×</b>. Add{" "}
            </>
          ) : (
            <>
              , so each is used about <b className="text-fg">{Math.round(each * 10) / 10}×</b>. Add{" "}
            </>
          )}
          <b className="text-beat">{plan.forNoRepeats} more</b> for no repeats
          {plan.forEveryBeat > plan.forNoRepeats && (
            <>
              , or <b className="text-fg">{plan.forEveryBeat} more</b> for a new one on every beat
            </>
          )}
          . Repeats get a different crop (close-up, left, right…) so they look like new shots.
        </p>
      ) : (
        <p data-plan-advice className="text-ok">
          {counted ? `✓ Your 1×/2×/3× counts fill all ${plan.shots} shots.` : "✓ Enough photos/videos: no repeats."}
          {!counted && plan.forEveryBeat > 0 ? ` (${plan.forEveryBeat} more would give every beat its own.)` : ""}
        </p>
      )}
      {plan.media > 0 && plan.forNoRepeats > 0 && (
        <button
          type="button"
          data-plan-uses
          onClick={() => {
            const msg = fillWithUses();
            if (msg) useEditor.getState().notify(msg);
          }}
          className="w-full rounded-md border border-line-2 px-2 py-1.5 text-[11px] font-semibold text-fg hover:bg-panel-3"
        >
          Use my photos more times (choose which: tap 1× on a photo)
        </button>
      )}
      {showCutSetting && (
        <div className="space-y-1">
          <p className="text-muted">New shot on</p>
          <CutEveryField />
          {project.generation && (project.style.cutEvery ?? "auto") !== (project.generation.cutEvery ?? "auto") && (
            <button
              type="button"
              data-plan-apply
              onClick={() => {
                const S = useEditor.getState;
                S().saveVersion(`Before new cut speed · ${new Date().toLocaleTimeString()}`);
                S().generate({ mode: "full" });
              }}
              className="w-full rounded-md bg-accent px-2 py-1.5 text-[11px] font-semibold text-white"
            >
              Re-cut the reel with this setting
            </button>
          )}
        </div>
      )}
    </div>
  );
}
