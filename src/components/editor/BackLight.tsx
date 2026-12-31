"use client";
/** "Backlight": its ready and saved looks, every setting (the same in the setup and on the timeline), the setup step with the user's own picture, and its place among the effects. */
import { Flame, Star, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { Button, cn, Field, Section, Segmented, Slider, Toggle } from "@/components/ui";
import { forgetBack, saveBack, useBackPrefs } from "@/lib/client/back-prefs";
import { glowScenePreview } from "@/lib/client/demo";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { BACK_LOOKS, newBacklight, placedBack, warmth, warmthOf } from "@/lib/engine/back-light";
import { addGlowLayer, glowClips, lookOf } from "@/lib/engine/beat-glow";
import { generateReel } from "@/lib/engine/generator";
import type { Asset, BacklightLook, BeatGlowLook, Project } from "@/lib/engine/types";
import { PersonFinderStatus } from "./Inspector";
import { LoopPreview, type LoopScene } from "./LoopPreview";
import { Hero } from "./WizardParts";

const S = () => useEditor.getState();
const percent = (v: number) => `${Math.round(v * 100)}%`;
const r2 = (v: number) => Math.round(v * 100) / 100;
type Change = (fn: (l: BeatGlowLook) => void) => void;

/** The same look, wherever the light hangs. */
const keyOf = (l: BeatGlowLook) => {
  const { back, ...rest } = lookOf(l);
  const sorted = (o: object) => Object.entries(o).sort(([a], [c]) => (a < c ? -1 : 1));
  return JSON.stringify([sorted({ ...rest, x: 0, y: 0 }), sorted({ ...back!, follow: 0 })]);
};

export function BackLooks({ look, onPick, big }: { look: BeatGlowLook | null; onPick: (l: BeatGlowLook) => void; big?: boolean }) {
  const mine = useBackPrefs((s) => s.mine);
  const now = look?.back ? keyOf(look) : null;
  const saved = !now || mine.some((m) => keyOf(m.look) === now) || BACK_LOOKS.some((l) => keyOf(l.look) === now);
  const tile = (id: string, name: string, l: BeatGlowLook, own?: boolean) => {
    const on = keyOf(l) === now;
    return (
      <div key={id} className="relative min-w-0">
        <button type="button" data-back-look={id} aria-pressed={on} onClick={() => onPick(placedBack(l, look))} className="group w-full text-left">
          <ScenePreview id={`back-${id}`} build={() => glowScenePreview(l)} width={90} height={160} still={0.02} active={on} className={cn("!h-auto !w-full ring-2 transition", on ? "ring-accent" : "ring-line group-hover:ring-line-2")} />
          <p className={cn("mt-1 truncate text-[11px]", on ? "font-medium text-fg" : "text-muted")}>{name}</p>
        </button>
        {own && (
          <button type="button" aria-label={`Delete ${name}`} onClick={() => forgetBack(id)} className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white">
            <X size={13} />
          </button>
        )}
      </div>
    );
  };
  return (
    <div className="space-y-2">
      <div className={cn("grid gap-2", big ? "grid-cols-4" : "grid-cols-3")} data-back-looks>
        {mine.map((m, i) => tile(m.id, `My look ${mine.length - i}`, m.look, true))}
        {BACK_LOOKS.map((l) => tile(l.id, l.name, l.look))}
      </div>
      {!saved && (
        <Button size="sm" icon={<Star size={13} />} data-back-save onClick={() => saveBack(lookOf(look!))}>
          Save as my look
        </Button>
      )}
    </div>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-3 rounded-xl border border-line bg-panel-2/40 p-3">
    <p className="text-xs font-semibold text-fg">{title}</p>
    {children}
  </div>
);

export function BackControls({ look, change }: { look: BeatGlowLook; change: Change }) {
  const b = look.back!;
  const std = newBacklight();
  const row = (label: string, value: number, def: number, put: (l: BeatGlowLook, v: number) => void, min = 0, max = 1, format: (v: number) => string = percent) => (
    <Slider key={label} label={label} value={value} min={min} max={max} step={0.01} defaultValue={def} format={format} onStart={() => S().begin()} onEnd={() => S().commit()} onChange={(v) => change((l) => put(l, r2(v)))} />
  );
  const main = (label: string, key: "power" | "size" | "x" | "y", min: number, max: number, format?: (v: number) => string) => row(label, look[key], std[key], (l, v) => void (l[key] = v), min, max, format);
  type Num = { [K in keyof BacklightLook]: BacklightLook[K] extends number ? K : never }[keyof BacklightLook];
  const back = (label: string, key: Num, zero?: string) => row(label, b[key], std.back![key], (l, v) => void (l.back![key] = v), 0, 1, (v) => (zero && v < 0.005 ? zero : percent(v)));
  const flag = (label: string, checked: boolean, put: (l: BeatGlowLook, v: boolean) => void) => <Toggle label={label} checked={checked} onChange={(v) => change((l) => put(l, v))} />;
  const colour = (label: string, value: string, put: (l: BeatGlowLook, v: string) => void) => (
    <Field label={label} className="min-w-0 flex-1">
      <input type="color" aria-label={label} value={value} onChange={(e) => change((l) => put(l, e.target.value))} className="h-9 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
    </Field>
  );
  const side = (less: string, more: string) => (v: number) => (Math.abs(v) < 0.005 ? "Behind you" : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? less : more}`);
  const warm = warmthOf(look);
  return (
    <div className="space-y-3" data-back-controls>
      <Part title="Light">
        {row("Warmth", warm ?? 0, 0, (l, v) => { const w = warmth(v); l.color = w.color; l.back!.edge = w.edge; }, 0, 1, () => (warm == null ? "Your own colour" : warm < 0.15 ? "Golden" : warm > 0.85 ? "Deep amber" : "Orange"))}
        <div className="flex gap-2">
          {colour("Near the light", look.color, (l, v) => void (l.color = v))}
          {colour("Further away", b.edge, (l, v) => void (l.back!.edge = v))}
        </div>
        {main("Strength", "power", 0.2, 1.5)}
        {main("Size", "size", 0.5, 1.8)}
      </Part>
      <Part title="Beat">
        <Field label="It follows" group>
          <Segmented
            className="w-full [&>button]:h-9 [&>button]:px-1"
            value={b.on}
            onChange={(v) => change((l) => void (l.back!.on = v))}
            options={[
              { value: "all", label: "Every beat" },
              { value: "kick", label: "Only the kick" },
              { value: "strong", label: "Strong beats" },
            ]}
          />
        </Field>
        {back("How much it grows", "punch")}
        {row("Soft or hard", b.smooth, 0.55, (l, v) => void (l.back!.smooth = v), 0, 1, (v) => (v < 0.3 ? "Hard and short" : v > 0.7 ? "Slow and soft" : "In between"))}
        {back("Light between the beats", "rest", "Black")}
        {flag("Black where the song is silent", b.quiet, (l, v) => void (l.back!.quiet = v))}
        {flag("A second colour on the clap", look.clap !== "none", (l, v) => void (l.clap = v ? "soft" : "none"))}
        {look.clap !== "none" && colour("Second colour", look.clapColor, (l, v) => void (l.clapColor = v))}
        {flag("Brightest in the song’s big moment", look.drop, (l, v) => void (l.drop = v))}
        {look.drop && flag("Dark for one beat just before it", look.pause, (l, v) => void (l.pause = v))}
        {look.drop && colour("Colour of the big moment", look.dropColor, (l, v) => void (l.dropColor = v))}
      </Part>
      <Part title="You">
        {flag("Cut me out of the room", b.cut, (l, v) => void (l.back!.cut = v))}
        {back("How well you are seen", "see", "Only the outline")}
        {b.cut && back("Bright edge on hair and shoulders", "rim", "Off")}
        {back("Light colour on your skin", "tint", "Off")}
        {b.cut && back("Show the room and what you hold", "room", "Off")}
        {flag("Black and white", look.mono, (l, v) => void (l.mono = v))}
      </Part>
      <Part title="Air">
        {b.cut && back("Your shadow in the light", "rays", "Off")}
        {back("Smoke", "smoke", "Off")}
        {back("Dust", "dust", "Off")}
      </Part>
      <Part title="Place">
        {flag("The light moves along with me", b.follow, (l, v) => void (l.back!.follow = v))}
        {main("Left or right", "x", -0.4, 0.4, side("left", "right"))}
        {main("Up or down", "y", -0.4, 0.4, side("up", "down"))}
      </Part>
    </div>
  );
}

/** Among the effects: one tap for the whole reel, or for the selected clips. */
export function BackSection() {
  const layer = useEditor((s) => (s.project ? glowClips(s.project.clips).find((c) => c.fx!.glow!.back) : undefined));
  const some = useEditor((s) => !!s.project?.clips.some((c) => s.selection.includes(c.id) && c.type === "media"));
  return (
    <Section help="backlight" title="Backlight (black, with a warm light behind you)">
      <p className="-mt-1 text-[11px] text-muted">{layer ? "On your reel. Tap another look to switch it, or tap “Backlight” on the timeline to change everything." : `Everything turns black, and a soft light behind you comes up on every beat. ${some ? "Goes on the selected clips." : "Goes on the whole reel."}`}</p>
      <BackLooks look={layer?.fx?.glow ?? null} onPick={(l) => cmd.addGlowLook(l)} />
      {layer && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => S().select([layer.id])}>
            Change it
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => cmd.removeGlow()} data-back-remove>
            Take it off
          </Button>
        </div>
      )}
      <PersonFinderStatus />
    </Section>
  );
}

/** The reel as "Make" would lay it out, with the light on it. */
function sceneOf(project: Project, assets: Record<string, Asset>, look: BeatGlowLook): LoopScene | null {
  try {
    const { clips } = generateReel({ ...project, clips: [], generation: null }, assets, { styleId: "simple", seed: "preview", mode: "full", fresh: true });
    // The same ids every time: the video and the song play on while the look is changed.
    const fixed = clips.filter((c) => c.type === "media" || c.type === "audio").map((c, i) => ({ ...c, id: `back-preview-${c.type}-${c.assetId ?? ""}-${i}` }));
    const all = addGlowLayer({ ...project, clips: fixed }, look, null).clips.map((c) => (c.type === "fx" ? { ...c, id: "back-preview-light" } : c));
    const p = { ...project, clips: all };
    return { project: p, mute: { ...p, clips: all.filter((c) => c.type !== "audio").map((c) => ({ ...c, volume: 0 })) }, length: Math.max(1, ...fixed.filter((c) => c.type === "media").map((c) => c.start + c.duration)) };
  } catch {
    return null;
  }
}

/** The setup step of a "Backlight" reel. */
export function StepBackLight() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const look = glowClips(project.clips)[0]?.fx?.glow ?? project.style.glow ?? newBacklight();
  const change: Change = (fn) => cmd.setGlow(fn);
  const clock = useRef({ t: 0 });
  const { tracks, settings, beats, analysis, audioAssetId, style, media } = project;
  const base = useMemo(() => sceneOf({ ...S().project!, tracks, settings, beats, analysis, audioAssetId, style, media }, assets, newBacklight()), [tracks, settings, beats, analysis, audioAssetId, style, media, assets]);
  const scene = useMemo(() => {
    if (!base) return null;
    const lit = (p: Project): Project => ({ ...p, clips: p.clips.map((c) => (c.fx?.glow ? { ...c, fx: { ...c.fx, glow: { ...c.fx.glow, ...lookOf(look) } } } : c)) });
    return { ...base, project: lit(base.project), mute: lit(base.mute) };
  }, [base, look]);
  const drop = scene?.project.clips.find((c) => c.fx?.glow)?.fx?.glow?.song;
  const best = drop?.drop && drop.drop.from - drop.from < scene!.length ? drop.drop.from - drop.from : null;
  useEffect(() => {
    cmd.personFinder();
    S().placeLights();
  }, [media, assets]);
  const photos = media.some((m) => assets[m.assetId]?.kind === "image");
  return (
    <>
      <Hero icon={<Flame size={20} />} small title="The light behind you" text="This is your own picture, with your song. Pick a look, then change anything: you see it at once." />
      <div className="grid gap-5 sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
        {/* Phones: the preview stays at the top while the choices scroll under it. */}
        <div className="sticky -top-5 z-20 -mx-4 border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:self-start sm:border-0 sm:bg-transparent sm:p-0">
          <LoopPreview name="back" scene={scene} clock={clock}>
            {best != null && (
              <button type="button" onClick={() => void (clock.current.t = Math.max(0, best - 1.6))} className="h-9 rounded-md bg-panel-2 px-2.5 text-xs font-medium text-muted hover:text-fg">
                Big moment
              </button>
            )}
          </LoopPreview>
          <PersonFinderStatus />
        </div>
        <div className="min-w-0 space-y-4">
          <BackLooks big look={look} onPick={(l) => change((d) => void Object.assign(d, structuredClone(l)))} />
          {photos && (
            <Field label="How long" hint="Your photos share this time" group>
              <Segmented
                className="w-full [&>button]:h-9 [&>button]:px-1"
                value={String(style.reelLength)}
                onChange={(v) => S().update((d) => void (d.style.reelLength = v === "full" ? "full" : Number(v)))}
                options={["10", "15", "30", "60", "full"].map((value) => ({ value, label: value === "full" ? "Whole song" : `${value} s` }))}
              />
            </Field>
          )}
          <BackControls look={look} change={change} />
        </div>
      </div>
    </>
  );
}
