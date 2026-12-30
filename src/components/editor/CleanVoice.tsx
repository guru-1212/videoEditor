"use client";
/** The "Clean voice" switch, the same everywhere: clips, an "AI Talk" reel, a "Simple" reel without a song. */
import { Sparkles } from "lucide-react";
import { tryAgain, useCleaning } from "@/lib/client/clean-voice";
import { useEditor } from "@/lib/editor/store";
import { isCleaned } from "@/lib/engine/clean-voice";
import { Progress, Toggle } from "@/components/ui";

/** `ids`: the files it is about. */
export function CleanVoice({ ids, checked, onChange, hint }: { ids: string[]; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const at = useCleaning((s) => s.at);
  const failures = useCleaning((s) => s.failed);
  const no = useEditor((s) => ids.filter((id) => failures.includes(id) || s.assets[id]?.voiceFailed).length);
  const todo = useEditor((s) => ids.filter((id) => s.assets[id] && !isCleaned(s.assets[id]) && !failures.includes(id) && !s.assets[id].voiceFailed).length);
  const all = new Set(ids).size;
  const now = ids.find((id) => id in at);
  return (
    <div className="space-y-1.5" data-clean-voice-switch={!checked ? "off" : todo ? "working" : no ? "failed" : "ready"}>
      <Toggle
        label="Clean voice"
        checked={checked}
        onChange={(v) => {
          if (v) tryAgain(ids);
          onChange(v);
        }}
      />
      {checked && todo > 0 ? (
        <>
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <Sparkles size={12} className="text-accent-2" /> Removing the noise{all > 1 ? ` (${all - todo + 1} of ${all})` : ""}… you can go on meanwhile.
          </p>
          <Progress value={now ? at[now] : 0} />
        </>
      ) : checked && no > 0 ? (
        <p className="text-[11px] text-warn">{all > 1 ? `${no} of ${all} files couldn’t be cleaned: their` : "This couldn’t be cleaned (is there talking in it?): its"} own sound is used.</p>
      ) : (
        <p className="text-[11px] text-faint">{hint ?? (checked ? "On. Switch it off and on while it plays to hear the difference." : "Takes the noise away and makes the words clearer and evenly loud. For talking, not for songs.")}</p>
      )}
    </div>
  );
}
