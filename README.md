# AI Reel Studio

Beat-synced reels from your music, photos and videos — generated automatically, then fully editable, in the browser.

Upload a song → the beats, downbeats, energy and sections are detected → add photos and clips → pick a style (or Auto) → **Generate** → preview, tweak anything on a multitrack timeline → export an MP4.

Free and private: everything runs on your own machine (or your own free server). No accounts, no API keys, no paid services.

## Features

- **Music analysis** (librosa): BPM, beats, downbeats, strong/weak beats, energy curve, sections (intro/verse/chorus/drop…), tempo changes, waveform. Edit, add, move or lock beats; download `analysis.json`.
- **Generator**: cuts on the beat, best shots on the drop, motion and transitions chosen by the music's intensity and the style. 12 styles + Auto, including **One take (uncut)**, where each video plays in one piece and the beat drives shakes, zoom punches and flashes instead of cuts, and **Simple**, a template that only adds the song, beat effects and your text to the whole video (cuts are made by hand and are kept when the reel is made again; `scripts/e2e-simple.mjs` tries it). **Backlight** turns a photo or video black, with one soft warm light behind the person that comes up on every beat (`scripts/e2e-back.mjs` tries it). **Beat Glow** is for gym videos: the video goes dark, and a light behind the person hits on every beat (`scripts/e2e-glow.mjs` tries it). **AI Talk** is a template for a recording of two AIs: one still picture, and a ball that grows and sparks with the voices while the one who talks lights up (`src/lib/engine/ai-talk.ts` listens and builds the reel, `ai-talk-draw.ts` draws it, `talk-fit.ts` keeps the sound, the picture and the speakers together when any of them is cropped or trimmed, `scripts/e2e-talk.mjs` tries it). **Beat Steps** needs only a song: a glowing ball lands on a step on every beat (**Notes** adds every note heard between them), from side to side, down stairs in fast parts and along rails in quiet ones (`src/lib/local/analyzer/notes.ts` hears the notes, `src/lib/engine/beat-steps.ts` picks the landings, `beat-steps-path.ts` works out the way, `beat-steps-draw.ts` draws it, `scripts/e2e-steps.mjs` tries it). Two photo balls can fall on their own sides, meet at the big moment and end in a heart (`beat-steps-pair.ts`), or the ball bounces on things tapped in the user's own photo (`beat-steps-place.ts`). To keep people watching, its landings can uncover a hidden photo, every reel can be one floor of an endless tower, and the ball can nearly fall before the big moment (`beat-steps-story.ts`, `scripts/e2e-steps-ideas.mjs`). It is in real 3D with three.js (`src/lib/client/steps-3d`, loaded only for these reels; a phone without WebGL gets the flat look), with 21 ready looks (the first is **Light tubes**; in **Up & down** the ball also flies up against steps above it, with every kind of step, a way found by trying in `beat-steps-throw.ts`); stickers or own photos can hang on the wall (`beat-steps-art.ts` finds the places, `steps-3d/art.ts` draws them); `node scripts/steps-tiles.mjs` redraws the little pictures of the choices after the scene was changed. **Water drops** needs photos and a song: the photo stays still, and on every beat a drop of water falls on it and its rings bend it a little (`src/lib/engine/water.ts` lays out the reel and the drops, `water-draw.ts` has the formulas and a slow drawing for tests, `src/lib/client/water-gl` draws the same on the graphics chip, `scripts/e2e-water.mjs` tries it). Same seed → same edit; regenerate the whole edit, a section, or selected clips.
- **Clean voice** (phone build): removes noise around talking with DeepFilterNet3, on the phone (`src/lib/local/voice`, files and license in `public/models/voice`), then evens out tone and loudness. The result is kept next to the file as `voice.wav`; clips play it when `voice` is on.
- **Best moments from videos**: every uploaded video is scanned for sharp, well-lit, lively moments and for shot changes inside it. The generator cuts from those moments, never across a shot change, doesn't reuse a part, and keeps a single video in story order. Loud parts of the song get moving shots, quiet parts calmer ones.
- **Colour matching**: clips from different phones and light are evened out (brightness, saturation, white balance) so the reel looks like one edit.
- **Text templates**: 12 popular on-screen text formats (POV, Let me guess, Wait for it, Small text zoom, Words on the beat, Photo dump, How it started / going, Expectation vs reality, 3-2-1 drop, Travel diary, Year recap, Hook + rate it). You type the words; the text is timed to the drop and the beats.
- **Compare 3 styles**: three edits in different styles that suit the song, with a one-tap switcher above the preview.
- **Editor**: preview player with frame-step, beat jumps, loop and playback speed; multitrack timeline (titles, beat FX, colour grade, overlay, main, music, extra audio) with move, trim, split, duplicate, ripple delete, swap, snapping, lock/mute/solo; keyframes with easing; 21 transitions; motion presets; colour looks; text with 14 entry animations (pop, bounce, word by word, letter wave, glitch, small text zoom…) and 7 exit animations; beat-reactive FX; undo/redo; autosave and crash recovery.
- **Media library** with folders, upload progress, thumbnails, filmstrips, quality scoring and replace. Big files upload in 8 MB pieces, so hosts and tunnels that limit request size don't reject them.
- **Export**: 720p / 1080p / 1440p, 30 / 60 fps, 9:16 · 16:9 · 1:1 · 4:5, H.264 + AAC, presets for Reels / TikTok / Shorts / YouTube, progress, ETA and cancel. Every file is checked with ffprobe before it's offered for download.
- **Works on phones**: a touch layout for Chrome on Android phones and tablets (see [On your phone](#on-your-phone)).
- **Guided setup**: an 8-step wizard for first-timers.

## Quick start (your computer)

You need **Node.js 20 or newer** ([nodejs.org](https://nodejs.org)) and an internet connection for the first setup. FFmpeg comes with the project. For Python, `npm run setup` uses [uv](https://docs.astral.sh/uv/) when it is installed (it downloads Python 3.12 for you); otherwise it uses Python 3.10+ from your PATH.

```bash
git clone https://github.com/guru-1212/videoEditor.git
cd videoEditor
npm install
npm run setup     # checks FFmpeg, creates the Python environment, installs librosa
npm run dev       # web app + background worker
```

Open <http://localhost:3000>. The worker status in the sidebar should say **online**.

`npm run setup` is safe to run again any time something looks broken.

## How to use it

1. **New reel** (or **Create a reel** on the dashboard). The guided setup opens.
2. **Music**: upload an MP3/WAV/M4A/AAC/FLAC. Analysis takes a few seconds (about a minute the very first time, while librosa warms up).
3. **Media**: add photos (JPG/PNG/WEBP) and videos (MP4/MOV/WEBM/MKV). Untick anything you don't want used.
4. **Style**: pick one or leave **Auto**. Choose a reel length (15 s / 30 s / 60 s / full song).
5. **Generate**. Then edit anything: drag clips, trim edges, change transitions, motion, looks and text in the right-hand panel. Lock a clip to keep it when you regenerate.
6. **Export** and download the MP4.

Keyboard shortcuts: press **?** in the editor.

## On your phone

The whole app works in Chrome on an Android phone or tablet. Narrow screens get:

- four tabs at the bottom instead of the sidebar: Home, Projects, Templates, More
- a stacked editor: preview on top, the timeline under it, and one bar at the bottom. With nothing selected the bar has Media, Music, Text, Effects, Style and Transitions; tap a clip and it has the clip's tools
- **⋯** at the top for the rest: screen shape, preview quality, Before, safe zones, guided setup, AI editor

Touch gestures in the timeline:

| Gesture | Does |
| --- | --- |
| Swipe | Move the video under the white line, which stays in the middle: the time and the picture follow |
| Tap a clip | Select it (the line stays where it is, so **Split** cuts there) |
| Hold a clip, then drag | Move it (snaps to beats while **Snap** is on); at the screen's edge the timeline scrolls |
| Hold a clip and let go | Select several |
| Drag the white edge of a selected clip | Trim: the preview and the length follow the finger |
| Tap an empty place | Close the tools |
| Tap text or a clip in the preview | Select it; drag to move it |
| Pinch | Zoom the timeline |
| **+** on a media tile | Add it at the playhead |

Tapping a clip shows its tools in the bar at the bottom (split, trim, speed, volume, filter…), with the clip still in view above the open tool. With several clips selected, every tool changes all of them.

`npm run build:mobile && node scripts/e2e-timeline.mjs` tries all of this with a real browser and touch.

Rendering happens on the computer or server running the app; the phone only downloads the finished MP4.

**Try it on your phone over Wi-Fi** (phone and computer on the same network):

```bash
npm run build
npm start
```

Then open `http://<your-computer's-IP>:3000` in Chrome on the phone (`ipconfig` on Windows shows the IP). Allow Node.js through the firewall if Windows asks. Use `npm start`, not `npm run dev`: the development server only serves its scripts to `localhost`.

## Android app (everything on the phone)

The `android/` folder is a small Kotlin app that contains the whole editor. Uploads, beat analysis, best-moment detection and MP4 export all run on the phone: no server, no account, no internet.

**Install:** open [this link](https://github.com/guru-1212/videoEditor/releases/latest/download/ReelStudio.apk) on the phone (always the newest version; the app has it next to its version number too), and allow installing from the browser when Android asks. GitHub Actions builds a new APK on every push (`.github/workflows/android.yml`); nothing needs to be installed on a computer.

**How it differs from the server version:**

| | Server version | Android app |
| --- | --- | --- |
| Beat analysis | Python (librosa) | Same algorithm, ported to TypeScript |
| Export | FFmpeg, several processes | The phone's own H.264/AAC encoder; slower (roughly 1–3 minutes for a 30-second reel) |
| Videos the phone can't play (some HEVC/MKV) | Converted automatically | Not supported: use MP4 (H.264) |
| Finished video | Download | **Save to gallery** (Movies/Reel Studio) |
| Storage | `data/` folder | The app's private storage (deleted if the app is uninstalled) |

Android System WebView 94 or newer is needed (it updates through the Play Store).

**Signing:** add the same three secrets as PaisaTrack/PhoneGuard to this repository (`KEYSTORE_BASE64`, `SIGNING_STORE_PASSWORD`, `SIGNING_KEY_ALIAS`) so every version installs over the previous one. Without them CI builds a debug APK, and each new version must be installed after uninstalling the old one (which deletes the app's projects).

**Build the phone web app yourself:** `npm run build:mobile` writes a static site to `out-mobile/`. CI copies it into `android/app/src/main/assets/web` and runs Gradle.

## Deploy for free

The app needs FFmpeg, Python and a background worker, so it can't run on Vercel's free tier. Instead, the included `Dockerfile` packages everything into one container.

> **Set `APP_PASSWORD`** on any public deployment. Without it, anyone with the link can see and delete your projects and media. With it, the browser asks for the password once (any user name works).

### Option A — GitHub Codespaces (free, no card, good for testing)

A Codespace is a small cloud computer that runs the app and gives you a URL you can open on your phone. A free GitHub account includes about 120 core-hours a month (60 hours on the default 2-core machine). It stops after 30 idle minutes and its files stay until you delete it. The `.devcontainer` folder sets everything up.

1. On the repository page choose **Code → Codespaces → Create codespace on feature/ai-reel-studio**.
2. Wait for the first setup (about 5–10 minutes: FFmpeg, Python packages, build). The app then starts by itself.
3. Open the **Ports** tab, find port **3000**, and open its forwarded address. By default only you can open it, while signed in to GitHub, which is fine for testing on your own phone.
4. To let someone else open it, right-click the port → **Port Visibility → Public**, and set `APP_PASSWORD` first (`export APP_PASSWORD=...` then restart with `npm start`).
5. If the app isn't running after the Codespace wakes up, run `npm start` in its terminal. Logs are in `/tmp/reel-studio.log`.

### Option B — any server with Docker (permanent, keeps your files)

This works on, for example, an [Oracle Cloud Always Free](https://www.oracle.com/cloud/free/) VM (up to 4 ARM cores and 24 GB RAM; both x86 and ARM work):

```bash
git clone https://github.com/guru-1212/videoEditor.git && cd videoEditor
docker build -t ai-reel-studio .
docker run -d --name reel --restart unless-stopped \
  -p 80:7860 -v reel-data:/app/data -e APP_PASSWORD='choose-a-password' \
  ai-reel-studio
```

Open port 80 in the server's firewall, then visit `http://<server-ip>`. For HTTPS, put [Caddy](https://caddyserver.com) in front, or use a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).

## Configuration

All settings are optional. Copy `.env.example` to `.env.local` to change them locally, or set them as environment variables or secrets on your host.

| Variable | Default | What it does |
| --- | --- | --- |
| `APP_PASSWORD` | unset (open) | One shared password for the whole site |
| `DATA_DIR` | `./data` | Projects, uploads, analysis results and renders |
| `MAX_UPLOAD_MB` | `2048` | Largest accepted upload |
| `RENDER_WORKERS` | auto | Parallel render processes per export (auto = sized to CPU cores and free memory, max 4) |
| `FFMPEG_PATH`, `FFPROBE_PATH` | bundled | Use your own FFmpeg |
| `PYTHON_PATH` | `analyzer/.venv` | Python used for beat analysis |
| `RENDER_KEEP_WORK` | unset | `1` keeps a failed export's work files for debugging |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run setup` | One-time setup: FFmpeg check, Python environment, librosa |
| `npm run dev` | Development: web app (hot reload) + worker |
| `npm run build` / `npm start` | Production build / run web app + worker |
| `npm run build:mobile` | Static phone build in `out-mobile/` (used by the Android app) |
| `npm run test:all` | Type check + unit & integration tests + Python tests |
| `npm run lint` | ESLint |
| `npm run smoke` | End-to-end check over the API against a running server: upload → analyse → generate → export → verify (`SMOKE_URL`, `SMOKE_PASSWORD`) |
| `npm run e2e` | Browser test with your installed Edge/Chrome (Playwright) |
| `npm run demo` | Builds a sample reel from synthetic media into `samples/output/` |
| `npm run samples` | Writes the synthetic test music/photos/videos to `samples/` |

## How it works

```text
Browser (Next.js UI) ──HTTP──▶ Next.js API routes ──▶ data/ (JSON + media files)
       │                                                   ▲
       │ same render engine                                │ job queue (files)
       ▼                                                   │
 Canvas preview                         Worker (Node) ─────┘
                                          ├─ probe: thumbnails, filmstrips, proxies, scoring (FFmpeg)
                                          ├─ analyze: Python + librosa (kept warm)
                                          └─ render: frame renderer → FFmpeg H.264/AAC, in parallel chunks
```

- `src/lib/engine/`: the editing engine (project model, generator, styles, keyframes, motion, transitions, effects, compositor). It is shared, so the preview and the exported MP4 are drawn by the same code.
- `src/app/`, `src/components/`: pages and editor UI. `src/lib/editor/` holds editor state (undo/redo, autosave, commands).
- `worker/`: background jobs. `analyzer/`: the Python beat and section analysis.
- Projects are plain JSON in `DATA_DIR/projects/`, so they are easy to back up or inspect.

## Troubleshooting

- **"Worker offline"**: start the app with `npm run dev` or `npm start` (both run the worker), not `next dev` alone.
- **Music analysis fails**: run `npm run setup` again; it repairs the Python environment.
- **Export says "Ran out of memory"**: close other heavy apps or export at a lower resolution. `RENDER_WORKERS=1` uses the least memory.
- **A company web filter shows a warning page for `localhost`**: open <http://127.0.0.1:3000> instead, or ask IT to allow it.
- **Phone can't open the app over Wi-Fi**: both devices must be on the same network. Use `npm run build && npm start`, and allow Node.js through the firewall.
- **"Upload failed (413)"**: a proxy in front of the app rejected a large request. Uploads over 8 MB are sent in pieces since this version; update (`git pull`) and restart the app.
- **Older videos don't use "best moments"**: the worker analyses videos uploaded before the feature when it starts; restart the app once (`npm start`) and reload the editor.
