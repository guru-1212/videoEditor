"use client";
import { Bookmark, Dices, Hand, RefreshCw, Trash2, Zap } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useMediaQuery } from "@/lib/client/media-query";
import { useEditor } from "@/lib/editor/store";
import {
  beatDb,
  groupColor,
  groupCounts,
  groupOf,
  hasRealDb,
  loudGroups,
  planBeatHits,
  RECIPE_FX,
  RECIPE_INSTS,
  RECIPE_PRESETS,
  recipePreset,
  withGroupCount,
  type RecipeBeat,
} from "@/lib/engine/beat-recipe";
import { plannedSong } from "@/lib/engine/generator";
import { newSeed } from "@/lib/engine/random";
import { ASPECT_RATIOS, type BeatGroupFx, type BeatRecipe, type BeatRecipeInst, type FxKind } from "@/lib/engine/types";
import { Button, cn, Segmented, Select, Slider, TextInput, Toggle } from "@/components/ui";
import { BeatPreview, type StripBeat } from "./BeatPreview";
import { useFileUrl } from "./SongTools";

const S = () => useEditor.getState();
const SAVED_KEY = "reelstudio.beatRecipes";
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const dbText = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(Math.abs(v) < 10 && v % 1 ? 1 : 0)} dB`;

type Saved = { name: string; recipe: BeatRecipe };
function loadSaved(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) || "[]") as Saved[];
  } catch {
    return [];
  }
}

const FX_OPTIONS: { value: string; label: string }[] = [{ value: "none", label: "No effect" }, ...RECIPE_FX.map((f) => ({ value: f.id, label: f.label })), { value: "mix", label: "Random mix" }];

/** One group's effect: a single effect, nothing, or a random mix of the effects ticked. */
function GroupFx({ value, onChange }: { value: BeatGroupFx; onChange: (v: BeatGroupFx) => void }) {
  const mix = value.mix?.length ? value.mix : (["zoomPunch", "flash", "shake"] as FxKind[]);
  return (
    <div className="space-y-1.5">
      <Select<string> aria-label="Effect" value={value.fx} onChange={(v) => onChange(v === "mix" ? { fx: "mix", mix } : { fx: v as FxKind | "none" })} options={FX_OPTIONS} />
      {value.fx === "mix" && (
        <div className="flex flex-wrap gap-1" data-mix>
          {RECIPE_FX.map((f) => {
            const on = mix.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  const next = on ? mix.filter((k) => k !== f.id) : [...mix, f.id];
                  if (next.length) onChange({ fx: "mix", mix: next });
                }}
                className={cn("rounded-full border px-2 py-0.5 text-[11px]", on ? "border-accent bg-accent-soft text-fg" : "border-line text-muted")}
              >
                {f.short}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Row({ color, name, sub, count, children }: { color: string; name: string; sub: string; count: number; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_minmax(0,1.1fr)] items-start gap-3 rounded-lg border border-line bg-panel-2 p-2.5">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} /> {name}
        </p>
        <p className="text-[11px] text-muted">
          {sub} · {count} beat{count === 1 ? "" : "s"}
        </p>
      </div>
      {children}
    </div>
  );
}

/**
 * The Beat FX step: the user's video plays with the song while they pick what each kind of beat
 * gets. Beats are grouped by real loudness (dB) or by instrument; each group gets an effect or a
 * random mix; single beats and tapped moments can be changed by hand. Generate then puts exactly
 * these hits on the reel.
 */
export function StepBeatFx() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const recipe = project.style.beatRecipe ?? null;
  const song = project.audioAssetId ? assets[project.audioAssetId] : undefined;
  const songUrl = useFileUrl(song?.files.original);
  const items = project.media.map((m) => assets[m.assetId]).filter((a) => a && a.kind !== "audio" && a.status === "ready");
  const choices = [...items.filter((a) => a!.kind === "video"), ...items.filter((a) => a!.kind !== "video")];
  const [pick, setPick] = useState(0);
  const shown = choices[Math.min(pick, choices.length - 1)];
  const [picked, setPicked] = useState<number | null>(null);
  const [saved, setSaved] = useState<Saved[]>(() => (typeof window === "undefined" ? [] : loadSaved()));
  const [saveName, setSaveName] = useState<string | null>(null);
  const clock = useRef<(() => number) | null>(null);
  const narrow = useMediaQuery("(max-width: 639px)");
  const pw = narrow ? 150 : 200;
  const ar = ASPECT_RATIOS[project.settings.aspectRatio] ?? ASPECT_RATIOS["9:16"];
  const ph = Math.round((pw * ar.h) / ar.w);
  const look = project.style.look && project.style.look !== "auto" ? project.style.look : "none";

  // Exactly the part of the song Generate will use (with "Continue video": as long as the videos),
  // so the preview's hits are the reel's hits.
  // A song shorter than the videos plays again (loops > 1): its beats repeat too.
  const planned = useMemo(() => plannedSong(project, assets), [project, assets]);
  const win = useMemo(() => (planned.end - planned.start >= 1 ? { start: planned.start, end: planned.end } : { start: 0, end: project.analysis?.duration ?? 0 }), [planned, project.analysis]);
  const beats: RecipeBeat[] = useMemo(
    () => planned.beats.filter((b) => b.time >= win.start - 1e-3 && b.time <= win.end + 1e-3).map((b) => ({ t: b.time, db: b.db, level: b.level, inst: b.inst, downbeat: b.downbeat, strength: b.strength })),
    [planned, win],
  );
  const drop = useMemo(
    () => planned.sections.find((s) => s.start > win.start + 0.5 && s.start < win.end && s.energy >= 0.65 && (s.label === "drop" || s.label === "chorus"))?.start ?? null,
    [planned, win],
  );
  const hits = useMemo(() => (recipe ? planBeatHits(beats, recipe, { from: win.start + 0.05, to: win.end - 0.05, drop }) : []), [beats, recipe, win, drop]);
  const groups = useMemo(() => (recipe ? loudGroups(recipe.limits.length + 1) : []), [recipe]);
  const counts = useMemo(() => (recipe ? groupCounts(beats, recipe) : new Map()), [beats, recipe]);
  const strip: StripBeat[] = useMemo(
    () =>
      beats.map((b) => {
        const db = beatDb(b);
        const g = recipe ? groupOf(b, recipe) : null;
        const name = g == null ? "" : typeof g === "number" ? (groups[g]?.name ?? "") : (RECIPE_INSTS.find((x) => x.id === g)?.label ?? "");
        return { t: b.t, db, color: recipe ? groupColor(b, recipe) : "#64748b", info: `${dbText(db)}${name ? ` · ${name}` : ""}` };
      }),
    [beats, recipe, groups],
  );

  const set = (fn: (r: BeatRecipe) => BeatRecipe) => S().update((d) => void (d.style.beatRecipe = fn(d.style.beatRecipe ? (JSON.parse(JSON.stringify(d.style.beatRecipe)) as BeatRecipe) : recipePreset("gymHype"))));
  /** A change by hand: the recipe is no longer the preset it started from. */
  const edit = (fn: (r: BeatRecipe) => BeatRecipe) => set((r) => ({ ...fn(r), preset: undefined }));
  const applyPreset = (id: string) =>
    set((r) => {
      const p = recipePreset(id);
      // Hand-made changes for this song stay.
      return { ...p, taps: r.taps, marks: r.marks, seed: r.seed };
    });

  if (!project.audioAssetId || project.analysisStatus !== "done" || !project.beats.length) {
    return (
      <>
        <Header />
        <p className="max-w-lg rounded-xl border border-line bg-panel-2 p-4 text-sm text-muted">Beat effects need a song whose beats were found. Add a song in the Music step (or skip this step: the style adds its own effects).</p>
      </>
    );
  }

  const pickedBeat = picked != null ? beats.find((b) => Math.abs(b.t - picked) < 1e-3) : undefined;
  const mark = picked != null && recipe ? recipe.marks.find((m) => Math.abs(m.t - picked) < 0.06) : undefined;
  const tap = () => {
    const t = clock.current?.();
    if (t == null) return;
    // A tap comes a moment after the sound: snap to a beat close by, else a little earlier.
    const near = beats.reduce<RecipeBeat | null>((best, b) => (Math.abs(b.t - t) < 0.15 && (!best || Math.abs(b.t - t) < Math.abs(best.t - t)) ? b : best), null);
    const at = r3(near ? near.t : t - 0.06);
    edit((r) => ({ ...r, taps: [...r.taps.filter((x) => Math.abs(x - at) > 0.08), at].sort((a, b) => a - b) }));
  };
  const save = () => {
    if (!recipe || !saveName?.trim()) return;
    // Taps and single-beat changes belong to this song, so they aren't saved in the recipe.
    const next = [...saved.filter((s) => s.name !== saveName.trim()), { name: saveName.trim(), recipe: { ...recipe, taps: [], marks: [], preset: undefined } }];
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    setSaved(next);
    setSaveName(null);
    S().notify(`Saved "${saveName.trim()}": use it on any reel from this step`, "ok");
  };
  const removeSaved = (name: string) => {
    const next = saved.filter((s) => s.name !== name);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    setSaved(next);
  };

  return (
    <>
      <Header />
      <div className="mb-4 flex flex-wrap gap-1.5" data-beat-presets>
        <button
          type="button"
          onClick={() => S().update((d) => void (d.style.beatRecipe = null))}
          className={cn("rounded-full border px-3 py-1 text-xs", !recipe ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel-2")}
          title="The style adds its own beat effects when you generate"
          data-beat-preset="auto"
        >
          Auto
        </button>
        {RECIPE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.hint}
            onClick={() => applyPreset(p.id)}
            className={cn("rounded-full border px-3 py-1 text-xs", recipe?.preset === p.id ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel-2")}
            data-beat-preset={p.id}
          >
            {p.label}
          </button>
        ))}
        {saved.map((s) => (
          <span key={s.name} className="flex items-center overflow-hidden rounded-full border border-line bg-panel-2 text-xs">
            <button type="button" onClick={() => set((r) => ({ ...s.recipe, taps: r.taps, marks: r.marks }))} className="flex items-center gap-1 py-1 pl-3 pr-1.5">
              <Bookmark size={11} /> {s.name}
            </button>
            <button type="button" onClick={() => removeSaved(s.name)} className="px-1.5 py-1 text-muted hover:text-bad" aria-label={`Delete ${s.name}`}>
              <Trash2 size={11} />
            </button>
          </span>
        ))}
      </div>

      <div className="flex flex-col gap-5 sm:flex-row sm:items-start" data-wizard-beatfx>
        <div className="sticky -top-5 z-10 -mx-4 flex shrink-0 flex-col items-center gap-2 border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:w-[320px] sm:border-0 sm:bg-transparent sm:p-0">
          <BeatPreview asset={shown} songUrl={songUrl} from={win.start} to={win.end} songLength={planned.loops > 1 ? planned.songLength : undefined} hits={hits} beats={strip} look={look} width={pw} height={ph} picked={picked} onPick={setPicked} clockRef={clock} />
          <p className="text-center text-[11px] text-muted" data-beat-summary>
            {recipe
              ? `${hits.length} effect${hits.length === 1 ? "" : "s"} on ${beats.length} beats · ${
                  planned.loops > 1
                    ? `${Math.round(win.end - win.start)} s: your ${Math.round(planned.songLength)} s song plays ${planned.loops === 2 ? "twice" : `${planned.loops} times`} so your whole video is used`
                    : `${Math.round(win.end - win.start)} s of the song${project.style.orderMode === "continue" ? " (as long as your videos)" : ""}`
                }`
              : "Auto: the style adds its own effects when you generate. Pick a preset to choose them yourself."}
          </p>
          {recipe && (
            <div className="flex items-center gap-2">
              <Button size="sm" icon={<Hand size={13} />} onPointerDown={tap} data-beat-tap title="Play, then tap on the moments you want a hit">
                Tap along
              </Button>
              {recipe.taps.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => edit((r) => ({ ...r, taps: [] }))}>
                  Clear {recipe.taps.length} tap{recipe.taps.length === 1 ? "" : "s"}
                </Button>
              )}
            </div>
          )}
          {choices.length > 1 && <Select<string> aria-label="Video shown" value={String(Math.min(pick, choices.length - 1))} onChange={(v) => setPick(Number(v))} options={choices.map((a, i) => ({ value: String(i), label: a!.name }))} />}
        </div>

        {recipe && (
          <div className="min-w-0 flex-1 space-y-4">
            {!hasRealDb(project.beats) && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel-2 p-2.5 text-[11px] text-muted" data-db-estimated>
                This song was analysed before dB was measured, so its loudness is estimated.
                <Button size="sm" variant="ghost" icon={<RefreshCw size={12} />} onClick={() => void S().analyze()}>
                  Measure dB
                </Button>
              </div>
            )}

            {pickedBeat && (
              <div className="space-y-2 rounded-lg border border-accent/50 bg-accent-soft/40 p-2.5" data-picked-beat>
                <p className="text-xs">
                  <span className="font-semibold">Beat at {(pickedBeat.t - win.start).toFixed(1)} s</span> · {dbText(beatDb(pickedBeat))}
                  {pickedBeat.inst ? ` · ${RECIPE_INSTS.find((x) => x.id === pickedBeat.inst)?.label}` : ""}
                </p>
                <div className="flex flex-wrap gap-1">
                  {[{ id: "auto", short: "Its group's" }, { id: "none", short: "None" }, ...RECIPE_FX].map((f) => {
                    const on = (mark?.fx ?? "auto") === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          edit((r) => ({
                            ...r,
                            marks: [...r.marks.filter((m) => Math.abs(m.t - pickedBeat.t) >= 0.06), ...(f.id === "auto" ? [] : [{ t: r3(pickedBeat.t), fx: f.id as FxKind | "none" }])],
                          }))
                        }
                        className={cn("rounded-full border px-2 py-0.5 text-[11px]", on ? "border-accent bg-accent text-white" : "border-line bg-panel-2 text-muted")}
                      >
                        {f.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <Segmented<BeatRecipe["by"]>
              value={recipe.by}
              onChange={(by) => edit((r) => ({ ...r, by }))}
              options={[
                { value: "loudness", label: "Loudness" },
                { value: "instrument", label: "Instrument" },
              ]}
            />

            {recipe.by === "loudness" ? (
              <div className="space-y-2" data-loud-groups>
                <div className="flex items-center gap-2 text-xs text-muted">
                  Groups
                  <Segmented<number> size="sm" value={recipe.limits.length + 1} onChange={(n) => edit((r) => withGroupCount(r, n))} options={[3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
                </div>
                {groups.map((g, i) => {
                  const hi = i === 0 ? 0 : recipe.limits[i - 1];
                  const lo = recipe.limits[i];
                  const sub = i === groups.length - 1 ? `below ${dbText(hi)}` : `${dbText(hi)} to ${dbText(lo)}`;
                  return (
                    <div key={i} className="space-y-1">
                      <Row color={g.color} name={g.name} sub={sub} count={counts.get(i) ?? 0}>
                        <GroupFx value={recipe.loud[i]} onChange={(v) => edit((r) => ({ ...r, loud: r.loud.map((x, k) => (k === i ? v : x)) }))} />
                      </Row>
                      {i < recipe.limits.length && (
                        <div className="px-2">
                          <Slider
                            label={`Line between ${g.name} and ${groups[i + 1].name}`}
                            value={recipe.limits[i]}
                            min={(recipe.limits[i + 1] ?? -30) + 0.5}
                            max={(i === 0 ? 0 : recipe.limits[i - 1]) - 0.5}
                            step={0.5}
                            format={dbText}
                            onChange={(v) => edit((r) => ({ ...r, limits: r.limits.map((x, k) => (k === i ? v : x)) }))}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2" data-inst-groups>
                {RECIPE_INSTS.map((g) => (
                  <Row key={g.id} color={groupColor({ t: 0, inst: g.id === "other" ? undefined : g.id, downbeat: false, strength: 0 }, recipe)} name={g.label} sub="instrument" count={counts.get(g.id) ?? 0}>
                    <GroupFx value={recipe.inst[g.id]} onChange={(v) => edit((r) => ({ ...r, inst: { ...r.inst, [g.id as BeatRecipeInst]: v } }))} />
                  </Row>
                ))}
              </div>
            )}

            <div className="space-y-3 rounded-lg border border-line bg-panel-2 p-3">
              <Slider label="How busy" value={recipe.busy} min={0} max={1} step={0.05} format={(v) => (v <= 0 ? "No beats" : v >= 1 ? "Every beat" : v < 0.35 ? "Only the biggest" : `${Math.round(v * 100)}%`)} onChange={(busy) => edit((r) => ({ ...r, busy }))} />
              <Slider label="Shortest gap between effects" value={recipe.gap} min={0.1} max={1.5} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(gap) => edit((r) => ({ ...r, gap }))} />
              <Toggle checked={recipe.follow} onChange={(follow) => edit((r) => ({ ...r, follow }))} label="Louder beats hit harder" />
              <Toggle checked={recipe.drop} onChange={(drop) => edit((r) => ({ ...r, drop }))} label="Big combo hit on the drop" />
              <Toggle checked={recipe.cutBig} onChange={(cutBig) => edit((r) => ({ ...r, cutBig }))} label="Change clip on the big hits" />
              {recipe.cutBig && project.style.orderMode === "continue" && <p className="text-[11px] text-muted">With “Continue video” the clips change on their own beats, so this has no effect.</p>}
              <label className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted">Tapped moments get</span>
                <Select<string> aria-label="Effect on tapped moments" value={recipe.tapFx} onChange={(v) => edit((r) => ({ ...r, tapFx: v as FxKind }))} options={RECIPE_FX.map((f) => ({ value: f.id, label: f.label }))} />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" icon={<Dices size={13} />} onClick={() => set((r) => ({ ...r, seed: newSeed() }))} data-beat-shuffle title="A new random mix (groups set to Random mix)">
                Shuffle mix
              </Button>
              {saveName == null ? (
                <Button size="sm" variant="ghost" icon={<Bookmark size={13} />} onClick={() => setSaveName(`My beats ${saved.length + 1}`)}>
                  Save as my recipe
                </Button>
              ) : (
                <span className="flex items-center gap-1.5">
                  <TextInput value={saveName} onChange={(e) => setSaveName(e.target.value)} className="h-7 w-36 text-xs" aria-label="Recipe name" autoFocus onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") save();
                    }}
                  />
                  <Button size="sm" onClick={save}>
                    Save
                  </Button>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function Header() {
  return (
    <div className="mb-4">
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-accent-soft text-accent-2">
        <Zap size={20} />
      </div>
      <h2 className="text-xl font-bold tracking-tight">Beat effects</h2>
      <p className="mt-1 max-w-xl text-sm text-muted">Play: your video runs with the song and the effects hit on its beats. Louder beats are taller bars. Pick an effect for each group, or tap one bar to change just that beat.</p>
    </div>
  );
}
