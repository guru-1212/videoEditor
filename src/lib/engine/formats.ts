import type { AssetKind } from "./types";

export const FORMATS: Record<AssetKind, { exts: string[]; label: string }> = {
  audio: { exts: ["mp3", "wav", "m4a", "aac", "flac"], label: "MP3, WAV, M4A, AAC, FLAC" },
  image: { exts: ["jpg", "jpeg", "png", "webp"], label: "JPG, PNG, WEBP" },
  video: { exts: ["mp4", "mov", "webm", "mkv"], label: "MP4, MOV, WEBM, MKV" },
};

export const MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

export function kindOf(name: string): AssetKind | null {
  const ext = extOf(name);
  for (const [kind, f] of Object.entries(FORMATS) as [AssetKind, { exts: string[] }][]) if (f.exts.includes(ext)) return kind;
  return null;
}

export const ACCEPT = {
  audio: FORMATS.audio.exts.map((e) => `.${e}`).join(","),
  /** Music pickers: a song, or a video whose sound becomes the song. */
  music: [...FORMATS.audio.exts, ...FORMATS.video.exts].map((e) => `.${e}`).join(","),
  image: FORMATS.image.exts.map((e) => `.${e}`).join(","),
  media: [...FORMATS.image.exts, ...FORMATS.video.exts].map((e) => `.${e}`).join(","),
  all: [...FORMATS.image.exts, ...FORMATS.video.exts, ...FORMATS.audio.exts].map((e) => `.${e}`).join(","),
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatTime(sec: number, withFrames = false, fps = 30): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const base = `${m}:${s.toString().padStart(2, "0")}`;
  if (!withFrames) return `${base}.${Math.floor((sec % 1) * 10)}`;
  const f = Math.floor((sec % 1) * fps);
  return `${base}:${f.toString().padStart(2, "0")}`;
}
