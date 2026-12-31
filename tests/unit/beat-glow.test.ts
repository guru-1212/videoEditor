import { describe, expect, it } from "vitest";
import { addGlowLayer, FLASH_GAP, glowAt, glowClips, glowFade, GLOW_LOOKS, glowScene, glowSong, newGlow, syncGlow, withGlowLook } from "@/lib/engine/beat-glow";
import { joinBodies, projectNeedsMask } from "@/lib/engine/cutout";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { BeatGlowSong, Clip } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

const song = (times: number[], drop: BeatGlowSong["drop"] = null): BeatGlowSong => ({ assetId: "s", from: 0, hits: times.map((t, i) => ({ t, p: 0.8, ...(i % 2 && { clap: true }) })), drop });
const layer = (s: BeatGlowSong, over = {}): Clip => makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: 20, fx: { kind: "beatGlow", intensity: 1, glow: { ...newGlow(over), song: s } } });
const music = (over: Partial<Clip> = {}): Clip => makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: "s", start: 0, duration: 20, ...over });

describe("Beat Glow: when the lights shine", () => {
  it("comes on at the beat, not before, and fades until the next", () => {
    const c = layer(song([1, 1.5, 2, 2.5]));
    const sc = glowScene(c, [c, music()]);
    expect(glowAt(sc, 0.97).light).toBeLessThan(0.1);
    const on = glowAt(sc, 1.04).light;
    expect(on).toBeGreaterThan(0.6);
    expect(glowAt(sc, 1.45).light).toBeLessThan(on * 0.35);
    expect(glowAt(sc, 1.54).clap).toBeGreaterThan(0.6);
    expect(glowAt(sc, 1.54).light).toBeLessThan(0.3);
  });

  it("follows the song when it is moved, trimmed or played faster", () => {
    const c = layer(song([5, 6, 7]));
    const sc = glowScene(c, [c, music({ start: 2, sourceIn: 5, duration: 4, speed: 2 })]);
    expect(sc.hits.map((h) => h.t)).toEqual([2, 2.5, 3]);
  });

  it("never flashes brightly more than three times a second", () => {
    const c = layer(song(Array.from({ length: 80 }, (_, i) => 1 + i * 0.11)));
    const bright = glowScene(c, [c, music()]).hits.filter((h) => h.p > 0.3).map((h) => h.t);
    expect(bright.length).toBeGreaterThan(10);
    for (let i = 1; i < bright.length; i++) expect(bright[i] - bright[i - 1]).toBeGreaterThanOrEqual(FLASH_GAP - 2e-3);
  });

  it("gets dark for a beat, then everything is on in the big moment", () => {
    const c = layer(song([1, 1.5, 2, 2.5, 3, 3.5, 4], { from: 3, to: 7 }));
    const sc = glowScene(c, [c, music()]);
    expect(glowAt(sc, 2.8)).toMatchObject({ light: 0, clap: 0, pause: 1 });
    expect(glowAt(sc, 3.05)).toMatchObject({ drop: 1, pause: 0 });
    expect(glowAt(sc, 3.05).zoom).toBeGreaterThan(1.02);
    expect(glowAt(sc, 7.5).drop).toBe(0);
    const off = layer(song([1, 2, 3], { from: 3, to: 7 }), { drop: false });
    expect(glowAt(glowScene(off, [off, music()]), 3.05).drop).toBe(0);
  });

  it("breathes slowly without a song", () => {
    const c = layer(song([]));
    const sc = glowScene(c, [c]);
    for (let t = 0; t < 10; t += 0.2) expect(glowAt(sc, t).light).toBeGreaterThan(0.15);
  });

  it("fades smoothly: no step from one frame to the next, except the hit itself", () => {
    for (let dt = 0.07; dt < 1; dt += 1 / 30) expect(glowFade(dt, 0.5) - glowFade(dt + 1 / 30, 0.5)).toBeLessThan(0.2);
  });
});

