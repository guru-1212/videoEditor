# AI Reel Studio — Build Plan

Upload music → beats detected → upload photos/videos → pick a style → **Generate My Reel** →
preview → edit anything → export MP4.

## Guiding principles (editor's perspective)

1. **Cuts land on real beats.** We use the detected beat timestamps, never `60 / BPM` maths.
   Section changes (drop, chorus) force a cut and get the strongest transitions.
2. **Preview = export.** One TypeScript `renderFrame(t)` draws a frame from the timeline JSON.
   The browser uses it for the live preview; the render worker uses the *same code* to make
   every export frame, so transitions and keyframes are identical in the final MP4.
3. **Nothing generated is final.** Every cut, motion, transition and effect is an ordinary
   clip/keyframe the user can edit, lock or regenerate individually.
4. **Controlled randomness.** A seed drives everything. Same seed = same reel. New seed = new
   reel with its own "visual signature" (a small palette of transitions/motions per reel).
5. **Completely free.** No paid services or accounts. Everything runs locally; deployment uses
   free tiers only.
6. **Fully automated setup.** `npm install` → `npm run setup` → `npm run dev`.

## Architecture

```
Browser (Next.js + React)                  Local server (same machine / one container)
┌──────────────────────────────┐           ┌──────────────────────────────────────────┐
│ Wizard → Editor              │  REST     │ Next.js API routes                       │
│ Zustand store + undo/redo    │ ───────▶  │  projects / media / jobs / file serving  │
│ Canvas preview (renderFrame) │           │ File store  data/  (JSON + media files)  │
│ Custom timeline              │           └───────────────┬──────────────────────────┘
└──────────────────────────────┘                           │ job files
                                           ┌───────────────▼──────────────────────────┐
                                           │ Worker process (Node)                    │
                                           │  analyze → ffmpeg → Python librosa       │
                                           │  probe/thumbnail/proxy → ffmpeg          │
                                           │  render → renderFrame (@napi-rs/canvas)  │
                                           │           → ffmpeg H.264 + AAC           │
                                           └──────────────────────────────────────────┘
```

| Layer | Choice |
|---|---|
| UI | Next.js (App Router) + React + TypeScript + Tailwind CSS + shadcn-style components |
| State | Zustand; history of immutable snapshots for undo/redo |
| Timeline | Custom (React clips, canvas waveform/beat lanes) |
| Preview | HTML5 Canvas 2D, shared renderer |
| Audio analysis | Python 3.12 + librosa (venv created by `uv`), FFmpeg decode |
| Video | FFmpeg (bundled via `ffmpeg-static`/`ffprobe-static`, no install needed) |
| Export | Node worker: shared renderer on `@napi-rs/canvas` → raw frames → FFmpeg libx264 + AAC |
| Storage | Local folder `data/` behind a storage interface (cloud adapter possible later) |
| Database | JSON documents on disk (projects, assets, jobs) — no DB server needed |
| Jobs | File-based queue, one worker process, progress/cancel/retry |
| Tests | Vitest (engine, generator, store, render), pytest (beat detection), API + render integration |

## Data model (saved as structured JSON)

- **Project**: name, settings (aspect ratio, fps, background), audio ref, `analysis` (beats,
  downbeats, energy, sections), editable `beatGrid` (added/removed/locked beats), media bin,
  tracks, clips, style + seed, export settings, saved versions.
- **Track**: `video` (V1 main, V2 overlay), `effects` (FX), `text`, `audio` (A1 music, A2).
  Lock / mute / solo / hide.
- **Clip**: start, duration, sourceIn, speed, volume, fit mode, base transform, keyframes
  (x, y, scaleX, scaleY, rotation, rotateY (3D-style), opacity, blur, speed), motion preset,
  `transitionIn`, effects list, color look, locked flag, generation metadata.
- **Keyframe**: `{ t, v, easing }` with linear, ease-in/out/in-out, back (overshoot), elastic,
  bounce, spring, hold, custom cubic-bézier.

## Feature checklist

### From the prompt
- [x] Guided 8-step flow (music → analysis → media → style → generate → preview → edit → export)
- [x] Dark pro UI: left nav, top bar (name, undo/redo, save status, preview, export), center
      preview, bottom multitrack timeline, right properties panel
- [x] Audio: MP3/WAV/M4A/AAC/FLAC upload; BPM, beat timestamps, downbeats, strong/weak beats,
      energy curve, sections, tempo changes, duration; waveform; beat markers; manual BPM;
      add/remove/lock beats; sensitivity; re-analyze; downloadable `analysis.json`
