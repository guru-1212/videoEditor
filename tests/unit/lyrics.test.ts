import { describe, expect, it } from "vitest";
import { beatKeyframes, editLyricLine, lyricClips, lyricsFromWords, LYRIC_LOOK_IDS, LYRIC_LOOKS } from "@/lib/engine/lyrics";
import { BASE_TEXT } from "@/lib/engine/text-templates";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { fakeProject } from "../fixtures";

const w = (text: string, start: number, end = start + 0.3) => ({ text, start, end });

describe("song lyrics", () => {
  it("makes lines from heard words and drops model noise", () => {
    const lines = lyricsFromWords([
      w("♪", 0.2),
      w("[Music]", 0.5),
      w("I", 1),
      w("feel", 1.3),
      w("the", 1.6),
      w("rhythm", 1.9),
      w("tonight.", 2.2),
      w("Dance", 4),
      w("with", 4.3),
      w("me", 4.6),
    ]);
    expect(lines.map((l) => l.text)).toEqual(["I feel the rhythm tonight.", "Dance with me"]);
    expect(lines[0].start).toBe(1);
    expect(lines[0].words).toHaveLength(5);
    expect(lines[1].words[0].s).toBe(0);
  });

  it("drops a phrase the model repeats over and over", () => {
    const lines = lyricsFromWords(Array.from({ length: 12 }, (_, i) => w("you", 1 + i * 0.4)));
    expect(lines.flatMap((l) => l.text.split(" "))).toHaveLength(4);
  });

  it("fixing a word keeps the times; a different word count shares them out", () => {
    const line = { start: 10, end: 12, text: "I fell the rhythm", words: [{ s: 0, e: 0.4 }, { s: 0.5, e: 0.9 }, { s: 1, e: 1.3 }, { s: 1.4, e: 1.9 }] };
    expect(editLyricLine(line, "I feel the rhythm").words).toEqual(line.words);
    const more = editLyricLine(line, "I can feel the rhythm");
    expect(more.words).toHaveLength(5);
    expect(more.words[4].e).toBeLessThanOrEqual(2.001);
  });

  it("puts the lines sung during the reel on the Titles row, timed to the reel", () => {
    const lines = [
      { start: 3, end: 5, text: "too early", words: [{ s: 0, e: 0.5 }, { s: 0.6, e: 1 }] },
      { start: 19, end: 21.5, text: "starts before the reel", words: [{ s: 0, e: 0.4 }, { s: 0.5, e: 0.9 }, { s: 1, e: 1.4 }, { s: 1.5, e: 2 }] },
      { start: 24, end: 26, text: "in the reel", words: [{ s: 0, e: 0.5 }, { s: 0.6, e: 1 }, { s: 1.1, e: 1.6 }] },
      { start: 40, end: 42, text: "too late", words: [{ s: 0, e: 0.5 }, { s: 0.6, e: 1 }] },
    ];
    const beats = [20.5, 21, 21.5, 22, 24.5, 25, 25.5].map((t) => ({ t: t - 20, inst: "kick" as const, level: 0.9 }));
    const clips = lyricClips(lines, { songStart: 20, songEnd: 35, duration: 15, beats, drop: 4, look: "karaoke", seed: "s", base: BASE_TEXT });
    expect(clips.map((c) => c.text!.content)).toEqual(["starts before the reel", "in the reel"]);
    const [a, b] = clips;
    expect(a.start).toBe(0);
    expect(a.duration).toBe(1.5);
    // Words already sung before the reel start before 0 (so the right word lights up at once).
    expect(a.text!.words![0].s).toBe(-1);
    expect(b.start).toBe(4);
    expect(b.trackId).toBe(TRACK_IDS.text);
    expect(b.gen?.reason).toBe("lyrics");
    // On the drop: comes in big.
    expect(b.text!.animation).toBe("zoomOut");
    expect(b.text!.size).toBeGreaterThan(LYRIC_LOOKS.karaoke.spec.size!);
    // Punches on the beats inside the line.
    expect(b.keyframes.scaleX!.some((k) => k.v > 1.1)).toBe(true);
  });

  it("each look gives the lines different entrances in turn, and reacts to beats its own way", () => {
    const lines = Array.from({ length: 4 }, (_, i) => ({ start: i * 3, end: i * 3 + 2.5, text: `line ${i}`, words: [{ s: 0, e: 0.5 }, { s: 0.6, e: 1 }] }));
    const beats = Array.from({ length: 24 }, (_, i) => ({ t: i * 0.5, level: i % 2 ? 0.2 : 0.9 }));
    for (const look of LYRIC_LOOK_IDS) {
      const clips = lyricClips(lines, { songStart: 0, songEnd: 12, duration: 12, beats, drop: null, look, seed: "s", base: BASE_TEXT });
      expect(clips).toHaveLength(4);
      expect(clips.map((c) => c.text!.animation)).toEqual(lines.map((_, i) => LYRIC_LOOKS[look].in[i % LYRIC_LOOKS[look].in.length]));
      const move = LYRIC_LOOKS[look].beat;
      const k = clips[1].keyframes;
      if (move === "none") expect(Object.keys(k)).toHaveLength(0);
      if (move === "bounce") expect(k.y?.length).toBeGreaterThan(0);
      if (move === "shake") expect(k.x?.length).toBeGreaterThan(0);
      if (move === "punch" || move === "soft") expect(k.scaleX?.length).toBeGreaterThan(0);
    }
  });

  it("loud beats punch harder than soft ones, and nothing moves during the entrance", () => {
    const k = beatKeyframes("c", 3, [{ t: 0.2, level: 1 }, { t: 1, level: 0.9 }, { t: 2, level: 0.1 }], "punch", 0.2);
    const peaks = k.scaleX!.filter((x) => x.v > 1);
    expect(peaks.map((x) => x.t)).toEqual([1, 2]);
    expect(peaks[0].v).toBeGreaterThan(peaks[1].v);
  });

  it("the reel gets the lyrics only when they're turned on, for this song", () => {
    const { project, assets } = fakeProject({ duration: 60, reelLength: 15 });
    project.lyrics = { assetId: "music", language: "english", lines: [{ start: 2, end: 4, text: "hello world", words: [{ s: 0, e: 0.5 }, { s: 0.6, e: 1.2 }] }] };
    const gen = () => generateReel(project, assets, { seed: "s", styleId: "dynamic", mode: "full" }).clips.filter((c) => c.gen?.reason === "lyrics");
    expect(gen()).toHaveLength(0);
    project.style.lyrics = { on: true, look: "neon" };
    const on = gen();
    expect(on).toHaveLength(1);
    expect(on[0].text!.glow).toBe("#22d3ee");
    project.style.lyrics = { on: true, look: "neon", font: "Dancing Script" };
    expect(gen()[0].text!.font).toBe("Dancing Script");
    project.lyrics.assetId = "another-song";
    expect(gen()).toHaveLength(0);
  });
});

