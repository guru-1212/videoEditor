import { describe, expect, it } from "vitest";
import { encodeWav, isVideoFile, soundName } from "@/lib/client/extract-audio";

describe("video sound extraction helpers", () => {
  it("writes a valid 16-bit PCM WAV", async () => {
    const left = new Float32Array([0, 0.5, -0.5, 1, -1, 2]);
    const right = new Float32Array([0, -0.25, 0.25, 0, 0, -2]);
    const wav = encodeWav({ numberOfChannels: 2, sampleRate: 44100, length: 6, getChannelData: (c) => (c ? right : left) });
    const v = new DataView(await wav.arrayBuffer());
    const str = (at: number, n: number) => String.fromCharCode(...new Uint8Array(v.buffer, at, n));
    expect(wav.type).toBe("audio/wav");
    expect(v.byteLength).toBe(44 + 6 * 2 * 2);
    expect([str(0, 4), str(8, 4), str(12, 4), str(36, 4)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(v.getUint32(4, true)).toBe(v.byteLength - 8);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(40, true)).toBe(24);
    // Interleaved L/R samples, clipped to the 16-bit range.
    const s = (i: number) => v.getInt16(44 + i * 2, true);
    expect([s(0), s(1), s(2), s(3)]).toEqual([0, 0, 16383, -8192]);
    expect([s(6), s(7), s(8), s(10), s(11)]).toEqual([32767, 0, -32768, 32767, -32768]);
  });

  it("recognises videos and names their sound", () => {
    expect(isVideoFile({ name: "trip.MP4" })).toBe(true);
    expect(isVideoFile({ name: "clip", type: "video/webm" })).toBe(true);
    expect(isVideoFile({ name: "song.mp3", type: "audio/mpeg" })).toBe(false);
    expect(soundName("My trip.mp4")).toBe("My trip (sound).wav");
    expect(soundName(".mp4")).toBe("video (sound).wav");
  });
});
