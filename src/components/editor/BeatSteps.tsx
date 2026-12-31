"use client";
/** What only a "Beat Steps" reel has: the part of the song, its words, and the look (ball, steps, hits, wall, ending) with a live preview. */
import { Camera, ChevronLeft, Dices, ImagePlus, Loader2, Mic2, Palette, Play, Plus, Trash2, Volume2, VolumeX } from "lucide-react";
import { current } from "immer";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { browserFactory, PreviewMedia, wrapCanvas } from "@/lib/client/preview";
import { logoToGrid, nameToGrid } from "@/lib/client/steps-grid";
import { whenReady } from "@/lib/client/talk-media";
import { setSteps, setStepsLook } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { layVideo, newSteps, previewSteps, sampleClips, sampleSong, songOf, STEP_COLORS, STEP_LOOKS, stepsWindow, surprise, withPreset } from "@/lib/engine/beat-steps";
import { BALL_COLORS } from "@/lib/engine/beat-steps-ball";
import { STEPS_FONT } from "@/lib/engine/beat-steps-draw";
import { endingTime } from "@/lib/engine/beat-steps-path";
import { NAME_MAX, nameGrid } from "@/lib/engine/beat-steps-shapes";
import { SurfacePool } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { defaultTracks } from "@/lib/engine/project";
import { ASPECT_RATIOS, type AspectRatio, type BeatStepsLook, type Project, type ReelLength, type StepsBall, type StepsEnding, type StepsHitFx, type StepsKind, type StepsOn, type StepsWay, type StepsWall } from "@/lib/engine/types";
import { DropZone } from "@/components/library/DropZone";
import { Button, cn, Field, IconButton, Segmented, Slider, TextInput, Toggle } from "@/components/ui";
import { LENGTHS } from "./LeftPanel";
import { LyricsFind, LyricsMissPart, LyricsStatus, LyricsWords, songLyrics, WritingChoice } from "./Lyrics";
import { SyncWords } from "./LyricsSources";
import { Hero, Uploads } from "./WizardParts";

const S = () => useEditor.getState();
const percent = (v: number) => `${Math.round(v * 100)}%`;

/* ------------------------------------------------------------------ */
/* Little pictures of the choices                                      */
/* ------------------------------------------------------------------ */

type Shot = { look: Partial<BeatStepsLook>; /** Seconds into the sample song. */ at: number; /** The square cut out of the picture: its width (1 = all) and where its middle is. */ zoom: number; y: number; x?: number; rest?: "bare" };

const SAMPLE = 12;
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
let pool: SurfacePool | null = null;

function takePicture(shot: Shot): string {
  const [W, H] = [270, 480];
  pool ??= new SurfacePool(browserFactory, W, H);
  pool.resize(W, H);
  const s = browserFactory(W, H);
  const look = { ...newSteps().look, words: false, ...shot.look };
  const project = { tracks: defaultTracks(), clips: sampleClips(look, sampleSong(SAMPLE), SAMPLE), settings: { aspectRatio: "9:16" as AspectRatio, fps: 30, background: "#000000", safeZones: false } } as Project;
  renderFrame(s, project, shot.at, { pool, factory: browserFactory, assets: {}, quality: "preview", getFrame: () => null });
  const size = Math.round(W * shot.zoom);
  const out = browserFactory(160, 160);
  out.ctx.drawImage(s.canvas, (W - size) * (shot.x ?? 0.5), Math.max(0, Math.min(H - size, H * shot.y - size / 2)), size, size, 0, 0, 160, 160);
  return (out.canvas as HTMLCanvasElement).toDataURL("image/jpeg", 0.86);
}

function useShot(shot: Shot): string | undefined {
  const key = JSON.stringify(shot);
  const [, drawn] = useState(0);
  useEffect(() => {
    let here = true;
    if (pictures.has(key)) return;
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
  return pictures.get(key);
}

function Tile({ id, name, shot, on, onClick, multi, children }: { id: string; name: string; shot: Shot; on: boolean; onClick: () => void; multi?: boolean; children?: React.ReactNode }) {
  const url = useShot(shot);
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
      <span className={cn("block truncate px-2 py-1.5 text-center text-[11px] font-medium leading-tight", on ? "text-fg" : "text-muted")}>{name}</span>
    </button>
  );
}

const Grid = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div role="group" aria-label={label} className="grid grid-cols-3 gap-2">
    {children}
  </div>
);

