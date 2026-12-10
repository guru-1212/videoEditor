"use client";
import { Check, Download, Link2 } from "lucide-react";
import { useRef, useState } from "react";
import { uploadFile } from "@/lib/client/api";
import { extractAudio } from "@/lib/client/extract-audio";
import { downloadLink, findLink, useLinkDownloads } from "@/lib/client/link-download";
import { Button, Modal, Progress, TextInput, Toggle } from "@/components/ui";

const FOLDER = "Downloaded";
const VIDEO_EXT: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-matroska": "mkv" };

/** A file name from the post's title ("Instagram reel" when there is none). */
function baseName(title: string): string {
  const t = title.replace(/[\\/:*?"<>|#%{}$!'@`+=]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return t || "Instagram reel";
}

interface Options {
  library: boolean;
  sound: boolean;
  gallery: boolean;
  music: boolean;
}

/**
 * Download a reel from an Instagram (or YouTube) link: add it to the library, take its sound as
 * a song, and/or save it to the gallery. The download itself runs in the Android app (yt-dlp).
 */
export function LinkDownloadDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (o: boolean) => void; onAdded: () => void }) {
  const available = useLinkDownloads();
  const [link, setLink] = useState("");
  const [opts, setOpts] = useState<Options>({ library: true, sound: true, gallery: true, music: false });
  const [state, setState] = useState<{ phase: "idle" | "working" | "done" | "error"; progress: number; message: string; results: string[] }>({
    phase: "idle",
    progress: 0,
    message: "",
    results: [],
  });
  const abort = useRef<AbortController | null>(null);
  const url = findLink(link);
  const working = state.phase === "working";
  const nothing = !opts.library && !opts.sound && !opts.gallery && !opts.music;

  const step = (progress: number, message: string) => setState((s) => ({ ...s, progress, message }));

  const run = async () => {
    if (!url) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    const results: string[] = [];
    setState({ phase: "working", progress: 0, message: "Starting", results });
    try {
      const r = await downloadLink(url, (f, m) => step(f * 0.6, m), ctrl.signal);
      try {
        const base = baseName(r.title);
        const type = r.video.type && r.video.type.startsWith("video/") ? r.video.type : "video/mp4";
        const video = new File([r.video], `${base}.${VIDEO_EXT[type] ?? "mp4"}`, { type });
        if (opts.library) {
          step(0.65, "Adding the video to your library");
          await uploadFile(video, { folder: FOLDER }).promise;
          results.push("Video added to your library");
        }
        let sound: File | null = null;
        if (opts.sound || opts.music) {
          step(0.72, "Taking out the sound");
          try {
            // The site may give the sound as its own file; either way it becomes a WAV song.
            sound = await extractAudio(r.audio ?? r.video, video.name);
          } catch (e) {
            results.push(`No song: ${(e as Error).message}`);
          }
        }
        if (sound && opts.sound) {
          step(0.8, "Adding the song to your library");
          await uploadFile(sound, { folder: FOLDER }).promise;
          results.push("Sound added as a song (Library → Music)");
        }
        const { saveBlob } = await import("@/lib/local/save");
        if (opts.gallery) {
          step(0.85, "Saving to the gallery");
          results.push(await saveBlob(video, video.name, type, (f) => step(0.85 + f * 0.1, "Saving to the gallery")));
          if (r.audio) results.push("This site sent the picture without its sound, so the gallery copy is silent.");
        }
        if (sound && opts.music) {
          step(0.96, "Saving the sound");
          results.push(await saveBlob(sound, sound.name, "audio/wav"));
        }
      } finally {
        r.cleanup();
      }
      setState({ phase: "done", progress: 1, message: "Done", results });
      onAdded();
    } catch (e) {
      const m = (e as Error).message;
      setState({ phase: m === "Cancelled" ? "idle" : "error", progress: 0, message: m, results });
    } finally {
      abort.current = null;
    }
  };

  const close = (o: boolean) => {
    if (!o) {
      abort.current?.abort();
      if (state.phase === "done") setLink("");
      setState({ phase: "idle", progress: 0, message: "", results: [] });
    }
    onOpenChange(o);
  };

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title="Download a reel"
      description="Paste an Instagram reel link (YouTube works too)."
      footer={
        state.phase === "done" ? (
          <Button variant="primary" onClick={() => close(false)}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => close(false)}>
              {working ? "Cancel" : "Close"}
            </Button>
            <Button variant="primary" icon={<Download size={15} />} disabled={!available || !url || working || nothing} onClick={() => void run()} data-testid="link-download-start">
              Download
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4" data-testid="link-download">
        {!available && <p className="rounded-lg bg-panel-2 p-3 text-sm text-muted">Downloading from a link works in the Android app.</p>}
        <div className="relative">
          <Link2 size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <TextInput
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://www.instagram.com/reel/…"
            className="h-10 pl-8 text-base"
            disabled={working}
            inputMode="url"
            data-testid="link-download-url"
          />
        </div>
        {link && !url && <p className="text-xs text-bad">That doesn’t look like a link.</p>}
        <div className="space-y-3 rounded-lg border border-line p-3">
          <Toggle label="Add the video to my library" checked={opts.library} disabled={working} onChange={(v) => setOpts((o) => ({ ...o, library: v }))} />
          <Toggle label="Take its sound as a song (for music)" checked={opts.sound} disabled={working} onChange={(v) => setOpts((o) => ({ ...o, sound: v }))} />
          <Toggle label="Save the video to the gallery" checked={opts.gallery} disabled={working} onChange={(v) => setOpts((o) => ({ ...o, gallery: v }))} />
          <Toggle label="Save the sound to the phone (Music)" checked={opts.music} disabled={working} onChange={(v) => setOpts((o) => ({ ...o, music: v }))} />
        </div>
        {working && (
          <div className="space-y-1.5">
            <Progress value={state.progress} />
            <p className="text-xs text-muted">{state.message}</p>
          </div>
        )}
        {state.phase === "error" && <p className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{state.message}</p>}
        {state.results.length > 0 && (
          <ul className="space-y-1 text-sm" data-testid="link-download-results">
            {state.results.map((r) => (
              <li key={r} className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                {r}
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-faint">Only download reels you made or have permission to use. Private reels can’t be downloaded.</p>
      </div>
    </Modal>
  );
}
