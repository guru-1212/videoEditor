"use client";
import { Star, X } from "lucide-react";
import { useMemo } from "react";
import { create } from "zustand";
import { usePrefs } from "@/lib/client/prefs";
import { fileUrl } from "@/lib/client/api";
import { useEditor } from "@/lib/editor/store";
import { autoUses, beatPlan } from "@/lib/engine/beat-plan";
import { keepsWhole } from "@/lib/engine/styles";
import type { Asset } from "@/lib/engine/types";
import { Button, cn, Modal } from "@/components/ui";

/** 1, 2, 3 or "star" (used 3 times, on the drop). */
export type UseCount = 1 | 2 | 3 | "star";

const S = useEditor.getState;

export function countOf(m: { uses?: number; star?: boolean } | undefined): UseCount {
  if (!m) return 1;
  if (m.star) return "star";
  return (Math.min(3, Math.max(1, Math.round(m.uses ?? 1))) as 1 | 2 | 3) || 1;
}

/** Set how many times photos/videos are used. */
export function setUses(ids: string[], v: UseCount) {
  S().update((d) => {
    for (const m of d.media) {
      if (!ids.includes(m.assetId)) continue;
      m.star = v === "star" ? true : undefined;
      m.uses = v === "star" ? 3 : v === 1 ? undefined : v;
    }
  });
}

/** Take a photo or video out of this reel (undo brings it back). The file stays in the library. */
export function removeFromReel(id: string) {
  const onTimeline = S().project?.clips.some((c) => c.assetId === id);
  S().update((d) => void (d.media = d.media.filter((x) => x.assetId !== id)));
  if (onTimeline) S().notify("Removed. It stays on the timeline until you make the reel again.");
}

/** The ✕ in the corner of a picked photo or video (put it inside a `relative` box). */
export function RemoveMediaButton({ id, name }: { id: string; name: string }) {
  return (
    <button
      type="button"
      data-remove-media
      aria-label={`Remove ${name}`}
      title="Remove from this reel"
      onClick={(e) => {
        e.stopPropagation();
        removeFromReel(id);
      }}
      className="absolute right-1 top-1 z-10 grid h-7 w-7 place-items-center rounded-full bg-black/75 text-white hover:bg-bad"
    >
      <X size={14} />
    </button>
  );
}

/** Counts that fill the reel's shots, for every photo/video in the project. */
export function fillWithUses(): string | null {
  const st = S();
  const p = st.project;
  if (!p) return null;
  const plan = beatPlan(p, st.assets);
  if (!plan) return "Add a song first, so the beats can be counted.";
  const want = autoUses(p, st.assets, plan.shots);
  st.update((d) => {
    for (const m of d.media) {
      const n = want.get(m.assetId);
      if (n != null && !m.star) m.uses = n === 1 ? undefined : n;
    }
  });
  const after = beatPlan(S().project!, st.assets);
  if (!after) return null;
  return after.uses >= after.shots ? `Done: your ${after.media} photos/videos now fill all ${after.shots} shots.` : `Used each as much as possible (3×): ${after.uses} of ${after.shots} shots. Add ${after.shots - after.uses} more for no other repeats.`;
}

const NEXT: Record<string, UseCount> = { 1: 2, 2: 3, 3: "star", star: 1 };

/** Small counter on a media tile: tap to go 1× → 2× → 3× → ★ → 1×. */
export function UsesBadge({ assetId, className }: { assetId: string; className?: string }) {
  const v = useEditor((s) => countOf(s.project?.media.find((m) => m.assetId === assetId)));
  return (
    <button
      type="button"
      data-uses={String(v)}
      aria-label={`Used ${v === "star" ? "3 times, on the drop" : `${v} time${v === 1 ? "" : "s"}`}. Tap to change`}
      title="How many times auto-edit uses it: tap for 1× → 2× → 3× → ★ (3× and on the drop)"
      onClick={(e) => {
        e.stopPropagation();
        setUses([assetId], NEXT[String(v)]);
      }}
      className={cn(
        "inline-flex h-5 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded px-1 text-[10px] font-bold tabular-nums pointer-coarse:h-6 pointer-coarse:min-w-8",
        v === 1 ? "bg-panel-3 text-muted" : v === "star" ? "bg-beat text-black" : "bg-accent text-white",
        className,
      )}
    >
      {v === "star" ? <Star size={10} fill="currentColor" /> : `${v}×`}
    </button>
  );
}

