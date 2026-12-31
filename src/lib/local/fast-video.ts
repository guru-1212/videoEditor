/**
 * Fast video frames for the export: the phone's hardware decoder (WebCodecs) decodes a video
 * once, in order, instead of a <video> element jumping to every single frame (each jump decodes
 * again from the last keyframe, up to a couple of seconds of video, for every frame of the reel).
 *
 * One FastVideo per clip on the timeline. Going forward (the usual case) just decodes on; going
 * back, or far ahead, starts again from the keyframe before the frame wanted. Anything it can't
 * do throws or returns null, and the export reads that clip the old way.
 */
import { blobReader, readVideoTrack, type ReadRange, type Sample, type VideoTrack } from "./demux";

export interface FastFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
  /** Source seconds of this frame. */
  time: number;
}

/** The video track of a file, read once per video and shared by its clips. */
const tracks = new WeakMap<Blob, Promise<{ track: VideoTrack; config: VideoDecoderConfig } | null>>();

async function supportedConfig(track: VideoTrack): Promise<VideoDecoderConfig | null> {
  for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
    const cfg: VideoDecoderConfig = { codec: track.codec, description: track.description, codedWidth: track.codedWidth, codedHeight: track.codedHeight, hardwareAcceleration };
    const r = await VideoDecoder.isConfigSupported(cfg).catch(() => null);
    if (r?.supported) return cfg;
  }
  return null;
}

function trackOf(file: Blob) {
  let p = tracks.get(file);
  if (!p) {
    p = (async () => {
      const track = await readVideoTrack(blobReader(file, 1024 * 1024), file.size).catch(() => null);
      if (!track) return null;
      const config = await supportedConfig(track);
      return config ? { track, config } : null;
    })();
    tracks.set(file, p);
  }
  return p;
}

const us = (sec: number) => Math.round(sec * 1e6);

/**
 * The end of a file: the decoder is told no more is coming and hands back all its last frames at
 * once. Decoders take turns at that (it happens once per clip, so the wait is tiny), which keeps
 * the number of big frames alive at one moment down. One that is slow doesn't hold up the others for long.
 */
const TURN_MS = 1500;
let flushing: Promise<unknown> = Promise.resolve();
function oneFlushAtATime(flush: () => Promise<void>): Promise<void> {
  const run = Promise.race([flushing, new Promise((r) => setTimeout(r, TURN_MS))]).then(flush);
  flushing = run.catch(() => undefined);
  return run;
}

export class FastVideo {
  private decoder: VideoDecoder | null = null;
  private readonly read: ReadRange;
  /** Sample indexes sorted by when they are shown. */
  private readonly shown: number[];
  /** Next sample (decode order) to send to the decoder. */
  private next = 0;
  /** The decoder was told that no more is coming, and it has handed back everything. */
  private flushed = false;
  private emptied = false;
  /** Counts the restarts, so the end of an earlier run is not taken for this one's. */
  private run = 0;
  private out: VideoFrame[] = [];
  private current: VideoFrame | null = null;
  private failure: Error | null = null;
  private wake: (() => void) | null = null;
  private turned: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  private readonly ahead: number;

  private constructor(
    private readonly track: VideoTrack,
    private readonly config: VideoDecoderConfig,
    file: Blob,
  ) {
    this.read = blobReader(file);
    this.shown = track.samples.map((_, i) => i).sort((a, b) => track.samples[a].pts - track.samples[b].pts);
    // How many frames to send the decoder ahead: fewer for 4K, where each one is big.
    this.ahead = track.codedWidth * track.codedHeight > 2560 * 1440 ? 2 : 6;
  }

  /** A fast reader for this file, or null when the phone can't decode it this way. */
  static async open(file: Blob): Promise<FastVideo | null> {
    if (typeof VideoDecoder === "undefined" || typeof VideoFrame === "undefined") return null;
    const t = await trackOf(file);
    return t ? new FastVideo(t.track, t.config, file) : null;
  }

  /** When each frame is shown (source seconds), in order. */
  get frameTimes(): number[] {
    return this.shown.map((i) => this.track.samples[i].pts);
  }

