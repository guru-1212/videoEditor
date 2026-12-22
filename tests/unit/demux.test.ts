import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpeg from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { afterAll, describe, expect, it } from "vitest";
import { readVideoTrack, type ReadRange } from "@/lib/local/demux";

const dir = mkdtempSync(path.join(tmpdir(), "demux-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A short test video made by ffmpeg (B-frames on, like phone footage). */
function make(name: string, args: string[]): string {
  const out = path.join(dir, name);
  execFileSync(ffmpeg as unknown as string, ["-y", "-loglevel", "error", ...args.slice(0, args.indexOf("--")), "-f", "lavfi", "-i", "testsrc2=size=160x96:rate=30", "-t", "2", ...args.slice(args.indexOf("--") + 1), "-pix_fmt", "yuv420p", "-g", "15", out]);
  return out;
}

const readerOf = (file: string): { read: ReadRange; size: number } => {
  const bytes = new Uint8Array(readFileSync(file));
  return { read: async (o, n) => bytes.subarray(o, Math.min(bytes.length, o + n)), size: bytes.length };
};

/** What ffprobe says about each frame of the video, in file (decode) order, and the rotation. */
function probe(file: string) {
  const run = (args: string[]) => JSON.parse(execFileSync(ffprobe.path, ["-v", "error", "-select_streams", "v:0", ...args, "-of", "json", file]).toString());
  const json = run(["-show_entries", "packet=pts_time,flags,size,pos"]) as { packets: { pts_time: string; flags: string; size: string; pos: string }[] };
  const streams = run(["-show_streams"]) as { streams: { side_data_list?: { rotation?: number }[]; tags?: { rotate?: string } }[] };
  const st = streams.streams[0];
  const rot = st?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? (st?.tags?.rotate ? -Number(st.tags.rotate) : 0);
  return { packets: json.packets, rotation: (((-rot) % 360) + 360) % 360 };
}

async function check(file: string, codecPrefix: string) {
  const { read, size } = readerOf(file);
  const track = await readVideoTrack(read, size);
  expect(track).not.toBeNull();
  const p = probe(file);
  expect(track!.codec.startsWith(codecPrefix)).toBe(true);
  expect(track!.samples.length).toBe(p.packets.length);
  track!.samples.forEach((s, i) => {
    const q = p.packets[i];
    expect(s.offset).toBe(Number(q.pos));
    expect(s.size).toBe(Number(q.size));
    expect(s.sync).toBe(q.flags.includes("K"));
    expect(s.pts).toBeCloseTo(Number(q.pts_time), 4);
  });
  expect(track!.rotation).toBe(p.rotation);
  return track!;
}

describe("MP4 / MOV reader for the fast export", () => {
  it("H.264 MP4 with B-frames: every frame's place, size, time and keyframes match ffprobe", async () => {
    const t = await check(make("h264.mp4", ["--", "-c:v", "libx264", "-bf", "3"]), "avc1.");
    expect(t.codec).toMatch(/^avc1\.[0-9a-f]{6}$/);
    expect([t.codedWidth, t.codedHeight]).toEqual([160, 96]);
    expect(t.samples.filter((s) => s.sync).length).toBeGreaterThan(1);
  });

  it("MOV (iPhone style container)", async () => {
    await check(make("h264.mov", ["--", "-c:v", "libx264", "-bf", "2"]), "avc1.");
  });

  it("a phone video filmed sideways: the rotation to make it upright", async () => {
    const plain = make("upright.mp4", ["--", "-c:v", "libx264"]);
    // The rotation flag is written when the stream is copied (as a phone's file has it).
    const turned = (deg: number) => {
      const out = path.join(dir, `rotated${deg}.mp4`);
      execFileSync(ffmpeg as unknown as string, ["-y", "-loglevel", "error", "-display_rotation", String(deg), "-i", plain, "-c", "copy", out]);
      return out;
    };
    expect((await check(turned(90), "avc1.")).rotation).toBe(270);
    expect((await check(turned(270), "avc1.")).rotation).toBe(90);
    expect((await check(turned(180), "avc1.")).rotation).toBe(180);
  });

  it("HEVC (H.265)", async () => {
    const t = await check(make("hevc.mp4", ["--", "-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", "log-level=error"]), "hvc1.");
    expect(t.codec).toMatch(/^hvc1\.\d+\.[0-9A-F]+\.[LH]\d+/);
  });

  it("not an MP4 (a WebM, or junk): null, so the export reads it the old way", async () => {
    const webm = make("vp9.webm", ["--", "-c:v", "libvpx-vp9", "-b:v", "200k"]);
    const { read, size } = readerOf(webm);
    expect(await readVideoTrack(read, size)).toBeNull();
    const junk = new Uint8Array(64).fill(7);
    expect(await readVideoTrack(async (o, n) => junk.subarray(o, o + n), junk.length)).toBeNull();
  });
});