- [x] Media: JPG/PNG/WEBP, MP4/MOV/WEBM/MKV; drag-drop, multi-select, upload progress,
      thumbnails, preview, metadata, reorder, delete, replace, folders, select subset or all
- [x] Generator: structure-aware cuts on beats, media distribution, motion, zoom/rotation,
      keyframes, transitions, deterministic per seed, 11 styles + Auto
- [x] Motion engine: all listed transform + advanced motions, motion blur
- [x] Transition library (21 types) with animated previews; per clip / selected / all /
      randomize; chosen by music intensity and style
- [x] Timeline: multi-track, drag/move, trim, split, duplicate, delete, resize, rearrange,
      zoom, scroll, snap to beats/clips (toggle), lock/mute/solo, undo/redo
- [x] Preview: play/pause/seek/frame-step, time, playback speed, 9:16 / 16:9 / 1:1 / 4:5
- [x] Export: 720p/1080p/1440p, 30/60 fps, H.264 + AAC, bitrate/quality, aspect, volume,
      progress, ETA, cancel, download, output verified with ffprobe
- [x] Projects: create, rename, save, reopen, duplicate, delete, autosave, crash recovery
- [x] Regenerate: whole edit, selected section, selected clips only, change style,
      randomize effects, lock clips, alternative versions

### Extra features (beyond the prompt)
- [x] **Smart song trim**: pick reel length (15 / 30 / 60 s / full); the engine chooses the
      best-energy window of the song, starting on a downbeat, with audio fade-out
- [x] **AI media scoring**: sharpness, brightness, colourfulness and a focal point for each
      image; the best shots go to drops/chorus, motion zooms toward the focal point
- [x] **Blur-fill framing**: landscape photos in a vertical reel get a blurred background
      instead of black bars (cover / contain / blur-fill per clip)
- [x] **Beat-reactive FX track**: flash, zoom punch, shake, RGB split, placed on strong beats as
      editable clips
- [x] **Colour looks**: Teal & Orange, Warm, Cool, Vintage, B&W, Vivid, Matte, Gold, Rose, Punch
- [x] **Text titles** with animated presets (fade, pop, slide, typewriter)
- [x] **Swap-in-slot**: drop a library item on a clip to replace its media but keep the beat slot
- [x] **Speed ramps** via speed keyframes on video clips
- [x] **Social safe-zone overlay** for 9:16 reels
- [x] **Export presets**: Instagram Reel, TikTok, YouTube Shorts, YouTube 1080p, Square post
- [x] **Alternative versions**: generate several variants and switch between them
- [x] **Keyboard shortcuts**: Space, ←/→ frame step, S split, Del, Ctrl+Z/Y, Ctrl+D, +/- zoom
- [x] **Proxy workflow**: MOV/MKV/HEVC get an H.264 preview proxy; huge images get a preview copy
- [x] **Sample project generator**: synthetic music + images + video for testing and demos
- [x] **Phone & tablet layout**: works in Chrome on Android/iOS — bottom tab bar, stacked editor
      (preview + Timeline / Media / Edit panels), touch drag/trim, swipe to scroll, pinch to zoom
- [x] **Optional site password** (`APP_PASSWORD`) for public deployments — no accounts needed
- [x] **Memory-aware export**: parallel render workers sized to free RAM; failed chunks retried
      one at a time

## Phases

1. **Foundation**: repo scaffold, tooling, setup script (uv + Python 3.12 + librosa), FFmpeg,
   file store, project API, dark app shell, dashboard and projects pages
2. **Audio**: upload, conversion, librosa analysis service, analysis JSON, waveform, beat lane,
   beat editing
3. **Media**: upload with progress, probe, thumbnails/filmstrips, proxies, scoring, library,
   folders
4. **Engine**: types, easing, keyframes, PRNG, motions, transitions, effects, looks, compositor
5. **Generator**: styles, cut planner, asset assignment, motion/transition/FX choice,
   regenerate (all / section / clips), versions
6. **Editor**: preview player, timeline interactions, properties panel, undo/redo, autosave,
   shortcuts, wizard
7. **Export**: render worker, audio mix, progress/ETA/cancel, verification, export dialog
8. **Quality**: unit + integration + render tests, sample reel, lint, type check, build
9. **Ship**: README, `.env.example`, commits on `feature/ai-reel-studio`, push, free deployment
   instructions (Docker image for Hugging Face Spaces / Render free tier)

