"use client";
/** Minus and plus beside the video: how large everything in it is. What is seen is what is saved. */
import { Minus, Plus } from "lucide-react";
import { cn } from "@/components/ui";
import { setStepsLook } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { stepsClips } from "@/lib/engine/beat-steps";
import { ZOOM, zoomMax, zoomOf } from "@/lib/engine/beat-steps-path";

const key = "grid h-11 w-11 place-items-center active:bg-white/15 disabled:opacity-35";

/** `upright`: plus on top, minus below. Nothing where there is no size to set (a photo of a real place fills the picture). */
export function ReelZoom({ upright, className }: { upright?: boolean; className?: string }) {
  const look = useEditor((s) => (s.project?.steps ? (stepsClips(s.project.clips)[0]?.fx!.steps ?? s.project.steps.look) : null));
  const cut = useEditor((s) => !!s.project?.steps && s.project.clips.length > 0 && !stepsClips(s.project.clips).length);
  if (!look || cut || (look.place?.on && look.place.photo)) return null;
  const zoom = zoomOf(look);
  const to = (z: number) => {
    const next = Math.round(Math.min(zoomMax(look), Math.max(ZOOM.min, z)) * 10) / 10;
    // (Nothing changes: no step for undo either.)
    if (Math.abs(next - zoom) > 0.01) setStepsLook((l) => void Object.assign(l, { zoom: next, there: true }));
  };
  const shown = `${Math.round(zoom * 100)}%`;
  return (
    <div role="group" aria-label="Size in the video" data-reel-zoom={shown} className={cn("flex w-fit overflow-hidden rounded-full border border-line bg-panel/90 text-fg shadow-lg", upright ? "flex-col-reverse" : "items-center", className)}>
      <button type="button" aria-label="Smaller in the video" title="Smaller: more of the steps is seen" disabled={zoom <= ZOOM.min + 0.01} onClick={() => to(zoom - ZOOM.step)} className={key}>
        <Minus size={18} />
      </button>
      <button type="button" aria-label={`Size ${shown}. Tap for normal size`} title="Back to normal size" onClick={() => to(1)} className={cn("text-xs font-semibold tabular-nums", upright ? "h-8 w-11" : "h-11 w-12")}>
        {shown}
      </button>
      <button type="button" aria-label="Larger in the video" title="Larger: closer to the ball" disabled={zoom >= zoomMax(look) - 0.01} onClick={() => to(zoom + ZOOM.step)} className={key}>
        <Plus size={18} />
      </button>
    </div>
  );
}
