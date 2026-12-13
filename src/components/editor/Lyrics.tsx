"use client";
/**
 * Song lyrics: the song's words (found on the phone), shown on the reel in an animated look that
 * follows the singing and the beats. Used in the guided setup (Text step) and in Text.
 */
import { Loader2, Mic2, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { CAPTION_LANGUAGES } from "@/lib/engine/captions";
import { FONT_FAMILIES, fontStack } from "@/lib/engine/fonts";
import { formatTime } from "@/lib/engine/formats";
import { LYRIC_LOOK_IDS, LYRIC_LOOKS } from "@/lib/engine/lyrics";
import { Button, cn, Progress, Toggle } from "@/components/ui";

/** "Finding the words… 40%" while the song is being listened to. */
export function LyricsStatus() {
  const job = useEditor((s) => s.lyricsJob);
  if (!job) return null;
  return (
    <div className="space-y-1" data-lyrics-progress>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Loader2 size={13} className="animate-spin text-accent-2" />
        {job.phase === "download" ? `Getting the speech model ready… ${Math.round(job.progress * 100)}%` : `Listening for the song's words… ${Math.round(job.progress * 100)}%`}
      </p>
      <Progress value={job.progress} />
    </div>
  );
}

export function LyricsPanel({ big = false }: { big?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => s.lyricsJob);
  const error = useEditor((s) => s.lyricsError);
  const [language, setLanguage] = useState(project.lyrics?.language ?? "auto");
  const [showWords, setShowWords] = useState(false);
  const ly = project.lyrics && project.lyrics.assetId === project.audioAssetId ? project.lyrics : null;
  const st = project.style.lyrics ?? { on: false, look: "karaoke" as const };
  const win = project.generation ? [project.generation.songStart, project.generation.songEnd] : null;

  if (!project.audioAssetId) return <p className="text-xs text-faint">Add a song first: its words can go on the reel.</p>;

  const find = (
    <div className="flex gap-2">
      <select value={language} onChange={(e) => setLanguage(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 text-xs" aria-label="Song language" data-lyrics-language>
        {CAPTION_LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.id === "auto" ? "Language: detect" : l.label}
          </option>
        ))}
      </select>
      <Button size="sm" icon={<RefreshCw size={13} />} disabled={!!job} onClick={() => void cmd.findLyrics({ language })} data-lyrics-find>
        {ly ? "Find again" : "Find the words"}
      </Button>
    </div>
  );

  return (
    <div className="space-y-3" data-lyrics>
      <LyricsStatus />
      {!job && !ly && (
        <div className="space-y-2">
          <p className="text-xs text-muted">{error ?? "The app listens to the song and writes down its words, with when each one is sung."}</p>
          {find}
        </div>
      )}
      {ly && ly.lines.length === 0 && !job && (
        <div className="space-y-2">
          <p className="text-xs text-muted">No singing was found. If the song has words, pick its language and try again.</p>
          {find}
        </div>
      )}
      {ly && ly.lines.length > 0 && (
        <>
          <Toggle label={<span className={cn("font-medium text-fg", big ? "text-sm" : "text-xs")}>Show the song&rsquo;s words on the reel</span>} checked={st.on} onChange={(on) => cmd.setLyricsStyle({ on })} />
          <div className={cn("grid gap-1.5", big ? "grid-cols-4" : "grid-cols-2")} data-lyric-looks>
            {LYRIC_LOOK_IDS.map((id) => {
              const look = LYRIC_LOOKS[id];
              const sp = look.spec;
              const font = st.font || sp.font || "Inter";
              return (
                <button
                  key={id}
                  type="button"
                  data-lyric-look={id}
                  aria-pressed={st.look === id}
                  onClick={() => cmd.setLyricsStyle({ look: id, on: true })}
                  className={cn("flex h-14 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md border bg-[#111] px-1", st.look === id ? "border-accent ring-1 ring-accent" : "border-line")}
                >
                  <span
                    className="max-w-full truncate leading-tight"
                    style={{
                      fontFamily: fontStack(font),
                      fontWeight: sp.weight,
                      fontSize: 13,
                      color: sp.color,
                      textTransform: sp.uppercase ? "uppercase" : undefined,
                      background: sp.background ?? undefined,
                      padding: sp.background ? "0 4px" : undefined,
                      textShadow: sp.glow ? `0 0 6px ${sp.glow}, 0 0 12px ${sp.glow}` : undefined,
                      letterSpacing: sp.letterSpacing ? `${sp.letterSpacing}em` : undefined,
                    }}
                  >
                    la <span style={{ color: sp.highlight ?? sp.color }}>la</span>
                  </span>
                  <span className="text-[10px] text-muted">{look.label}</span>
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-2 text-xs text-muted">
            Font
            <select
              value={st.font ?? ""}
              onChange={(e) => cmd.setLyricsStyle({ font: e.target.value || null })}
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 text-xs text-fg"
              data-lyrics-font
            >
              <option value="">The look&rsquo;s own</option>
              {FONT_FAMILIES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[10px] text-faint">Each line comes in with its own move, the word being sung lights up, and the text punches on the beats (harder on loud ones).</p>
          <div className="rounded-lg border border-line">
            <button type="button" onClick={() => setShowWords(!showWords)} className="flex w-full items-center justify-between px-2.5 py-2 text-xs font-medium" data-lyrics-words-toggle>
              <span className="flex items-center gap-1.5">
                <Mic2 size={13} className="text-audio" /> The words ({ly.lines.length} lines)
              </span>
              <span className="text-muted">{showWords ? "Hide" : "Check & fix"}</span>
            </button>
            {showWords && (
              <div className="max-h-72 space-y-1 overflow-y-auto border-t border-line p-2" data-lyrics-lines>
                <p className="text-[10px] text-faint">Tap a line to fix a word. Lines in your reel are bright.</p>
                {ly.lines.map((l, i) => {
                  const inReel = !win || (l.end > win[0] && l.start < win[1]);
                  return (
                    <div key={`${i}:${l.start}:${l.text}`} className={cn("flex items-center gap-1.5", !inReel && "opacity-45")} data-lyrics-line={i}>
                      <span className="w-9 shrink-0 text-right text-[10px] tabular-nums text-faint">{formatTime(l.start).replace(/\.\d+$/, "")}</span>
                      <input
                        defaultValue={l.text}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        onBlur={(e) => e.target.value.trim() !== l.text && e.target.value.trim() && cmd.editLyric(i, e.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 text-base text-fg outline-none focus:border-accent sm:text-xs"
                        aria-label={`Line ${i + 1}`}
                      />
                      <button type="button" aria-label="Remove this line" onClick={() => cmd.editLyric(i, "")} className="grid h-8 w-7 shrink-0 place-items-center text-faint hover:text-bad">
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {find}
        </>
      )}
      <p className="text-[10px] text-faint">Free speech model, downloaded once; your song never leaves the phone. Singing is harder to hear than talking: check the words before sharing.</p>
    </div>
  );
}