/** Choices 1× 2× 3× ★ in a row (one is highlighted). */
function UseChoices({ value, onPick, size = "md" }: { value: UseCount | null; onPick: (v: UseCount) => void; size?: "sm" | "md" }) {
  return (
    <div className="flex gap-1">
      {([1, 2, 3, "star"] as UseCount[]).map((v) => (
        <button
          key={String(v)}
          type="button"
          data-use-choice={String(v)}
          onClick={() => onPick(v)}
          className={cn(
            "grid flex-1 place-items-center rounded font-semibold tabular-nums",
            size === "sm" ? "h-6 text-[10px]" : "h-7 text-[11px]",
            value === v ? (v === "star" ? "bg-beat text-black" : "bg-accent text-white") : "bg-panel-3 text-muted hover:text-fg",
          )}
        >
          {v === "star" ? <Star size={11} fill="currentColor" /> : `${v}×`}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* "How many times?" sheet, shown right after picking photos/videos     */
/* ------------------------------------------------------------------ */

export const useUsesSheet = create<{ ids: string[] | null }>(() => ({ ids: null }));

/** After an upload: ask how many times to use the new photos/videos (unless turned off). */
export function askUsesFor(assets: Asset[]) {
  const ids = assets.filter((a) => a.kind === "image" || a.kind === "video").map((a) => a.id);
  const project = useEditor.getState().project;
  // "Simple" plays every video once, whole.
  if (!ids.length || !usePrefs.getState().askUses || (project && keepsWhole(project.style))) return;
  useUsesSheet.setState({ ids });
}

export function UsesSheet() {
  const ids = useUsesSheet((s) => s.ids);
  const project = useEditor((s) => s.project);
  const assets = useEditor((s) => s.assets);
  const plan = useMemo(() => (project ? beatPlan(project, assets) : null), [project, assets]);
  const ask = usePrefs((s) => s.askUses);
  const open = !!ids && !!project;
  const items = open ? ids!.map((id) => ({ id, asset: assets[id], m: project!.media.find((x) => x.assetId === id) })).filter((x) => x.asset && x.m) : [];
  const values = items.map((x) => countOf(x.m));
  const all = values.length && values.every((v) => v === values[0]) ? values[0] : null;
  const close = () => useUsesSheet.setState({ ids: null });

  return (
    <Modal
      open={open && items.length > 0}
      onOpenChange={(o) => !o && close()}
      title="How many times?"
      description="Pick how often auto-edit uses each one. Repeats show a different part of the photo (close-up, left, right…) and are spread out."
      className="w-[min(560px,96vw)]"
      footer={
        <>
          <label className="mr-auto flex items-center gap-1.5 text-[11px] text-muted">
            <input type="checkbox" checked={!ask} onChange={(e) => usePrefs.getState().set({ askUses: !e.target.checked })} />
            Don&apos;t ask after picking
          </label>
          <Button variant="primary" data-uses-done onClick={close}>
            Done
          </Button>
        </>
      }
    >
      <div data-uses-sheet className="space-y-3 p-4">
        <div className="space-y-1.5 rounded-lg border border-line bg-panel-2 p-2.5">
          <p className="text-[11px] text-muted">All {items.length} picked</p>
          <UseChoices value={all} onPick={(v) => setUses(items.map((x) => x.id), v)} />
          {plan && (
            <p data-uses-summary className="text-[11px] text-muted">
              All your photos/videos fill <b className={plan.uses >= plan.shots ? "text-ok" : "text-beat"}>{Math.min(plan.uses, plan.shots)} of {plan.shots} shots</b> ({plan.beats} beats).
              {plan.uses < plan.shots && " The rest repeat automatically."}
            </p>
          )}
          {plan && plan.uses < plan.shots && (
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              data-uses-fill
              onClick={() => {
                const msg = fillWithUses();
                if (msg) S().notify(msg);
              }}
            >
              Fill the beats for me
            </Button>
          )}
        </div>
        <div className="grid max-h-[50dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {items.map((x, i) => (
            <div key={x.id} data-uses-item className="space-y-1">
              <div className="relative aspect-square overflow-hidden rounded-md bg-black/40">
                {x.asset!.files.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={fileUrl(x.asset!.files.thumb)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full place-items-center text-[10px] text-faint">{x.asset!.status === "processing" ? "Loading…" : x.asset!.name}</div>
                )}
                <RemoveMediaButton id={x.id} name={x.asset!.name} />
              </div>
              <UseChoices size="sm" value={values[i]} onPick={(v) => setUses([x.id], v)} />
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
