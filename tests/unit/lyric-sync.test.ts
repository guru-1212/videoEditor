import { describe, expect, it } from "vitest";
import { languageOf, linesFromLrc, linesFromTaps, lyricRows, shiftLines, songQuery } from "@/lib/engine/lyric-sync";

describe("timed lyrics from the library", () => {
  const lrc = "[ar: Someone]\n[00:11.20] Hum tere bin ab\n[00:14.00] reh nahi sakte ♪\n[00:17.00]\n[01:02.5][02:03] Tum hi ho";
  const lines = linesFromLrc(lrc);

  it("reads each time and its words, a repeated chorus included", () => {
    expect(lines.map((l) => [l.start, l.text])).toEqual([
      [11.2, "Hum tere bin ab"],
      [14, "reh nahi sakte"],
      [62.5, "Tum hi ho"],
      [123, "Tum hi ho"],
    ]);
  });

  it("ends a line at the next one, and doesn't leave it up through an instrumental", () => {
    expect(lines[0].end).toBe(14);
    expect(lines[1].end).toBeCloseTo(16.9);
    expect(lines[2].end).toBeLessThan(70);
    for (const l of lines) {
      expect(l.words).toHaveLength(l.text.split(" ").length);
      expect(l.words.at(-1)!.e).toBeLessThanOrEqual(l.end - l.start + 0.001);
    }
  });

  it("moves all lines together", () => {
    const moved = shiftLines(lines, -12);
    expect(moved[0].start).toBeCloseTo(-0.8);
    expect(moved[2].start).toBeCloseTo(50.5);
    expect(moved[0].words).toEqual(lines[0].words);
  });
});

describe("tapping along", () => {
  it("starts each line at its tap and leaves untapped lines out", () => {
    const rows = lyricRows("  First line \n\n[00:01.00] Second line\nThird line");
    expect(rows).toEqual(["First line", "Second line", "Third line"]);
    const lines = linesFromTaps(rows, [3, 5.5]);
    expect(lines.map((l) => [l.start, l.end, l.text])).toEqual([
      [3, 5.2, "First line"],
      [5.5, 7.7, "Second line"],
    ]);
  });
});

describe("song names and languages", () => {
  it("cleans a file name into something to search for", () => {
    expect(songQuery("Tum_Hi_Ho (Official Video) 320kbps.mp3")).toBe("Tum Hi Ho");
    expect(songQuery("Kesariya - Arijit Singh | www.example.com.m4a")).toBe("Kesariya Arijit Singh");
    for (const name of ["VID-20260101-0004.mp4", "Instagram song.wav", "AUD_12.opus", "123456.mp3"]) expect(songQuery(name)).toBe("");
  });

  it("tells the language from the letters", () => {
    expect(languageOf("నీ కాళ్ళని")).toBe("telugu");
    expect(languageOf("तुम ही हो")).toBe("hindi");
    expect(languageOf("I found a love")).toBe("english");
  });
});
