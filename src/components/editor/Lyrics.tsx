"use client";
/**
 * Song lyrics: the song's words (found on the phone when the user asks, or pasted), shown on the
 * reel in an animated look that follows the singing and the beats. The pieces are used by the
 * guided setup's "Song words" step and by Media & style › Text › Song lyrics.
 */
import { ClipboardPaste, Loader2, Mic2, Move, RefreshCw, Square, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { bestModelSize, CAPTION_MODELS, gpuReady, type CaptionModel } from "@/lib/client/captions";
import { cmd } from "@/lib/editor/commands";
import { lyricsMissPart, lyricsPrefs, lyricsWindow, saveLyricsPrefs } from "@/lib/editor/lyrics-prefs";
import { useEditor } from "@/lib/editor/store";
import { CAPTION_LANGUAGES } from "@/lib/engine/captions";
import { FONT_FAMILIES, fontStack } from "@/lib/engine/fonts";
import { formatTime } from "@/lib/engine/formats";
import { LYRIC_BEAT_MOVES, LYRIC_DRIFTS, LYRIC_LOOK_IDS, LYRIC_LOOKS, LYRIC_MOTIONS, LYRIC_REVEALS, LYRIC_WORD_MOVES } from "@/lib/engine/lyrics";
import { hasIndianLetters, ROMAN_LANGUAGES } from "@/lib/engine/translit";
import type { Project } from "@/lib/engine/types";
import { Button, cn, Progress, Segmented, Slider, Toggle } from "@/components/ui";
import { SearchWords, SyncWords, TapAlong } from "./LyricsSources";
import { MyStylePreview } from "./StylePreview";

/** The words that belong to the current song, or null. */
export function songLyrics(p: Project) {
  return p.lyrics && p.lyrics.assetId === p.audioAssetId ? p.lyrics : null;
}

/**
 * "Listening for the song's words… 40% · 1:20 · about 2 min left" with Stop, while it runs: the
 * time ticks so the user can see the app is working, and a slow phone gets a tip.
 */
export function LyricsStatus() {
  const job = useEditor((s) => s.lyricsJob);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!job) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [job]);
  if (!job) return null;
  const listening = job.phase === "listen";
  const secs = listening && job.since ? Math.max(0, Math.round((now - job.since) / 1000)) : 0;
  const clock = listening && job.since ? ` · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : "";
  const left = job.left != null && job.progress < 1 ? (job.left >= 90 ? ` · about ${Math.round(job.left / 60)} min left` : ` · about ${Math.max(5, Math.round(job.left / 5) * 5)} s left`) : "";
  const label = !listening
    ? job.progress < 0.99
      ? `Downloading the speech model (once)… ${Math.round(job.progress * 100)}%`
      : "Getting the speech model ready…"
    : `Listening for the song's words… ${Math.round(job.progress * 100)}%${clock}${left}`;
  const slow = listening && job.progress === 0 && secs > 150;
  return (
    <div className="space-y-1.5 rounded-lg border border-audio/40 bg-audio/5 p-2.5" data-lyrics-progress>
      <div className="flex items-center gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted">
          <Loader2 size={13} className="shrink-0 animate-spin text-accent-2" />
          {label}
        </p>
        <Button size="sm" variant="ghost" icon={<Square size={12} />} onClick={() => cmd.stopLyrics()} data-lyrics-stop>
          Stop
        </Button>
      </div>
      <Progress value={job.progress} indeterminate={(listening && job.progress === 0) || (!listening && job.progress >= 0.99)} />
      <p className="text-[10px] text-faint">
        {listening && job.engine ? (job.engine === "gpu" ? "Using the phone's graphics chip. " : "Using the phone's processor (slower). ") : ""}
        Keep the app open. You can carry on with other steps meanwhile.
      </p>
      {slow && (
        <p className="text-[11px] text-warn" data-lyrics-slow>
          This is slow on this phone. You can wait, or tap Stop and then: turn off “Use the graphics chip” if the phone stutters, pick Quick (faster, best for English), or paste the words.
        </p>
      )}
    </div>
  );
}

