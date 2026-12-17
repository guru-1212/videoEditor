/**
 * True in the phone build (`npm run build:mobile`): no server, everything is stored and processed
 * on the device. Set at build time, so the normal server build never loads the phone code.
 */
export const LOCAL_MODE = process.env.NEXT_PUBLIC_LOCAL_MODE === "1";

/** Link to a project in the editor (the phone build has one static editor page). */
export function editorHref(id: string): string {
  return LOCAL_MODE ? `/editor/open?id=${encodeURIComponent(id)}` : `/editor/${id}`;
}

interface AndroidBridge {
  saveStart(name: string, mime: string): string;
  saveChunk(id: string, base64: string): void;
  /** Why the last save failed ("" when it didn't). Missing in older app builds. */
  saveError?(): string;
  saveFinish(id: string): string;
  saveAbort(id: string): void;
  keepScreenOn?(on: boolean): void;
  /** Download a reel from a link (yt-dlp on the phone), to make a template from it. */
  linkStart?(url: string): string;
  /** JSON: { status, progress, message, title, video, audio }. */
  linkStatus?(id: string): string;
  linkCancel?(id: string): void;
  /** Delete the downloaded files. */
  linkCleanup?(id: string): void;
  /** Photos/videos shared from the gallery. JSON: { status, total, copied, skipped, message, files: [{ path, name, mime }] }. */
  sharedStatus?(id: string): string;
  /** Delete the app's copies of the shared files. */
  sharedCleanup?(id: string): void;
}

/** The Android app's bridge (see android/), when running inside it. */
export function androidBridge(): AndroidBridge | null {
  return typeof window !== "undefined" ? ((window as unknown as { ReelStudioAndroid?: AndroidBridge }).ReelStudioAndroid ?? null) : null;
}
