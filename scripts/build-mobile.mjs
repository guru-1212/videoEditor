/**
 * Builds the phone version of the web app: a static site (no server) in out-mobile/, where
 * projects, media, beat analysis and exports all live and run on the device.
 * The Android app (android/) packs this folder; CI copies it into the APK's assets.
 *
 *   npm run build:mobile
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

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
/*
 * On Windows, Next writes a page's data as folders (__next.a/b/__PAGE__.txt), but the pages ask for
 * one file (__next.a.b.__PAGE__.txt), as a Linux build has it. Without it, opening a page from
 * another one sometimes stayed blank.
 */
const flatten = (dir, inside = "") => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const from = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (inside) flatten(from, `${inside}.${e.name}`);
      else if (e.name.startsWith("__next.")) flatten(from, from);
      else flatten(from);
      if (inside || e.name.startsWith("__next.")) rmSync(from, { recursive: true });
    } else if (inside) renameSync(from, `${inside}.${e.name}`);
  }
};
flatten("out-mobile");
if (!existsSync("out-mobile/models/mediapipe/pose_landmarker_lite.task")) {
  console.error("build:mobile: the pose model is missing from out-mobile/models/mediapipe/");
  process.exit(1);
}
for (const f of ["deepfilternet3.wasm", "deepfilternet3.bin"])
  if (!existsSync(`out-mobile/models/voice/${f}`)) {
    console.error(`build:mobile: the noise remover is missing: out-mobile/models/voice/${f}`);
    process.exit(1);
  }
console.log("Phone build ready in out-mobile/");
