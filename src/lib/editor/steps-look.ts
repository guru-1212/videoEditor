/** Changes to a "Beat Steps" reel that count for its setup and for the reel already on the timeline. */
import { current } from "immer";
import { rememberFloor } from "@/lib/client/steps-prefs";
import { fitView, moved, restyleSteps, stepsClips } from "@/lib/engine/beat-steps";
import type { BeatStepsLook, BeatStepsSetup, Clip, Project } from "@/lib/engine/types";
import { useEditor } from "./store";

export function setSteps(fn: (s: BeatStepsSetup) => void, opts?: { history?: boolean }) {
  const { project, assets, update } = useEditor.getState();
  if (!project?.steps) return;
  // What is on the timeline counts (an earlier version may have been brought back).
  const shown = stepsClips(project.clips)[0]?.fx!.steps;
  const { song: _song, ...look } = shown ?? { song: null, ...project.steps.look };
  const before: BeatStepsSetup = { ...project.steps, look };
  update((d) => {
    d.steps = structuredClone(before);
    fn(d.steps as BeatStepsSetup);
    const now = current(d) as Project;
    const clips = restyleSteps(before, now, assets);
    if (clips !== now.clips) d.clips = clips as Clip[] as typeof d.clips;
  }, opts);
  const after = useEditor.getState().project;
  if (shown && after?.steps && JSON.stringify(after.steps.look.floor) !== JSON.stringify(shown.floor)) rememberFloor(after);
}

export const setStepsLook = (fn: (l: BeatStepsLook) => void, opts?: { history?: boolean }) =>
  setSteps(({ look: l }) => {
    const was: BeatStepsLook = { ...l, floor: l.floor && { ...l.floor }, hidden: l.hidden && { ...l.hidden }, pair: l.pair && { ...l.pair }, place: l.place && { ...l.place } };
    fn(l);
    Object.assign(l, fitView(was, l), moved(was, l) && { there: true });
  }, opts);
