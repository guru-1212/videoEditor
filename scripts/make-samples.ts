/**
 * Generates a sample project's assets (royalty-free, synthesized here):
 *   - music.wav: 124 BPM track â€” quiet 8-bar intro, then a loud "drop" with snare and hats
 *   - photo-*.jpg/png: colourful landscape & portrait stills
 *   - clip-*.mp4/mov: short test videos with audio
 *
 * Usage: npx tsx scripts/make-samples.ts [outDir] [--seconds 30]
 */
import { createCanvas } from "@napi-rs/canvas";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { FFMPEG } from "../src/lib/server/ffmpeg";

export function synthMusic(seconds: number, bpm = 124, sr = 44100): Buffer {
  const n = Math.round(seconds * sr);
  const data = new Float32Array(n);
  const beat = 60 / bpm;
  const dropAt = beat * 32; // 8 bars
  let seed = 12345;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const chords = [220, 174.6, 261.6, 196];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const loud = t >= dropAt;
    const bi = Math.floor(t / beat);
    const tb = t - bi * beat;
    // Kick on every beat (accent on bar start)
    const kickAmp = (bi % 4 === 0 ? 1 : 0.75) * (loud ? 1 : 0.45);
    const kf = 50 + 90 * Math.exp(-tb * 30);
    let s = kickAmp * Math.sin(2 * Math.PI * kf * tb) * Math.exp(-tb * 9);
    // Snare on 2 and 4 after the drop
    if (loud && bi % 2 === 1) s += 0.35 * noise() * Math.exp(-tb * 22);
    // Off-beat hats
    const th = t - (bi + 0.5) * beat;
    if (th >= 0 && th < 0.08) s += (loud ? 0.12 : 0.05) * noise() * Math.exp(-th * 60);
    // Pad chords, one per bar
    const f = chords[Math.floor(bi / 4) % chords.length];
    s += (loud ? 0.12 : 0.18) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.5 * t));
    data[i] = s * 0.5;
  }
  // Fade the ends.
  for (let i = 0; i < sr * 0.05; i++) {
    data[i] *= i / (sr * 0.05);
    data[n - 1 - i] *= i / (sr * 0.05);
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  return buf;
}

const PALETTES = [
  ["#ff6b6b", "#feca57"],
  ["#48dbfb", "#0abde3"],
  ["#1dd1a1", "#10ac84"],
  ["#5f27cd", "#c56cf0"],
  ["#ff9ff3", "#f368e0"],
  ["#222f3e", "#576574"],
  ["#ee5253", "#0abde3"],
  ["#feca57", "#ff9f43"],
];

export function synthPhoto(i: number, w: number, h: number): { png: Buffer; jpg: Buffer } {
  const c = createCanvas(w, h);
  const ctx = c.getContext("2d");
  const [a, b] = PALETTES[i % PALETTES.length];
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Sun / subject on one side so the focal point is off-centre.
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.arc(w * (0.3 + 0.4 * ((i * 37) % 10) / 10), h * 0.35, Math.min(w, h) * 0.12, 0, Math.PI * 2);
  ctx.fill();
  // Hills
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += w / 20) ctx.lineTo(x, h * 0.7 + Math.sin(x / w * 6 + i) * h * 0.06);
  ctx.lineTo(w, h);
  ctx.fill();
  // Fine texture for sharpness scoring.
  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  for (let k = 0; k < 40; k++) {
    ctx.beginPath();
    ctx.moveTo((k * w) / 40, 0);
    ctx.lineTo((k * w) / 40 + w * 0.1, h);
    ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  ctx.font = `bold ${Math.round(Math.min(w, h) * 0.22)}px Arial`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(i + 1), w / 2, h * 0.6);
  return { png: c.toBuffer("image/png"), jpg: c.toBuffer("image/jpeg", 90) };
}

export function makeSamples(outDir: string, seconds = 30): { music: string; photos: string[]; videos: string[] } {
  fs.mkdirSync(outDir, { recursive: true });
  const music = path.join(outDir, "music.wav");
  fs.writeFileSync(music, synthMusic(seconds));
  const photos: string[] = [];
  const sizes: [number, number][] = [
    [1600, 1067],
    [1080, 1620],
    [1200, 1200],
    [1920, 1080],
    [1080, 1350],
    [1500, 1000],
  ];
  sizes.forEach(([w, h], i) => {
    const { png, jpg } = synthPhoto(i, w, h);
    const file = path.join(outDir, i % 3 === 2 ? `photo-${i + 1}.png` : `photo-${i + 1}.jpg`);
    fs.writeFileSync(file, i % 3 === 2 ? png : jpg);
    photos.push(file);
  });
  const videos: string[] = [];
  const vids: [string, string][] = [
    ["clip-1.mp4", "testsrc2=size=1280x720:rate=30"],
    ["clip-2.mov", "gradients=size=720x1280:rate=30:speed=0.02:n=5"],
  ];
  for (const [name, src] of vids) {
    const file = path.join(outDir, name);
    const r = spawnSync(
      FFMPEG,
      ["-v", "error", "-y", "-f", "lavfi", "-i", `${src}`, "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=48000", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file],
      { windowsHide: true },
    );
    if (r.status !== 0) throw new Error(`ffmpeg failed for ${name}: ${r.stderr?.toString()}`);
    videos.push(file);
  }
  return { music, photos, videos };
}

const isMain = process.argv[1] && /make-samples/.test(process.argv[1]);
if (isMain) {
  const out = path.resolve(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "samples");
  const si = process.argv.indexOf("--seconds");
  const secs = si > 0 ? Number(process.argv[si + 1]) : 30;
  const res = makeSamples(out, secs);
  console.log(`Samples written to ${out}:`);
  console.log(` music: ${path.basename(res.music)}`);
  console.log(` photos: ${res.photos.map((p) => path.basename(p)).join(", ")}`);
  console.log(` videos: ${res.videos.map((p) => path.basename(p)).join(", ")}`);
}
