"use client";
import { usePrefs } from "@/lib/client/prefs";
import { useEditor } from "@/lib/editor/store";
import { hasSign } from "@/lib/engine/beat-steps-sign-reel";
import type { Watermark } from "@/lib/engine/types";
import { Segmented, TextInput, Toggle } from "@/components/ui";

const S = useEditor.getState;

const POSITIONS: { value: Watermark["position"]; label: string }[] = [
  { value: "tl", label: "Top left" },
  { value: "tr", label: "Top right" },
  { value: "bl", label: "Bottom left" },
  { value: "br", label: "Bottom right" },
];

/** Your name on this reel: small in a corner, plus a short end card. */
export function WatermarkFields() {
  const wm = useEditor((s) => s.project?.settings.watermark);
  const saved = usePrefs((s) => s.watermarkText);
  const named = useEditor((s) => !!s.project && hasSign(s.project.clips));
  const set = (patch: Partial<Watermark>) =>
    S().update((d) => {
      const cur: Watermark = d.settings.watermark ?? { text: saved, corner: true, endCard: true, position: "tl" };
      d.settings.watermark = { ...cur, ...patch };
    });
  const text = wm?.text ?? "";
  const on = !!text.trim();
  return (
    <div data-watermark className="space-y-2.5">
      <TextInput
        data-watermark-text
        value={text}
        placeholder={saved ? `e.g. ${saved}` : "Your name or @handle"}
        maxLength={40}
        onChange={(e) => set({ text: e.target.value })}
        onBlur={(e) => {
          // Remembered for the next reels.
          if (e.target.value.trim()) usePrefs.getState().set({ watermarkText: e.target.value.trim() });
        }}
      />
      {!on && saved && (
        <button type="button" className="text-[11px] text-accent-2 hover:underline" onClick={() => set({ text: saved, corner: true, endCard: true })}>
          Use “{saved}”
        </button>
      )}
      {on && (
        <>
          <Toggle label="Small in a corner, all the way" checked={wm?.corner !== false} onChange={(v) => set({ corner: v })} />
          {wm?.corner !== false && <Segmented size="sm" className="w-full" value={wm?.position ?? "tl"} onChange={(v) => set({ position: v })} options={POSITIONS} />}
          <Toggle label="End card (last 1.5 s, name in the middle)" checked={wm?.endCard !== false} onChange={(v) => set({ endCard: v })} />
        </>
      )}
      {on && named && (
        <p className="text-[11px] text-muted" data-watermark-beside>
          While your 3D name shows on the wall, this one steps aside.
        </p>
      )}
      <p className="text-[10px] text-faint">Shown in the preview and in the saved video. Empty = no name.</p>
    </div>
  );
}
