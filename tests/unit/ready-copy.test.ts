import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpeg from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { afterAll, describe, expect, it } from "vitest";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, Keyframe } from "@/lib/engine/types";
import { readVideoTrack, type ReadRange } from "@/lib/local/demux";
import { Mp4Writer, type Mp4Sink } from "@/lib/local/mp4";
import { clipEnlargement, readyCopyFits, readySize, wantsReadyCopy } from "@/lib/local/ready-copy";

const dir = mkdtempSync(path.join(tmpdir(), "ready-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const video = (w: number, h: number, extra: Partial<Asset> = {}): Asset =>
  ({ id: "ast_v", kind: "video", name: "v.mp4", mime: "video/mp4", ext: "mp4", size: 1, createdAt: "", folder: null, order: 0, status: "ready", width: w, height: h, duration: 10, files: { original: "assets/ast_v/original.mp4" }, ...extra }) as Asset;

describe("ready copies: which videos get one, and how big", () => {
  it("4K gets a 1440p copy in its own shape; 1080p and photos get none", () => {
    expect(readySize(2160, 3840)).toEqual({ width: 1440, height: 2560 });
    expect(readySize(3840, 2160)).toEqual({ width: 2560, height: 1440 });
    expect(readySize(4096, 2160)).toEqual({ width: 2730, height: 1440 });
    expect(readySize(1080, 1920)).toBeNull();
    expect(readySize(1440, 2560)).toBeNull();
    expect(wantsReadyCopy(video(2160, 3840))).toBe(true);
    expect(wantsReadyCopy(video(1080, 1920))).toBe(false);
    expect(wantsReadyCopy(video(2160, 3840, { kind: "image" }))).toBe(false);
    expect(wantsReadyCopy(video(2160, 3840, { status: "processing" }))).toBe(false);
    expect(wantsReadyCopy(video(2160, 3840, { readyFailed: "no" }))).toBe(false);
    expect(wantsReadyCopy(video(2160, 3840, { files: { original: "o", ready: "r" } }))).toBe(false);
  });

  it("the export uses the copy only when it's sharp enough for the clip", () => {
    const a = video(2160, 3840);
    const clip = (p: Parameters<typeof makeClip>[0]) => makeClip({ ...p, assetId: a.id });
    const plain = clip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 4 });
    // A 1440×2560 copy fills a 1080×1920 reel with room to spare.
    expect(clipEnlargement(plain, a, 1440, 2560, 1080, 1920)).toBeCloseTo(0.75 * 1.02, 3);
    expect(readyCopyFits(clipEnlargement(plain, a, 1440, 2560, 1080, 1920))).toBe(true);
    // Zooming in 25% still fits; 40% would show the copy bigger than it is: read the original.
    const ramp = (s: number): Keyframe[] => [
      { id: "k1", t: 0, v: 1, easing: "linear" },
      { id: "k2", t: 4, v: s, easing: "linear" },
    ];
    const zoomed = (s: number) => clip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 4, keyframes: { ...plain.keyframes, scaleX: ramp(s), scaleY: ramp(s) } });
    expect(readyCopyFits(clipEnlargement(zoomed(1.25), a, 1440, 2560, 1080, 1920))).toBe(true);
    expect(readyCopyFits(clipEnlargement(zoomed(1.4), a, 1440, 2560, 1080, 1920))).toBe(false);
    // A sideways copy filling a vertical reel needs its full height: too small, read the original.
    expect(readyCopyFits(clipEnlargement(plain, a, 2560, 1440, 1080, 1920))).toBe(false);
    // ...but shown whole (fit), it's plenty.
    expect(readyCopyFits(clipEnlargement({ ...plain, fit: "contain" }, a, 2560, 1440, 1080, 1920))).toBe(true);
    // A 1440p reel needs the copy at full size, so a zoom tips it over.
    expect(readyCopyFits(clipEnlargement(plain, a, 1440, 2560, 1440, 2560))).toBe(false);
  });
});

describe("streamed MP4 (how a long ready copy is written without holding it in memory)", () => {
  it("every frame lands at the same time, with the same keyframes, and ffmpeg decodes it all", async () => {
    // A real H.264 video with B-frames and a picture that changes each frame.
    const src = path.join(dir, "src.mp4");
    execFileSync(ffmpeg as unknown as string, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=192x108:rate=30", "-t", "3", "-c:v", "libx264", "-bf", "2", "-g", "30", "-pix_fmt", "yuv420p", src]);
    const bytes = new Uint8Array(readFileSync(src));
    const read: ReadRange = async (o, n) => bytes.subarray(o, Math.min(bytes.length, o + n));
    const track = (await readVideoTrack(read, bytes.length))!;
    expect(track.samples.length).toBe(90);

    // A file sink like OPFS's: appends, and can write once at a position.
    let file = new Uint8Array(1 << 16);
    let len = 0;
    let at = 0;
    const put = (data: Uint8Array, pos: number) => {
      while (pos + data.length > file.length) {
        const bigger = new Uint8Array(file.length * 2);
        bigger.set(file);
        file = bigger;
      }
      file.set(data, pos);
      at = pos + data.length;
      len = Math.max(len, at);
    };
    const sink: Mp4Sink = {
      async write(d) {
        if (d instanceof Uint8Array) put(d, at);
        else put(d.data, d.position);
      },
    };
    const mux = new Mp4Writer();
    await mux.startStream(sink);
    mux.addVideo(192, 108, 30, track.description);
    for (const s of track.samples) await mux.addVideoChunkStreamed(bytes.slice(s.offset, s.offset + s.size), Math.round(s.pts * 1e6), Math.round(s.dur * 1e6), s.sync);
    const size = await mux.finishStream();
    expect(size).toBe(len);
    const out = path.join(dir, "streamed.mp4");
    writeFileSync(out, file.subarray(0, len));

    // Our own reader (the export's) sees the same frames at the same times.
    const back = (await readVideoTrack(async (o, n) => file.subarray(o, Math.min(len, o + n)), len))!;
    expect(back.samples.length).toBe(track.samples.length);
    back.samples.forEach((s, i) => {
      expect(s.pts).toBeCloseTo(track.samples[i].pts, 4);
      expect(s.sync).toBe(track.samples[i].sync);
      expect(s.size).toBe(track.samples[i].size);
    });
    // ffmpeg decodes every frame without an error.
    const frames = execFileSync(ffprobe.path, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", out]).toString().trim();
    expect(Number(frames)).toBe(90);
    execFileSync(ffmpeg as unknown as string, ["-v", "error", "-xerror", "-i", out, "-f", "null", "-"]);
  });
});
