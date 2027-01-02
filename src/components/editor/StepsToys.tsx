"use client";
/** The figures that hit the ball ("Toy cricketers"): who plays, in which ready colours, and every single colour of them. */
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { IDEAS, wearShot } from "@/lib/client/steps-shots";
import { useEditor } from "@/lib/editor/store";
import { setStepsLook } from "@/lib/editor/steps-look";
import { setNow, STEP_COLORS, withFigure, withSet, withWear } from "@/lib/engine/beat-steps";
import { type FigureInfo, FIGURES, figureOf, MIXED_FIGURES, roomForToys, type Slot, slotsOf, wearOf } from "@/lib/engine/beat-steps-figures";
import type { BeatStepsLook } from "@/lib/engine/types";
import { Button, cn, IconButton, Segmented, Slider } from "@/components/ui";
import { Color, Tile } from "./BeatSteps";

const put = (patch: Partial<BeatStepsLook>) => setStepsLook((l) => void Object.assign(l, patch));
/** So many figures are seen at first. */
const FIRST = 8;
const ALL: readonly FigureInfo[] = [...FIGURES, MIXED_FIGURES];
const HATS: Record<string, string> = { cap: "Cap", helmet: "Helmet", bare: "No hat", curl: "Curl", beard: "Beard", young: "No beard" };
const named = (v: string) => HATS[v] ?? v[0].toUpperCase() + v.slice(1);
const headed = (list: readonly string[]) => (list.includes("beard") ? "On the face" : "On the head");

const Four = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div role="group" aria-label={label} className="grid grid-cols-4 gap-2">
    {children}
  </div>
);

