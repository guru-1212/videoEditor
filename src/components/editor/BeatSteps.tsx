"use client";
/** What only a "Beat Steps" reel has: the part of the song, its words, and the look (ball, steps, hits, wall, ending) with a live preview. */
import { Camera, ChevronLeft, Dices, ImagePlus, Loader2, Mic2, Palette, Play, Trash2, X } from "lucide-react";
import { current } from "immer";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { load3D } from "@/lib/client/steps-3d";
import { logoToGrid, nameToGrid } from "@/lib/client/steps-grid";
import { ARTS, BALLS, CAMERAS, type Choice, ENDS, HITS, MOODS, RAILS, type Shot, shotOf, STEP_LIST, WALLS } from "@/lib/client/steps-shots";
import { takePicture } from "@/lib/client/steps-tiles";
import { whenReady } from "@/lib/client/talk-media";
import { setSteps, setStepsLook } from "@/lib/editor/steps-look";
import { ReelZoom } from "./ReelZoom";
import { setWater } from "@/lib/editor/water-look";
import { useEditor } from "@/lib/editor/store";
import { toysOf } from "@/lib/engine/beat-steps-figures";
import { ART_PHOTOS_MAX, newArt } from "@/lib/engine/beat-steps-art";
import { bare, beatUnsure, calmTubes, layVideo, looksOf, ownWay, previewSteps, songOf, stepsWindow, surprise, withPreset, withStep, withTubes, withWay } from "@/lib/engine/beat-steps";
import { BALL_COLORS } from "@/lib/engine/beat-steps-ball";
import { STEPS_FONT } from "@/lib/engine/beat-steps-draw";
import { newHeavy } from "@/lib/engine/beat-steps-heavy";
import { endingTime, goesUp, UP_SIZE } from "@/lib/engine/beat-steps-path";
import { hiddenOf, pairOf, placeOf } from "@/lib/engine/beat-steps-story";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { flatLook } from "@/lib/engine/beat-steps-3d";
import { NAME_MAX } from "@/lib/engine/beat-steps-shapes";
import { waterSong } from "@/lib/engine/water";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { ASPECT_RATIOS, type BeatStepsLook, type Project, type ReelLength, type StepsOn, type StepsWay } from "@/lib/engine/types";
import { DropZone } from "@/components/library/DropZone";
import { Button, cn, Field, IconButton, Segmented, Slider, TextInput, Toggle } from "@/components/ui";
import { LENGTHS } from "./LeftPanel";
import { making, watchMaking } from "@/lib/client/steps-3d/making";
import { LoopPreview } from "./LoopPreview";
import { LyricsFind, LyricsMissPart, LyricsStatus, LyricsWords, songLyrics, WritingChoice } from "./Lyrics";
import { SyncWords } from "./LyricsSources";
import { StepsHeavy } from "./StepsHeavy";
import { StepsIdeas } from "./StepsIdeas";
import { StepsName, WallObjects } from "./StepsName";
import { StepColors, StepsToys } from "./StepsToys";
import { Hero, Uploads } from "./WizardParts";

const S = () => useEditor.getState();
const percent = (v: number) => `${Math.round(v * 100)}%`;

/* ------------------------------------------------------------------ */
/* Little pictures of the choices                                      */
/* ------------------------------------------------------------------ */

/** Drawn one after the other, so a phone doesn't stop for them. */
const queue: (() => void)[] = [];
let working = false;
function next() {
  const job = queue.shift();
  if (!job) return void (working = false);
  working = true;
  job();
  setTimeout(next, 0);
}
const pictures = new Map<string, string>();

/** A flat picture, drawn here (`null`: there is a ready one). */
function useShot(shot: Shot | null): string | undefined {
  const key = shot && JSON.stringify(shot);
  const [, drawn] = useState(0);
  useEffect(() => {
    let here = true;
    if (!key || pictures.has(key)) return;
    void (document.fonts?.load(STEPS_FONT) ?? Promise.resolve([])).catch(() => []).then(() => {
      queue.push(() => {
        if (!here) return;
        if (!pictures.has(key)) pictures.set(key, takePicture(JSON.parse(key) as Shot));
        drawn((n) => n + 1);
      });
      if (!working) next();
    });
    return () => void (here = false);
  }, [key]);
  return key ? pictures.get(key) : undefined;
}

export function Tile({ id, name, solid, logo, on, onClick, multi, small, children }: { id: string; name: string; /** Show it in 3D. */ solid: boolean; logo?: string[] | null; on: boolean; onClick: () => void; multi?: boolean; /** Four beside each other: more room for the name. */ small?: boolean; children?: React.ReactNode }) {
  // The user's own logo is always drawn here.
  const own = !solid || (id === "end-logo" && !!logo);
  const drawn = useShot(own ? shotOf("glow", id, logo) : null);
  const url = own ? drawn : `/steps/${id}.jpg`;
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={on}
      data-steps-choice={id}
      onClick={onClick}
      className={cn("group relative w-full overflow-hidden rounded-xl border-2 bg-panel-2 text-left", on ? "border-accent" : "border-transparent hover:border-line-2")}
    >
      <span className="relative block aspect-square w-full bg-[#14141f]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt="" draggable={false} className="h-full w-full object-cover" />}
        {children}
        {on && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-white">✓</span>}
      </span>
      <span className={cn("block truncate py-1.5 text-center text-[11px] font-medium leading-tight", small ? "px-0.5" : "px-2", on ? "text-fg" : "text-muted")}>{name}</span>
    </button>
  );
}

