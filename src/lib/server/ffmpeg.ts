/**
 * FFmpeg / FFprobe helpers. Binaries come from ffmpeg-static / ffprobe-static so nothing
 * needs installing; FFMPEG_PATH / FFPROBE_PATH override them (e.g. in Docker).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);

function resolveBinary(envVar: string, pkg: string, pick: (m: unknown) => string | null): string {
  const fromEnv = process.env[envVar];
  if (fromEnv) return fromEnv;
  try {
    const p = pick(require_(pkg));
    if (p) return p;
  } catch {
    /* fall through */
  }
  return envVar === "FFMPEG_PATH" ? "ffmpeg" : "ffprobe";
}

export const FFMPEG = resolveBinary("FFMPEG_PATH", "ffmpeg-static", (m) => m as string);
export const FFPROBE = resolveBinary("FFPROBE_PATH", "ffprobe-static", (m) => (m as { path: string }).path);

export interface RunOptions {
  /** Called with ffmpeg's `out_time` in seconds while running (needs `-progress pipe:2` style args). */
  onTime?: (sec: number) => void;
  signal?: AbortSignal;
  stdin?: boolean;
}

export interface RunResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

/** Run a binary, collecting output. Rejects on non-zero exit with the stderr tail. */
export function run(bin: string, args: string[], opts: RunOptions = {}): Promise<RunResult> & { child: ChildProcess } {
  const child = spawn(bin, args, { windowsHide: true, stdio: [opts.stdin ? "pipe" : "ignore", "pipe", "pipe"] });
  const out: Buffer[] = [];
  let err = "";
  const promise = new Promise<RunResult>((resolve, reject) => {
    child.stdout!.on("data", (d: Buffer) => out.push(d));
    child.stderr!.on("data", (d: Buffer) => {
      const s = d.toString();
      err += s;
      if (err.length > 200_000) err = err.slice(-100_000);
      if (opts.onTime) {
        const m = /time=(\d+):(\d+):(\d+\.?\d*)/g;
        let last: RegExpExecArray | null = null;
        let x: RegExpExecArray | null;
        while ((x = m.exec(s))) last = x;
        if (last) opts.onTime(+last[1] * 3600 + +last[2] * 60 + +last[3]);
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ code: 0, stdout: Buffer.concat(out), stderr: err });
      else reject(new Error(`${bin.split(/[\\/]/).pop()} exited with code ${code}: ${err.trim().split("\n").slice(-6).join("\n")}`));
    });
    opts.signal?.addEventListener("abort", () => child.kill("SIGKILL"), { once: true });
  });
  return Object.assign(promise, { child });
}

export interface ProbeResult {
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  videoCodec?: string;
  audioCodec?: string;
  rotation: number;
  formatName: string;
  sampleRate?: number;
  frames?: number;
}

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  const j = JSON.parse(stdout.toString()) as {
    format?: { duration?: string; format_name?: string };
    streams?: {
      codec_type: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
      sample_rate?: string;
      nb_frames?: string;
      tags?: { rotate?: string };
      side_data_list?: { rotation?: number }[];
      disposition?: { attached_pic?: number };
    }[];
  };
  const streams = j.streams ?? [];
  const v = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const a = streams.find((s) => s.codec_type === "audio");
  const rate = (r?: string) => {
    if (!r) return undefined;
    const [n, d] = r.split("/").map(Number);
    return d ? n / d : n;
  };
  let rotation = 0;
  if (v?.tags?.rotate) rotation = Number(v.tags.rotate) || 0;
  const sd = v?.side_data_list?.find((x) => typeof x.rotation === "number");
  if (sd?.rotation) rotation = sd.rotation;
  const duration = Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0) || 0;
  return {
    duration,
    width: v?.width,
    height: v?.height,
    fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate),
    hasAudio: !!a,
    hasVideo: !!v,
    videoCodec: v?.codec_name,
    audioCodec: a?.codec_name,
    rotation: ((Math.round(rotation) % 360) + 360) % 360,
    formatName: j.format?.format_name ?? "",
    sampleRate: a?.sample_rate ? Number(a.sample_rate) : undefined,
    frames: v?.nb_frames ? Number(v.nb_frames) : undefined,
  };
}

/** Raw RGB24 pixels of an image/video frame, downscaled (used for media scoring). */
export async function rawRgb(file: string, width: number, height: number, seekSec?: number): Promise<Buffer> {
  const args = ["-v", "error"];
  if (seekSec && seekSec > 0) args.push("-ss", seekSec.toFixed(3));
  args.push("-i", file, "-frames:v", "1", "-vf", `scale=${width}:${height}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1");
  const { stdout } = await run(FFMPEG, args);
  return stdout;
}
