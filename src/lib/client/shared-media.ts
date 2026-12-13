"use client";
/**
 * Photos and videos shared to the Android app from the gallery (Share → Reel Studio). The app
 * copies them (android/…/SharedMedia.kt) and opens the home page with ?shared=<batch>; the user
 * picks a new reel or a project, and the editor opens with &shared=<batch> and imports them like
 * picked files. The copies are deleted once imported.
 */
import { androidBridge } from "@/lib/local/mode";

export interface SharedFile {
  /** Where the page can read it (served by the app). */
  path: string;
  name: string;
  mime: string;
}

export interface SharedStatus {
  status: "copying" | "done" | "error";
  total: number;
  copied: number;
  /** Not photos or videos, unreadable, or over the limit. */
  skipped: number;
  message: string;
  files: SharedFile[];
}

/** The batch id in this page's address (?shared=…), if any. */
export function sharedIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const id = new URLSearchParams(window.location.search).get("shared");
  return id && /^[a-z0-9]{6,32}$/i.test(id) ? id : null;
}

/** Remove ?shared= from the address, so going back or reloading doesn't bring them in again. */
export function forgetSharedInUrl() {
  if (typeof window === "undefined") return;
  const u = new URL(window.location.href);
  if (!u.searchParams.has("shared")) return;
  u.searchParams.delete("shared");
  window.history.replaceState(window.history.state, "", u.pathname + (u.search ? u.search : "") + u.hash);
}

export function sharedStatus(id: string): SharedStatus {
  const bridge = androidBridge();
  if (!bridge?.sharedStatus) return { status: "error", total: 0, copied: 0, skipped: 0, message: "Sharing from the gallery works in the Android app.", files: [] };
  try {
    const s = JSON.parse(bridge.sharedStatus(id) || "{}") as Partial<SharedStatus>;
    return {
      status: s.status === "done" || s.status === "copying" ? s.status : "error",
      total: s.total ?? 0,
      copied: s.copied ?? 0,
      skipped: s.skipped ?? 0,
      message: s.message || "",
      files: Array.isArray(s.files) ? s.files.filter((f) => typeof f?.path === "string" && f.path.startsWith("/shared/")) : [],
    };
  } catch {
    return { status: "error", total: 0, copied: 0, skipped: 0, message: "Couldn't read the shared files.", files: [] };
  }
}

/** Wait until the app has copied the files (big videos take a moment). */
export async function waitForShared(id: string, onProgress?: (s: SharedStatus) => void, signal?: AbortSignal): Promise<SharedStatus> {
  for (;;) {
    if (signal?.aborted) throw new Error("Cancelled");
    const s = sharedStatus(id);
    onProgress?.(s);
    if (s.status !== "copying") return s;
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** The shared files as File objects, ready for the normal import. */
export async function sharedFiles(s: SharedStatus): Promise<File[]> {
  const out: File[] = [];
  for (const f of s.files) {
    const res = await fetch(f.path);
    if (!res.ok) continue;
    const blob = await res.blob();
    out.push(new File([blob], f.name.replace(/^\d+-/, ""), { type: f.mime || blob.type }));
  }
  return out;
}

export function cleanupShared(id: string) {
  androidBridge()?.sharedCleanup?.(id);
}

/** "3 photos and 1 video" from the shared file types. */
export function describeShared(files: { mime: string }[]): string {
  const photos = files.filter((f) => f.mime.startsWith("image/")).length;
  const videos = files.filter((f) => f.mime.startsWith("video/")).length;
  const part = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : "");
  return [part(photos, "photo"), part(videos, "video")].filter(Boolean).join(" and ") || "nothing";
}

/** The editor address with the batch to import. */
export function withShared(href: string, id: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}shared=${encodeURIComponent(id)}`;
}
