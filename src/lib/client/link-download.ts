"use client";
/**
 * Get a reference reel from a YouTube / Instagram link. Only the Android app can (it runs yt-dlp
 * on the phone, see android/…/LinkDownloads.kt); a web browser can't download from those sites.
 * The files are only measured, then deleted.
 */
import { useSyncExternalStore } from "react";
import { androidBridge } from "@/lib/local/mode";

export function linkDownloadAvailable(): boolean {
  return typeof androidBridge()?.linkStart === "function";
}

const noSubscribe = () => () => {};
/** True in the Android app (false while pre-rendering). */
export function useLinkDownloads(): boolean {
  return useSyncExternalStore(noSubscribe, linkDownloadAvailable, () => false);
}

/** The first web link in shared text ("Watch this! https://youtube.com/shorts/…"). */
export function findLink(text: string): string | null {
  const m = /https?:\/\/[^\s<>"']+/i.exec(text.trim());
  return m ? m[0].replace(/[).,!?]+$/, "") : null;
}

interface LinkStatus {
  status: "starting" | "downloading" | "updating" | "done" | "error" | "canceled";
  progress: number;
  message: string;
  title: string;
  video: string | null;
  audio: string | null;
}

export interface LinkVideo {
  video: Blob;
  /** The sound, when the site gives it as a separate file. */
  audio: Blob | null;
  title: string;
  /** Delete the downloaded files from the phone. */
  cleanup: () => void;
}

export async function downloadLink(url: string, onProgress: (fraction: number, message: string) => void, signal: AbortSignal): Promise<LinkVideo> {
  const bridge = androidBridge();
  if (!bridge?.linkStart || !bridge.linkStatus) throw new Error("Links work in the Android app. Here, pick the video file instead.");
  const id = bridge.linkStart(url);
  if (!id) throw new Error("Couldn't start the download.");
  const cleanup = () => bridge.linkCleanup?.(id);
  const onAbort = () => bridge.linkCancel?.(id);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw new Error("Cancelled");
      const s = JSON.parse(bridge.linkStatus(id) || "{}") as Partial<LinkStatus>;
      if (s.status === "done" && s.video) {
        onProgress(1, "Downloaded");
        const get = async (path: string) => {
          const res = await fetch(path);
          if (!res.ok) throw new Error("Couldn't open the downloaded video.");
          return res.blob();
        };
        const [video, audio] = await Promise.all([get(s.video), s.audio ? get(s.audio) : Promise.resolve(null)]);
        return { video, audio, title: s.title ?? "", cleanup };
      }
      if (s.status === "error") throw new Error(s.message || "Couldn't download this link.");
      if (s.status === "canceled") throw new Error("Cancelled");
      onProgress(s.progress ?? 0, s.message || (s.status === "downloading" ? "Downloading the video" : "Getting ready"));
      await new Promise((r) => setTimeout(r, 400));
    }
  } catch (e) {
    cleanup();
    throw e;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
