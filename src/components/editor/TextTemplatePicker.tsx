"use client";
import { Check, Flame } from "lucide-react";
import { useMemo } from "react";
import { BASE_TEXT, buildTemplateLayers, getTextTemplate, templateKey, templateValues, TEXT_TEMPLATES, type TextTemplate } from "@/lib/engine/text-templates";
import type { TextSpec } from "@/lib/engine/types";
import { cn, Field, TextInput } from "@/components/ui";

/** The first text a template shows, for the card preview. */
function sample(tpl: TextTemplate): TextSpec | null {
  const beats = Array.from({ length: 30 }, (_, k) => ({ t: k * 0.5, downbeat: k % 4 === 0 }));
  const layers = buildTemplateLayers(tpl, { duration: 15, beats, drop: 6, cuts: [0, 1.5, 3, 4.5, 6, 7.5, 9], portrait: true, now: new Date() }, {});
  return layers[0] ? { ...BASE_TEXT, ...layers[0].spec } : null;
}

const PLACEHOLDER: Record<string, string> = { date: "today’s date", year: "this year", end: "automatic" };

/** The grid of text templates (POV, wait for it, …). */
export function TextTemplateGrid({ value, onChange, compact }: { value: string; onChange: (id: string) => void; compact?: boolean }) {
  const samples = useMemo(() => Object.fromEntries(TEXT_TEMPLATES.map((t) => [t.id, sample(t)])), []);
  const current = TEXT_TEMPLATES.find((t) => t.id === value) ?? TEXT_TEMPLATES[0];
  return (
    <div className={cn("grid gap-2", compact ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-4")}>
      {TEXT_TEMPLATES.map((t) => {
        const s = samples[t.id];
        const active = t.id === current.id;
        return (
          <button
            key={t.id}
            type="button"
            title={t.description}
            onClick={() => onChange(t.id)}
            className={cn("group flex flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors", active ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2")}
          >
            <div className="relative grid aspect-[9/12] w-full place-items-center overflow-hidden rounded-md bg-gradient-to-br from-[#2a2f45] via-[#3b2e4a] to-[#1c2230] px-1">
              {s ? (
                <span
                  className="max-w-full truncate leading-tight"
                  style={{
                    fontFamily: s.font,
                    fontWeight: s.weight,
                    color: s.color,
                    background: s.background ?? undefined,
                    padding: s.background ? "1px 4px" : undefined,
                    borderRadius: s.background ? 3 : undefined,
                    textTransform: s.uppercase ? "uppercase" : undefined,
                    letterSpacing: `${Math.min(0.2, s.letterSpacing) * 0.6}em`,
                    fontSize: Math.max(8, Math.min(17, s.size * 210)),
                    textShadow: s.shadow ? "0 1px 4px rgba(0,0,0,.6)" : undefined,
                  }}
                >
                  {s.content.split("\n")[0]}
                </span>
              ) : (
                <span className="text-[10px] text-faint">no text</span>
              )}
              {t.trending && (
                <span className="absolute left-1 top-1 flex items-center gap-0.5 rounded bg-black/50 px-1 text-[8.5px] text-orange-300">
                  <Flame size={9} /> trend
                </span>
              )}
              {active && <Check size={13} className="absolute right-1 top-1 text-accent-2" />}
            </div>
            <span className={cn("truncate text-[10.5px] font-medium", active ? "text-fg" : "text-muted group-hover:text-fg")}>{t.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The word boxes of one text template. Boxes start with the example words, so it is clear what
 * will show; each template keeps its own words.
 */
export function TextTemplateFields({
  template,
  values,
  onText,
  big,
}: {
  template: string;
  /** All of the project's template words (`style.templateText`). */
  values: Record<string, string>;
  /** `key` is the storage key, already specific to this template. */
  onText: (key: string, v: string) => void;
  big?: boolean;
}) {
  const tpl = getTextTemplate(template);
  if (!tpl) return null;
  const mine = templateValues(values, tpl.id);
  return (
    <div className={cn("space-y-2", !big && "rounded-lg border border-line bg-panel-2 p-2.5")}>
      <p className={cn("text-muted", big ? "text-sm" : "text-[11px]")}>{tpl.description}</p>
      {tpl.fields.map((f) => (
        <Field key={f.key} label={f.label}>
          <TextInput
            value={mine[f.key] ?? f.default}
            placeholder={f.default || PLACEHOLDER[f.key] || ""}
            onChange={(e) => onText(templateKey(tpl.id, f.key), e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            className={big ? "h-11 text-base" : undefined}
            data-field={f.key}
          />
        </Field>
      ))}
      <p className="text-[10.5px] text-faint">The words follow the music: they change on the drop and the beats. An empty box uses the example words.</p>
    </div>
  );
}

export function TextTemplatePicker({
  value,
  values,
  onChange,
  onText,
  compact,
}: {
  value: string;
  values: Record<string, string>;
  onChange: (id: string) => void;
  onText: (key: string, v: string) => void;
  compact?: boolean;
}) {
  return (
    <div className="space-y-3">
      <TextTemplateGrid value={value} onChange={onChange} compact={compact} />
      <TextTemplateFields template={value} values={values} onText={onText} />
    </div>
  );
}