## Automation round (December 2026)

- [x] Best moments from videos: per-moment scores + shot-change detection at upload
      (`src/lib/engine/highlights.ts`), backfill for older videos, used by the generator
- [x] Colour matching between clips (brightness, saturation, white balance)
- [x] Text templates timed to the drop and beats (`src/lib/engine/text-templates.ts`)
- [x] Text entry animations (14) and exit animations (7); automatic line wrapping
- [x] Compare 3 styles with a variant switcher; One take (uncut) style, only when chosen
- [x] Chunked uploads (8 MB pieces) so proxies with body limits don't return HTTP 413

## Templates from a reference reel (December 2026)

- [x] Templates page → **Create from a reel**: paste a YouTube / Instagram link (Android app;
      also Share → Reel Studio from those apps) or pick a saved video
- [x] The phone measures the reel: cuts, flashes, fades, dissolves, whips, zoom punches
      (frame by frame while it plays at 2×), its beat, and its colour and motion
      (`src/lib/client/reference-scan.ts`, `src/lib/engine/reference.ts`)
- [x] Stored in beats, not seconds: shot lengths before/after the reveal, the effect on the reveal,
      beat effects. On the user's song the cuts land on its beats and the reveal on its drop;
      a much slower/faster song cuts in half/double time (`fitToTempo`)
- [x] "My templates": saved on the device, apart from the built-in ones, listed in the editor's
      style picker; each project keeps its own copy, so deleting a template never breaks a reel
- [x] Links: yt-dlp on the phone (youtubedl-android, no ffmpeg: picture and sound are fetched
      separately when a site splits them); it updates itself once when a site changed. This
      is the app's only internet use (INTERNET permission added for it)
- [x] Exact copies ("Follow exactly", the default; "Same feel" keeps the older range-based cutting):
  - Same song as the reference: its sound is recognised in the user's song (loudness curve, then
    note starts to a few ms; `matchReferenceSound`), the reel uses that part of the song and the
    reference's cuts, transitions and flashes land at the same moments (`placeCues`)
  - Another song: the reference's shots in beats, in order (half beats allowed), laid on the
    song's beats: the intro pattern ends on the reveal, the main pattern repeats (`patternTimeline`)
  - Measuring: cuts locked to the beat grid, a steady picture/sound lag taken out, a beat heard
    at half speed doubled (`fitBeatGrid`), and each cut found to the frame after the fast pass

## Ask ChatGPT reels and the Cut step (December 2026)

- [x] Cut step: a part and a framing per video (`MediaItem.cut` / `.frame`, `src/lib/engine/cuts.ts`).
      The generator is given each cut video as if the file were only that part, so all styles and
      media orders stay inside it
- [x] "Ask ChatGPT" reels (`Project.ask`, `src/lib/engine/ask.ts`): hook, talk, list, then an
      ordinary generated reel moved to after them, with its song. Edits on the opening move the song
      and the workout along (`relayOpening` in `refit.ts`)
- [x] ChatGPT's answer read into exercises (`workout-text.ts`), silent gaps found by loudness (`talk.ts`)
- [ ] Tried on a phone with real videos

## Free deployment note

Vercel's free tier cannot run FFmpeg/Python jobs or keep uploaded files. The free path is the
single Docker image in `Dockerfile` (web + worker + Python analyzer). Hugging Face now charges
for Docker Spaces; GitHub Codespaces (`.devcontainer/`) works for testing, and any VM with
Docker (e.g. Oracle Cloud Always Free, which also keeps files) for a permanent URL. Set `APP_PASSWORD` on any public URL. See the README for the exact steps.
Running locally stays the fastest and has no limits.

## ChatGPT challenge reels and clean voices (December 2026)

- [x] Challenge reels (`Project.ask.challenge`, `src/lib/engine/challenge.ts`): hook, talk, card, beat
      cuts of one long video with a rep counter, the last reps uncut with the song low, the result,
      then ChatGPT's reaction without the song. The words come from a pasted answer
      (`challenge-text.ts`).
- [x] Clean voices (`src/lib/local/voice/`): less noise, clearer, both voices as loud. Saved as a
      separate sound file; the video itself is not changed.
- [x] `Clip.duck` (`src/lib/engine/duck.ts`): the song goes low under a clip, in the preview and in
      both exports.
- [ ] Try it on a phone with a real talk recorded near a gym.
