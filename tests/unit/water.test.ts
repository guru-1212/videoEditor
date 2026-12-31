import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it } from "vitest";
import { setWater, setWaterLook } from "@/lib/editor/water-look";
import { useEditor } from "@/lib/editor/store";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { pasteSettings } from "@/lib/engine/clip-settings";
import { renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { generateReel } from "@/lib/engine/generator";
import { EASINGS } from "@/lib/engine/easing";
import { createProject, TRACK_IDS } from "@/lib/engine/project";
import { normalizeTransitions, splitClip } from "@/lib/engine/timeline-ops";
import type { Asset, BeatAnalysis, BeatMarker, Clip, EasingName, Project } from "@/lib/engine/types";
import { FREE_SPOTS, newWater, PHOTO_MIN, staleWater, waterClips, waterScene } from "@/lib/engine/water";
import { renderWater, ringSlope, setWaterGL, waterFrame, type WaterFrame } from "@/lib/engine/water-draw";

const surface = (width: number, height: number): Surface => {
  const canvas = createCanvas(width, height) as never;
  return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
};

/** Even beats at 120 BPM, quiet until second 30, and no sound at all in `silent`. */
function reel({ photos = 1, silent = [] as [number, number][], length = 15 as 15 | 30 | 60, shape = [1080, 1920] } = {}) {
  const project: Project = createProject("p", "t");
  const quiet = (t: number) => silent.some(([a, b]) => t >= a && t < b);
  const seconds = 60;
  project.beats = Array.from({ length: 119 }, (_, i) => ({ id: `b${i}`, time: 0.5 + i * 0.5, strength: i % 4 ? 0.5 : 0.9, downbeat: i % 4 === 0, bass: i % 2 === 0, manual: false, locked: false }) as BeatMarker);
  project.audioAssetId = "song";
  project.analysisStatus = "done";
  project.analysis = {
    duration: seconds,
    bpm: 120,
    energy: { hop: 0.1, values: Array.from({ length: 600 }, (_, i) => (quiet(i / 10) ? 0 : i < 300 ? 0.35 : 0.9)) },
    onsets: project.beats.filter((b) => !quiet(b.time)).map((b) => ({ time: b.time, strength: 0.7 })),
    sections: [{ start: 0, end: 30, label: "verse", energy: 0.35 }, { start: 30, end: 60, label: "drop", energy: 0.9 }],
    beats: project.beats.map((b) => ({ time: b.time, strength: b.strength, isDownbeat: b.downbeat })),
    downbeats: [],
  } as unknown as BeatAnalysis;
  project.water = newWater();
  project.style = { ...project.style, reelLength: length, songPart: "best" };
  const asset = (id: string, kind: Asset["kind"], more: Partial<Asset> = {}) => ({ id, kind, name: id, status: "ready", files: { original: id }, ...more }) as Asset;
  const assets: Record<string, Asset> = { song: asset("song", "audio", { duration: seconds }), film: asset("film", "video", { width: 1080, height: 1920, duration: 9 }) };
  for (let i = 0; i < photos; i++) assets[`p${i}`] = asset(`p${i}`, "image", { width: shape[0], height: shape[1] });
  project.media = [{ assetId: "film", selected: true }, ...Array.from({ length: photos }, (_, i) => ({ assetId: `p${i}`, selected: true }))];
  return { project, assets };
}
type R = ReturnType<typeof reel>;
const make = (r: R, more = {}) => {
  const g = generateReel(r.project, r.assets, { seed: "s", styleId: "simple", mode: "full", fresh: true, ...more });
  r.project = { ...r.project, clips: g.clips, generation: g.generation };
  return g;
};
const row = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const layer = (r: R) => waterClips(r.project.clips)[0];
const drops = (r: R) => waterScene(layer(r), r.project.clips).drops;

/** A photo of stripes, so every bend shows. */
const photo = (w = 90, h = 160) => {
  const s = surface(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    s.ctx.fillStyle = `rgb(${120 + 60 * Math.sin(x / 3)},${120 + 60 * Math.sin(y / 4)},110)`;
    s.ctx.fillRect(x, y, 1, 1);
  }
  return s;
};
const PHOTO = photo();
function draw(r: R, t: number, w = 90, h = 160, quality: RenderEnv["quality"] = "export") {
  const s = surface(w, h);
  renderFrame(s, r.project, t, { pool: new SurfacePool(surface, w, h), factory: surface, assets: r.assets, quality, getFrame: () => ({ image: PHOTO.canvas, width: 90, height: 160 }) as never });
  return s.ctx.getImageData(0, 0, w, h).data;
}
const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

afterEach(() => {
  setWaterGL(null);
  useEditor.getState().reset();
});

describe("Water drops: the reel", () => {
  it("one photo stays for the whole song: no cuts, moves, zooms or effects", () => {
    const r = reel();
    make(r);
    const [one, ...rest] = row(r.project.clips);
    expect(rest).toEqual([]);
    expect([one.assetId, one.start, one.duration]).toEqual(["p0", 0, layer(r).duration]);
    expect(one.duration).toBeCloseTo(15, 1);
    expect([one.motion, one.transitionIn, one.keyframes, one.effects, one.look]).toEqual([null, null, {}, [], "none"]);
    expect(r.project.clips.map((c) => c.fx?.kind ?? c.type).sort()).toEqual(["audio", "media", "water"]);
  });

  it("asks for what is missing", () => {
    const none = reel({ photos: 0 });
    expect(() => make(none)).toThrow("photo");
    const r = reel();
    r.project.audioAssetId = null;
    expect(() => make(r)).toThrow("song");
  });

  it("several photos touch, each opens in a ring on a beat, and the first comes back at the end", () => {
    const r = reel({ photos: 3, length: 30 });
    make(r);
    const list = row(r.project.clips);
    expect(list.map((c) => c.assetId)).toEqual(["p0", "p1", "p2", "p0"]);
    list.slice(1).forEach((c, i) => {
      expect(c.start).toBeCloseTo(list[i].start + list[i].duration, 3);
      expect([c.transitionIn!.type, c.transitionIn!.at]).toEqual(["iris", { x: 0.5, y: 0.6 }]);
      const at = c.start - c.transitionIn!.duration / 2;
      const from = layer(r).fx!.water!.song.from;
      expect(Math.min(...r.project.beats.map((b) => Math.abs(b.time - from - at)))).toBeLessThan(0.02);
      // One drop there, the one the photo opens in.
      const near = drops(r).filter((d) => Math.abs(d.t - at) < 0.19);
      expect(near.map((d) => [d.x, d.y])).toEqual([[0.5, 0.6]]);
    });
    expect(list.at(-1)!.start + list.at(-1)!.duration).toBeCloseTo(layer(r).duration, 3);
    for (const c of list.slice(0, 3)) expect(c.duration).toBeGreaterThan(PHOTO_MIN * 0.75);
  });

  it("an edit elsewhere leaves every ring on its beat, the last one too", () => {
    for (const change of ["ring", "fade"] as const)
      for (const length of [15, 30, 60] as const)
        for (const photos of [2, 3, 6]) {
          const r = reel({ photos, length });
          r.project.water!.change = change;
          make(r);
          expect(normalizeTransitions(r.project.clips)).toBe(r.project.clips);
          const shown = row(r.project.clips);
          expect(shown.at(-1)!.assetId, `${photos} photos in ${length} s come back to the first`).toBe("p0");
          for (const c of shown.slice(0, -1)) expect(c.duration).toBeGreaterThan(PHOTO_MIN * 0.75);
        }
  });

  it("another way to open the photos keeps their beats and the timing set by hand, also when the song was moved", () => {
    const r = reel({ photos: 3, length: 30 });
    make(r);
    const [first, second] = row(r.project.clips);
    // The second photo is opened 2 s later by hand, and the song starts 1 s later.
    r.project.clips = r.project.clips.map((c) => (c.id === first.id ? { ...c, duration: c.duration + 2 } : c.id === second.id ? { ...c, start: c.start + 2, duration: c.duration - 2 } : c.type === "audio" ? { ...c, start: 1 } : c));
    useEditor.setState({ project: r.project, assets: r.assets });
    const opened = (clips: Clip[]) => row(clips).slice(1).map((c) => c.start - c.transitionIn!.duration / 2);
    const before = opened(r.project.clips);
    setWater((w) => void (w.change = "fade"));
    const faded = useEditor.getState().project!.clips;
    expect(row(faded).map((c) => c.transitionIn?.type)).toEqual([undefined, "crossfade", "crossfade", "crossfade"]);
    opened(faded).forEach((t, i) => expect(t).toBeCloseTo(before[i], 2));
    row(faded).slice(1).forEach((c, i) => expect(c.start).toBeCloseTo(row(faded)[i].start + row(faded)[i].duration, 2));
    setWater((w) => void (w.change = "ring"));
    opened(useEditor.getState().project!.clips).forEach((t, i) => expect(t).toBeCloseTo(before[i], 2));

    // Laid out anew, the photos open on the beats where the song lies now.
    setWaterLook((l) => void (l.loop = false));
    const p = useEditor.getState().project!;
    const from = waterClips(p.clips)[0].fx!.water!.song.from;
    expect(row(p.clips)).toHaveLength(3);
    for (const t of opened(p.clips)) expect(Math.min(...p.beats.map((b) => Math.abs(b.time - from + 1 - t)))).toBeLessThan(0.02);
  });

  it("a ring with any easing can be drawn", () => {
    const r = reel({ photos: 2, length: 30 });
    make(r);
    for (const easing of Object.keys(EASINGS) as EasingName[]) {
      const cut = row(r.project.clips)[1];
      r.project.clips = r.project.clips.map((c) => (c.id === cut.id ? { ...c, transitionIn: { ...c.transitionIn!, easing } } : c));
      for (let i = 0; i <= 10; i++) expect(() => draw(r, cut.start - 1.1 + i * 0.22, 27, 48)).not.toThrow();
    }
  });

  it("says how many photos don't fit", () => {
    const r = reel({ photos: 9 });
    expect(make(r).warnings.join()).toContain("6 photos don’t fit");
  });

  it("a square or wide photo is shown whole, one of nearly the same shape fills the frame", () => {
    for (const [shape, fit] of [[[1080, 1080], "blur"], [[1920, 1080], "blur"], [[3000, 4000], "cover"], [[1080, 1920], "cover"]] as const) {
      const r = reel({ shape: [...shape] });
      make(r);
      expect(row(r.project.clips)[0].fit).toBe(fit);
    }
  });

  it("making it again keeps how a photo was framed and what was added by hand", () => {
    const r = reel();
    make(r);
    const text = { ...row(r.project.clips)[0], id: "hand", trackId: TRACK_IDS.text, type: "text" as const, gen: undefined, assetId: undefined, duration: 3 };
    r.project.clips = [...r.project.clips.map((c) => (c.type === "media" ? { ...c, fit: "contain" as const, look: "warm" as const } : c)), text];
    make(r, { fresh: false, seed: "other" });
    const [one] = row(r.project.clips);
    expect([one.fit, one.look]).toEqual(["contain", "warm"]);
    expect(r.project.clips.some((c) => c.id === "hand")).toBe(true);
    expect(waterClips(r.project.clips)).toHaveLength(1);
  });
});

describe("Water drops: when and where", () => {
  it("a drop touches exactly on every beat", () => {
    const r = reel();
    make(r);
    const w = layer(r).fx!.water!;
    const beats = r.project.beats.map((b) => b.time - w.song.from).filter((t) => t >= 0 && t < 15);
    const at = drops(r).map((d) => d.t);
    expect(at.length).toBe(beats.length);
    at.forEach((t, i) => expect(t).toBeCloseTo(beats[i], 2));
  });

  it("fast notes are tiny drops, only when asked for, and a beat stays a whole drop", () => {
    const r = reel();
    r.project.analysis!.notes = Array.from({ length: 480 }, (_, i) => ({ time: 0.5 + i * 0.125, strength: i % 4 ? 0.7 : 0.9 })) as never;
    make(r);
    expect(drops(r).every((d) => d.s > 0.5)).toBe(true);
    const beats = drops(r).length;
    r.project.water!.on = "auto";
    make(r);
    const tiny = drops(r).filter((d) => d.s < 0.4);
    expect(tiny.length).toBeGreaterThan(beats);
    expect(tiny.every((d) => !d.fall)).toBe(true);
    expect(drops(r).filter((d) => d.s > 0.4)).toHaveLength(beats);
  });

  it("nothing falls where nothing is heard", () => {
    const r = reel({ silent: [[0, 60]] });
    expect(make(r).warnings.join()).toContain("only floats");
    expect(drops(r)).toEqual([]);
    const some = reel({ silent: [[31, 34]] });
    make(some);
    const from = layer(some).fx!.water!.song.from;
    expect(drops(some).filter((d) => d.t + from > 31.1 && d.t + from < 33.9)).toEqual([]);
    expect(drops(some).length).toBeGreaterThan(10);
  });

  it("by itself it keeps away from the middle of the upper half; tapped places are used in turn", () => {
    for (const s of FREE_SPOTS) expect(s.y).toBeGreaterThan(0.5);
    const r = reel();
    make(r);
    for (const d of drops(r)) expect(d.y).toBeGreaterThan(0.45);
    r.project.water!.look.spots = { p0: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.2 }] };
    make(r);
    drops(r).forEach((d, i) => {
      expect(Math.hypot(d.x - [0.1, 0.9][i % 2], d.y - [0.1, 0.2][i % 2])).toBeLessThan(0.03);
    });
  });

  it("one big wave at the best moment, which can be turned off", () => {
    const r = reel();
    make(r);
    expect(drops(r).filter((d) => d.z > 1).map((d) => d.t + layer(r).fx!.water!.song.from)).toEqual([expect.closeTo(30, 0)]);
    r.project.water!.look.wave = false;
    make(r);
    expect(drops(r).filter((d) => d.z > 1)).toEqual([]);
  });

  it("follows the song when it is moved, and the beats when they change", () => {
    const r = reel();
    make(r);
    const before = drops(r).map((d) => d.t);
    r.project.clips = r.project.clips.map((c) => (c.type === "audio" ? { ...c, start: 0.2 } : c));
    expect(drops(r)[0].t).toBeCloseTo(before[0] + 0.2, 3);
    make(r);
    useEditor.setState({ project: r.project, assets: r.assets });
    const gone = r.project.beats.find((b) => b.time > layer(r).fx!.water!.song.from + 3)!;
    useEditor.getState().update((d) => void (d.beats = d.beats.filter((b) => b.id !== gone.id)));
    const p = useEditor.getState().project!;
    expect(waterScene(waterClips(p.clips)[0], p.clips).drops).toHaveLength(before.length - 1);
  });

  it("changing the look keeps the photos where they are; another song makes it stale", () => {
    const r = reel({ photos: 2, length: 30 });
    make(r);
    useEditor.setState({ project: r.project, assets: r.assets });
    const starts = row(r.project.clips).map((c) => c.start);
    setWaterLook((l) => void ((l.strength = 0.9), (l.spots = { p1: [{ x: 0.3, y: 0.8 }] })));
    const p = useEditor.getState().project!;
    expect(waterClips(p.clips)[0].fx!.water!.strength).toBe(0.9);
    expect(row(p.clips).map((c) => c.start)).toEqual(starts);
    expect(row(p.clips)[1].transitionIn!.at).toEqual({ x: 0.3, y: 0.8 });
    expect(staleWater(p)).toBe(false);
    expect(staleWater({ ...p, audioAssetId: "x" })).toBe(true);
  });

  it("a split layer is still one water; pasting it keeps the song's drops", () => {
    const r = reel();
    make(r);
    const all = drops(r);
    const [one, two] = splitClip(layer(r), 5)!;
    r.project.clips = r.project.clips.flatMap((c) => (c.id === one.id ? [one, two] : [c]));
    const parts = waterClips(r.project.clips);
    expect(parts).toHaveLength(2);
    for (const c of parts) expect(waterScene(c, r.project.clips).drops).toEqual(all);
    const other = structuredClone(parts[1]);
    other.fx!.water!.song.hits = [];
    expect(pasteSettings(parts[0], other).fx!.water!.song.hits).toEqual([]);
  });
});

