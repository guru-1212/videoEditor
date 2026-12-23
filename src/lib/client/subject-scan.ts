"use client";
/**
 * Look for the person in the user's own footage (a couple of times a second for videos, once for
 * photos), so a reference reel's shots can be filled with the footage that looks like them. The
 * result is kept with the video or photo, so each is looked at once.
 */
import { SUBJECTS_VERSION, type FootageSubjects, type SubjectSample } from "@/lib/engine/shot-look";
import type { Asset } from "@/lib/engine/types";
import { FastVideo } from "@/lib/local/fast-video";
import { closeVideo, openVideo, seekVideo } from "@/lib/local/media";
import { LOCAL_MODE } from "@/lib/local/mode";
import { prepareUrls, readFile } from "@/lib/local/opfs";
import { fileUrl } from "./api";
import { loadPose, sampleAt } from "./pose";

/** Moments looked at per second of video, and at most per video. */
const PER_SECOND = 2;
const MOST = 120;

function momentsOf(duration: number): number[] {
  const n = Math.max(4, Math.min(MOST, Math.round(duration * PER_SECOND)));
  const step = duration / n;
  return Array.from({ length: n }, (_, i) => Math.round((i + 0.5) * step * 1000) / 1000);
}

async function openImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return img;
}

/** The person in a photo or video, measured now. Throws when the pose finder can't run here. */
export async function measureSubjects(asset: Asset, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<FootageSubjects> {
  if (!(await loadPose())) throw new Error("The person finder couldn't start on this device.");
  const stop = () => {
    if (signal.aborted) throw new Error("Cancelled");
  };
  const key = asset.files.preview || asset.files.original;
  if (asset.kind !== "video") {
    if (LOCAL_MODE) await prepareUrls([key]);
    const img = await openImage(fileUrl(key));
    onProgress(1);
    return { v: SUBJECTS_VERSION, samples: [sampleAt(0, img, img.naturalWidth, img.naturalHeight)] };
  }
  const duration = asset.duration ?? 0;
  if (!(duration > 0)) return { v: SUBJECTS_VERSION, samples: [] };
  const times = momentsOf(duration);
  const samples: SubjectSample[] = [];
  const add = (t: number, image: CanvasImageSource, w: number, h: number) => {
    samples.push(sampleAt(t, image, w, h, samples[samples.length - 1]));
    onProgress(samples.length / times.length);
  };

  // Quick way on the phone: its video decoder reads the video once, in order (as the export does).
  if (LOCAL_MODE) {
    const file = await readFile(asset.files.original).catch(() => null);
    const fv = file ? await FastVideo.open(file).catch(() => null) : null;
    if (fv) {
      try {
        for (const t of times) {
          stop();
          const f = await fv.frameAt(t);
          if (!f) throw new Error("no frame");
          add(t, f.image, f.width, f.height);
        }
        return { v: SUBJECTS_VERSION, samples };
      } catch (e) {
        if (signal.aborted) throw e;
        console.warn("[subjects] fast reading stopped, using the slower way:", asset.name, e);
        samples.length = 0;
      } finally {
        fv.close();
      }
    }
  }
  if (LOCAL_MODE) await prepareUrls([key]);
  const v = await openVideo(fileUrl(key));
  try {
    for (const t of times) {
      stop();
      await seekVideo(v, t);
      add(t, v, v.videoWidth, v.videoHeight);
    }
  } finally {
    closeVideo(v);
  }
  return { v: SUBJECTS_VERSION, samples };
}