export const Grid = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div role="group" aria-label={label} className="grid grid-cols-3 gap-2">
    {children}
  </div>
);

const ONS: { value: StepsOn; label: string; title: string }[] = [
  { value: "beats", label: "Beats", title: "Only the steady beat, no notes between" },
  { value: "auto", label: "Notes", title: "Every beat, and every note you clearly hear, also the fast ones" },
  { value: "all", label: "All", title: "Everything, also the very soft sounds" },
  { value: "half", label: "Half", title: "Calm: every second beat" },
  { value: "strong", label: "Strong", title: "Only the strong beats" },
  { value: "heavy", label: "Heavy", title: "You choose how loud and how deep a sound must be; until the next one the ball rolls" },
];
/** The same choices for water: calm first. */
const DROPS_ON: typeof ONS = [
  { value: "beats", label: "Beats", title: "One drop on every beat" },
  { value: "auto", label: "Beats + notes", title: "Also a tiny drop for each fast note between the beats: livelier, like light rain" },
  { value: "half", label: "Half", title: "Calm: every second beat" },
  { value: "strong", label: "Strong", title: "Only the strong beats" },
];
const WAYS: { value: StepsWay; label: string; title: string }[] = [
  { value: "updown", label: "Up & down", title: "Strikes steps above, below and beside it" },
  { value: "mix", label: "Mix", title: "Side to side and stairs, in turn" },
  { value: "zigzag", label: "Side to side", title: "Right and down, left and down" },
  { value: "stairs", label: "Stairs", title: "Down a staircase, then back the other way" },
];

/* ------------------------------------------------------------------ */
/* The look                                                            */
/* ------------------------------------------------------------------ */

export type Moment = "start" | "drop" | "end";
type Tab = "ball" | "steps" | "hits" | "wall" | "scene" | "end";

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} className="min-w-0 flex-1">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
    </Field>
  );
}

export async function pickImage(files: File[]): Promise<string | null> {
  const added = await S().upload(files.slice(0, 1), { addToProject: false });
  const a = added.find((x) => x.kind === "image");
  if (!a) {
    if (added.length) S().notify("Pick a photo or a logo picture.", "error");
    return null;
  }
  try {
    await whenReady(a.id);
    await S().refreshAssets([a.id]);
    return a.id;
  } catch (e) {
    S().notify((e as Error).message, "error");
    return null;
  }
}

/** A button that opens the phone's picker for one picture. */
export function PickPicture({ label, busy, onPick, id, multiple }: { label: string; busy?: boolean; multiple?: boolean; onPick: (f: File[]) => void; id: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button className="w-full" icon={busy ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />} disabled={busy} onClick={() => input.current?.click()} data-steps-pick={id}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={FORMATS.image.exts.map((e) => `.${e}`).join(",")}
        data-steps-file={id}
        onChange={(e) => {
          const f = [...(e.target.files ?? [])];
          e.target.value = "";
          if (f.length) onPick(f);
        }}
      />
    </>
  );
}