describe("Water drops: the picture", () => {
  const beatAt = (r: R) => drops(r).find((d) => d.t > 3)!.t;

  it("the same moment is the same picture, in any order", () => {
    const r = reel();
    make(r);
    const a = draw(r, 4.3);
    draw(r, 1);
    expect(draw(r, 4.3)).toEqual(a);
  });

  it("strength 0 and float off leave the photo untouched", () => {
    const r = reel();
    r.project.water!.look = { ...newWater().look, strength: 0, float: 0 };
    make(r);
    const plain = { ...r, project: { ...r.project, clips: r.project.clips.filter((c) => c.fx?.kind !== "water") } };
    expect(draw(r, 4.3)).toEqual(draw(plain, 4.3));
  });

  it("moves on the beat and is much calmer just before it", () => {
    const r = reel();
    r.project.water!.look = { ...newWater().look, float: 0, fall: false };
    r.project.water!.on = "strong";
    make(r);
    const plain = { ...r, project: { ...r.project, clips: r.project.clips.filter((c) => c.fx?.kind !== "water") } };
    const t = beatAt(r);
    expect(differ(draw(r, t + 0.3), draw(plain, t))).toBeGreaterThan(2 * differ(draw(r, t - 0.02), draw(plain, t)));
  });

  it("the rings never fold the photo at the recommended strength, and the slope is finite at the highest", () => {
    const f = (strength: number) => 0.0465 * strength;
    const steepest = (k: number, p: number, s: number) => {
      let most = 0;
      for (let age = 0.04; age < 3; age += 0.04) for (let r = 0.001; r < 1.4; r += 0.002) most = Math.max(most, (f(k) * Math.abs(ringSlope(r + 0.001, age, p, s) - ringSlope(r - 0.001, age, p, s))) / 0.002);
      return most;
    };
    expect(steepest(1, 1.25, 1.2)).toBeLessThan(6);
    // How far a normal beat bends the picture at 40 %, at most: about a fiftieth of its width.
    let far = 0;
    for (let age = 0.04; age < 3; age += 0.04) for (let r = 0.001; r < 1.4; r += 0.002) far = Math.max(far, f(0.4) * Math.abs(ringSlope(r, age, 0.55, 0.55)));
    expect(far).toBeGreaterThan(0.003);
    expect(far).toBeLessThan(0.03);
  });

  it("the float is a hair, ends where it began, and stops when it is off", () => {
    const r = reel();
    make(r);
    const l = layer(r);
    const at = (t: number) => waterFrame({ ...l, fx: { ...l.fx!, water: { ...l.fx!.water!, strength: 0 } } }, r.project.clips, t, 1080, 1920);
    const [a, b] = [at(0), at(l.duration)];
    expect([a.dx - b.dx, a.dy - b.dy].every((v) => Math.abs(v) < 1e-9)).toBe(true);
    for (let t = 0; t < 15; t += 0.1) {
      const f = at(t);
      // In pixels of a full HD reel; the edge of the photo never shows.
      expect(Math.hypot(f.dx, f.dy) * 1080).toBeLessThan(6);
      expect(Math.max(Math.abs(f.dx), Math.abs(f.dy))).toBeLessThan((1 - f.keep) / 2);
    }
    const still = waterFrame({ ...l, fx: { ...l.fx!, water: { ...l.fx!.water!, float: 0 } } }, r.project.clips, 4.2, 1080, 1920);
    expect([Math.abs(still.dx), Math.abs(still.dy), still.keep]).toEqual([0, 0, 1]);
  });

  it("the rings are gone at the last moment", () => {
    const r = reel();
    make(r);
    const f = waterFrame(layer(r), r.project.clips, layer(r).duration - 1e-4, 1080, 1920);
    for (const d of f.drops) expect(d.p).toBeLessThan(0.001);
  });

  it("text is not bent, and no edge is black in any shape", () => {
    const r = reel({ photos: 2, length: 30 });
    r.project.water!.look.float = 2.5;
    r.project.water!.look.strength = 1;
    make(r);
    for (const [w, h] of [[90, 160], [100, 100], [160, 90]]) for (const t of [4.1, 9.7, 15.3]) {
      const px = draw(r, t, w, h);
      for (let i = 0; i < w * h; i++) {
        const [x, y] = [i % w, Math.floor(i / w)];
        if (x && y && x < w - 1 && y < h - 1) continue;
        expect(px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]).toBeGreaterThan(60);
      }
    }
  });

  it("the graphics chip gets the photo and the drops; when it can't draw, the photo is shown as it is", () => {
    const r = reel();
    r.project.water!.look.fall = false;
    make(r);
    const got: [WaterFrame, boolean][] = [];
    setWaterGL({ draw: (_p, f, best) => (got.push([f, best]), null) });
    const t = beatAt(r) + 0.3;
    const px = draw(r, t, 90, 160, "preview");
    const plain = { ...r, project: { ...r.project, clips: r.project.clips.filter((c) => c.fx?.kind !== "water") } };
    expect(px).toEqual(draw(plain, t, 90, 160, "preview"));
    expect(got).toHaveLength(1);
    expect(got[0][1]).toBe(false);
    expect(got[0][0].drops.some((d) => Math.abs(d.age - 0.3) < 1e-6)).toBe(true);
  });

  it("the falling drop is seen before the beat only when it is on", () => {
    const seen = (fall: boolean) => {
      const r = reel();
      r.project.water!.look = { ...newWater().look, float: 0, fall };
      r.project.water!.on = "strong";
      make(r);
      setWaterGL({ draw: () => null });
      const d = drops(r).find((x) => x.t > 3)!;
      return differ(draw(r, d.t - 0.08), draw(r, d.t - 0.4));
    };
    expect(seen(true)).toBeGreaterThan(0.015);
    expect(seen(false)).toBe(0);
  });

  it("does nothing on a layer without water", () => {
    const s = photo(9, 16);
    renderWater(s, { ...layer((() => { const r = reel(); make(r); return r; })()), fx: { kind: "water", intensity: 1 } }, 1, {} as RenderEnv, []);
    expect(s.ctx.getImageData(0, 0, 9, 16).data).toEqual(photo(9, 16).ctx.getImageData(0, 0, 9, 16).data);
  });
});