  /** The frame shown at source time `t` (seconds), decoded and ready to draw. */
  async frameAt(t: number): Promise<FastFrame | null> {
    const s = this.track.samples;
    // The last frame shown at or before t (the first one when t is before it).
    let lo = 0;
    let hi = this.shown.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[this.shown[mid]].pts <= t + 1e-4) lo = mid;
      else hi = mid - 1;
    }
    const want = this.shown[lo];
    const wantUs = us(s[want].pts);
    if (this.current && this.current.timestamp === wantUs) return this.frame(this.current);

    // Decode on from where we are, or start again at the keyframe before it.
    let key = want;
    while (key > 0 && !s[key].sync) key--;
    const behind = this.current && this.current.timestamp > wantUs;
    // At the end of the file the decoder has been flushed: the last frames are all waiting in
    // `out`, so take them from there instead of decoding the whole last second again for each one.
    const waiting = this.flushed && this.out.some((f) => f.timestamp === wantUs);
    if (!this.decoder || behind || this.next <= key || (this.emptied && !waiting)) this.restart(key);

    let restarts = 0;
    for (let guard = 0; guard < 100_000; guard++) {
      if (this.failure) throw this.failure;
      // Frames before the one wanted are done with.
      while (this.out.length && this.out[0].timestamp < wantUs) this.out.shift()!.close();
      if (this.out.length && this.out[0].timestamp === wantUs) {
        this.current?.close();
        this.current = this.out.shift()!;
        return this.frame(this.current);
      }
      if (this.out.length && this.out[0].timestamp > wantUs) {
        // Already past it (shouldn't happen): start again at its keyframe, but not forever.
        if (++restarts > 3) throw new Error("The video decoder skipped a frame");
        this.restart(key);
        continue;
      }
      const dec = this.decoder!;
      if (this.next < s.length && dec.decodeQueueSize < this.ahead) {
        await this.feed(this.next++);
        continue;
      }
      if (this.next >= s.length && !this.flushed) {
        this.flushed = true;
        // Not awaited: a hardware decoder has room for only a few frames, and may finish only while we use them up.
        const run = this.run;
        oneFlushAtATime(async () => {
          if (run === this.run) await dec.flush();
        }).then(
          () => {
            if (run !== this.run) return;
            this.emptied = true;
            this.poke();
          },
          (e) => {
            if (run !== this.run) return;
            this.failure ??= e instanceof Error ? e : new Error(String(e));
            this.poke();
          },
        );
        continue;
      }
      if (this.emptied) return this.current ? this.frame(this.current) : null;
      await this.waitForOutput();
    }
    throw new Error("The video decoder stopped answering");
  }

  close() {
    this.run++;
    this.current?.close();
    this.current = null;
    for (const f of this.out) f.close();
    this.out = [];
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    this.decoder = null;
  }

  private restart(key: number) {
    this.run++;
    for (const f of this.out) f.close();
    this.out = [];
    if (!this.decoder || this.decoder.state === "closed") {
      this.decoder = new VideoDecoder({
        output: (f) => {
          // Shown in order of time.
          let i = this.out.length;
          while (i > 0 && this.out[i - 1].timestamp > f.timestamp) i--;
          this.out.splice(i, 0, f);
          this.poke();
        },
        error: (e) => {
          this.failure = e instanceof Error ? e : new Error(String(e));
          this.poke();
        },
      });
      this.decoder.addEventListener("dequeue", () => this.poke());
    } else this.decoder.reset();
    this.decoder.configure(this.config);
    this.next = key;
    this.flushed = false;
    this.emptied = false;
  }

  private async feed(i: number) {
    const smp: Sample = this.track.samples[i];
    const data = await this.read(smp.offset, smp.size);
    if (data.length !== smp.size) throw new Error("Couldn't read the video file");
    this.decoder!.decode(new EncodedVideoChunk({ type: smp.sync ? "key" : "delta", timestamp: us(smp.pts), duration: us(smp.dur), data }));
  }

  private poke() {
    const w = this.wake;
    this.wake = null;
    w?.();
  }

  private waitForOutput(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.wake = null;
        reject(new Error("The video decoder took too long"));
      }, 10_000);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  /** The decoded frame turned upright (phones film sideways and say so in the file). */
  private frame(f: VideoFrame): FastFrame {
    const time = f.timestamp / 1e6;
    const w = f.displayWidth;
    const h = f.displayHeight;
    const r = this.track.rotation;
    if (!r) return { image: f, width: w, height: h, time };
    const W = r === 180 ? w : h;
    const H = r === 180 ? h : w;
    if (!this.turned || this.turned.canvas.width !== W || this.turned.canvas.height !== H) {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      this.turned = { canvas, ctx: canvas.getContext("2d")! };
    }
    const { ctx } = this.turned;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(W / 2, H / 2);
    ctx.rotate((r * Math.PI) / 180);
    ctx.drawImage(f, -w / 2, -h / 2, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { image: this.turned.canvas, width: W, height: H, time };
  }
}
