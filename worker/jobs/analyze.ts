/**
 * Analyze job: FFmpeg converts any supported audio to mono 22.05 kHz WAV, then the Python
 * librosa analyzer detects tempo, beats, downbeats, energy and sections.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { FFMPEG, run } from "../../src/lib/server/ffmpeg";
import { assetDir, getAsset, keyOf, readJson, resolveKey, saveAsset } from "../../src/lib/server/store";
import type { BeatAnalysis } from "../../src/lib/engine/types";
import type { JobContext } from "../context";

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

export function pythonPath(): string {
  // Only trust PYTHON_PATH when it names a program: some tools (e.g. the Codespaces Python feature)
  // set it to an install *folder*, and spawning a folder fails with EACCES.
  const fromEnv = process.env.PYTHON_PATH;
  if (fromEnv && isFile(fromEnv)) return fromEnv;
  const root = process.cwd();
  const win = path.join(root, "analyzer", ".venv", "Scripts", "python.exe");
  const nix = path.join(root, "analyzer", ".venv", "bin", "python");
  if (existsSync(win)) return win;
  if (existsSync(nix)) return nix;
  return process.platform === "win32" ? "python" : "python3";
}

type AnalyzeRequest = { id: string; input: string; output: string; sensitivity: number; bpm: number | null; waveform: string };
type Pending = { req: AnalyzeRequest; onProgress: (pct: number, msg: string) => void; resolve: () => void; reject: (e: Error) => void };

/**
 * One long-lived `analyze.py --serve` process: librosa/numba import once (15-20 s) instead of on
 * every job. Requests are handled one at a time; a cancelled or crashed request kills the process
 * and the next request starts a fresh one.
 */
class AnalyzerProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private queue: Pending[] = [];
  private current: Pending | null = null;
  private stderr = "";

  warm() {
    this.start().catch(() => {}); // failures surface on the first real request
  }

  request(req: AnalyzeRequest, onProgress: Pending["onProgress"], signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const p: Pending = { req, onProgress, resolve, reject };
      const onAbort = () => {
        if (this.current === p) this.kill(new Error("Cancelled"));
        else {
          this.queue = this.queue.filter((q) => q !== p);
          reject(new Error("Cancelled"));
        }
      };
      if (signal.aborted) return reject(new Error("Cancelled"));
      signal.addEventListener("abort", onAbort, { once: true });
      const done = <T,>(fn: (v: T) => void) => (v: T) => {
        signal.removeEventListener("abort", onAbort);
        fn(v);
      };
      p.resolve = done(resolve as (v: void) => void);
      p.reject = done(reject);
      this.queue.push(p);
      void this.pump();
    });
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      const child = spawn(pythonPath(), [path.join(process.cwd(), "analyzer", "analyze.py"), "--serve"], {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", NUMBA_CACHE_DIR: path.join(process.cwd(), "data", "tmp", "numba") },
      });
      this.child = child;
      this.stderr = "";
      let buf = "";
      let isReady = false;
      child.stdout.on("data", (d: Buffer) => {
        buf += d.toString();
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line === "READY") {
            isReady = true;
            resolve();
          } else this.onLine(line);
        }
      });
      child.stderr.on("data", (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-8000)));
      child.on("error", (e) => {
        const err = new Error(`Could not start the Python analyzer (${e.message}). Run "npm run setup".`);
        if (!isReady) reject(err);
        this.reset(err);
      });
      child.on("close", (code) => {
        if (this.child !== child) return;
        const tail = this.stderr.trim().split("\n").slice(-3).join(" ");
        const err = new Error(`Audio analyzer stopped (exit code ${code})${tail ? `: ${tail}` : ""}`);
        if (!isReady) reject(err);
        this.reset(err);
      });
    });
    return this.ready;
  }

  private onLine(line: string) {
    const cur = this.current;
    if (!cur) return;
    const m = /^PROGRESS\s+(\d+(?:\.\d+)?)\s*(.*)$/.exec(line);
    if (m) return cur.onProgress(Number(m[1]), m[2]);
    if (line === `DONE ${cur.req.id}`) {
      this.current = null;
      cur.resolve();
      void this.pump();
      return;
    }
    if (line.startsWith(`ERROR ${cur.req.id} `)) {
      let msg = line.slice(`ERROR ${cur.req.id} `.length);
      try {
        msg = JSON.parse(msg).error ?? msg;
      } catch {
        /* plain text */
      }
      this.current = null;
      cur.reject(new Error(`Audio analysis failed: ${msg}`));
      void this.pump();
    }
  }

  private async pump() {
    if (this.current || !this.queue.length) return;
    const next = this.queue.shift()!;
    this.current = next;
    try {
      await this.start();
    } catch (e) {
      if (this.current === next) this.current = null;
      next.reject(e as Error);
      return void this.pump();
    }
    if (this.current !== next) return; // cancelled while starting
    this.child!.stdin.write(JSON.stringify(next.req) + "\n");
  }

  private kill(err: Error) {
    const child = this.child;
    this.reset(err);
    child?.kill();
  }

  /** Forget the process and fail the in-flight request; queued requests start a new process. */
  private reset(err: Error) {
    this.child = null;
    this.ready = null;
    const cur = this.current;
    this.current = null;
    cur?.reject(err);
    if (this.queue.length) void this.pump();
  }

  dispose() {
    this.queue = [];
    this.kill(new Error("Worker shutting down"));
  }
}

export const analyzer = new AnalyzerProcess();

export async function runAnalyze(ctx: JobContext) {
  const { assetId, sensitivity = 0.5, manualBpm = null } = ctx.job.payload as { assetId: string; sensitivity?: number; manualBpm?: number | null };
  const asset = await getAsset(assetId);
  if (!asset) throw new Error("Audio file not found");
  const dir = assetDir(asset.id);
  const wav = path.join(dir, "audio.wav");

  if (!existsSync(wav)) {
    await ctx.update(0.03, "Decoding audio");
    await run(FFMPEG, ["-v", "error", "-y", "-i", resolveKey(asset.files.original), "-vn", "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le", wav], { signal: ctx.signal });
  }
  ctx.checkCancel();

  const out = path.join(dir, `analysis-${ctx.job.id}.json`);
  const waveform = path.join(dir, "waveform.json");

  await ctx.update(0.08, "Detecting beats");
  await analyzer.request(
    { id: ctx.job.id, input: wav, output: out, sensitivity, bpm: manualBpm || null, waveform },
    (pct, msg) => void ctx.update(0.08 + 0.9 * (pct / 100), msg || "Analysing"),
    ctx.signal,
  );
  ctx.checkCancel();

  const analysis = await readJson<BeatAnalysis>(out);
  if (!analysis) throw new Error("Analyzer produced no output");
  // Keep the latest analysis next to the asset for debugging / reproducibility.
  await fs.rename(out, path.join(dir, "analysis.json"));
  await saveAsset({ ...asset, duration: asset.duration ?? analysis.duration, files: { ...asset.files, wav: keyOf(wav), waveform: keyOf(waveform) } });
  ctx.result({ analysis, waveform: keyOf(waveform), analysisFile: keyOf(path.join(dir, "analysis.json")) });
  await ctx.update(1, `Found ${analysis.beats.length} beats at ${analysis.bpm} BPM`);
}
