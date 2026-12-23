/**
 * Puts Google's MediaPipe program and models (Apache-2.0) in public/models/mediapipe/, so the app
 * finds people (pose, cut-out) offline: the phone build packs them into the APK. Each file is
 * downloaded once and checked against its known fingerprint.
 *
 *   node scripts/fetch-models.mjs          (run by npm run build:mobile)
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const VERSION = "0.10.14";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = "https://storage.googleapis.com/mediapipe-models";
export const FILES = [
  { name: "vision_bundle.mjs", url: `${CDN}/vision_bundle.mjs`, sha256: "e77f281f9619150d937023c355bae170e9120e3b9e43f1e23a2a7bee07197669" },
  { name: "vision_wasm_internal.js", url: `${CDN}/wasm/vision_wasm_internal.js`, sha256: "9440cf0cc0cea21800e31581ec32aeedcc5fbf9df4509796bbc7d3f99e52ab9c" },
  { name: "vision_wasm_internal.wasm", url: `${CDN}/wasm/vision_wasm_internal.wasm`, sha256: "f82a8e6c05e08a44cc9f9e7ec5f845935bcbb1b1500ebe8c2f4812fb4e2917dc" },
  { name: "selfie_segmenter.tflite", url: `${MODELS}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`, sha256: "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b" },
  { name: "pose_landmarker_lite.task", url: `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`, sha256: "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a" },
];

const dir = join("public", "models", "mediapipe");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

mkdirSync(dir, { recursive: true });
let failed = false;
for (const f of FILES) {
  const path = join(dir, f.name);
  if (existsSync(path) && sha(readFileSync(path)) === f.sha256) continue;
  process.stdout.write(`Downloading ${f.name}… `);
  try {
    const res = await fetch(f.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha(buf) !== f.sha256) throw new Error("the file isn't the expected one (fingerprint differs)");
    writeFileSync(path, buf);
    console.log(`${(buf.length / 1e6).toFixed(1)} MB`);
  } catch (e) {
    console.log("failed");
    console.error(`  ${f.name}: ${e instanceof Error ? e.message : e}`);
    failed = true;
  }
}
if (failed) {
  console.error("fetch-models: some files are missing; the app would need the internet to find people.");
  process.exit(1);
}
console.log("MediaPipe files ready in public/models/mediapipe/");