/** The ways to get the words: search by name, paste and tap along, or let the phone listen. */
export function LyricsFind({ big = false }: { big?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => s.lyricsJob);
  const ly = songLyrics(project);
  const [language, setLanguage] = useState(() => ly?.language ?? lyricsPrefs().language);
  const [model, setModel] = useState<CaptionModel>(() => lyricsPrefs().model ?? (language === "english" ? "better" : "best"));
  const [bestSize, setBestSize] = useState("560-760 MB");
  const [hasGpu, setHasGpu] = useState(false);
  const [gpu, setGpu] = useState(() => lyricsPrefs().gpu !== false);
  const [paste, setPaste] = useState(false);
  const [tapping, setTapping] = useState(false);
  const [listen, setListen] = useState(false);
  const [text, setText] = useState(() => (ly?.pasted ? ly.lines.map((l) => l.text).join("\n") : ""));
  useEffect(() => void bestModelSize(gpu).then(setBestSize), [gpu]);
  useEffect(() => void gpuReady().then(setHasGpu), []);

  const pickLanguage = (l: string) => {
    setLanguage(l);
    // English is heard well by the quick model; other languages need the big one.
    const m: CaptionModel = l === "english" ? "better" : "best";
    setModel(m);
    saveLyricsPrefs({ language: l, model: m });
  };
  const models: CaptionModel[] = ["better", "best"];

  const controls = (
    <>
        <div className={cn("grid gap-2", big ? "sm:grid-cols-2" : "")}>
          <label className="space-y-1 text-xs text-muted">
            <span>Song language</span>
            <select value={language} onChange={(e) => pickLanguage(e.target.value)} className="h-9 w-full rounded-md border border-line bg-panel-2 px-2 text-sm text-fg" aria-label="Song language" data-lyrics-language>
              {CAPTION_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id === "auto" ? "Detect (less accurate)" : l.label}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-1 text-xs text-muted">
            <span>Accuracy</span>
            <Segmented
              className="w-full"
              value={model}
              onChange={(m) => {
                setModel(m);
                saveLyricsPrefs({ model: m });
              }}
              options={models.map((m) => ({
                value: m,
                label: m === "best" ? "Best" : "Quick",
                title: `One-time download: ${m === "best" ? bestSize : CAPTION_MODELS[m].size}`,
              }))}
            />
          </div>
        </div>
        {model === "best" && hasGpu && (
          <div data-lyrics-gpu>
            <Toggle
              label={<span className="text-xs text-fg">Use the graphics chip (faster)</span>}
              checked={gpu}
              onChange={(on) => {
                setGpu(on);
                saveLyricsPrefs({ gpu: on });
              }}
            />
            <p className="mt-0.5 text-[10px] text-faint">If your phone hangs or the screen stutters while listening, turn this off: slower, but the phone stays smooth.</p>
          </div>
        )}
        <p className="text-[11px] text-faint" data-lyrics-model-note>
          {model === "best"
            ? `Best: the large model, good at Hindi, Telugu and other languages. One-time download (${bestSize}), then it works offline. Can take a few minutes on a phone.`
            : `Quick: a small model (${CAPTION_MODELS.better.size}), fine for clear English singing. For other languages pick Best.`}
        </p>
    </>
  );

  return (
    <div className="space-y-3" data-lyrics-find-box>
      <SearchWords
        onPlainWords={(words) => {
          setText(words);
          setPaste(true);
          setTapping(false);
        }}
      />
      <Button size={big ? "md" : "sm"} className="w-full" icon={<ClipboardPaste size={14} />} onClick={() => setPaste(!paste)} data-lyrics-paste-toggle>
        Paste the words
      </Button>
      {paste && !tapping && (
        <div className="space-y-1.5" data-lyrics-paste>
          <p className="text-[11px] text-faint">Copy the song&rsquo;s lyrics (e.g. from Google) and paste them here, one line of the song per line. They are used exactly as you paste them.</p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            rows={6}
            placeholder={"Tum hi ho\nAb tum hi ho\nZindagi ab tum hi ho"}
            className="w-full rounded-md border border-line bg-panel-2 p-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
            aria-label="The song's words"
            data-lyrics-paste-text
          />
          <div className="space-y-2 rounded-lg border border-line p-2.5">{controls}</div>
          <p className="text-[11px] text-faint">The app listens to the song and places each of your lines where it hears it. The words stay exactly as you pasted them. Hindi, Telugu and other languages need the Best model.</p>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" icon={<Mic2 size={13} />} disabled={!text.trim() || !!job} onClick={() => void cmd.matchPastedLyrics(text, { language, model })} data-lyrics-match>
              Match them to the song
            </Button>
            <Button size="sm" icon={<Timer size={13} />} disabled={!text.trim()} onClick={() => setTapping(true)} data-lyrics-tap-start>
              Tap along instead
            </Button>
            <Button size="sm" variant="ghost" disabled={!text.trim()} onClick={() => cmd.pasteLyrics(text)} data-lyrics-paste-use>
              Just spread them out
            </Button>
          </div>
        </div>
      )}
      {paste && tapping && (
        <TapAlong
          text={text}
          onDone={() => {
            setTapping(false);
            setPaste(false);
          }}
        />
      )}
      <button type="button" onClick={() => setListen(!listen)} className="text-xs font-medium text-muted hover:text-fg" data-lyrics-listen-toggle>
        {listen ? "▾" : "▸"} Or let the phone listen to the song (slow, big download)
      </button>
      {listen && (
        <div className="space-y-2.5 rounded-lg border border-line p-2.5">
          {controls}
          <Button size={big ? "md" : "sm"} icon={<Mic2 size={14} />} disabled={!!job} onClick={() => void cmd.findLyrics({ language, model })} data-lyrics-find>
            {ly && !ly.pasted && !ly.library ? "Find the words again" : "Find the words in the song"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Own letters or Roman letters (Hinglish), for Indian languages. */
function WritingChoice() {
  const project = useEditor((s) => s.project)!;
  const ly = songLyrics(project);
  if (!ly || ly.pasted) return null;
  const lang = ly.language;
  const indian = !!ROMAN_LANGUAGES[lang] || (lang === "auto" && (ly.native ?? ly.lines).some((l) => hasIndianLetters(l.text)));
  if (!indian) return null;
  const own: Record<string, string> = { hindi: "हिंदी", marathi: "मराठी", telugu: "తెలుగు", tamil: "தமிழ்", kannada: "ಕನ್ನಡ", malayalam: "മലയാളം", bengali: "বাংলা", punjabi: "ਪੰਜਾਬੀ", gujarati: "ગુજરાતી" };
  return (
    <div className="space-y-1 text-xs text-muted" data-lyrics-writing>
      <span>Writing</span>
      <Segmented
        className="w-full"
        value={ly.script === "roman" ? "roman" : "native"}
        onChange={(v) => cmd.setLyricsWriting(v)}
        options={[
          { value: "native" as const, label: own[lang] ?? "Own letters" },
          { value: "roman" as const, label: lang === "hindi" ? "Hinglish (abc)" : "Roman (abc)" },
        ]}
      />
    </div>
  );
}

/** Look, font, size, how lines come in and how the words move on the beats. */
export function LyricsDesign({ big = false }: { big?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const st = project.style.lyrics ?? { on: false, look: "karaoke" as const };
  const look = LYRIC_LOOKS[st.look] ?? LYRIC_LOOKS.karaoke;
  // The size while the slider moves; saved a moment after it stops (the preview rebuilds then).
  const [sizing, setSizing] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setSize = (v: number) => {
    setSizing(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      cmd.setLyricsStyle({ scale: v });
      setSizing(null);
    }, 300);
  };
  const [fading, setFading] = useState<number | null>(null);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setOpacity = (v: number) => {
    setFading(v);
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    fadeTimer.current = setTimeout(() => {
      cmd.setLyricsStyle({ opacity: v });
      setFading(null);
    }, 300);
  };
  const reveal = st.reveal ?? "words";
  const chip = (on: boolean) => cn("h-8 rounded-full border px-3 text-xs font-medium transition-colors", on ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg");
  return (
    <div className="space-y-3" data-lyrics-design>
      <div className={cn("grid gap-1.5", big ? "grid-cols-4" : "grid-cols-2")} data-lyric-looks>
        {LYRIC_LOOK_IDS.map((id) => {
          const lk = LYRIC_LOOKS[id];
          const sp = lk.spec;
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
                  WebkitTextStroke: sp.ghost ? `1px ${sp.color}` : undefined,
                  WebkitTextFillColor: sp.ghost ? "transparent" : undefined,
                  letterSpacing: sp.letterSpacing ? `${sp.letterSpacing}em` : undefined,
                }}
              >
                la <span style={{ color: sp.highlight ?? sp.color }}>la</span>
              </span>
              <span className="text-[10px] text-muted">{lk.label}</span>
            </button>
          );
        })}
      </div>
      <div className={cn("grid gap-3", big ? "sm:grid-cols-2" : "")}>
        <label className="space-y-1 text-xs text-muted">
          <span>Font</span>
          <select value={st.font ?? ""} onChange={(e) => cmd.setLyricsStyle({ font: e.target.value || null })} className="h-9 w-full rounded-md border border-line bg-panel-2 px-2 text-sm text-fg" data-lyrics-font>
            <option value="">The look&rsquo;s own ({look.spec.font})</option>
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <div data-lyrics-size>
          <Slider label="Size" value={sizing ?? st.scale ?? 1} min={0.6} max={1.6} step={0.05} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={setSize} />
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-muted">What shows while it is sung</p>
        <div className="flex flex-wrap gap-1.5" data-lyrics-reveals>
          {LYRIC_REVEALS.map((m) => (
            <button key={m.id} type="button" className={chip(reveal === m.id)} onClick={() => cmd.setLyricsStyle({ reveal: m.id })} data-lyrics-reveal={m.id}>
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-faint">{reveal === "line" ? "The whole line shows from its start; the word being sung lights up." : "Only the words already sung show, each one coming in as it is sung."}</p>
      </div>
      {reveal !== "line" && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted">How each word comes in</p>
          <div className="flex flex-wrap gap-1.5" data-lyrics-word-moves>
            <button type="button" className={chip(!st.wordMove)} onClick={() => cmd.setLyricsStyle({ wordMove: null })} data-lyrics-word-move="look">
              {look.label}&rsquo;s own
            </button>
            {LYRIC_WORD_MOVES.map((m) => (
              <button key={m.id} type="button" className={chip(st.wordMove === m.id)} onClick={() => cmd.setLyricsStyle({ wordMove: m.id })} data-lyrics-word-move={m.id}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-xs text-muted">Moves while it is on screen</p>
        <div className="flex flex-wrap gap-1.5" data-lyrics-drifts>
          <button type="button" className={chip(!st.drift)} onClick={() => cmd.setLyricsStyle({ drift: null })} data-lyrics-drift="look">
            {look.label}&rsquo;s own
          </button>
          {LYRIC_DRIFTS.map((m) => (
            <button key={m.id} type="button" className={chip(st.drift === m.id)} onClick={() => cmd.setLyricsStyle({ drift: m.id })} data-lyrics-drift={m.id}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <div data-lyrics-opacity>
          <Slider label="See-through" value={fading ?? st.opacity ?? 1} min={0.2} max={1} step={0.05} defaultValue={1} format={(v) => (v >= 1 ? "Solid" : `${Math.round(v * 100)}%`)} onChange={setOpacity} />
        </div>
        <Toggle
          label={<span className="text-xs text-fg">Outline letters (the inside see-through)</span>}
          checked={st.ghost ?? !!look.spec.ghost}
          onChange={(on) => cmd.setLyricsStyle({ ghost: on })}
        />
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-muted">How each line comes in</p>
        <div className="flex flex-wrap gap-1.5" data-lyrics-motions>
          <button type="button" className={chip(!st.motion)} onClick={() => cmd.setLyricsStyle({ motion: null })} data-lyrics-motion="mix">
            Mix ({look.label})
          </button>
          {LYRIC_MOTIONS.map((m) => (
            <button key={m.id} type="button" className={chip(st.motion === m.id)} onClick={() => cmd.setLyricsStyle({ motion: m.id })} data-lyrics-motion={m.id}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-muted">On the beats</p>
        <div className="flex flex-wrap gap-1.5" data-lyrics-beats>
          {LYRIC_BEAT_MOVES.map((m) => (
            <button key={m.id} type="button" className={chip((st.beat ?? look.beat) === m.id)} onClick={() => cmd.setLyricsStyle({ beat: m.id })} data-lyrics-beat={m.id}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <WritingChoice />
    </div>
  );
}

/** Every line with its time: tap to fix a word, ✕ to remove a line. */
export function LyricsWords({ open = false }: { open?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const ly = songLyrics(project);
  const [show, setShow] = useState(open);
  const win = lyricsWindow(project);
  if (!ly || !ly.lines.length) return null;
  return (
    <div className="rounded-lg border border-line" data-lyrics-words>
      <button type="button" onClick={() => setShow(!show)} className="flex w-full items-center justify-between px-2.5 py-2 text-xs font-medium" data-lyrics-words-toggle>
        <span className="flex items-center gap-1.5">
          <Mic2 size={13} className="text-audio" /> The words ({ly.lines.length} lines)
        </span>
        <span className="text-muted">{show ? "Hide" : "Check & fix"}</span>
      </button>
      {show && (
        <div className="max-h-72 space-y-1 overflow-y-auto border-t border-line p-2" data-lyrics-lines>
          <p className="text-[10px] text-faint">Tap a line to fix a word. Lines in your reel are bright.</p>
          {ly.lines.map((l, i) => {
            const inReel = !win || (l.end > win.from + 1 && l.start < win.to - 1);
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
  );
}

/** "Your reel now uses a part of the song the words weren't found for." */
export function LyricsMissPart() {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => s.lyricsJob);
  const ly = songLyrics(project);
  if (!ly || ly.pasted || job || !lyricsMissPart(project)) return null;
  return (
    <p className="rounded-md border border-warn/40 bg-warn/10 p-2 text-[11px] text-warn" data-lyrics-miss>
      The reel now uses more of the song than the app listened to. Tap &ldquo;Find the words again&rdquo; to get the words for that part too.
    </p>
  );
}

/**
 * The preview with the words on it: drag them to where they should sit. Plays the part of the
 * song where the singing starts, with the user's photos.
 */
export function LyricsPlacer({ width, height }: { width: number; height: number }) {
  const project = useEditor((s) => s.project)!;
  const ly = songLyrics(project);
  const st = project.style.lyrics;
  const look = LYRIC_LOOKS[st?.look ?? "karaoke"] ?? LYRIC_LOOKS.karaoke;
  const pos = { x: st?.x ?? 0, y: st?.y ?? look.y };
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const win = lyricsWindow(project);
  // Start the preview a moment before the first line sung inside the reel.
  const first = ly?.lines.find((l) => !win || l.start >= win.from + 0.5);
  const songFrom = first ? Math.max(win ? win.from + 1 : 0, Math.round((first.start - 0.4) * 10) / 10) : null;
  const at = drag ?? pos;
  const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));
  const move = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setDrag({ x: clamp(Math.round(((e.clientX - r.left) / r.width - 0.5) * 100) / 100, 0.3), y: clamp(Math.round(((e.clientY - r.top) / r.height - 0.5) * 100) / 100, 0.42) });
  };
  const overlay = st?.on ? (
    <div
      ref={box}
      className="absolute inset-0 touch-none"
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => drag && move(e)}
      onPointerUp={() => {
        if (drag) cmd.setLyricsStyle({ x: drag.x, y: drag.y });
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      data-lyrics-placer
    >
      <div
        className={cn("pointer-events-none absolute h-9 -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-dashed", drag ? "border-accent bg-accent/15" : "border-white/60")}
        style={{ left: `${(0.5 + at.x) * 100}%`, top: `${(0.5 + at.y) * 100}%`, width: "84%" }}
        data-lyrics-place-box
      >
        <span className={cn("absolute -top-2.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[9px] font-semibold leading-4", drag ? "bg-accent text-white" : "bg-black/70 text-white/90")}>
          <Move size={9} /> {drag ? "Let go here" : "Drag"}
        </span>
      </div>
    </div>
  ) : null;
  return (
    <div className="space-y-1.5 text-center">
      <MyStylePreview
        styleId={project.style.presetId}
        width={width}
        height={height}
        fallback={
          <div style={{ width, height }} className="grid place-items-center rounded-lg bg-black p-3 text-[11px] text-faint">
            Add photos to see the preview
          </div>
        }
        songFrom={songFrom}
        overlay={overlay}
      />
      {st?.on && (st.x != null || st.y != null) && (
        <button type="button" onClick={() => cmd.setLyricsStyle({ x: null, y: null })} className="text-[11px] text-muted hover:text-fg hover:underline" data-lyrics-place-reset>
          Put the words back
        </button>
      )}
    </div>
  );
}

/** Media & style › Text › Song lyrics (the same choices as the guided step, in a column). */
export function LyricsPanel({ big = false }: { big?: boolean }) {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => s.lyricsJob);
  const error = useEditor((s) => s.lyricsError);
  const [again, setAgain] = useState(false);
  const ly = songLyrics(project);
  const st = project.style.lyrics ?? { on: false, look: "karaoke" as const };

  if (!project.audioAssetId) return <p className="text-xs text-faint">Add a song first: its words can go on the reel.</p>;
  const has = !!ly && ly.lines.length > 0;

  return (
    <div className="space-y-3" data-lyrics>
      <LyricsStatus />
      {!has && !job && (
        <>
          <p className="text-xs text-muted">{error ?? (ly ? "No singing was found. Check the language, or paste the words." : "Put the song’s words on the reel, each line as it is sung.")}</p>
          <LyricsFind big={big} />
        </>
      )}
      {has && (
        <>
          <Toggle label={<span className={cn("font-medium text-fg", big ? "text-sm" : "text-xs")}>Show the song&rsquo;s words on the reel</span>} checked={st.on} onChange={(on) => cmd.setLyricsStyle({ on })} />
          <LyricsMissPart />
          {(ly.library || ly.pasted) && <SyncWords />}
          {st.on && <LyricsDesign big={big} />}
          <LyricsWords />
          {!job && (
            <div>
              <button type="button" onClick={() => setAgain(!again)} className="flex items-center gap-1 text-xs font-medium text-muted hover:text-fg" data-lyrics-again>
                <RefreshCw size={12} /> Get the words another way
              </button>
              {again && (
                <div className="mt-2">
                  <LyricsFind big={big} />
                </div>
              )}
            </div>
          )}
        </>
      )}
      <p className="text-[10px] text-faint">Your song never leaves your phone. Check the words before sharing.</p>
    </div>
  );
}
