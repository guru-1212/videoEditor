import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const N = 40;
vi.mock("@/lib/local/demux", () => ({
  blobReader: () => async (_: number, size: number) => new Uint8Array(size),
  readVideoTrack: async () => ({ codec: "avc1", description: new Uint8Array(1), codedWidth: 720, codedHeight: 1280, rotation: 0, samples: Array.from({ length: N }, (_, i) => ({ offset: i, size: 1, pts: i / 30, dur: 1 / 30, sync: i % 20 === 0 })) }),
}));
import { FastVideo } from "@/lib/local/fast-video";

/** A hardware decoder: it keeps the last frames back until flush, and has room for only a few that nobody closed yet. */
let ROOM = 4;
class Decoder extends EventTarget {
  static isConfigSupported = async () => ({ supported: true });
  state = "unconfigured";
  decodeQueueSize = 0;
  private queue: number[] = [];
  private alive = 0;
  private flushing: { resolve: () => void; reject: (e: Error) => void } | null = null;
  constructor(private init: { output: (f: unknown) => void }) {
    super();
  }
  configure() {
    this.state = "configured";
  }
  reset() {
    this.queue = [];
    this.flushing?.reject(new Error("AbortError"));
    this.flushing = null;
  }
  close() {
    this.reset();
    this.state = "closed";
  }
  decode(c: { timestamp: number }) {
    this.queue.push(c.timestamp);
    this.pump();
  }
  flush() {
    return new Promise<void>((resolve, reject) => {
      this.flushing = { resolve, reject };
      this.pump();
    });
  }
  private pump() {
    queueMicrotask(() => {
      while (this.alive < ROOM && this.queue.length > (this.flushing ? 0 : 5)) {
        this.alive++;
        let open = true;
        this.init.output({ timestamp: this.queue.shift()!, displayWidth: 720, displayHeight: 1280, close: () => { if (open) { open = false; this.alive--; this.pump(); } } });
      }
      if (this.flushing && !this.queue.length) {
        this.flushing.resolve();
        this.flushing = null;
      }
    });
  }
}

describe("reading a video for the export", () => {
  beforeEach(() => {
    vi.stubGlobal("VideoDecoder", Decoder);
    vi.stubGlobal("VideoFrame", class {});
    vi.stubGlobal("EncodedVideoChunk", class { timestamp: number; constructor(o: { timestamp: number }) { this.timestamp = o.timestamp; } });
  });
  afterEach(() => vi.unstubAllGlobals());

  for (const room of [3, 4, 16])
    it(`reads every frame to the very end when the decoder has room for ${room}`, async () => {
      ROOM = room;
      const v = (await FastVideo.open(new Blob(["x"])))!;
      for (let i = 0; i < N; i++) expect(Math.round((await v.frameAt(i / 30))!.time * 30)).toBe(i);
      // The end again, and back to an earlier place.
      expect(Math.round((await v.frameAt(5))!.time * 30)).toBe(N - 1);
      expect(Math.round((await v.frameAt(0.1))!.time * 30)).toBe(3);
      expect(Math.round((await v.frameAt(1.2))!.time * 30)).toBe(36);
      v.close();
    });
});
