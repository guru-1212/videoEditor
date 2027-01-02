/**
 * From the song to the picture of a "Beat Steps" reel: puts the hits (kept in the song's own seconds)
 * where the song lies on the timeline now, and lays out the ball's way for them. Kept per state of the
 * timeline, so a frame costs only its drawing. Pure.
 */
import { artOf, hangArt } from "./beat-steps-art";
import { asideFor } from "./beat-steps-camera";
import { layoutPair } from "./beat-steps-pair";
import { Kept, Missing, type Search } from "./beat-steps-later";
import { type LayoutInput, layoutSteps, type StepsLayout } from "./beat-steps-path";
import { layoutPlace } from "./beat-steps-place";
import { hangSigns, signOf, signRoom, type Times, type Words } from "./beat-steps-signs";
import { drawnLook, toysOf } from "./beat-steps-figures";
import { pairOf, placeOf } from "./beat-steps-story";
import { hashString } from "./random";
import { onlookers } from "./beat-steps-toy-crowd";
import type { BeatStepsLook, BeatStepsSong, Clip } from "./types";

export const STEPS_SEED = "beatsteps";

/** Seconds per letter of BeatStepsSong.level. */
export const SONG_HOP = 0.1;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUE = new Map([...LETTERS].map((c, i) => [c, i / 63]));

export interface StepsScene {
  layout: StepsLayout;
  /** How loud the song is at a second of the reel, 0..1. */
  level(t: number): number;
}

/** Where a part of the song lies: reel second = at + (song second - from) / speed. */
export interface Placement {
  at: number;
  from: number;
  to: number;
  speed: number;
}

/** The song's clips on the timeline (moved, trimmed, cut or faster). Without one: as the reel was made. */
export function songPlaces(song: Pick<BeatStepsSong, "assetId" | "from">, clips: Clip[], start: number): Placement[] {
  const list = clips
    .filter((c) => c.type === "audio" && c.assetId === song.assetId)
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ at: c.start, from: c.sourceIn, to: c.sourceIn + c.duration * (c.speed || 1), speed: c.speed || 1 }));
  return list.length ? list : [{ at: start, from: song.from, to: Infinity, speed: 1 }];
}

/** A clip of the same layer: one that was split still falls as one. */
const sameLayer = (a: Clip, b: Clip) => b.fx?.kind === "beatSteps" && !!b.fx.steps && (a.gen?.seed ?? a.id) === (b.gen?.seed ?? b.id) && a.fx!.steps!.song.assetId === b.fx.steps.song.assetId;

/** `words`: the key of the user's words at the `times` a name on the wall looked at. */
const scenes = new WeakMap<object, { key: string; words: string; times: Times; scene: StepsScene }[]>();
/** (The panel, the preview and the export may ask for pictures of slightly different shapes.) */
const KEPT = 3;
/** Figures take much longer to place: these are kept by all that has a say in it, so that another colour is there at once. */
const crowds = new Kept<StepsScene>(6);
/** Only colours and light: nothing stands in another place because of them. */
const ONLY_SEEN = new Set<string>(["ball", "ballColors", "ballGlow", "trail", "photo", "tile", "glow", "hits", "power", "wallColor", "dropColor", "bright", "mood", "decor", "rail", "soft"] satisfies (keyof BeatStepsLook)[]);
const placing = new WeakMap<object, string>();
/** Everything else of a look with figures, and its song. */
function placedBy(steps: BeatStepsLook): string {
  let key = placing.get(steps);
  if (key == null) {
    const { colors, toys, sign, ballSize } = steps;
    // (Every tenth of the ball's size is another way, see layOut.)
    const some = { colors: colors.length, toys: toys?.figure, sign: sign && { ...sign, color: null }, ballSize: [Math.round(ballSize * 10), Math.round(ballSize * 10 - 0.5)] };
    key = JSON.stringify(Object.entries({ ...steps, ...some }).filter(([k]) => !ONLY_SEEN.has(k)));
    placing.set(steps, key);
  }
  return key;
}
const wordsKey = (words: readonly Words[], times: Times) => words.filter((w) => times.some(([a, b]) => w.to > a && w.from < b)).map((w) => [w.from, w.to, w.top, w.low]).join("|");

/** The user's other words, which a name on the wall keeps clear of. */
const wordsOf = (clips: Clip[], ratio: number): Words[] =>
  clips.flatMap((c) => {
    if (c.type !== "text" || !c.text?.content.trim()) return [];
    const size = c.text.size * c.transform.scaleY;
    // (Long lines are broken where the picture ends.)
    const rows = c.text.content.split("\n").reduce((n, x) => n + Math.ceil((x.length * 0.62 * size) / (0.9 * ratio) || 1), 0);
    const [mid, high] = [0.5 + c.transform.y, size * 1.3 * rows];
    // (In steps of a fiftieth of the picture, so a title that is moved doesn't lay out the reel for every pixel.)
    return [{ from: c.start, to: c.start + c.duration, top: Math.floor((mid - high / 2) * 50) / 50, low: Math.ceil((mid + high / 2) * 50) / 50 }];
  });

