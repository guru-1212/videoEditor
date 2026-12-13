import { describe, expect, it } from "vitest";
import { linkSongName, songFileName } from "@/components/editor/SongTools";

describe("song file names", () => {
  it("adds the extension only when it's missing", () => {
    expect(songFileName({ name: "My song", ext: "mp3" })).toBe("My song.mp3");
    expect(songFileName({ name: "My song.MP3", ext: "mp3" })).toBe("My song.MP3");
    expect(songFileName({ name: "Trip (sound).wav", ext: ".wav" })).toBe("Trip (sound).wav");
    expect(songFileName({ name: "no ext", ext: "" })).toBe("no ext");
  });

  it("removes characters the phone can't save", () => {
    expect(songFileName({ name: 'a/b:c*"d"', ext: "m4a" })).toBe("a b c d.m4a");
    expect(songFileName({ name: "  ", ext: "mp3" })).toBe("song.mp3");
  });

  it("names a link song after the post, or 'Instagram song'", () => {
    expect(linkSongName("Sunset vibes 🌅 #travel")).toBe("Sunset vibes 🌅 travel.wav");
    expect(linkSongName("")).toBe("Instagram song.wav");
    expect(linkSongName("x".repeat(100))).toBe(`${"x".repeat(60)}.wav`);
  });
});
