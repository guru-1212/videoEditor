#!/usr/bin/env node
/**
 * Keeps `npm start` from serving an outdated build.
 *
 *   node scripts/ensure-build.mjs          (runs before `npm start`) builds when there is no build
 *                                          yet, or the code changed (new git commit) since the last one
 *   node scripts/ensure-build.mjs --mark   (runs after `npm run build`) records which commit was built
 *
 * Without git (e.g. inside the Docker image) only the "no build yet" check applies.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const buildId = path.join(root, ".next", "BUILD_ID");
const marker = path.join(root, ".next", "source-commit");

function headCommit() {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  return r.status === 0 ? r.stdout.trim() : null;
}

if (process.argv.includes("--mark")) {
  const head = headCommit();
  if (head) writeFileSync(marker, head);
  process.exit(0);
}

const head = headCommit();
const built = existsSync(marker) ? readFileSync(marker, "utf8").trim() : null;
let reason = null;
if (!existsSync(buildId)) reason = "no build yet";
else if (head && built !== head) reason = built ? "the code changed since the last build" : "the build's version is unknown";

if (!reason) process.exit(0);
console.log(`Building the app first (${reason})… this takes a few minutes.`);
const r = spawnSync("npm", ["run", "build"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
