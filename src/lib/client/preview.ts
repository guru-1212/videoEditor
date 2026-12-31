"use client";
/**
 * Browser side of the shared renderer: canvas surfaces, decoded media for `renderFrame`, and
 * keeping <video>/<audio> elements in sync with the timeline clock during playback and scrubbing.
 */
import { SurfacePool, makeNoiseTile, type Surface, type SurfaceFactory } from "@/lib/engine/canvas";
import type { FrameSource, RenderEnv } from "@/lib/engine/compositor";
import { clipPhotos } from "@/lib/engine/beat-steps-story";
import { quietParts, songLevel } from "@/lib/engine/duck";
import { sourceTimeAt, valueAt } from "@/lib/engine/keyframes";
import type { Asset, Clip, Project } from "@/lib/engine/types";
import { fileUrl } from "./api";
import { loadSegmenter, loadWholeFinder, MaskCache, segmenterReady, wholeFinderReady } from "./segmenter";

export const browserFactory: SurfaceFactory = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  return { canvas, ctx, width, height };
};

export function wrapCanvas(canvas: HTMLCanvasElement): Surface {
  return { canvas, ctx: canvas.getContext("2d")!, width: canvas.width, height: canvas.height };
}

interface VideoSlot {
  el: HTMLVideoElement;
  assetId: string;
  ready: boolean;
  lastUsed: number;
  seeking: boolean;
  /** The media time of the frame the element is showing now (from its own frame callback; currentTime can be a frame or two off). */
  shown?: number;
}

interface AudioSlot {
  el: HTMLAudioElement;
  assetId: string;
  /** The file it plays. */
  key: string;
  lastUsed: number;
}

const LOOKAHEAD = 2; // seconds: start loading clips this long before they appear

function trackAudible(project: Project, trackId: string): boolean {
  const tr = project.tracks.find((t) => t.id === trackId);
  if (!tr || tr.muted) return false;
  const audioTracks = project.tracks.filter((t) => t.kind === "audio");
  if (tr.kind === "audio" && audioTracks.some((t) => t.solo) && !tr.solo) return false;
  return true;
}

/** The sound file a clip plays by itself: a song, a recording, or a cleaned voice. Null = the video's own sound. */
function soundKey(c: Clip, a: Asset | undefined): string | null {
  if (!a) return null;
  if (c.voice && a.files.voice) return a.files.voice;
  return c.type === "audio" ? a.files.original : null;
}

function fadeGain(c: Clip, lt: number): number {
  let g = 1;
  if (c.fadeIn > 0 && lt < c.fadeIn) g *= Math.max(0, lt / c.fadeIn);
  if (c.fadeOut > 0 && lt > c.duration - c.fadeOut) g *= Math.max(0, (c.duration - lt) / c.fadeOut);
  return g;
}

/**
 * Owns decoded images and one media element per visible clip. `onChange` fires whenever new
 * pixels become available (an image loaded, a seek finished) so a paused preview can redraw.
 */
export class PreviewMedia {
  private images = new Map<string, { img: HTMLImageElement; ok: boolean }>();
  private videos = new Map<string, VideoSlot>();
  private audios = new Map<string, AudioSlot>();
  private frameTick = 0;
  onChange: () => void = () => {};
  readonly pool = new SurfacePool(browserFactory, 2, 2);
  private noise: Surface | null = null;
  assets: Record<string, Asset> = {};
  masterVolume = 1;
  /** Preview playback speed multiplier, applied on top of each clip's own speed. */
  rate = 1;

  configure(o: { assets?: Record<string, Asset>; volume?: number; rate?: number; onChange?: () => void }) {
    if (o.rate !== undefined) this.rate = o.rate;
    if (o.assets) this.assets = o.assets;
    if (o.volume !== undefined) this.masterVolume = o.volume;
    if (o.onChange) this.onChange = o.onChange;
  }

  /** No video is in the middle of a seek (so a paused preview shows the frames it asked for). */
  settled(): boolean {
    for (const v of this.videos.values()) if (v.seeking || (!v.ready && v.el.readyState < 2)) return false;
    return true;
  }

