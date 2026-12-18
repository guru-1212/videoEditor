"use client";
/**
 * Ways to get a song's words without the speech model: search the online lyrics library by the
 * song's name, match library words to the user's copy of the song with one tap, or time any words by
 * tapping along while the song plays.
 */
import { Check, Search, Timer, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { searchLyrics, type LyricsHit } from "@/lib/client/lyrics-search";
import { cmd } from "@/lib/editor/commands";
import { lyricsWindow } from "@/lib/editor/lyrics-prefs";
import { useEditor } from "@/lib/editor/store";
import { formatTime } from "@/lib/engine/formats";
import { lyricRows, songQuery } from "@/lib/engine/lyric-sync";
import { Badge, Button, cn, Spinner, TextInput } from "@/components/ui";
import { useFileUrl } from "./SongTools";

const clock = (t: number) => formatTime(Math.max(0, t)).replace(/\.\d+$/, "");

/** Type the song's name, pick it from the list: the words arrive with their times. */
export function SearchWords({ onPlainWords }: { onPlainWords: (text: string) => void }) {
  const project = useEditor((s) => s.project)!;
  const asset = useEditor((s) => (project.audioAssetId ? s.assets[project.audioAssetId] : undefined));
  const [query, setQuery] = useState(() => songQuery(asset?.name ?? ""));
  const [hits, setHits] = useState<LyricsHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const length = project.analysis?.duration ?? asset?.duration ?? 0;

  const search = async () => {
    if (!query.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      setHits(await searchLyrics(query.trim(), length));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5" data-lyrics-search>
      <p className="text-xs font-medium text-fg">Search by the song&rsquo;s name (fastest)</p>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Song name, and singer or film" aria-label="Song name" className="h-9 text-base sm:text-sm" data-lyrics-query />
        <Button type="submit" variant="primary" icon={busy ? <Spinner /> : <Search size={14} />} disabled={busy || !query.trim()} data-lyrics-search-go>
          Search
        </Button>
      </form>
      {error && <p className="rounded-md bg-bad/10 p-2 text-[11px] text-bad">{error}</p>}
      {hits && !hits.length && <p className="text-[11px] text-warn">Not found. Try only the song&rsquo;s name in English letters, or paste the words and let the app match them.</p>}
      {!!hits?.length && (
        <div className="max-h-60 space-y-1 overflow-y-auto" data-lyrics-hits>
          {hits.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => (h.synced ? cmd.useLibraryLyrics({ ...h, synced: h.synced }) : onPlainWords(h.plain ?? ""))}
              className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel-2 px-2.5 py-2 text-left"
              data-lyrics-hit={h.synced ? "timed" : "plain"}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-fg">{h.title}</span>
                <span className="block truncate text-[10px] text-faint">
                  {h.artist}
                  {h.duration ? ` · ${clock(h.duration)}` : ""}
                </span>
              </span>
              <Badge color={h.synced ? "#22c55e" : "#f59e0b"}>{h.synced ? "Timed" : "Tap along"}</Badge>
            </button>
          ))}
        </div>
      )}
      <p className="text-[10px] text-faint">From the free library lrclib.net. Only the name you search is sent.</p>
    </div>
  );
}

/** Library words on the user's copy of the song: tap the line you hear, or nudge all of them. */
export function SyncWords() {
  const project = useEditor((s) => s.project)!;
  const asset = useEditor((s) => (project.audioAssetId ? s.assets[project.audioAssetId] : undefined));
  const src = useFileUrl(asset?.files.original);
  const player = useRef<HTMLAudioElement>(null);
  const ly = project.lyrics;
  const [open, setOpen] = useState(false);
  if (!ly || ly.assetId !== project.audioAssetId || !ly.lines.length) return null;
  const show = open || !!ly.unsynced;
  const from = lyricsWindow(project)?.from ?? 0;

  return (
    <div className={cn("rounded-lg border p-2", ly.unsynced ? "border-warn/50 bg-warn/5" : "border-line")} data-lyrics-sync>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium">
        <span className="flex items-center gap-1.5">
          <Timer size={13} className="shrink-0 text-audio" /> {ly.unsynced ? "Match the words to your song" : "Words early or late?"}
        </span>
        <span className="shrink-0 text-muted">{show ? "" : "Fix"}</span>
      </button>
      {show && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] text-muted">Play your song. The moment you hear a line start, tap that line. One tap fixes all of them.</p>
          {src && <audio ref={player} src={src} controls preload="metadata" className="h-10 w-full" onLoadedMetadata={(e) => (e.currentTarget.currentTime = from)} />}
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {ly.lines.map((l, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  cmd.syncLyricLine(i, player.current?.currentTime ?? from);
                  setOpen(true);
                }}
                className="block w-full truncate rounded-md border border-line bg-panel-2 px-2 py-1.5 text-left text-xs text-fg"
                data-lyrics-sync-line={i}
              >
                {l.text}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <Button size="sm" onClick={() => cmd.shiftLyrics(-0.25)} data-lyrics-earlier>
              Earlier
            </Button>
            <Button size="sm" onClick={() => cmd.shiftLyrics(0.25)} data-lyrics-later>
              Later
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Check size={12} />}
              onClick={() => {
                cmd.syncLyricLine(0, ly.lines[0].start + 0.2);
                setOpen(false);
              }}
              data-lyrics-sync-done
            >
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Play the song and tap once at the start of each line. Works for any song and needs no download. */
export function TapAlong({ text, onDone }: { text: string; onDone: () => void }) {
  const project = useEditor((s) => s.project)!;
  const asset = useEditor((s) => (project.audioAssetId ? s.assets[project.audioAssetId] : undefined));
  const src = useFileUrl(asset?.files.original);
  const player = useRef<HTMLAudioElement>(null);
  const rows = lyricRows(text);
  const [taps, setTaps] = useState<number[]>([]);
  const from = lyricsWindow(project)?.from ?? 0;
  const next = rows[taps.length];

  const tap = () => {
    const a = player.current;
    if (!a || !next) return;
    void a.play().catch(() => {});
    // A tap comes a moment after the ear hears the line.
    setTaps([...taps, Math.max(0, a.currentTime - 0.2)]);
  };
  const finish = () => {
    cmd.setTappedLyrics(rows, taps);
    onDone();
  };

  return (
    <div className="space-y-2 rounded-lg border border-accent/40 p-2.5" data-lyrics-tap>
      <p className="text-[11px] text-muted">Press play. Tap the big button the moment each line starts. Skip to the part you want first; stop whenever you like.</p>
      {src && <audio ref={player} src={src} controls preload="metadata" className="h-10 w-full" onLoadedMetadata={(e) => (e.currentTarget.currentTime = from)} />}
      <button type="button" onClick={tap} disabled={!next} className="w-full rounded-lg bg-accent px-3 py-4 text-center text-sm font-semibold text-white disabled:opacity-50" data-lyrics-tap-now>
        {next ? `Tap when you hear: “${next}”` : "All lines timed"}
      </button>
      <p className="text-center text-[10px] text-faint">
        {taps.length} of {rows.length} lines{taps.length ? ` · last at ${clock(taps[taps.length - 1])}` : ""}
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" icon={<Undo2 size={12} />} disabled={!taps.length} onClick={() => setTaps(taps.slice(0, -1))} data-lyrics-tap-undo>
          Undo last
        </Button>
        <Button size="sm" variant="primary" icon={<Check size={12} />} disabled={!taps.length} onClick={finish} data-lyrics-tap-done>
          Put on the reel
        </Button>
      </div>
    </div>
  );
}