/** The colours the steps light up in; for figures: the light of the bat when it hits the ball. */
export function StepColors({ look, label }: { look: BeatStepsLook; label: string }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">
        {STEP_COLORS.map((c) => {
          const on = c.colors.join() === look.colors.join();
          return (
            <button
              key={c.id}
              type="button"
              title={c.name}
              aria-label={c.name}
              aria-pressed={on}
              data-steps-colors={c.id}
              onClick={() => put({ colors: [...c.colors], ...(look.tile && { tile: null }) })}
              className={cn("flex h-11 items-center gap-1 rounded-lg border px-2", on ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2")}
            >
              {c.colors.map((x) => (
                <i key={x} className="h-5 w-4 rounded" style={{ background: x }} />
              ))}
            </button>
          );
        })}
      </div>
      <div className="flex items-end gap-2">
        {look.colors.map((c, i) => (
          <Color key={i} label={`${i + 1}`} value={c} onChange={(v) => setStepsLook((l) => void ((l.colors[i] = v), l.tile && (l.tile = null)))} />
        ))}
        {look.colors.length > 1 && (
          <IconButton size="lg" label="One colour less" onClick={() => setStepsLook((l) => void l.colors.pop())}>
            <Trash2 size={16} />
          </IconButton>
        )}
        {look.colors.length < 5 && (
          <IconButton size="lg" label="One colour more" onClick={() => setStepsLook((l) => void (l.colors.push(["#4dffc3", "#ffd23c", "#ff5c9a", "#7fe3ff"][l.colors.length % 4]), l.tile && (l.tile = null)))}>
            <Plus size={16} />
          </IconButton>
        )}
      </div>
    </div>
  );
}

/** One thing of a figure: mixed or matching, some good colours, or any other one. */
function SlotRow({ id, slot, look }: { id: string; slot: Slot; look: BeatStepsLook }) {
  const now = wearOf(look.toys)[id] ?? slot.value;
  const first = slot.value.startsWith("like ") ? { value: slot.value, name: "Matching" } : slot.mixed ? { value: "mixed", name: "Mixed" } : null;
  const own = now.startsWith("#") && !slot.mixed?.includes(now);
  return (
    <div className="flex items-center gap-2" data-toy-slot={id} role="group" aria-label={slot.name}>
      <span className="w-20 shrink-0 text-xs text-muted">{slot.name}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {first && (
          <button type="button" aria-pressed={now === first.value} onClick={() => put(withWear(look, { [id]: first.value === slot.value ? undefined : first.value }))} className={cn("h-9 rounded-md border px-2 text-[11px] font-medium", now === first.value ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted")}>
            {first.name}
          </button>
        )}
        {slot.mixed?.map((c) => (
          <button key={c} type="button" aria-label={`${slot.name} ${c}`} aria-pressed={now === c} data-toy-color={c} onClick={() => put(withWear(look, { [id]: c }))} className={cn("h-9 w-9 rounded-md border-2", now === c ? "border-accent" : "border-transparent")} style={{ background: c }} />
        ))}
        <label className={cn("relative grid h-9 w-9 cursor-pointer place-items-center overflow-hidden rounded-md border-2 bg-panel-2 text-muted", own ? "border-accent" : "border-line")} style={own ? { background: now } : undefined} title="Another colour">
          {!own && <Plus size={14} />}
          <input type="color" aria-label={`${slot.name}: another colour`} value={now.startsWith("#") ? now : (slot.mixed?.[0] ?? "#888888")} onChange={(e) => put(withWear(look, { [id]: e.target.value }))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </div>
  );
}

export function StepsToys({ look }: { look: BeatStepsLook }) {
  const [all, setAll] = useState(false);
  const [more, setMore] = useState(false);
  if (look.step !== "toy" || look.style !== "3d") return null;
  if (!roomForToys(look)) {
    const on = IDEAS.filter(({ id }) => (id === "almost" ? look.almost : look[id]?.on)).map((x) => `“${x.name}”`);
    return (
      <p className="rounded-xl bg-panel-2 p-3 text-[11px] text-muted" data-steps-toys="off">
        With {on.join(" and ")} the ball falls on wooden steps; switch {on.length > 1 ? "them" : "it"} off below to see the toy figures.
      </p>
    );
  }
  const figure = figureOf(look.toys?.figure);
  const wear = wearOf(look.toys, figure);
  const now = setNow(look);
  const open = all || !ALL.slice(0, FIRST).includes(figure);
  return (
    <section className="space-y-3 rounded-xl border border-line p-3" data-steps-toys={figure.id}>
      <p className="text-xs font-medium text-muted">Who hits the ball</p>
      <Four label="Figure">
        {ALL.slice(0, open ? ALL.length : FIRST).map((f) => (
          <Tile key={f.id} id={`figure-${f.id}`} name={f.short ?? f.name} small on={f === figure} solid onClick={() => f !== figure && put(withFigure(look, f.id))} />
        ))}
      </Four>
      {!open && (
        <Button size="sm" variant="ghost" className="w-full" icon={<ChevronDown size={14} />} data-toy-all onClick={() => setAll(true)}>
          All figures ({ALL.length})
        </Button>
      )}
      {figure.sets.length > 1 && (
        <>
          <p className="text-xs font-medium text-muted">Ready colours</p>
          <Four label="Ready colours">
            {figure.sets.map((s, n) => (
              <Tile key={s.name} id={wearShot(figure.id, n)} name={s.name} small on={n === now} solid onClick={() => n !== now && put(withSet(look, s))} />
            ))}
          </Four>
        </>
      )}
      <Button size="sm" variant="ghost" className="w-full" aria-expanded={more} icon={<ChevronDown size={14} className={cn(more && "rotate-180")} />} data-toy-more onClick={() => setMore(!more)}>
        {more ? "Fewer colours" : "More colours: clothes, bat, stand, light"}
      </Button>
      {more && (
        <div className="space-y-3">
          {figure.variants && (
            <div className="space-y-1.5" role="group" aria-label={headed(figure.variants)} data-toy-variant>
              <p className="text-xs text-muted">{headed(figure.variants)}</p>
              <Segmented<string>
                className="w-full [&>button]:h-9"
                value={wear.variant ?? "mixed"}
                onChange={(v) => put(withWear(look, { variant: v === "mixed" ? undefined : v }))}
                options={[{ value: "mixed", label: "Mixed" }, ...figure.variants.map((v) => ({ value: v, label: named(v) }))]}
              />
            </div>
          )}
          {figure.kinds && <p className="text-[11px] text-faint">Each figure keeps the colours you gave it. Pick it alone to change them.</p>}
          {slotsOf(figure, wear).map(([id, slot]) => (
            <SlotRow key={id} id={id} slot={slot} look={look} />
          ))}
          <StepColors look={look} label="Light of the bat when it hits" />
          <Slider label="How strongly it lights up" value={look.glow} min={0} max={1.5} step={0.01} defaultValue={0.55} format={(v) => `${Math.round(v * 100)}%`} onStart={() => useEditor.getState().begin()} onEnd={() => useEditor.getState().commit()} onChange={(v) => setStepsLook((l) => void (l.glow = Math.round(v * 100) / 100))} />
        </div>
      )}
    </section>
  );
}