describe("Beat Glow: the layer", () => {
  const withReel = () => {
    const { project } = fakeProject({});
    project.clips = [makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: "p", start: 0, duration: 10 }), makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: project.audioAssetId!, start: 0, duration: 10 })];
    return project;
  };

  it("lies over the whole reel, with the song's beats in it", () => {
    const p = withReel();
    const { clips, id } = addGlowLayer(p, newGlow(), null);
    const c = clips.find((x) => x.id === id)!;
    expect([c.start, c.duration, c.fx!.glow!.whole]).toEqual([0, 10, true]);
    expect(c.fx!.glow!.song.hits.length).toBeGreaterThan(5);
    expect(c.fx!.glow!.song.hits.some((h) => h.clap)).toBe(true);
    expect(projectNeedsMask(clips)).toBe(true);
  });

  it("another look changes the layer that is there", () => {
    const p = withReel();
    const one = { ...p, ...addGlowLayer(p, newGlow(), null) };
    const two = addGlowLayer(one, withGlowLook(newGlow({ x: 0.1 }), "hex"), null);
    expect(glowClips(two.clips)).toHaveLength(1);
    expect(glowClips(two.clips)[0].fx!.glow).toMatchObject({ light: "hex", x: 0.1 });
    expect(GLOW_LOOKS.length).toBe(8);
  });

  it("grows with the reel, but keeps a length set by hand", () => {
    const p = withReel();
    const a = { ...p, clips: addGlowLayer(p, newGlow(), null).clips };
    const longer = syncGlow({ ...a, clips: a.clips.map((c) => (c.trackId === TRACK_IDS.main ? { ...c, duration: 14 } : c)) }, a);
    expect(glowClips(longer.clips)[0].duration).toBe(14);
    const cut = syncGlow({ ...longer, clips: longer.clips.map((c) => (c.fx?.glow ? { ...c, duration: 5 } : c)) }, longer);
    expect(glowClips(cut.clips)[0]).toMatchObject({ duration: 5 });
    const later = syncGlow({ ...cut, clips: cut.clips.map((c) => (c.trackId === TRACK_IDS.main ? { ...c, duration: 18 } : c)) }, cut);
    expect(glowClips(later.clips)[0].duration).toBe(5);
    expect(syncGlow(later, later)).toBe(later);
  });

  it("follows a beat that was moved", () => {
    const p = withReel();
    const a = { ...p, clips: addGlowLayer(p, newGlow(), null).clips };
    const b = syncGlow({ ...a, beats: a.beats.map((x, i) => (i === 4 ? { ...x, time: x.time + 0.13, manual: true } : x)) }, a);
    expect(glowClips(b.clips)[0].fx!.glow!.song.hits.some((h) => Math.abs(h.t - (a.beats[4].time + 0.13)) < 1e-3)).toBe(true);
  });

  it("has no beats without a song", () => {
    const p = { ...withReel(), audioAssetId: null, analysis: null };
    expect(glowSong(p).hits).toEqual([]);
  });
});

describe("finding the whole body", () => {
  it("keeps what is on or near the body, and drops a rope far from it", () => {
    const [w, h] = [80, 80];
    const near = new Float32Array(w * h);
    const pose = new Float32Array(w * h);
    for (let y = 20; y < 70; y++) for (let x = 30; x < 50; x++) pose[y * w + x] = 0.95;
    near[40 * w + 51] = 0.9;
    near[40 * w + 75] = 0.9;
    const out = joinBodies(near, pose, w, h);
    expect(out[40 * w + 40]).toBeCloseTo(0.95);
    expect(out[40 * w + 51]).toBeGreaterThan(0.8);
    expect(out[40 * w + 75]).toBe(0);
    expect(joinBodies(near, new Float32Array(w * h), w, h)[40 * w + 75]).toBeCloseTo(0.9);
  });
});