describe("song lyrics timing and lines (as the speech model gives them)", () => {
  // Real output for a voice starting at 3 s over music: back-to-back word times.
  const heard = "Dancing@0.02 in@3.48 the@3.72 summer@3.84 light@4.12 We@4.58 are@5.7 shining@5.82 through@6.18 the@6.52 night@6.7 Hold@7.02 my@8.24 hand@8.52 and@8.76 feel@9 the@9.22 beat@9.46 Moving@9.78 to@11 the@11.28 rhythm@11.42 of@11.64 the@11.9 street@12"
    .split(" ")
    .map((x) => x.split("@"));
  const words = heard.map(([text, t], i) => ({ text, start: Number(t), end: Number(heard[i + 1]?.[1] ?? 12.4) }));
  const lines = lyricsFromWords(words);

  it("breaks lines where the phrases are", () => {
    expect(lines.map((l) => l.text)).toEqual(["Dancing in the summer light", "We are shining through the night", "Hold my hand and feel the beat", "Moving to the rhythm of the street"]);
  });

  it("a word stretched over the music before it starts just before it ends", () => {
    expect(lines[0].start).toBeCloseTo(2.88, 2);
    expect(lines[2].start).toBeCloseTo(7.64, 2);
    expect(lines[3].start).toBeCloseTo(10.4, 2);
  });
});