  env(W: number, H: number): RenderEnv {
    this.pool.resize(W, H);
    if (!this.noise) this.noise = makeNoiseTile(browserFactory, 128, 7);
    return {
      pool: this.pool,
      factory: browserFactory,
      assets: this.assets,
      noise: this.noise,
      quality: "preview",
      getFrame: (clip, asset, t) => this.getFrame(clip, asset, t),
      getMask: (clip, asset, t, src, whole) => this.getMask(clip, asset, t, src, whole),
    };
  }

  private masks = new MaskCache(browserFactory);
  private maskAsked = false;
  private wholeAsked = false;
  /** The last mask of each playing video, and when the next one may be looked for. */
  private lastMasks = new Map<string, { mask: Surface | null; next: number }>();

  /** The person in this frame (photos once, video frames as they come); starts the finder if needed. */
  getMask(clip: Clip, asset: Asset, sourceTime: number, src: FrameSource, whole = false): CanvasImageSource | null {
    if (whole && !wholeFinderReady() && !this.wholeAsked) {
      this.wholeAsked = true;
      void loadWholeFinder().then((ok) => ok && this.onChange());
    }
    const size = whole ? { width: src.width, height: src.height, side: asset.kind === "image" ? 1280 : 800 } : undefined;
    if (!segmenterReady()) {
      if (!this.maskAsked) {
        // The project uses a cut-out: load the person finder (from the phone's cache once downloaded).
        this.maskAsked = true;
        void loadSegmenter().then((ok) => ok && this.onChange());
      }
      return null;
    }
    if (asset.kind === "image") return this.masks.photo(`${asset.id}:${asset.files.preview ?? asset.files.original}`, src.image, size)?.canvas ?? null;
    if (asset.kind === "video") {
      const el = src.image as HTMLVideoElement;
      // While a seek is under way the element still shows the old frame: key by what it shows.
      const shown = typeof el.currentTime === "number" ? el.currentTime : sourceTime;
      const key = `${clip.id}:${Math.round(shown * 30)}`;
      if (!whole || el.paused) return this.masks.frame(key, src.image, size)?.canvas ?? null;
      // While it plays: the quick finder, and no more often than leaves time for the picture.
      const last = this.lastMasks.get(clip.id);
      const t0 = performance.now();
      if (last && t0 < last.next) return last.mask?.canvas ?? null;
      const mask = this.masks.frame(key, src.image, { ...size!, side: 560, quick: true });
      const took = performance.now() - t0;
      this.lastMasks.set(clip.id, { mask, next: t0 + took + (took > 12 ? took * 1.2 : 0) });
      return mask?.canvas ?? null;
    }
    return null;
  }

  private image(asset: Asset): HTMLImageElement | null {
    let e = this.images.get(asset.id);
    const src = fileUrl(asset.files.preview || asset.files.original);
    if (!e || (e.img.dataset.src !== src)) {
      const img = new Image();
      img.decoding = "async";
      img.dataset.src = src;
      e = { img, ok: false };
      const entry = e;
      img.onload = () => {
        entry.ok = true;
        this.onChange();
      };
      img.src = src;
      this.images.set(asset.id, e);
    }
    return e.ok ? e.img : null;
  }

  private video(clip: Clip, asset: Asset): VideoSlot {
    let v = this.videos.get(clip.id);
    if (v && v.assetId !== asset.id) {
      this.dropVideo(clip.id);
      v = undefined;
    }
    if (!v) {
      const el = document.createElement("video");
      el.preload = "auto";
      el.playsInline = true;
      el.muted = true;
      el.crossOrigin = "anonymous";
      el.src = fileUrl(asset.files.preview || asset.files.original);
      const slot: VideoSlot = { el, assetId: asset.id, ready: false, lastUsed: performance.now(), seeking: false };
      el.addEventListener("loadeddata", () => {
        slot.ready = true;
        this.onChange();
      });
      el.addEventListener("seeked", () => {
        slot.seeking = false;
        this.onChange();
      });
      if ("requestVideoFrameCallback" in el) {
        const watch = (_now: number, meta: VideoFrameCallbackMetadata) => {
          slot.shown = meta.mediaTime;
          if (this.videos.get(clip.id) === slot) el.requestVideoFrameCallback(watch);
        };
        el.requestVideoFrameCallback(watch);
      }
      this.videos.set(clip.id, slot);
      v = slot;
    }
    v.lastUsed = performance.now();
    return v;
  }

