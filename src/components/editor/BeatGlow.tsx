"use client";
/** "Beat Glow": its ready looks, its settings (the same in the setup and on the timeline) and its place among the effects. */
import { Lightbulb, Trash2 } from "lucide-react";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { Button, cn, Field, Section, Segmented, Slider, Toggle } from "@/components/ui";
import { glowScenePreview } from "@/lib/client/demo";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { GLOW_LIGHT_IDS, GLOW_LIGHTS, GLOW_LOOKS, glowClips, newGlow, withGlowLook } from "@/lib/engine/beat-glow";
import type { BeatGlowLook, GlowLight } from "@/lib/engine/types";
import { PersonFinderStatus } from "./Inspector";
import { Hero } from "./WizardParts";

const S = () => useEditor.getState();
const percent = (v: number) => `${Math.round(v * 100)}%`;
const r2 = (v: number) => Math.round(v * 100) / 100;
type Change = (fn: (l: BeatGlowLook) => void) => void;

/** Which ready look this is (its place, size and strength don't count). */
const lookId = (l: BeatGlowLook | null) =>
  l && !l.back ? GLOW_LOOKS.find((x) => (["light", "clap", "color", "clapColor", "dropColor", "mono"] as const).every((k) => withGlowLook(l, x.id)[k] === l[k]))?.id : undefined;

/** The ready looks, each one moving to a beat. */
export function GlowLooks({ look, onPick, big }: { look: BeatGlowLook | null; onPick: (id: string) => void; big?: boolean }) {
  const now = lookId(look);
  return (
    <div className={cn("grid gap-2", big ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-3")} data-glow-looks>
      {GLOW_LOOKS.map((l) => (
        <button key={l.id} type="button" data-glow-look={l.id} aria-pressed={now === l.id} onClick={() => onPick(l.id)} className="group min-w-0 text-left">
          <ScenePreview id={`glow-${l.id}`} build={() => glowScenePreview(withGlowLook(newGlow(), l.id))} width={90} height={160} still={0.56} active={now === l.id} autoplay={big} className={cn("!h-auto !w-full ring-2 transition", now === l.id ? "ring-accent" : "ring-line group-hover:ring-line-2")} />
          <p className={cn("mt-1 truncate text-[11px]", now === l.id ? "font-medium text-fg" : "text-muted")}>{l.name}</p>
        </button>
      ))}
    </div>
  );
}

function LightPick({ label, value, none, onChange }: { label: string; value: GlowLight | "none"; none?: boolean; onChange: (v: GlowLight | "none") => void }) {
  return (
    <Field label={label} hint={value === "none" ? "Only the light above" : GLOW_LIGHTS[value].description} group>
      <div className="flex flex-wrap gap-1.5" data-glow-light={value}>
        {[...GLOW_LIGHT_IDS, ...(none ? (["none"] as const) : [])].map((k) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={cn("h-9 rounded-md border px-2.5 text-xs", value === k ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}>
            {k === "none" ? "None" : GLOW_LIGHTS[k].label}
          </button>
        ))}
      </div>
    </Field>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} className="flex-1">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
    </Field>
  );
}

/** Every setting of the look. */
export function GlowControls({ look, change }: { look: BeatGlowLook; change: Change }) {
  const slider = (label: string, key: "dark" | "power" | "size" | "x" | "y", min: number, max: number, def: number, hint = percent) => (
    <Slider label={label} value={look[key]} min={min} max={max} step={0.01} defaultValue={def} format={hint} onStart={() => S().begin()} onEnd={() => S().commit()} onChange={(v) => change((l) => void (l[key] = r2(v)))} />
  );
  const side = (less: string, more: string) => (v: number) => (Math.abs(v) < 0.005 ? "Behind you" : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? less : more}`);
  const darks = [
    { value: "0.35", label: "Light" },
    { value: "0.7", label: "Medium" },
    { value: "0.97", label: "Very dark" },
  ];
  return (
    <div className="space-y-4" data-glow-controls>
      <Field label="How dark" group>
        <Segmented className="w-full [&>button]:h-9" value={darks.find((d) => Math.abs(Number(d.value) - look.dark) < 0.03)?.value ?? ""} onChange={(v) => change((l) => void (l.dark = Number(v)))} options={darks} />
      </Field>
      {slider("Darkness", "dark", 0, 1, 0.7)}
      {slider("Light strength", "power", 0.2, 1.5, 1)}
      <LightPick label="Light on the kick" value={look.light} onChange={(v) => v !== "none" && change((l) => void (l.light = v))} />
      <LightPick label="Light on the clap" none value={look.clap} onChange={(v) => change((l) => void (l.clap = v))} />
      <div className="flex gap-2">
        <Colour label="Kick" value={look.color} onChange={(v) => change((l) => void (l.color = v))} />
        <Colour label="Clap" value={look.clapColor} onChange={(v) => change((l) => void (l.clapColor = v))} />
        <Colour label="Big moment" value={look.dropColor} onChange={(v) => change((l) => void (l.dropColor = v))} />
      </div>
      <div className="space-y-3">
        <Toggle label="Everything on in the song’s big moment" checked={look.drop} onChange={(v) => change((l) => void (l.drop = v))} />
        {look.drop && <Toggle label="Dark for one beat just before it" checked={look.pause} onChange={(v) => change((l) => void (l.pause = v))} />}
        <Toggle label="Video in black and white" checked={look.mono} onChange={(v) => change((l) => void (l.mono = v))} />
      </div>
      {slider("Size of the light", "size", 0.5, 1.6, 1)}
      {slider("Left or right", "x", -0.4, 0.4, 0, side("left", "right"))}
      {slider("Up or down", "y", -0.4, 0.4, 0, side("up", "down"))}
    </div>
  );
}

/** Among the effects: one tap for the whole reel, or for the selected clips. */
export function GlowSection() {
  const layer = useEditor((s) => (s.project ? glowClips(s.project.clips).find((c) => !c.fx!.glow!.back) : undefined));
  const some = useEditor((s) => !!s.project?.clips.some((c) => s.selection.includes(c.id) && c.type === "media"));
  return (
    <Section help="beat-glow" title="Beat Glow (dark, with lights on the beat)">
      <p className="-mt-1 text-[11px] text-muted">{layer ? "On your reel. Tap another look to switch it, or tap “Beat Glow” on the timeline to change everything." : `The video goes dark and a light behind you hits on every beat. ${some ? "Goes on the selected clips." : "Goes on the whole reel."}`}</p>
      <GlowLooks look={layer?.fx?.glow ?? null} onPick={(id) => cmd.addGlow(id)} />
      {layer && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => S().select([layer.id])}>
            Change it
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => cmd.removeGlow()} data-glow-remove>
            Take it off
          </Button>
        </div>
      )}
      <PersonFinderStatus />
    </Section>
  );
}

/** The setup step of a "Beat Glow" reel. */
export function StepGlowLook() {
  const look = useEditor((s) => glowClips(s.project!.clips)[0]?.fx?.glow ?? s.project!.style.glow) ?? newGlow();
  const change: Change = (fn) => cmd.setGlow(fn);
  return (
    <>
      <Hero icon={<Lightbulb size={20} />} small title="The light behind you" text="Your video goes dark, and these lights hit on the beat. Pick a look; you can change everything here, or later on the timeline." />
      <div className="grid gap-6 sm:grid-cols-2">
        <GlowLooks big look={look} onPick={(id) => change((l) => void Object.assign(l, withGlowLook(l, id)))} />
        <GlowControls look={look} change={change} />
      </div>
    </>
  );
}
