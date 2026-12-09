#!/usr/bin/env node
/**
 * One-time setup: checks FFmpeg and creates the Python virtual environment for the beat analyzer.
 *
 *   npm run setup
 *
 * Uses `uv` when available (fast, can fetch Python 3.12 by itself); otherwise any Python 3.10–3.13
 * on PATH with the standard venv + pip. Safe to run again.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const win = process.platform === "win32";
const venv = path.join(root, "analyzer", ".venv");
const venvPython = path.join(venv, win ? "Scripts/python.exe" : "bin/python");
const reqs = path.join(root, "analyzer", "requirements.txt");

const ok = (m) => console.log(`\x1b[32m✔\x1b[0m ${m}`);
const info = (m) => console.log(`\x1b[36m›\x1b[0m ${m}`);
const fail = (m) => console.log(`\x1b[31m✖\x1b[0m ${m}`);

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8", shell: false, ...opts });
  return { code: r.status ?? (r.error ? 127 : 1), out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

function pyVersion(cmd, pre = []) {
  const r = run(cmd, [...pre, "-c", "import sys; print('%d.%d' % sys.version_info[:2])"], { quiet: true });
  if (r.code !== 0) return null;
  const v = r.out.split(/\s+/).pop();
  const [maj, min] = v.split(".").map(Number);
  return maj === 3 && min >= 10 && min <= 13 ? v : null;
}

console.log("\nAI Reel Studio · setup\n");

// 1) FFmpeg (bundled via ffmpeg-static / ffprobe-static, overridable with FFMPEG_PATH / FFPROBE_PATH)
const require = createRequire(import.meta.url);
const ffmpeg = process.env.FFMPEG_PATH || require("ffmpeg-static");
const ffprobe = process.env.FFPROBE_PATH || require("ffprobe-static").path;
for (const [name, bin] of [["FFmpeg", ffmpeg], ["FFprobe", ffprobe]]) {
  const r = run(bin, ["-version"], { quiet: true });
  if (r.code === 0) ok(`${name}: ${r.out.split("\n")[0]}`);
  else {
    fail(`${name} not runnable at ${bin}. Reinstall dependencies (npm install) or set ${name.toUpperCase()}_PATH.`);
    process.exitCode = 1;
  }
}

// 2) Python analyzer environment
if (existsSync(venvPython) && pyVersion(venvPython)) {
  info(`Python environment exists (${pyVersion(venvPython)}) — installing/updating packages`);
} else {
  const uv = run("uv", ["--version"], { quiet: true }).code === 0;
  if (uv) {
    info("Creating Python 3.12 environment with uv (downloads Python if needed)…");
    if (run("uv", ["venv", venv, "--python", "3.12"]).code !== 0) {
      fail("uv could not create the environment");
      process.exit(1);
    }
  } else {
    const candidates = win ? [["py", ["-3.12"]], ["py", ["-3.11"]], ["py", ["-3"]], ["python", []], ["python3", []]] : [["python3.12", []], ["python3.11", []], ["python3", []], ["python", []]];
    const found = candidates.find(([c, pre]) => pyVersion(c, pre));
    if (!found) {
      fail("No Python 3.10–3.13 found.");
      console.log(`
  Install uv (free, ~10 MB) and re-run \`npm run setup\` — it will fetch Python 3.12 for you:
    Windows (PowerShell):  powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
    macOS / Linux:         curl -LsSf https://astral.sh/uv/install.sh | sh
  …or install Python 3.12 from https://www.python.org/downloads/ and re-run.
`);
      process.exit(1);
    }
    const [cmd, pre] = found;
    info(`Creating virtual environment with ${cmd} ${pre.join(" ")} (Python ${pyVersion(cmd, pre)})…`);
    if (run(cmd, [...pre, "-m", "venv", venv]).code !== 0) {
      fail("Could not create the virtual environment");
      process.exit(1);
    }
  }
}

const hasUv = run("uv", ["--version"], { quiet: true }).code === 0;
// Environments created by uv have no pip; bootstrap it when uv isn't around to install for us.
if (!hasUv && run(venvPython, ["-m", "pip", "--version"], { quiet: true }).code !== 0) {
  info("Bootstrapping pip…");
  run(venvPython, ["-m", "ensurepip", "--upgrade"], { quiet: true });
}
const install = hasUv
  ? run("uv", ["pip", "install", "--python", venvPython, "-r", reqs])
  : run(venvPython, ["-m", "pip", "install", "--disable-pip-version-check", "-r", reqs]);
if (install.code !== 0) {
  fail("Installing Python packages failed (see output above).");
  process.exit(1);
}
const check = run(venvPython, ["-c", "import librosa, numpy, scipy, soundfile; print(librosa.__version__)"], { quiet: true });
if (check.code === 0) ok(`Beat analyzer ready (librosa ${check.out.split("\n").pop()})`);
else {
  fail(`Analyzer import check failed:\n${check.out}`);
  process.exit(1);
}

// 3) Data folder & env file
const data = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data");
mkdirSync(data, { recursive: true });
ok(`Data folder: ${data}`);
const envLocal = path.join(root, ".env.local");
if (!existsSync(envLocal) && existsSync(path.join(root, ".env.example"))) {
  copyFileSync(path.join(root, ".env.example"), envLocal);
  ok("Created .env.local from .env.example (all values optional)");
}

console.log("\nAll set. Start the app with:\n\n  npm run dev\n\nthen open http://localhost:3000\n");