  getFrame(clip: Clip, asset: Asset, sourceTime: number): FrameSource | null {
    if (asset.kind === "image") {
      const img = this.image(asset);
      return img ? { image: img, width: img.naturalWidth, height: img.naturalHeight } : null;
    }
    if (asset.kind === "video") {
      const v = this.video(clip, asset);
      if (!v.ready || v.el.readyState < 2) return null;
      if (!v.el.paused || v.seeking) return { image: v.el, width: v.el.videoWidth, height: v.el.videoHeight, time: v.shown ?? v.el.currentTime };
      // Paused: make sure the displayed frame matches the requested time.
      const dur = v.el.duration || asset.duration || 0;
      const want = Math.max(0, Math.min(sourceTime, Math.max(0, dur - 0.04)));
      if (Math.abs(v.el.currentTime - want) > 0.02) {
        v.seeking = true;
        v.el.currentTime = want;
      }
      return { image: v.el, width: v.el.videoWidth, height: v.el.videoHeight, time: v.shown ?? v.el.currentTime };
    }
    return null;
  }

  /** Preload what's needed around t (images, upcoming videos). */
  preload(project: Project, t: number) {
    for (const c of project.clips) {
      // An effect can have a picture too (a photo on the falling ball).
      if ((c.type !== "media" && c.type !== "fx") || c.start > t + LOOKAHEAD || c.start + c.duration < t - 0.5) continue;
      for (const id of clipPhotos(c)) {
        const a = this.assets[id];
        if (!a) continue;
        if (a.kind === "image") this.image(a);
        else if (a.kind === "video" && c.type === "media") this.video(c, a);
      }
    }
  }

  /**
   * Called every animation frame. While playing, media elements play along with the clock
   * and are corrected when they drift; while paused, they are paused (frames come via seeks).
   */
  sync(project: Project, t: number, playing: boolean) {
    this.frameTick++;
    this.preload(project, t);
    const now = performance.now();

    for (const c of project.clips) {
      if (c.type !== "media" || !c.assetId) continue;
      const slot = this.videos.get(c.id);
      if (!slot) continue;
      const lt = t - c.start;
      const active = lt >= -0.05 && lt < c.duration;
      const el = slot.el;
      if (!active || !playing) {
        if (!el.paused) el.pause();
        if (!active && lt < 0 && lt > -LOOKAHEAD && slot.ready && !slot.seeking) {
          // cue the first frame so the cut is instant
          const want = c.sourceIn;
          if (Math.abs(el.currentTime - want) > 0.05) {
            slot.seeking = true;
            el.currentTime = want;
          }
        }
        continue;
      }
      const a = this.assets[c.assetId];
      const want = sourceTimeAt(c, Math.max(0, lt));
      const speed = Math.max(0.0625, Math.min(16, valueAt(c, "speed", Math.max(0, lt)) * this.rate));
      // The cleaned voice plays from its own file (below); the video's sound stays off then.
      const audible = trackAudible(project, c.trackId) && !!a?.hasAudio && c.volume > 0.001 && !soundKey(c, a);
      el.muted = !audible;
      if (audible) el.volume = Math.max(0, Math.min(1, c.volume * fadeGain(c, lt) * this.masterVolume));
      if (Math.abs(el.playbackRate - speed) > 0.01) el.playbackRate = speed;
      if (Math.abs(el.currentTime - want) > 0.25 && !slot.seeking) {
        slot.seeking = true;
        el.currentTime = want;
      }
      if (el.paused) void el.play().catch(() => {});
    }

    const quiet = quietParts(project.clips);
    for (const c of project.clips) {
      const a = c.assetId ? this.assets[c.assetId] : undefined;
      const key = soundKey(c, a);
      let slot = this.audios.get(c.id);
      if (slot && slot.key !== key) {
        // Cleaned voice switched on or off, or just made: the other file from here on.
        slot.el.pause();
        slot.el.removeAttribute("src");
        this.audios.delete(c.id);
        slot = undefined;
      }
      if (!a || !key) continue;
      const lt = t - c.start;
      const active = playing && lt >= 0 && lt < c.duration && trackAudible(project, c.trackId) && c.volume > 0.001;
      if (!slot && (active || (lt > -LOOKAHEAD && lt < c.duration))) {
        const el = new Audio();
        el.preload = "auto";
        el.src = fileUrl(key);
        slot = { el, assetId: a.id, key, lastUsed: now };
        this.audios.set(c.id, slot);
      }
      if (!slot) continue;
      slot.lastUsed = now;
      const el = slot.el;
      if (!active) {
        if (!el.paused) el.pause();
        // Waiting for its turn: at its first moment already, so what was trimmed off isn't heard.
        if (lt < 0 && el.readyState > 0 && !el.seeking && Math.abs(el.currentTime - c.sourceIn) > 0.03) el.currentTime = c.sourceIn;
        continue;
      }
      const want = sourceTimeAt(c, lt);
      el.volume = Math.max(0, Math.min(1, c.volume * fadeGain(c, lt) * (c.type === "audio" ? songLevel(quiet, t) : 1) * this.masterVolume));
      const speed = Math.max(0.0625, Math.min(16, valueAt(c, "speed", lt) * this.rate));
      if (Math.abs(el.playbackRate - speed) > 0.01) el.playbackRate = speed;
      // The playback clock follows the music (see masterTime), so a gap here means a scrub or a
      // second audio clip; small drift is left alone because every seek is an audible skip.
      if (Math.abs(el.currentTime - want) > (el.paused ? 0.08 : 0.3)) el.currentTime = want;
      if (el.paused) void el.play().catch(() => {});
    }

    // Free elements for clips that are far away or gone (every ~2 s).
    if (this.frameTick % 120 === 0) this.gc(project, t);
  }