const HIT = 0.6 * 9;
const BALLS: { id: StepsBall; name: string }[] = [
  { id: "swirl", name: "Swirl glass" },
  { id: "lightning", name: "Lightning" },
  { id: "fire", name: "Fire" },
  { id: "ice", name: "Ice" },
  { id: "disco", name: "Gold disco" },
  { id: "photo", name: "Photo or logo" },
];
const KINDS: { id: StepsKind; name: string }[] = [
  { id: "glass", name: "Glass" },
  { id: "neon", name: "Neon" },
  { id: "piano", name: "Piano keys" },
  { id: "disc", name: "Light circles" },
  { id: "laser", name: "Laser lines" },
  { id: "crystal", name: "Crystals" },
];
const HITS: { id: StepsHitFx; name: string }[] = [
  { id: "light", name: "Light on the wall" },
  { id: "sparks", name: "Sparks" },
  { id: "waves", name: "Light waves" },
  { id: "break", name: "Step breaks" },
  { id: "lightning", name: "Lightning" },
  { id: "powder", name: "Colour powder" },
];
const WALLS: { id: StepsWall; name: string; color?: string }[] = [
  { id: "plain", name: "Dark wall", color: "#8088cc" },
  { id: "brick", name: "Dark brick", color: "#8f93b0" },
  { id: "color", name: "Coloured wall", color: "#3a2a8a" },
  { id: "sky", name: "Night sky", color: "#3a3f9a" },
  { id: "video", name: "My video, faint" },
];
const ENDS: { id: StepsEnding; name: string }[] = [
  { id: "heart", name: "Heart" },
  { id: "name", name: "Name" },
  { id: "logo", name: "My logo" },
  { id: "note", name: "Music note" },
  { id: "star", name: "Star" },
  { id: "none", name: "No shape" },
];
const ONS: { value: StepsOn; label: string; title: string }[] = [
  { value: "auto", label: "Auto", title: "Every beat, and every note you clearly hear, also the fast ones" },
  { value: "all", label: "All", title: "Everything, also the very soft sounds" },
  { value: "beats", label: "Beats", title: "Only the steady beat, no notes between" },
  { value: "half", label: "Half", title: "Calm: every second beat" },
  { value: "strong", label: "Strong", title: "Only the strong beats" },
];
const WAYS: { value: StepsWay; label: string; title: string }[] = [
  { value: "mix", label: "Mix", title: "Side to side and stairs, in turn" },
  { value: "zigzag", label: "Side to side", title: "Right and down, left and down" },
  { value: "stairs", label: "Stairs", title: "Down a staircase, then back the other way" },
];

/* ------------------------------------------------------------------ */
/* The look                                                            */
/* ------------------------------------------------------------------ */

type Moment = "start" | "drop" | "end";
type Tab = "ball" | "steps" | "hits" | "wall" | "end";

function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} className="min-w-0 flex-1">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
    </Field>
  );
}