/** The layout for a "beatSteps" clip as the timeline is now. `ratio`: width / height of the picture. */
export function stepsScene(clip: Clip, clips: Clip[], ratio: number): StepsScene;
/** `live`: null while its figures are still being placed (see placeToys). */
export function stepsScene(clip: Clip, clips: Clip[], ratio: number, live: boolean): StepsScene | null;
export function stepsScene(clip: Clip, clips: Clip[], ratio: number, live = false): StepsScene | null {
  const { song } = clip.fx!.steps!;
  const steps = drawnLook(clip.fx!.steps!);
  const crew = toysOf(steps);
  // (The live picture is a pixel wider or lower than 9:16: nobody should stand in another place because of that.)
  if (crew) ratio = Math.round(ratio * 80) / 80;
  let start = clip.start;
  let end = clip.start + clip.duration;
  for (const c of clips)
    if (sameLayer(clip, c)) {
      start = Math.min(start, c.start);
      end = Math.max(end, c.start + c.duration);
    }
  const places = songPlaces(song, clips, start);
  const words = signOf(steps) ? wordsOf(clips, ratio) : [];
  const key = [start, end, ratio.toFixed(4), clip.gen?.seed ?? clip.id, ...places.flatMap((p) => [p.at, p.from, p.to, p.speed])].join();
  const made = crew ? [] : (scenes.get(steps) ?? []);
  const hit = made.find((x) => x.key === key && x.words === wordsKey(words, x.times));
  if (hit) return hit.scene;

  const input = (): LayoutInput => {
    const hits: (BeatStepsSong["hits"][number] & { at: number })[] = [];
    let drop: number | null = null;
    for (const p of places) {
      const before = hits[hits.length - 1]?.at ?? -9;
      const put = (t: number) => p.at + (t - p.from) / p.speed + (steps.shift ?? 0);
      for (const h of song.hits) {
        if (h.t < p.from - 1e-3 || h.t >= p.to - 1e-3) continue;
        const at = put(h.t);
        // Where one part of the song meets the next, two beats would be one.
        if (at - before < 0.09) continue;
        hits.push({ ...h, at });
      }
      if (drop == null && song.drop != null && song.drop >= p.from && song.drop < p.to) drop = put(song.drop);
    }
    return { hits, drop: steps.burst || steps.almost || pairOf(steps) ? drop : null, start, end, look: steps, seed: clip.gen?.seed ?? clip.id, ratio, sign: signRoom(steps, ratio), ...(song.roll != null && { roll: song.roll }) };
  };
  const level = (t: number) => {
    const p = places.find((x) => t >= x.at && t < x.at + (x.to - x.from) / x.speed);
    if (!p) return 0;
    const at = (p.from + (t - p.at) * p.speed) / SONG_HOP;
    const i = Math.max(0, Math.floor(at));
    const a = VALUE.get(song.level[i]) ?? 0;
    return a + ((VALUE.get(song.level[i + 1]) ?? a) - a) * (at - i);
  };
  if (crew) {
    const all = [key, JSON.stringify(words), placedBy(steps)].join("|");
    const work = function* () {
      return { layout: yield* withFigures(input(), words, crew.figure.room), level };
    };
    return live ? crowds.ask(all, work) : crowds.get(all, work);
  }
  const i = input();
  const layout = placeOf(steps) ? layoutPlace(i) : pairOf(steps) ? layoutPair(i) : layoutSteps(i);
  const times = hangSigns(layout, i, words);
  hangPictures(layout, i);
  const scene: StepsScene = { layout, level };
  scenes.set(steps, [{ key, words: wordsKey(words, times), times, scene }, ...made].slice(0, KEPT));
  return scene;
}

function hangPictures(layout: StepsLayout, { look, ratio, seed }: LayoutInput) {
  const art = artOf(look);
  if (art) layout.art = hangArt(layout, art, Math.min(3.4, (layout.view * ratio) / 2), seed);
}

/** Figures hit the ball, and others watch. All that takes long is done in little pieces. */
function* withFigures(input: LayoutInput, words: Words[], room?: { side: number; high: number }): Search<StepsLayout> {
  let layout: StepsLayout | null = null;
  while (!layout) {
    try {
      layout = layoutSteps({ ...input, bits: true });
    } catch (e) {
      if (!(e instanceof Missing)) throw e;
      yield* e.work();
    }
    yield;
  }
  if (layout.toys) layout.aside = yield* asideFor(layout, input.look, input.ratio);
  hangSigns(layout, input, words);
  yield;
  if (layout.toys) layout.toys.list = [...layout.toys.list, ...(yield* onlookers(layout, input.look, input.ratio, hashString(input.seed), room))];
  hangPictures(layout, input);
  return layout;
}

/** The last one with figures that was shown of each reel. */
const shown = new Map<string, StepsScene>();
/** What a picture shows. `live`: while the figures are still being placed the ones before stay, or there is only the wall. */
export function sceneShown(clip: Clip, clips: Clip[], ratio: number, live: boolean): StepsScene {
  const id = clip.gen?.seed ?? clip.id;
  const scene = stepsScene(clip, clips, ratio, live);
  if (scene) {
    if (live && scene.layout.toys) {
      if (shown.size > 3) shown.delete(shown.keys().next().value!);
      shown.set(id, scene);
    }
    return scene;
  }
  const last = shown.get(id);
  if (last && Math.abs(last.layout.end - clip.start - clip.duration) < 30) return last;
  const steps = clip.fx!.steps!;
  return stepsScene({ ...clip, fx: { ...clip.fx!, steps: { ...steps, sign: null, art: null, song: { ...steps.song, hits: [], drop: null } } } }, clips, ratio);
}
