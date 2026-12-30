import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toClean } from "@/lib/client/clean-voice";
import { newTalk } from "@/lib/engine/ai-talk";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset } from "@/lib/engine/types";
import { cleanVoice } from "@/lib/local/voice/clean";
import { denoise, DF_RATE as RATE, joinParts, liftQuiet, loudParts, nothingLeft, splitParts } from "@/lib/local/voice/deepfilter";

const file = (n: string) => new Uint8Array(readFileSync(`public/models/voice/deepfilternet3.${n}`));
const wasm = new WebAssembly.Module(file("wasm"));
const model = file("bin");
const rms = (x: Float32Array, a = 0, b = x.length / RATE) => {
  let s = 0;
  for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += x[i] * x[i];
  return Math.sqrt(s / ((b - a) * RATE));
};
const db = (x: number) => 20 * Math.log10(x + 1e-9);
function random(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
}
/** Something the network takes for a voice: a throat's buzz through the resonances of a mouth that says vowels. */
function vowels(seconds: number, from = 0): Float32Array {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  const say = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410]];
  let ph = 0;
  const y = [0, 0, 0].map(() => [0, 0]);
  for (let i = Math.round(from * RATE); i < n; i++) {
    const t = i / RATE;
    const v = t * 3.3;
    const k = Math.floor(v);
    const mix = Math.min(1, (v - k) * 3);
    ph += (118 + 14 * Math.sin(t * 2.1) + 6 * Math.sin(t * 9)) / RATE;
    const p = ph % 1;
    let x = p < 0.4 ? Math.sin((Math.PI * p) / 0.4) ** 2 : 0;
    x -= 0.2;
    let sum = 0;
    for (let f = 0; f < 3; f++) {
      const hz = say[k % 5][f] * mix + say[(k + 4) % 5][f] * (1 - mix);
      const r = Math.exp((-Math.PI * (60 + 30 * f)) / RATE);
      const now = (1 - r) * x * 4 + 2 * r * Math.cos((2 * Math.PI * hz) / RATE) * y[f][0] - r * r * y[f][1];
      y[f][1] = y[f][0];
      y[f][0] = now;
      sum += now / (1 + f * 0.6);
    }
    out[i] = sum * Math.max(0, Math.sin(Math.PI * (v - k))) ** 0.6;
  }
  const g = 0.12 / rms(out, from);
  return out.map((v) => v * g);
}