async function pickImage(files: File[]): Promise<string | null> {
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
function PickPicture({ label, busy, onPick, id }: { label: string; busy?: boolean; onPick: (f: File[]) => void; id: string }) {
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
export function StepsLookControls({ look, onShow }: { look: BeatStepsLook; onShow?: (m: Moment) => void }) {
  const [tab, setTab] = useState<Tab>("ball");
  const [busy, setBusy] = useState(false);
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
  const wallShot = (w: (typeof WALLS)[number]): Shot => ({ look: { wall: w.id === "video" ? "plain" : w.id, ...(w.color && { wallColor: w.color }), hits: ["light"], ...(w.id === "color" && { bright: 0.6 }) }, at: HIT + 0.08, zoom: 1, y: 0.38 });

  return (
    <div className="space-y-4" data-steps-look>
      <Segmented<Tab>
        className="w-full [&>button]:h-10"
        value={tab}
        onChange={setTab}
        options={[
          { value: "ball", label: "Ball" },
          { value: "steps", label: "Steps" },
          { value: "hits", label: "Hits" },
          { value: "wall", label: "Wall" },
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
                shot={{ look: { ball: b.id, ballColors: BALL_COLORS[b.id], hits: [] }, at: HIT + 0.17, zoom: 0.42, y: 0.265, x: 0.56 }}
                onClick={() => look.ball !== b.id && put({ ball: b.id, ballColors: BALL_COLORS[b.id] })}
              >
                {b.id === "photo" && !photo && <Camera size={20} className="absolute inset-0 m-auto text-white drop-shadow" />}
              </Tile>
            ))}
          </Grid>
          {look.ball === "photo" && <PickPicture id="photo" busy={busy} label={photo ? "Another photo or logo" : "Choose a photo or logo"} onPick={(f) => void photoBall(f)} />}
          <div className="flex gap-3">
            {(look.ball === "photo" ? ["Behind it", "Ring"] : ["Ball", "Pattern", "Pattern 2"]).map((label, i) => (
              <Color key={label} label={label} value={look.ballColors[i]} onChange={(v) => set((l) => void (l.ballColors[i] = v))} />
            ))}
          </div>
          {slider("Ball size", "ballSize", 0.6, 1.5, 1)}
          {slider("Ball glow", "ballGlow", 0, 1.5, 1)}
          {slider("Light trail", "trail", 0, 1.5, 1)}
        </div>
      )}
      {tab === "steps" && (
        <div className="space-y-4" data-steps-tab="steps">
          <Field label="The ball’s way down" hint="fast notes are always stairs">
            <Segmented<StepsWay> className="w-full [&>button]:h-9" value={look.way ?? "mix"} onChange={(way) => put({ way })} options={WAYS} />
          </Field>
          <Grid label="Steps">
            {KINDS.map((k) => (
              <Tile key={k.id} id={`step-${k.id}`} name={k.name} on={look.step === k.id} shot={{ look: { step: k.id, hits: ["light"], words: k.id === "glass" }, at: HIT + 0.12, zoom: 0.94, y: 0.4 }} onClick={() => put({ step: k.id })} />
            ))}
          </Grid>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Colours of the steps</p>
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
                    onClick={() => put({ colors: [...c.colors] })}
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
                <Color key={i} label={`${i + 1}`} value={c} onChange={(v) => set((l) => void (l.colors[i] = v))} />
              ))}
              {look.colors.length > 1 && (
                <IconButton size="lg" label="One colour less" onClick={() => set((l) => void l.colors.pop())}>
                  <Trash2 size={16} />
                </IconButton>
              )}
              {look.colors.length < 5 && (
                <IconButton size="lg" label="One colour more" onClick={() => set((l) => void l.colors.push(["#4dffc3", "#ffd23c", "#ff5c9a", "#7fe3ff"][l.colors.length % 4]))}>
                  <Plus size={16} />
                </IconButton>
              )}
            </div>
          </div>
          {slider("How strongly they light up", "glow", 0, 1.5, 1)}
          <Toggle label="Song words on the steps" checked={look.words} onChange={(v) => put({ words: v })} />
          {look.words && !songLyrics(project)?.lines.length && <p className="-mt-2 text-[11px] text-faint">No words yet: get them in the guided setup (Words) or in Text › Song lyrics.</p>}
        </div>
      )}
      {tab === "hits" && (
        <div className="space-y-4" data-steps-tab="hits">
          <p className="text-xs text-muted">What happens when the ball lands. Pick as many as you like.</p>
          <Grid label="When it lands">
            {HITS.map((h) => (
              <Tile
                key={h.id}
                id={`hit-${h.id}`}
                name={h.name}
                multi
                on={look.hits.includes(h.id)}
                shot={{ look: { hits: [h.id] }, at: HIT + (h.id === "light" ? 0.05 : h.id === "lightning" ? 0.06 : h.id === "powder" ? 0.3 : 0.16), zoom: 0.94, y: 0.36 }}
                onClick={() => set((l) => void (l.hits = l.hits.includes(h.id) ? l.hits.filter((x) => x !== h.id) : [...l.hits, h.id]))}
              />
            ))}
          </Grid>
          {slider("How strong", "power", 0, 1.5, 1)}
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
                shot={wallShot(w)}
                onClick={() => look.wall !== w.id && put({ wall: w.id, ...(w.color && { wallColor: w.color }), bright: w.id === "color" ? 0.5 : w.id === "video" ? 0.35 : newSteps().look.bright })}
              >
                {w.id === "video" && <Play size={20} className="absolute inset-0 m-auto text-white drop-shadow" />}
              </Tile>
            ))}
          </Grid>
          <Toggle label="Every landing throws light on it" checked={look.hits.includes("light")} onChange={(v) => set((l) => void (l.hits = v ? ["light", ...l.hits.filter((x) => x !== "light")] : l.hits.filter((x) => x !== "light")))} />
          {look.wall === "video" && <OwnVideo />}
          <Slider label={look.wall === "video" ? "How much of the video shows" : "Brightness of the wall"} value={look.bright} min={0} max={1} step={0.01} defaultValue={0.35} format={percent} onStart={start} onEnd={end} onChange={(v) => set((l) => void (l.bright = Math.round(v * 100) / 100))} />
          {look.wall !== "video" && (
            <div className="flex gap-3">
              <Color label={look.wall === "sky" ? "Sky" : "Wall"} value={look.wallColor} onChange={(v) => put({ wallColor: v })} />
              {look.wall === "color" && <Color label="After the big moment" value={look.dropColor} onChange={(v) => put({ dropColor: v })} />}
            </div>
          )}
        </div>
      )}
      {tab === "end" && (
        <div className="space-y-4" data-steps-tab="end">
          <p className="text-xs text-muted">At the end all steps fly together into a shape.</p>
          <Grid label="Ending">
            {ENDS.map((e) => (
              <Tile
                key={e.id}
                id={`end-${e.id}`}
                name={e.name}
                on={look.ending === e.id}
                shot={{ look: { ending: e.id === "logo" ? (look.logoGrid ? "logo" : "note") : e.id, name: "LOVE", nameGrid: nameGrid("LOVE"), ...(e.id === "logo" && look.logoGrid && { logoGrid: look.logoGrid }), loop: false }, at: e.id === "none" ? HIT + 0.17 : SAMPLE - 0.35, zoom: 1, y: e.id === "none" ? 0.36 : 0.53 }}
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
        {STEP_LOOKS.map((l) => (
          <div key={l.id} className="w-[92px] shrink-0 snap-start">
            <Tile id={`look-${l.id}`} name={l.name} on={preset === l.id} shot={{ look: l.look, at: HIT + 0.1, zoom: 0.94, y: 0.38 }} onClick={() => setSteps((s) => void ((s.look = withPreset(look, l.id)), (s.preset = l.id)))} />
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const [sound, setSound] = useState(false);
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const small = typeof window !== "undefined" && window.innerWidth < 640;
  const high = small ? 236 : 400;
  const height = w > h ? Math.round((Math.min(small ? 300 : 320, (high * w) / h) * h) / w) : high;
  const width = Math.round((height * w) / h);
  const media = useRef<PreviewMedia | null>(null);
  useEffect(() => {
    const m = (media.current = new PreviewMedia());
    void document.fonts?.load(STEPS_FONT);
    return () => m.dispose();
  }, []);
  const { steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media: own } = project;
  const scene = useMemo(() => {
    const p = { ...S().project!, steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, media: own };
    const clips = previewSteps(p, assets);
    if (!clips.length) return null;
    const ball = clips.find((c) => c.fx?.kind === "beatSteps")!;
    const { song } = ball.fx!.steps!;
    return { project: { ...p, clips }, mute: { ...p, clips: clips.filter((c) => c.type !== "audio") }, length: Math.max(1, ball.duration), drop: song.drop == null ? null : song.drop - song.from };
  }, [steps, tracks, settings, beats, analysis, lyrics, audioAssetId, style, own, assets]);
  const live = useRef({ scene, sound });
  useEffect(() => {
    live.current = { scene, sound };
  }, [scene, sound]);
  const clock = useRef({ t: 0 });
  useEffect(() => {
    const s = live.current.scene;
    if (!s || !show.n) return;
    clock.current.t = show.what === "start" ? 0 : show.what === "drop" ? Math.max(0, (s.drop ?? s.length * 0.4) - 1.6) : Math.max(0, s.length - endingTime(s.length) - 1.8);
  }, [show]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const target = wrapCanvas(el);
    let raf = 0;
    let shown = performance.now();
    const draw = (at: number) => {
      raf = requestAnimationFrame(draw);
      const { scene: s, sound: on } = live.current;
      const m = media.current;
      // 30 pictures a second are enough here, and leave the phone cool.
      if (!s || !m || at - shown < 30) return;
      const c = clock.current;
      // The picture follows the song that is heard, never the other way round.
      const heard = on ? m.masterTime(s.project, c.t) : null;
      c.t = heard ?? c.t + Math.min(0.1, (at - shown) / 1000);
      shown = at;
      if (c.t >= s.length - 0.02) c.t = 0;
      m.configure({ assets: S().assets });
      m.sync(on ? s.project : s.mute, c.t, true);
      if (!on) m.pauseSounds();
      renderFrame(target, s.project, c.t, m.env(el.width, el.height));
    };
    raf = requestAnimationFrame(draw);
    // The phone is locked or another app is opened: frames stop by themselves, the song doesn't.
    const onHide = () => document.hidden && media.current?.pauseAll();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [width, height]);
  const jump = (what: Moment, label: string) => (
    <button type="button" key={what} data-steps-show={what} onClick={() => onShow(what)} className="h-9 rounded-md bg-panel-2 px-2.5 text-xs font-medium text-muted hover:text-fg">
      {label}
    </button>
  );
  return (
    <div className="flex items-center justify-center gap-3 sm:flex-col">
      <div className="relative shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-line" style={{ width, height }}>
        <canvas ref={canvas} className="h-full w-full" data-steps-preview={scene ? "on" : "off"} />
        {!scene && <Loader2 size={22} className="absolute inset-0 m-auto animate-spin text-accent-2" />}
      </div>
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
        <Button size="sm" variant={sound ? "primary" : "secondary"} className="h-9" icon={sound ? <Volume2 size={15} /> : <VolumeX size={15} />} aria-pressed={sound} data-steps-sound onClick={() => setSound(!sound)}>
          {sound ? "Sound on" : "Hear it"}
        </Button>
        {jump("start", "Start")}
        {scene?.drop != null && jump("drop", "Big moment")}
        {jump("end", "End")}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The song                                                            */
/* ------------------------------------------------------------------ */

/** How long, which part, and how often the ball lands. In the Song step, and in the Style panel. */
export function StepsSongPart() {
  const project = useEditor((s) => s.project)!;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number } | null>(null);
  const st = project.style;
  const a = project.analysis;
  const steps = project.steps!;
  const own = st.songStart != null;
  const { beats } = project;
  const info = useMemo(() => {
    if (!a) return null;
    const p = { ...S().project!, beats, analysis: a, style: st, steps };
    const win = stepsWindow(p);
    const song = songOf(p, win.start, win.end);
    return { win, song, landings: song.hits.filter((h) => h.t >= win.start && h.t < win.end).length };
  }, [a, beats, st, steps]);
  if (!a || !info) return null;
  const { win, song, landings } = info;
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
          {full ? "The whole song is used." : "Drag to choose the part."} {song.drop != null && steps.look.burst ? "The orange line is where the ball bursts." : ""}
        </p>
      </div>
      <Field label="The ball lands on" hint={<span data-steps-landings={landings}>{landings} landings</span>}>
        <Segmented<StepsOn> className="w-full [&>button]:h-9" value={steps.on} onChange={(v) => setSteps((s) => void (s.on = v))} options={ONS} />
        <p className="mt-1 text-[11px] text-faint" data-steps-on-text>
          {ONS.find((o) => o.value === steps.on)?.title}.
        </p>
      </Field>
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
  return (
    <>
      <Hero icon={<Mic2 size={20} />} title="Song words on the steps" text="Each step can show the words that are sung there. Search the song by name, or paste its words. You can also skip this." />
      <div className="max-w-xl space-y-3" data-steps-words>
        <LyricsStatus />
        {!has && !job && (
          <>
            {error && <p className="text-xs text-muted">{error}</p>}
            <LyricsFind big />
          </>
        )}
        {has && (
          <>
            <Toggle label={<span className="text-sm font-medium text-fg">Show the words on the steps</span>} checked={project.steps!.look.words} onChange={(v) => setStepsLook((l) => void (l.words = v))} />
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
