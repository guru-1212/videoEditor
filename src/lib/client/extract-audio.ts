"use client";
/**
 * Takes the sound out of a video, as a WAV song the app can use as music (beat analysis and
 * export read WAV directly). Runs on the device with the browser's audio decoder: no upload.
 */
import { FORMATS } from "@/lib/engine/formats";

const RATE = 44100;
/** Larger videos would need too much memory to decode on a phone. */
const MAX_BYTES = 600 * 1024 * 1024;

export function isVideoFile(f: { name: string; type?: string }): boolean {
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  return (f.type ?? "").startsWith("video/") || FORMATS.video.exts.includes(ext);
}

/** 16-bit PCM WAV of an AudioBuffer (stereo or mono, as decoded). */
export function encodeWav(buf: { numberOfChannels: number; sampleRate: number; length: number; getChannelData(c: number): Float32Array }): Blob {
  const ch = Math.min(2, buf.numberOfChannels);
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  out.setUint32(4, 36 + n * ch * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  str(36, "data");
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out.buffer], { type: "audio/wav" });
}

/** "My trip.mp4" → "My trip (sound).wav" */
export function soundName(videoName: string): string {
  const base = videoName.replace(/\.[^.]+$/, "").trim() || "video";
  return `${base} (sound).wav`;
}

/** The video's sound as a WAV file. Throws a readable message when there is none. */
export async function extractAudio(video: Blob, name: string): Promise<File> {
  if (video.size > MAX_BYTES) throw new Error("This video is too big to take the sound from on the phone.");
  let buf: AudioBuffer;
  try {
    const ctx = new OfflineAudioContext(2, 1, RATE);
    buf = await ctx.decodeAudioData(await video.arrayBuffer());
  } catch {
    throw new Error("This video has no sound the phone can read.");
  }
  if (buf.duration < 0.5) throw new Error("This video has no sound.");
  let peak = 0;
  const first = buf.getChannelData(0);
  for (let i = 0; i < first.length && peak < 0.002; i += 97) peak = Math.max(peak, Math.abs(first[i]));
  if (peak < 0.002) throw new Error("This video's sound is silent.");
  return new File([encodeWav(buf)], soundName(name), { type: "audio/wav" });
}