describe("the noise remover", () => {
  const voice = vowels(5, 1.5);
  const rnd = random(5);
  let low = 0;
  const noisy = voice.map((v, i) => {
    low += 0.05 * (rnd() - low);
    return v + low * 0.5 + 0.01 * Math.sin((2 * Math.PI * 100 * i) / RATE) + rnd() * 0.012;
  });
  const out = denoise(wasm, model, noisy);

  it("takes the noise away and keeps the voice, at the same place", () => {
    expect(out).toHaveLength(noisy.length);
    expect(out.every(Number.isFinite)).toBe(true);
    const gone = db(rms(noisy, 0.4, 1.3)) - db(rms(out, 0.4, 1.3));
    const kept = db(rms(voice, 1.8, 4.8)) - db(rms(out, 1.8, 4.8));
    expect(gone).toBeGreaterThan(20);
    expect(kept).toBeLessThan(6);
    let best = 0;
    let at = 0;
    for (let d = -300; d <= 300; d += 4) {
      let s = 0;
      for (let i = RATE * 2; i < RATE * 4; i += 3) s += voice[i] * out[i + d];
      if (s > best) [best, at] = [s, d];
    }
    expect(Math.abs(at)).toBeLessThanOrEqual(48); // a millisecond
  });

  it("in parts it sounds like in one piece", () => {
    const parts = splitParts(noisy.length, 2);
    const joined = joinParts(noisy.length, parts, parts.map((p) => denoise(wasm, model, noisy.slice(p.from, p.to))));
    const diff = joined.map((v, i) => v - out[i]);
    expect(db(rms(diff)) - db(rms(out))).toBeLessThan(-15);
  });

  it("parts cover everything once, whatever the length", () => {
    for (const [n, k] of [[0, 1], [100, 1], [RATE * 25 + 7, 2], [RATE * 60 + 1, 3], [RATE * 3, 3]]) {
      const x = new Float32Array(n).fill(1);
      const parts = splitParts(n, k);
      const joined = joinParts(n, parts, parts.map((p) => x.slice(p.from, p.to)));
      expect(joined).toHaveLength(n);
      expect(joined.every((v) => Math.abs(v - 1) < 1e-6), `${n}/${k}`).toBe(true);
    }
  });

  it("a very quiet recording is lifted, not wiped out; a normal one is left alone", () => {
    const quiet = noisy.map((v) => v * 0.0015);
    const lost = (x: Float32Array) => db(rms(x, 1.8, 4.8)) - db(rms(denoise(wasm, model, x), 1.8, 4.8));
    const lifted = Float32Array.from(quiet);
    liftQuiet(lifted);
    expect(lost(lifted)).toBeLessThan(6);
    expect(lost(quiet) - lost(lifted)).toBeGreaterThan(3);
    const same = Float32Array.from(noisy);
    liftQuiet(same);
    expect(same).toEqual(noisy);
    const silence = new Float32Array(RATE);
    liftQuiet(silence);
    expect(silence.every((v) => v === 0)).toBe(true);
  });

  it("notices when there was no talking", () => {
    const r = random(9);
    const hiss = Float32Array.from({ length: RATE * 3 }, () => r() * 0.2);
    expect(nothingLeft(loudParts(hiss), denoise(wasm, model, hiss))).toBe(true);
    expect(nothingLeft(loudParts(noisy), out)).toBe(false);
  });

  it("a few words in a long, noisy recording are found, and the noise is not made loud again", () => {
    const r = random(3);
    const x = new Float32Array(RATE * 50);
    x.set(vowels(2), RATE * 20);
    for (let i = 0; i < x.length; i++) x[i] += r() * 0.08;
    const y = denoise(wasm, model, x);
    expect(nothingLeft(loudParts(x), y)).toBe(false);
    const done = cleanVoice(y, RATE, () => {}, true);
    expect(db(rms(done, 20.2, 21.8))).toBeGreaterThan(-22);
    expect(db(rms(done, 40, 45))).toBeLessThan(-45);
  }, 60000);

  it("a knock doesn't stop a quiet recording from being lifted", () => {
    const x = noisy.map((v) => v * 0.004);
    x.fill(0.95, 1000, 1400);
    liftQuiet(x);
    expect(db(loudParts(x))).toBeGreaterThan(-20);
    expect(x.every((v) => Math.abs(v) <= 1)).toBe(true);
  });

  it("then the voice is made as loud as talking should be", () => {
    const done = cleanVoice(out, RATE, () => {}, true);
    expect(db(rms(done, 1.8, 4.8))).toBeGreaterThan(-20);
    expect(db(rms(done, 1.8, 4.8)) - db(rms(done, 0.4, 1.3))).toBeGreaterThan(25);
    expect(done.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(0.9);
  });
});

describe("which files get cleaned", () => {
  const asset = (id: string, more: Partial<Asset> = {}) => ({ id, kind: "audio", status: "ready", name: id, files: { original: id }, ...more }) as Asset;
  it("clips that ask for it and have a sound, until it is there", () => {
    const p = createProject("p", "t");
    p.clips = ["a", "b", "photo", "done", "off", "old", "song"].map((id) => makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: id, start: 0, duration: 1, voice: id !== "off" }));
    const assets = Object.fromEntries([asset("a"), asset("b", { status: "processing" }), asset("photo", { kind: "image" }), asset("done", { files: { original: "x", voice: "y" }, voiceMade: "net" }), asset("old", { files: { original: "x", voice: "y" } }), asset("song", { voiceFailed: true }), asset("off")].map((a) => [a.id, a]));
    // "old": cleaned by an earlier version of the app, so it is done again.
    expect(toClean(p, assets)).toEqual(["a", "old"]);
  });
  it("the recordings of an AI Talk reel before it is made, and a Simple reel's videos only without a song", () => {
    const p = createProject("p", "t");
    p.talk = { ...newTalk(), voices: [{ assetId: "a", who: "a", level: "", parts: [] }] };
    expect(toClean(p, { a: asset("a") })).toEqual(["a"]);
    p.talk.clean = false;
    expect(toClean(p, { a: asset("a") })).toEqual([]);
    p.talk = null;
    p.cleanVoice = true;
    p.media = [{ assetId: "v" }] as typeof p.media;
    const v = asset("v", { kind: "video", hasAudio: true });
    expect(toClean(p, { v })).toEqual(["v"]);
    p.media.push({ assetId: "w", selected: true } as (typeof p.media)[number]);
    expect(toClean(p, { v, w: asset("w", { kind: "video", hasAudio: true }) })).toEqual(["w"]); // only the ones it is made of
    p.audioAssetId = "song";
    expect(toClean(p, { v })).toEqual([]);
  });
});
