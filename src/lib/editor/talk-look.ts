/** Changes to an "AI Talk" reel that count for its setup and for the reel already on the timeline. */
import type { AiTalkLook, AiTalkVoice } from "@/lib/engine/types";
import { useEditor } from "./store";

/** Colours, ball size and place. The small line above the title keeps the ball's colour, unless it was given another. */
export function setTalkLook(fn: (l: AiTalkLook) => void, opts?: { history?: boolean }) {
  useEditor.getState().update((d) => {
    const setup = d.talk?.look;
    const before = setup?.colorBall;
    if (setup) fn(setup as AiTalkLook);
    for (const c of d.clips) {
      if (c.fx?.kind === "aiTalk" && c.fx.talk) fn(c.fx.talk as AiTalkLook);
      if (setup && c.text && c.gen?.seed.startsWith("aitalk") && c.text.color === before) c.text.color = setup.colorBall;
    }
  }, opts);
}

/** Who talks when, in one of the recordings. */
export function setTalkVoice(assetId: string, fn: (v: AiTalkVoice) => void, opts?: { history?: boolean }) {
  useEditor.getState().update((d) => {
    for (const list of [d.talk?.voices, ...d.clips.map((c) => c.fx?.talk?.voices)]) {
      const v = list?.find((x) => x.assetId === assetId);
      if (v) fn(v as AiTalkVoice);
    }
  }, opts);
}
