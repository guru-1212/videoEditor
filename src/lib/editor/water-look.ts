/** Changes to a "Water drops" reel that count for its setup and for the reel already on the timeline. */
import { current } from "immer";
import type { Clip, Project, WaterLook, WaterSetup } from "@/lib/engine/types";
import { restyleWater, waterClips } from "@/lib/engine/water";
import { useEditor } from "./store";

export function setWater(fn: (s: WaterSetup) => void, opts?: { history?: boolean }) {
  const { project, assets, update } = useEditor.getState();
  if (!project?.water) return;
  // What is on the timeline counts (an earlier version may have been brought back).
  const shown = waterClips(project.clips)[0]?.fx!.water;
  const { song: _song, ...look } = shown ?? { song: null, ...project.water.look };
  const before: WaterSetup = { ...project.water, look };
  update((d) => {
    d.water = structuredClone(before);
    fn(d.water as WaterSetup);
    const now = current(d) as Project;
    const clips = restyleWater(before, now, assets);
    if (clips !== now.clips) d.clips = clips as Clip[] as typeof d.clips;
  }, opts);
}

export const setWaterLook = (fn: (l: WaterLook) => void, opts?: { history?: boolean }) => setWater((s) => fn(s.look), opts);