/** Everything about the look: in the setup, and in the ball's own panel on the timeline. `onShow`: play that moment. */
export function StepsLookControls({ look: asked, onShow }: { look: BeatStepsLook; onShow?: (m: Moment) => void }) {
  const [tab, setTab] = useState<Tab>("ball");
  const solid = asked.style === "3d";
  // What exists only in 3D shows as its flat twin.
  const look = solid ? asked : flatLook(asked);
  /** In the flat look: what only the 3D one can show. Choosing it switches over. */
  const needs3D = (c: Choice<string>) => !solid && !!c.solid;
  const badge = (c: Choice<string>) => needs3D(c) && <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1 text-[10px] font-bold text-white">3D</span>;
  const [busy, setBusy] = useState(false);
  /** Figures hit the ball: their own box has who they are and all their colours. */
  const toys = !!toysOf(look);
  const start = () => S().begin();
  const end = () => S().commit();
  const set = setStepsLook;
  const project = useEditor((s) => s.project)!;
  const photo = useEditor((s) => (look.photo ? s.assets[look.photo] : undefined));
  const id = useId();
  const slider = (label: string, key: "ballSize" | "ballGlow" | "trail" | "glow" | "power" | "bright", min: number, max: number, def: number) => (
    <Slider label={label} value={look[key]} min={min} max={max} step={0.01} defaultValue={def} format={percent} onStart={start} onEnd={end} onChange={(v) => set((l) => void (l[key] = Math.round(v * 100) / 100))} />
  );
  const put = (patch: Partial<BeatStepsLook>) => set((l) => void Object.assign(l, patch));

  const photoBall = async (files: File[]) => {
    setBusy(true);
    const got = await pickImage(files);
    if (got) put({ ball: "photo", photo: got, ...(look.ball !== "photo" && { ballColors: BALL_COLORS.photo }) });
    setBusy(false);
  };
  const logo = async (files: File[]) => {
    setBusy(true);
    try {
      put({ ending: "logo", logoGrid: await logoToGrid(files[0]) });
      onShow?.("end");
    } catch (e) {
      S().notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" data-steps-look>
      <StepsName look={asked} onShow={onShow} />
      <StepsToys look={asked} />
      <StepsIdeas look={asked} onShow={onShow} />
      <Segmented<"3d" | "glow">
        className="w-full [&>button]:h-9"
        value={solid ? "3d" : "glow"}
        onChange={(style) => put({ style })}
        options={[
          { value: "3d", label: "Real 3D", title: "Real light, shadows and shiny metal" },
          { value: "glow", label: "Flat glow", title: "Drawn flat: lighter for an older phone" },
        ]}
      />
      <Segmented<Tab>
        className="w-full [&>button]:h-10 [&>button]:px-1"
        value={tab}
        onChange={setTab}
        options={[
          { value: "ball", label: "Ball" },
          { value: "steps", label: "Steps" },
          { value: "hits", label: "Hits" },
          { value: "wall", label: "Wall" },
          { value: "scene", label: "Scene" },
          { value: "end", label: "End" },
        ]}
      />
      {tab === "ball" && (
        <div className="space-y-4" data-steps-tab="ball">
          <Grid label="Ball">
            {BALLS.map((b) => (
              <Tile
                key={b.id}
                id={`ball-${b.id}`}
                name={b.name}
                on={look.ball === b.id}
                solid={solid || needs3D(b)}
                onClick={() => look.ball !== b.id && put({ ball: b.id, ballColors: BALL_COLORS[b.id], ...(needs3D(b) && { style: "3d" }) })}
              >
                {badge(b)}
                {b.id === "photo" && !photo && <Camera size={20} className="absolute inset-0 m-auto text-white drop-shadow" />}
              </Tile>
            ))}
          </Grid>
          {look.ball === "photo" && <PickPicture id="photo" busy={busy} label={photo ? "Another photo or logo" : "Choose a photo or logo"} onPick={(f) => void photoBall(f)} />}
          <div className="flex gap-3">
            {(look.ball === "photo" ? ["Behind it", "Ring"] : ["chrome", "gold", "pearl", "bubble"].includes(look.ball) ? ["Ball", "Its light"] : look.ball === "cricket" ? ["Leather", "Its light", "Seam"] : ["Ball", "Pattern", "Pattern 2"]).map((label, i) => (
              <Color key={label} label={label} value={look.ballColors[i]} onChange={(v) => set((l) => void (l.ballColors[i] = v))} />
            ))}
          </div>
          {slider("Ball size", "ballSize", 0.6, goesUp(look) ? UP_SIZE : 1.5, 0.85)}
          {slider("Ball glow", "ballGlow", 0, 1.5, 0.5)}
          {slider("Light trail", "trail", 0, 1.5, 0.55)}
        </div>
      )}
      {tab === "steps" && (
        <div className="space-y-4" data-steps-tab="steps">
          {!toys && <Field label="The ball’s way" hint={goesUp(look) ? "with every kind of step" : "fast notes are always stairs"}>
            <Segmented<StepsWay> className="w-full [&>button]:h-9" value={solid ? (look.way ?? "mix") : ownWay(look) === "updown" ? "mix" : ownWay(look)} onChange={(way) => put(withWay(asked, way))} options={WAYS} />
            {look.way === "updown" && solid && !goesUp(look) && <p className="mt-1 text-[11px] text-faint">With two balls, the tower, “Almost falls” or your own place the ball only goes down.</p>}
          </Field>}
          <Grid label="Steps">
            {STEP_LIST.map((k) => {
              const on = k.id === "calm" || k.id === "tube" ? look.step === "tube" && calmTubes(look) === (k.id === "calm") : look.step === k.id;
              return (
                <Tile key={k.id} id={`step-${k.id}`} name={k.name} on={on} solid={solid || needs3D(k)} onClick={() => !on && put(k.id === "calm" || k.id === "tube" ? withTubes(asked, k.id === "calm") : withStep(asked, k.id))}>
                  {badge(k)}
                </Tile>
              );
            })}
          </Grid>
          {solid && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted">Where nothing is played, it rolls on a</p>
              <Grid label="Rail">
                {RAILS.map((x) => (
                  <Tile key={x.id} id={`rail-${x.id}`} name={x.name} on={(look.rail ?? "ladder") === x.id} solid onClick={() => put({ rail: x.id })} />
                ))}
              </Grid>
            </div>
          )}
          {!toys && <StepColors look={look} label="Colours of the steps" />}
          {!toys && slider("How strongly they light up", "glow", 0, 1.5, 0.68)}
          {toys ? (
            <p className="text-[11px] text-faint">Who hits the ball, and every colour: in the box above. Song words need steps, so they are not shown with the figures.</p>
          ) : (
            <>
              <Toggle label="Song words on the steps" checked={look.words} onChange={(v) => put({ words: v })} />
              {look.words && !songLyrics(project)?.lines.length && <p className="-mt-2 text-[11px] text-faint">No words yet: get them in the guided setup (Words) or in Text › Song lyrics.</p>}
            </>
          )}
        </div>
      )}
      {tab === "hits" && (
        <div className="space-y-4" data-steps-tab="hits">
          <p className="text-xs text-muted">What happens when {toys ? "the bat hits the ball" : "the ball lands"}. Pick as many as you like.</p>
          <Grid label="When it lands">
            {/* (Nobody's bat breaks.) */}
            {HITS.filter((h) => !toys || h.id !== "break").map((h) => (
              <Tile
                key={h.id}
                id={`hit-${h.id}`}
                name={h.name}
                multi
                on={look.hits.includes(h.id)}
                solid={solid}
                onClick={() => set((l) => void (l.hits = l.hits.includes(h.id) ? l.hits.filter((x) => x !== h.id) : [...l.hits, h.id]))}
              />
            ))}
          </Grid>
          {slider("How strong", "power", 0, 1.5, 0.6)}
          <Toggle label="The ball bursts at the song's biggest moment" checked={look.burst} onChange={(v) => {
              put({ burst: v });
              if (v) onShow?.("drop");
            }} />
          <Slider
            label="Landings: earlier ↔ later"
            value={look.shift ?? 0}
            min={-0.2}
            max={0.2}
            step={0.01}
            defaultValue={0}
            format={(v) => (Math.abs(v) < 0.005 ? "on the beat" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} s`)}
            onStart={start}
            onEnd={end}
            onChange={(v) => set((l) => void (l.shift = Math.round(v * 100) / 100))}
          />
          <p className="-mt-2 text-[11px] text-faint">Only if the landings look a little off. Bluetooth headphones play late: check without them.</p>
        </div>
      )}
      {tab === "wall" && (
        <div className="space-y-4" data-steps-tab="wall">
          <Grid label="Wall">
            {WALLS.map((w) => (
              <Tile
                key={w.id}
                id={`wall-${w.id}`}
                name={w.name}
                on={look.wall === w.id}
                solid={solid || needs3D(w)}
                onClick={() => {
                  const in3D = solid || needs3D(w);
                  const [color, bright] = in3D ? [(w as (typeof WALLS)[number]).color3, (w as (typeof WALLS)[number]).bright3] : [(w as (typeof WALLS)[number]).color, (w as (typeof WALLS)[number]).bright ?? 0.35];
                  if (look.wall === w.id) return;
                  // (Nothing at all hangs on the smooth wall; the user's photos are kept for later.)
                  put({ wall: w.id, ...(in3D && { style: "3d" }), ...(color && { wallColor: color }), bright, ...(w.id === "smooth" && { decor: false, ...bare(look) }) });
                }}
              >
                {badge(w)}
                {w.id === "video" && <Play size={20} className="absolute inset-0 m-auto text-white drop-shadow" />}
              </Tile>
            ))}
          </Grid>
          <Toggle label="Every landing throws light on it" checked={look.hits.includes("light")} onChange={(v) => set((l) => void (l.hits = v ? ["light", ...l.hits.filter((x) => x !== "light")] : l.hits.filter((x) => x !== "light")))} />
          {look.wall === "video" && <OwnVideo />}
          <Slider label={look.wall === "video" ? "How much of the video shows" : "Brightness of the wall"} value={look.bright} min={0} max={1} step={0.01} defaultValue={solid ? 0.42 : 0.35} format={percent} onStart={start} onEnd={end} onChange={(v) => set((l) => void (l.bright = Math.round(v * 100) / 100))} />
          {look.wall !== "video" && (
            <div className="flex gap-3">
              <Color label={look.wall === "sky" ? "Sky" : "Wall"} value={look.wallColor} onChange={(v) => put({ wallColor: v })} />
              {look.wall === "color" && <Color label="After the big moment" value={look.dropColor} onChange={(v) => put({ dropColor: v })} />}
            </div>
          )}
        </div>
      )}
      {tab === "scene" && (
        <div className="space-y-4" data-steps-tab="scene">
          {solid && <WallPictures look={look} />}
          {solid && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted">Camera</p>
              <Grid label="Camera">
                {CAMERAS.map((x) => (
                  <Tile key={x.id} id={`camera-${x.id}`} name={x.name} on={(look.camera ?? "tilt") === x.id} solid onClick={() => put({ camera: x.id })} />
                ))}
              </Grid>
            </div>
          )}
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">In the air</p>
            <Grid label="In the air">
              {MOODS.map((x) => (
                <Tile key={x.id} id={`mood-${x.id}`} name={x.name} on={(look.mood ?? "none") === x.id} solid={solid} onClick={() => put({ mood: x.id })} />
              ))}
            </Grid>
          </div>
          {solid && look.wall !== "sky" && look.wall !== "video" && <Toggle label={look.wall === "curtain" || look.wall === "grid" ? "Fairy lights on the wall" : "Windows and fairy lights on the wall"} checked={!!look.decor} onChange={(v) => put({ decor: v })} />}
        </div>
      )}
      {tab === "end" && (
        <div className="space-y-4" data-steps-tab="end">
          <p className="text-xs text-muted">{placeOf(look) ? "In your own place there are no steps, so there is no shape at the end." : pairOf(look) ? "With two balls the steps become a heart around both. Only “No shape” changes that." : hiddenOf(look) ? "The hidden picture is the end of this reel: the steps become its frame. Take it off to use one of these." : toys ? "At the end the figures go, and wooden blocks fly together into a shape." : "At the end all steps fly together into a shape."}</p>
          <Grid label="Ending">
            {ENDS.map((e) => (
              <Tile
                key={e.id}
                id={`end-${e.id}`}
                name={e.name}
                on={look.ending === e.id}
                solid={solid}
                logo={look.logoGrid}
                onClick={() => {
                  put({ ending: e.id });
                  onShow?.("end");
                }}
              >
                {e.id === "logo" && !look.logoGrid && (
                  <span className="absolute inset-0 grid place-items-center bg-black/65">
                    <ImagePlus size={22} className="text-white" />
                  </span>
                )}
              </Tile>
            ))}
          </Grid>
          {look.ending === "name" && (
            <Field label="Name" hint={`up to ${NAME_MAX} letters, any language`}>
              <TextInput
                id={id}
                aria-label="Name at the end"
                value={look.name}
                maxLength={NAME_MAX}
                placeholder="SAI"
                className="h-10 text-base sm:text-sm"
                onChange={(e) => put({ name: e.target.value, nameGrid: nameToGrid(e.target.value) })}
              />
            </Field>
          )}
          {look.ending === "logo" && (
            <div className="space-y-1.5">
              <PickPicture id="logo" busy={busy} label={look.logoGrid ? "Another logo" : "Choose your logo"} onPick={(f) => void logo(f)} />
              <p className="text-[11px] text-faint">Simple shapes on a plain or see-through background work best: small details get lost.</p>
            </div>
          )}
          <Toggle label="Fade to dark at the very end, so the reel starts over smoothly" checked={look.loop} onChange={(v) => put({ loop: v })} />
        </div>
      )}
    </div>
  );
}

/** Uploads videos or photos, and puts them behind the ball of a reel that is made already, also when this panel was closed meanwhile. */
async function addOwn(files: File[]) {
  const reel = S().project?.id;
  const added = (await S().upload(files)).filter((a) => a.kind !== "audio");
  await Promise.all(added.map((a) => whenReady(a.id).catch(() => null)));
  if (!added.length || S().project?.id !== reel) return;
  await S().refreshAssets(added.map((a) => a.id));
  if (S().project?.id === reel) S().update((d) => void (d.clips = layVideo(current(d) as Project, S().assets) as typeof d.clips), { history: false });
}

/** The user's own video or photo behind the ball. */
function OwnVideo() {
  const project = useEditor((s) => s.project)!;
  const ready = useEditor((s) => project.media.filter((m) => m.selected && s.assets[m.assetId]?.status === "ready" && s.assets[m.assetId]?.kind !== "audio").length);
  const waiting = useEditor((s) => project.media.some((m) => s.assets[m.assetId]?.status === "processing"));
  const laid = project.clips.some((c) => c.type === "media");
  const made = project.clips.length > 0;
  // Added after the reel was made: put it behind the ball now.
  useEffect(() => {
    if (made && ready && !laid && !waiting) setSteps(() => {}, { history: false });
  }, [made, ready, laid, waiting]);
  return (
    <div className="space-y-2">
      <DropZone
        onFiles={(f) => void addOwn(f)}
        accept={ACCEPT.media}
        compact
        title={<span className="flex items-center gap-2 text-sm"><ImagePlus size={15} /> {ready ? "Add another video or photo" : "Add your video or photo"}</span>}
        hint="It plays faintly behind the ball, without its sound."
      />
      <Uploads />
      {waiting && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Loader2 size={13} className="animate-spin text-accent-2" /> Getting it ready…
        </p>
      )}
      {ready > 0 && (
        <ul className="space-y-1">
          {project.media.map((m) => (
            <OwnFile key={m.assetId} id={m.assetId} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OwnFile({ id }: { id: string }) {
  const a = useEditor((s) => s.assets[id]);
  if (!a) return null;
  return (
    <li className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1 text-xs">
      <span className="min-w-0 flex-1 truncate">{a.name}</span>
      <IconButton
        label={`Remove ${a.name}`}
        onClick={() =>
          S().update((d) => {
            d.media = d.media.filter((m) => m.assetId !== id);
            d.clips = d.clips.filter((c) => !(c.type === "media" && c.assetId === id));
            // The others fill its place.
            d.clips = layVideo(current(d) as Project, S().assets) as typeof d.clips;
          })
        }
      >
        <Trash2 size={14} />
      </IconButton>
    </li>
  );
}

/** Stickers on the wall: a ready set, the user's own photos between them, or nothing. */
function WallPictures({ look }: { look: BeatStepsLook }) {
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const assets = useEditor((s) => s.assets);
  const art = look.art?.on ? look.art : null;
  const photos = look.art?.photos ?? [];
  const setArt = (fn: (a: NonNullable<BeatStepsLook["art"]>) => void) => setStepsLook((l) => fn((l.art ??= newArt())));
  const why =
    look.wall === "sky" || look.wall === "video" ? "Pictures need a real wall: choose another one under Wall." : placeOf(look) ? "In your own place nothing hangs on the wall." : hiddenOf(look) ? "The hidden picture fills the whole wall, so nothing else hangs there." : null;
  const add = async (files: File[]) => {
    setBusy(true);
    const reel = S().project?.id;
    for (const f of files.slice(0, ART_PHOTOS_MAX - photos.length)) {
      const got = await pickImage([f]);
      // Another reel was opened meanwhile: the photos aren't for that one.
      if (S().project?.id !== reel) break;
      if (got) setArt((a) => void ((a.on = true), a.photos.includes(got) || a.photos.push(got)));
    }
    setBusy(false);
  };
  return (
    <div ref={root} className="space-y-2" data-steps-art>
      <p className="text-xs font-medium text-muted">Pictures on the wall</p>
      {why ? (
        <p className="text-[11px] text-faint">{why}</p>
      ) : (
        <>
          <Grid label="Pictures on the wall">
            {ARTS.map((x) => (
              <Tile key={x.id} id={`art-${x.id}`} name={x.name} on={art?.set === x.id} solid onClick={() => setArt((a) => void ((a.on = true), (a.set = x.id)))} />
            ))}
            <Tile
              id="art-mine"
              name="My photos"
              on={art?.set === "mine"}
              solid
              onClick={() => {
                setArt((a) => void ((a.on = true), (a.set = "mine")));
                if (!photos.length) root.current?.querySelector<HTMLInputElement>("[data-steps-file=art]")?.click();
              }}
            >
              {!photos.length && <ImagePlus size={20} className="absolute inset-0 m-auto text-white drop-shadow" />}
            </Tile>
            <Tile id="art-none" name="None" on={!art} solid onClick={() => setArt((a) => void (a.on = false))} />
          </Grid>
          {art?.set === "objects" && <WallObjects look={look} />}
          {photos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {photos.map((id, i) => (
                <span key={id} className="relative h-16 w-16 overflow-hidden rounded-lg border border-line bg-panel-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {assets[id]?.files?.thumb && <img src={fileUrl(assets[id].files.thumb)} alt={`Your photo ${i + 1}`} className="h-full w-full object-cover" />}
                  <button type="button" aria-label={`Take photo ${i + 1} off the wall`} onClick={() => setArt((a) => void (a.photos = a.photos.filter((p) => p !== id)))} className="absolute right-0 top-0 grid h-8 w-8 place-items-center rounded-bl-lg bg-black/65 text-white">
                    <X size={15} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {photos.length < ART_PHOTOS_MAX && <PickPicture id="art" multiple busy={busy} label={photos.length ? "Add more of your photos" : "Add your own photos"} onPick={(f) => void add(f)} />}
          <p className="text-[11px] text-faint">{art?.set === "mine" ? (photos.length ? "Only your photos hang there." : "Choose at least one photo, or nothing hangs there.") : photos.length && !art ? "Nothing hangs on the wall now. Tap a set or “My photos” to hang yours again." : photos.length ? "Your photos hang in between. For only your photos, tap “My photos”." : `Up to ${ART_PHOTOS_MAX} photos. A picture with a see-through background becomes a sticker.`}</p>
        </>
      )}
    </div>
  );
}

/** The ready looks, and a dice for a new mix. */
function Looks({ look, preset }: { look: BeatStepsLook; preset?: string | null }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted">Ready looks</p>
        <Button size="sm" icon={<Dices size={14} />} data-steps-surprise onClick={() => setSteps((s) => void ((s.look = surprise(s.look, Math.random)), (s.preset = "mix")))}>
          Surprise me
        </Button>
      </div>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1.5" role="group" aria-label="Ready looks">
        {looksOf(look.style).map((l) => (
          <div key={l.id} className="w-[92px] shrink-0 snap-start">
            <Tile id={`look-${l.id}`} name={l.name} on={preset === l.id} solid={look.style === "3d"} onClick={() => setSteps((s) => void ((s.look = withPreset(look, l.id)), (s.preset = l.id)))} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function StepStepsLook() {
  const project = useEditor((s) => s.project)!;
  const steps = project.steps!;
  const shape = project.settings.aspectRatio;
  const [show, setShow] = useState<{ what: Moment; n: number }>({ what: "start", n: 0 });
  const jump = (what: Moment) => setShow((s) => ({ what, n: s.n + 1 }));
  return (
    <>
      <Hero icon={<Palette size={20} />} small title="Pick your look" text="The preview is your own reel: every change shows at once." />
      <div className="grid gap-5 sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
        {/* Phones: the preview stays at the top while the choices scroll under it. */}
        <div className="sticky -top-5 z-10 -mx-4 border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:self-start sm:border-0 sm:bg-transparent sm:p-0">
          <StepsPreview show={show} onShow={jump} />
        </div>
        <div className="min-w-0 space-y-5">
          <Looks look={steps.look} preset={steps.preset} />
          <StepsLookControls look={steps.look} onShow={jump} />
          <Field label="Title above the ball" hint="empty = none">
            <TextInput aria-label="Title above the ball" value={steps.title} maxLength={60} placeholder="Wait for the drop…" className="h-10 text-base sm:text-sm" onChange={(e) => setSteps((s) => void (s.title = e.target.value))} />
          </Field>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted">Shape</p>
            <Segmented
              className="w-full [&>button]:h-9"
              value={shape}
              onChange={(v) =>
                S().update((d) => {
                  d.settings.aspectRatio = v;
                  d.exportSettings.aspectRatio = v;
                })
              }
              options={(
                [
                  ["9:16", "Reel"],
                  ["4:5", "Post"],
                  ["1:1", "Square"],
                  ["16:9", "YouTube"],
                ] as const
              ).map(([value, label]) => ({ value, label }))}
            />
          </div>
        </div>
      </div>
    </>
  );
}

/** The reel as it will be, playing in a loop, with the song when the user wants to hear it. */
function StepsPreview({ show, onShow }: { show: { what: Moment; n: number }; onShow: (m: Moment) => void }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const { steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media: own } = project;
  const scene = useMemo(() => {
    const p = { ...S().project!, steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media: own };
    const clips = previewSteps(p, assets);
    if (!clips.length) return null;
    const ball = clips.find((c) => c.fx?.kind === "beatSteps")!;
    const { song } = ball.fx!.steps!;
    // Two balls meet also in a song without a big moment of its own.
    const { w, h } = ASPECT_RATIOS[settings.aspectRatio];
    const meet = pairOf(ball.fx!.steps!) ? stepsScene(ball, clips, w / h).layout.drop : null;
    return { project: { ...p, clips }, mute: { ...p, clips: clips.filter((c) => c.type !== "audio") }, length: Math.max(1, ball.duration), drop: meet != null ? meet - ball.start : song.drop == null ? null : song.drop - song.from, long: !!steps?.look.almost };
  }, [steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, own, assets]);
  // The first 3D reel loads the 3D part of the app; until it is there, a wheel turns instead of a flat picture.
  const solid = steps?.look.style === "3d";
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (solid) void load3D().then(() => setLoaded(true));
  }, [solid]);
  const wait = solid && !loaded;
  useEffect(() => void document.fonts?.load(STEPS_FONT), []);
  const clock = useRef({ t: 0 });
  const now = useRef(scene);
  useEffect(() => void (now.current = scene), [scene]);
  useEffect(() => {
    const s = now.current;
    if (!s || !show.n) return;
    const go = () => void (clock.current.t = show.what === "start" ? 0 : show.what === "drop" ? Math.max(0, (s.drop ?? s.length * 0.4) - (s.long ? 2.6 : 1.6)) : Math.max(0, s.length - endingTime(s.length) - 1.8));
    go();
    // (A name that took a moment to make would have been missed: once more when it is there.)
    let waits = making().name;
    const off = watchMaking(() => {
      if (waits && !making().name) {
        off();
        go();
      }
      waits = making().name;
    });
    return off;
  }, [show]);
  const jump = (what: Moment, label: string) => (
    <button type="button" key={what} data-steps-show={what} onClick={() => onShow(what)} className="h-9 rounded-md bg-panel-2 px-2.5 text-xs font-medium text-muted hover:text-fg">
      {label}
    </button>
  );
  return (
    <LoopPreview name="steps" scene={wait ? null : scene} clock={clock}>
      {jump("start", "Start")}
      {scene?.drop != null && jump("drop", "Big moment")}
      {jump("end", "End")}
      <ReelZoom />
    </LoopPreview>
  );
}

/* ------------------------------------------------------------------ */
/* The song                                                            */
/* ------------------------------------------------------------------ */

/** How long, which part, and how often the ball lands (or a drop falls). In the Song step, and in the Style panel. */
export function StepsSongPart() {
  const project = useEditor((s) => s.project)!;
  const wizard = useEditor((s) => s.wizardOpen);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number } | null>(null);
  const [show, setShow] = useState<{ what: Moment; n: number }>({ what: "start", n: 0 });
  const st = project.style;
  const a = project.analysis;
  const { steps, water } = project;
  const own = st.songStart != null;
  const { beats } = project;
  const info = useMemo(() => {
    if (!a) return null;
    const p = { ...S().project!, beats, analysis: a, style: st, steps, water };
    const win = stepsWindow(p);
    const song = water ? waterSong(p, win.start, win.end) : songOf(p, win.start, win.end);
    return { win, song, landings: song.hits.filter((h) => h.t >= win.start && h.t < win.end).length };
  }, [a, beats, st, steps, water]);
  if (!a || !info) return null;
  const { win, song, landings } = info;
  const on = (water ?? steps!).on;
  const ons = water ? DROPS_ON : ONS;
  const landOn = (v: StepsOn) =>
    water
      ? setWater((s) => void (s.on = v))
      : setSteps((s) => {
          s.on = v;
          // Chosen by hand now: the next reel starts with it, also when it is "Notes".
          s.mainBeats = true;
          if (v === "heavy") s.heavy ??= newHeavy();
        });
  const D = a.duration;
  const full = win.end - win.start >= D - 0.5;
  // The chosen length, not the window: that ends on a beat, a little earlier.
  const len = st.reelLength === "full" ? D : Math.min(st.reelLength, D);
  const style = (fn: (s: Project["style"]) => void, history = true) => S().update((d) => fn(d.style as Project["style"]), history ? undefined : { history: false });
  /** Starts just before a beat, so the ball is falling already. */
  const from = (t: number) => {
    const near = beats.reduce<number | null>((x, b) => (x == null || Math.abs(b.time - 0.6 - t) < Math.abs(x - 0.6 - t) ? b.time : x), null);
    return Math.round(Math.max(0, Math.min(D - len, near == null || Math.abs(near - 0.6 - t) > 0.6 ? t : near - 0.6)) * 1000) / 1000;
  };
  const step = Math.max(1, Math.ceil(a.energy.values.length / 160));
  const bars = Array.from({ length: Math.floor(a.energy.values.length / step) }, (_, i) => Math.max(...a.energy.values.slice(i * step, (i + 1) * step)));
  const at = (t: number) => `${(t / D) * 100}%`;
  return (
    <div className="space-y-4 rounded-xl border border-line bg-panel-2 p-3" data-steps-song>
      <Field label="Length" hint={`song is ${formatTime(D)}`}>
        <Segmented className="w-full [&>button]:h-9" value={String(st.reelLength)} onChange={(v) => style((s) => void (s.reelLength = (v === "full" ? "full" : Number(v)) as ReelLength))} options={LENGTHS} />
      </Field>
      {!full && (
        <Field label="Part of the song" hint={`${formatTime(win.start)} – ${formatTime(win.end)}`}>
          <Segmented
            className="w-full [&>button]:h-9"
            value={own ? "own" : (st.songPart ?? "start")}
            onChange={(v) => {
              style((s) => {
                if (v === "own") s.songStart = win.start;
                else [s.songPart, s.songStart] = [v as "start" | "best", null];
              });
            }}
            options={[
              { value: "best", label: "Best part", title: "With the song's biggest moment in the middle" },
              { value: "start", label: "From the start" },
              { value: "own", label: "I choose" },
            ]}
          />
        </Field>
      )}
      <div className="space-y-1">
        <div
          ref={box}
          className={cn("relative h-14 overflow-hidden rounded-lg bg-[#0e0e13]", !full && "touch-none cursor-grab active:cursor-grabbing")}
          data-steps-part
          onPointerDown={(e) => {
            if (full) return;
            const r = box.current!.getBoundingClientRect();
            const t = ((e.clientX - r.left) / r.width) * D;
            // Outside the bright part: it jumps there first.
            const start = t >= win.start && t <= win.end ? win.start : Math.max(0, Math.min(D - len, t - len / 2));
            drag.current = { x: e.clientX, from: start };
            e.currentTarget.setPointerCapture(e.pointerId);
            S().begin();
            style((s) => void (s.songStart = from(start)));
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const t = d.from + ((e.clientX - d.x) / box.current!.getBoundingClientRect().width) * D;
            style((s) => void (s.songStart = from(t)));
          }}
          onPointerUp={() => {
            if (drag.current) S().commit();
            drag.current = null;
          }}
          onPointerCancel={() => {
            if (drag.current) S().commit();
            drag.current = null;
          }}
        >
          <svg viewBox={`0 0 ${bars.length} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
            {bars.map((v, i) => {
              const t = ((i + 0.5) / bars.length) * D;
              return <rect key={i} x={i + 0.15} width={0.7} y={50 - v * 42} height={Math.max(2, v * 84)} fill={t >= win.start && t <= win.end ? "#8a6bff" : "#3a3a4d"} />;
            })}
          </svg>
          <span className="absolute inset-y-0 rounded-md border-2 border-accent" style={{ left: at(win.start), width: at(win.end - win.start) }} />
          {song.drop != null && <span title="Biggest moment" className="absolute inset-y-0 w-0.5 bg-[#ff9d3c]" style={{ left: at(song.drop) }} />}
        </div>
        <p className="text-[11px] text-faint">
          {full ? "The whole song is used." : "Drag to choose the part."} {song.drop == null ? "" : water?.look.wave ? "The orange line is where the big wave comes." : steps?.look.burst ? "The orange line is where the ball bursts." : ""}
        </p>
      </div>
      <Field label={water ? "A drop falls on" : "The ball lands on"} hint={<span data-steps-landings={landings}>{landings} {water ? "drops" : "landings"}</span>}>
        <Segmented<StepsOn> className={cn("w-full [&>button]:h-9", !water && "[&>button]:px-1")} value={on} onChange={landOn} options={ons} />
        <p className="mt-1 text-[11px] text-faint" data-steps-on-text>
          {ons.find((o) => o.value === on)?.title}.
        </p>
        {!water && beatUnsure(on, a) && (
          <div className="mt-2 flex items-center gap-3 rounded-lg border border-line p-2.5" data-steps-unsure>
            <p className="min-w-0 flex-1 text-xs text-muted">The beat of this song is hard to find. If the ball misses beats, add the notes.</p>
            <Button size="sm" className="h-10 shrink-0" onClick={() => landOn("auto")}>
              Add the notes
            </Button>
          </div>
        )}
      </Field>
      {steps && !water && on === "heavy" && (
        <>
          <StepsHeavy from={win.start} to={win.end} landings={landings} />
          {/* On the timeline the reel itself is seen. */}
          {wizard && <StepsPreview show={show} onShow={(what) => setShow((s) => ({ what, n: s.n + 1 }))} />}
        </>
      )}
    </div>
  );
}

/** The song's words, for the steps. Can be left out. */
export function StepStepsWords() {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => s.lyricsJob);
  const error = useEditor((s) => s.lyricsError);
  const [again, setAgain] = useState(false);
  const ly = songLyrics(project);
  const has = !!ly?.lines.length;
  // Figures hit the ball: there is nothing to write on.
  const toys = !!toysOf(project.steps!.look);
  return (
    <>
      {toys ? (
        <Hero icon={<Mic2 size={20} />} title="The toy figures show no words" text="Your look has figures that hit the ball, and no steps to write on. Just go on. If you want the words, get them here and choose a look with steps next." />
      ) : (
        <Hero icon={<Mic2 size={20} />} title="Song words on the steps" text="Each step can show the words that are sung there. Search the song by name, or paste its words. You can also skip this." />
      )}
      <div className="max-w-xl space-y-3" data-steps-words={toys ? "none" : ""}>
        <LyricsStatus />
        {!has && !job && (
          <>
            {error && <p className="text-xs text-muted">{error}</p>}
            <LyricsFind big />
          </>
        )}
        {has && (
          <>
            {!toys && <Toggle label={<span className="text-sm font-medium text-fg">Show the words on the steps</span>} checked={project.steps!.look.words} onChange={(v) => setStepsLook((l) => void (l.words = v))} />}
            <WritingChoice />
            <LyricsMissPart />
            {(ly!.library || ly!.pasted) && <SyncWords />}
            <LyricsWords />
            {!job &&
              (again ? (
                <LyricsFind big />
              ) : (
                <Button size="sm" variant="ghost" icon={<ChevronLeft size={14} />} onClick={() => setAgain(true)}>
                  Get the words another way
                </Button>
              ))}
          </>
        )}
        <p className="text-[10px] text-faint">Check the words before you share the reel.</p>
      </div>
    </>
  );
}
