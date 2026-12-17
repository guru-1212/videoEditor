"use client";
/**
 * Song helpers shown wherever a song is picked (guided setup › Music, Media & style › Music):
 * listen to the chosen song, save it to the phone, and take the song from an Instagram (or
 * YouTube) link.
 */
import { Download, Link2, Music4, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { extractAudio } from "@/lib/client/extract-audio";
import { downloadLink, findLink, useLinkDownloads } from "@/lib/client/link-download";
import { useEditor } from "@/lib/editor/store";
import type { Asset } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { Button, Progress, TextInput } from "@/components/ui";

const S = () => useEditor.getState();

/** "My song" + "mp3" → "My song.mp3" (keeps a name that already ends in the extension). */
export function songFileName(asset: Pick<Asset, "name" | "ext">): string {
  const ext = (asset.ext || "").replace(/^\./, "").toLowerCase();
  const name = asset.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "song";
  if (!ext || name.toLowerCase().endsWith(`.${ext}`)) return name;
  return `${name}.${ext}`;
}

/** A file name for a song taken from a link: the post's title, or "Instagram song". */
export function linkSongName(title: string): string {
  const t = title.replace(/[\\/:*?"<>|#%{}$!'@`+=]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${t || "Instagram song"}.wav`;
}

/** A playable URL for a stored file. In the phone build the file has to be opened first. */
export function useFileUrl(key: string | undefined): string {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !LOCAL_MODE) return;
    let live = true;
    void import("@/lib/local/opfs").then(({ prepareUrls }) => prepareUrls([key])).then(() => live && setReady(key));
    return () => {
      live = false;
    };
  }, [key]);
  if (!key) return "";
  if (!LOCAL_MODE) return fileUrl(key);
  return ready === key ? fileUrl(key) : "";
}

async function songBlob(asset: Asset): Promise<Blob> {
  const key = asset.files.original;
  if (LOCAL_MODE) {
    const { readFile } = await import("@/lib/local/opfs");
    const f = await readFile(key);
    if (!f) throw new Error("The song file is missing");
    return f;
  }
  const res = await fetch(fileUrl(key));
  if (!res.ok) throw new Error("Couldn't open the song");
  return res.blob();
}

/** Play the chosen song, and save it to the phone (Music › Reel Studio). */
export function SongPlayer({ asset }: { asset: Asset }) {
  const src = useFileUrl(asset.status === "error" ? undefined : asset.files.original);
  const [saving, setSaving] = useState<number | null>(null);

  const save = async () => {
    setSaving(0);
    try {
      const blob = await songBlob(asset);
      const { saveBlob } = await import("@/lib/local/save");
      const mime = asset.mime && asset.mime.startsWith("audio/") ? asset.mime : blob.type || "audio/mpeg";
      const msg = await saveBlob(blob, songFileName(asset), mime, (f) => setSaving(f));
      S().notify(msg === "Download started" ? msg : `${msg}. Find it in your Music or Files app.`, "ok");
    } catch (e) {
      S().notify(`Couldn't save the song: ${(e as Error).message}`, "error");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-2" data-song-player>
      {src ? (
        <audio key={src} src={src} controls preload="metadata" className="h-10 w-full" aria-label={`Listen to ${asset.name}`} />
      ) : (
        <p className="text-xs text-muted">{asset.status === "error" ? "This song couldn’t be read." : "Getting the song ready…"}</p>
      )}
      <Button size="sm" variant="ghost" className="w-full" icon={<Download size={13} />} disabled={saving !== null || asset.status === "error"} onClick={() => void save()} data-song-save>
        {saving === null ? "Save song to phone" : `Saving… ${Math.round(saving * 100)}%`}
      </Button>
    </div>
  );
}

/**
 * Paste an Instagram (or YouTube) link: the app downloads the reel, keeps only its sound and uses
 * it as the song. Works in the Android app.
 */
export function SongFromLink({ compact = false }: { compact?: boolean }) {
  const available = useLinkDownloads();
  const [open, setOpen] = useState(!compact);
  const [link, setLink] = useState("");
  const [state, setState] = useState<{ working: boolean; progress: number; message: string; error: string }>({ working: false, progress: 0, message: "", error: "" });
  const abort = useRef<AbortController | null>(null);
  const url = findLink(link);

  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    if (!url) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    const step = (progress: number, message: string) => setState({ working: true, progress, message, error: "" });
    step(0, "Starting");
    try {
      const r = await downloadLink(url, (f, m) => step(f * 0.75, m), ctrl.signal);
      try {
        step(0.8, "Taking out the music");
        // The site may send the sound as its own file; otherwise it comes from the video.
        const song = await extractAudio(r.audio ?? r.video, "song.mp4");
        if (ctrl.signal.aborted) throw new Error("Cancelled");
        const file = new File([song], linkSongName(r.title), { type: "audio/wav" });
        step(0.9, "Adding the song");
        const added = await S().upload([file], { asMusic: true, addToProject: false, folder: "Downloaded" });
        if (!added.some((a) => a.kind === "audio")) throw new Error("Couldn't add the song.");
      } finally {
        r.cleanup();
      }
      setLink("");
      setState({ working: false, progress: 1, message: "", error: "" });
      S().notify("Song added from the link", "ok");
      if (compact) setOpen(false);
    } catch (e) {
      const m = (e as Error).message;
      setState({ working: false, progress: 0, message: "", error: m === "Cancelled" ? "" : m });
    } finally {
      abort.current = null;
    }
  };

  if (!open)
    return (
      <Button size="sm" variant="ghost" className="w-full" icon={<Link2 size={13} />} onClick={() => setOpen(true)} data-song-link-open>
        Song from an Instagram link
      </Button>
    );

  return (
    <div className="space-y-2 rounded-lg border border-line p-2.5" data-song-link>
      <div className="flex items-center gap-2 text-xs font-medium">
        <Music4 size={13} className="text-audio" /> Take the song from an Instagram link
        {compact && !state.working && (
          <button type="button" aria-label="Close" className="ml-auto text-faint hover:text-fg" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        )}
      </div>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Link2 size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <TextInput
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && url && available && !state.working) void run();
            }}
            placeholder="Paste a reel link"
            className="h-9 pl-8 text-base sm:text-sm"
            disabled={state.working}
            inputMode="url"
            aria-label="Instagram reel link"
            data-song-link-url
          />
        </div>
        {state.working ? (
          <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        ) : (
          <Button size="sm" variant="primary" disabled={!available || !url} onClick={() => void run()} data-song-link-go>
            Get song
          </Button>
        )}
      </div>
      {link && !url && <p className="text-xs text-bad">That doesn’t look like a link.</p>}
      {state.working && (
        <div className="space-y-1">
          <Progress value={state.progress} />
          <p className="text-xs text-muted">{state.message}</p>
        </div>
      )}
      {state.error && <p className="rounded-md bg-bad/10 p-2 text-xs text-bad">{state.error}</p>}
      <p className="text-[11px] text-faint">
        {available ? "Only the music is kept. Use songs you have the right to use; private reels can’t be opened." : "This works in the Android app. Here, pick a song file instead."}
      </p>
    </div>
  );
}