  /**
   * Timeline time taken from the playing music, or null. While playing, the preview clock
   * follows the audio element instead of the frame timer: a slow frame then delays the
   * pictures a little instead of forcing the music to seek (which is heard as a short cut).
   */
  masterTime(project: Project, t: number, tolerance = 1): number | null {
    for (const c of project.clips) {
      if (!c.assetId || !soundKey(c, this.assets[c.assetId])) continue;
      if (t < c.start || t >= c.start + c.duration) continue;
      if (!trackAudible(project, c.trackId) || c.volume <= 0.001) continue;
      if (c.keyframes.speed?.length || c.speed <= 0) continue;
      const el = this.audios.get(c.id)?.el;
      if (!el || el.paused || el.seeking || el.readyState < 3) continue;
      const tl = c.start + (el.currentTime - c.sourceIn) / c.speed;
      if (Math.abs(tl - t) < tolerance) return Math.max(c.start, Math.min(tl, c.start + c.duration));
    }
    return null;
  }

  pauseAll() {
    for (const v of this.videos.values()) if (!v.el.paused) v.el.pause();
    for (const a of this.audios.values()) if (!a.el.paused) a.el.pause();
  }

  /** Only the songs and recordings; videos go on. */
  pauseSounds() {
    for (const a of this.audios.values()) if (!a.el.paused) a.el.pause();
  }

  private gc(project: Project, t: number) {
    const keep = new Set(project.clips.filter((c) => c.start <= t + LOOKAHEAD * 2 && c.start + c.duration >= t - 2).map((c) => c.id));
    for (const id of [...this.videos.keys()]) if (!keep.has(id)) this.dropVideo(id);
    for (const [id, a] of [...this.audios]) {
      if (!keep.has(id)) {
        a.el.pause();
        a.el.removeAttribute("src");
        a.el.load();
        this.audios.delete(id);
      }
    }
  }

  private dropVideo(id: string) {
    const v = this.videos.get(id);
    if (!v) return;
    v.el.pause();
    v.el.removeAttribute("src");
    v.el.load();
    this.videos.delete(id);
  }

  dispose() {
    for (const id of [...this.videos.keys()]) this.dropVideo(id);
    for (const a of this.audios.values()) {
      a.el.pause();
      a.el.removeAttribute("src");
    }
    this.audios.clear();
    this.images.clear();
    this.masks.clear();
    this.lastMasks.clear();
  }
}
