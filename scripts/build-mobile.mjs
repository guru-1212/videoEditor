/**
 * Builds the phone version of the web app: a static site (no server) in out-mobile/, where
 * projects, media, beat analysis and exports all live and run on the device.
 * The Android app (android/) packs this folder; CI copies it into the APK's assets.
 *
 *   npm run build:mobile
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
// The person finder's program and models go into the APK, so it works offline.
const models = spawnSync(process.execPath, ["scripts/fetch-models.mjs"], { stdio: "inherit" });
if (models.status !== 0) process.exit(models.status ?? 1);
rmSync("out-mobile", { recursive: true, force: true });
const nextBin = require.resolve("next/dist/bin/next");
const r = spawnSync(process.execPath, [nextBin, "build"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_LOCAL_MODE: "1", NEXT_TELEMETRY_DISABLED: "1" },
});
if (r.status !== 0) process.exit(r.status ?? 1);
if (!existsSync("out-mobile/index.html")) {
  console.error("build:mobile: out-mobile/index.html is missing");
  process.exit(1);
}
if (!existsSync("out-mobile/models/mediapipe/pose_landmarker_lite.task")) {
  console.error("build:mobile: the pose model is missing from out-mobile/models/mediapipe/");
  process.exit(1);
}
console.log("Phone build ready in out-mobile/");
