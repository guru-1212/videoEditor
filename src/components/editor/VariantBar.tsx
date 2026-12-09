"use client";
import { Check, X } from "lucide-react";
import { useEditor } from "@/lib/editor/store";
import { STYLES } from "@/lib/engine/styles";
import { cn } from "@/components/ui";

const S = () => useEditor.getState();

/** After "compare styles": one tap switches the timeline between the variants. */
export function VariantBar() {
  const ids = useEditor((s) => s.variants);
  const project = useEditor((s) => s.project);
  if (!project || !ids.length) return null;
  const variants = ids.map((id) => project.versions.find((v) => v.id === id)).filter((v): v is NonNullable<typeof v> => !!v);
  if (variants.length < 2) return null;
  const current = project.generation?.seed;
  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-panel px-2 py-1.5 sm:px-3">
      <span className="shrink-0 text-[11px] text-muted">Compare:</span>
      {variants.map((v, k) => {
        const styleId = v.generation?.styleId;
        const style = styleId && styleId in STYLES ? STYLES[styleId] : null;
        const active = !!v.generation && v.generation.seed === current;
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => S().applyVariant(v.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
              active ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
            )}
          >
            <span className="font-semibold">{String.fromCharCode(65 + k)}</span>
            {style && <span className="h-2 w-2 rounded-full" style={{ background: style.accent }} />}
            <span>{style?.name ?? "Variant"}</span>
            {active && <Check size={12} className="text-accent-2" />}
          </button>
        );
      })}
      <button type="button" aria-label="Close the comparison" onClick={() => S().set({ variants: [] })} className="ml-auto shrink-0 rounded p-1 text-faint hover:text-fg">
        <X size={14} />
      </button>
    </div>
  );
}
