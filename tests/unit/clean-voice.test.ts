import { beforeEach, describe, expect, it, vi } from "vitest";

const disk = new Map<string, unknown>();
/** Called when the sound is read: what happens to the file while it is being cleaned. */
let meanwhile = () => {};
vi.mock("@/lib/local/opfs", () => ({
  prepareUrls: async () => {},
  readFile: async (k: string) => (disk.has(k) ? { size: 1 } : null),
  readJson: async (k: string) => (disk.has(k) ? structuredClone(disk.get(k)) : null),
  writeFile: async (k: string, v: unknown) => void disk.set(k, v),
  writeJson: async (k: string, v: unknown) => void disk.set(k, structuredClone(v)),
  remove: async (k: string) => [...disk.keys()].filter((x) => x === k || x.startsWith(`${k}/`)).forEach((x) => disk.delete(x)),
}));
vi.mock("@/lib/local/media", () => ({
  decodeAudio: async () => (meanwhile(), null),
  monoOf: () => Float32Array.from({ length: 48000 * 3 }, (_, i) => (i > 30000 && i < 110000 ? 0.2 * Math.sin(i * 0.02) * Math.abs(Math.sin(i * 0.0004)) : 0)),
}));

import { newTalk } from "@/lib/engine/ai-talk";
import { followClean, hearsNoise, isCleaned } from "@/lib/engine/clean-voice";
import { createProject } from "@/lib/engine/project";
import type { Asset } from "@/lib/engine/types";
import { FileChanged, makeCleanVoice } from "@/lib/local/voice";

const J = "assets/a/asset.json";
const asset = (original: string) => ({ id: "a", kind: "audio", status: "ready", name: "a", files: { original } }) as Asset;
const voices = () => [...disk.keys()].filter((k) => k.includes("voice"));

// No workers here, so the simple way is used: what is written, and when, is the same.
describe("the cleaned sound of a file", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    disk.clear();
    meanwhile = () => {};
    disk.set(J, asset("assets/a/one.wav")).set("assets/a/one.wav", 1);
  });

  it("is made once and noted with the file", async () => {
    const [x, y] = await Promise.all([makeCleanVoice({ id: "a" }), makeCleanVoice({ id: "a" })]);
    expect(isCleaned(x)).toBe(true);
    expect(x).toEqual(y);
    expect(x.voiceHeard!.parts.length).toBeGreaterThan(0);
    expect(disk.get(J)).toEqual(expect.objectContaining({ files: x.files, voiceMade: "simple" }));
    expect((await makeCleanVoice({ id: "a" })).files.voice).toBe(x.files.voice);
    expect(voices()).toEqual([x.files.voice]);
  });

  it("the one of an earlier version is made again and thrown away", async () => {
    disk.set(J, { ...asset("assets/a/one.wav"), files: { original: "assets/a/one.wav", voice: "assets/a/voice.wav" } }).set("assets/a/voice.wav", 1);
    const x = await makeCleanVoice({ id: "a" });
    expect(voices()).toEqual([x.files.voice]);
    expect(x.files.voice).not.toBe("assets/a/voice.wav");
  });

  it("a file deleted meanwhile stays deleted", async () => {
    meanwhile = () => disk.clear();
    await expect(makeCleanVoice({ id: "a" })).rejects.toBeInstanceOf(FileChanged);
    expect(disk.size).toBe(0);
  });

  it("a file replaced meanwhile doesn't get the old one's sound", async () => {
    meanwhile = () => disk.set(J, asset("assets/a/two.wav")).set("assets/a/two.wav", 1);
    await expect(makeCleanVoice({ id: "a" })).rejects.toBeInstanceOf(FileChanged);
    expect(disk.get(J)).toEqual(asset("assets/a/two.wav"));
    expect(voices()).toEqual([]);
    meanwhile = () => {};
    expect((await makeCleanVoice({ id: "a" })).files.original).toBe("assets/a/two.wav");
  });
});

describe("what the ball follows", () => {
  const heard = { level: "xyz", parts: [{ s: 1, e: 2, who: "b" as const }], sure: true };
  const cleaned = { a: { ...asset("o"), files: { original: "o", voice: "v" }, voiceMade: "net", voiceHeard: heard } as Asset };
  const reel = (marked?: boolean) => {
    const p = createProject("p", "t");
    p.talk = { ...newTalk(), clean: true, voices: [{ assetId: "a", who: "both", level: "abc", parts: [{ s: 0, e: 3, who: "a" }], ...(marked !== undefined && { marked }) }] };
    return p;
  };
  it("the voice alone once it is cleaned; who talks stays as the user marked it", () => {
    for (const marked of [false, true, undefined]) {
      const p = reel(marked);
      expect(hearsNoise(p, { a: asset("o") })).toBe(false);
      expect(hearsNoise(p, cleaned)).toBe(true);
      followClean(p, cleaned);
      expect(hearsNoise(p, cleaned)).toBe(false);
      expect(p.talk!.voices[0].level).toBe("xyz");
      expect(p.talk!.voices[0].parts[0].who).toBe(marked === false ? "b" : "a");
    }
  });
  it("nothing changes while Clean voice is off", () => {
    const p = reel(false);
    p.talk!.clean = false;
    expect(hearsNoise(p, cleaned)).toBe(false);
  });
});
