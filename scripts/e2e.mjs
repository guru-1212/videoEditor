#!/usr/bin/env node
/**
 * End-to-end smoke test in a real browser (Edge or Chrome already installed on the machine):
 * dashboard → new reel → guided setup (music, beat analysis, media, style) → generate →
 * playback → edit + undo → export → download check.
 *
 *   npm run build && npm run e2e          (E2E_HEADED=1 to watch it)
 *
 * Starts its own server (port 3100) and worker against a temporary DATA_DIR, so your real
 * projects are untouched. Screenshots go to samples/e2e/.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const root = process.cwd();
const PORT = Number(process.env.E2E_PORT || 3100);
const BASE = `http://localhost:${PORT}`;
const outDir = path.join(root, "samples", "e2e");
const samples = path.join(root, "samples");
mkdirSync(outDir, { recursive: true });

if (!existsSync(path.join(samples, "music.wav"))) {
  console.log("Generating sample media…");
  spawnSync(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "scripts/make-samples.ts", "samples"], { stdio: "inherit" });
}

const dataDir = mkdtempSync(path.join(os.tmpdir(), "reel-e2e-"));
const env = { ...process.env, DATA_DIR: dataDir, PORT: String(PORT) };
const procs = [];
const start = (args, name) => {
  const p = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[${name}] ${d}`));
  p.stderr.on("data", (d) => process.stdout.write(`[${name}] ${d}`));
  procs.push(p);
  return p;
};
start([path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], "web");
start([path.join(root, "node_modules/tsx/dist/cli.mjs"), "worker/index.ts"], "worker");

const cleanup = () => {
  for (const p of procs) p.kill();
  setTimeout(() => rmSync(dataDir, { recursive: true, force: true }), 1500);
};
process.on("exit", cleanup);

const step = (m) => console.log(`\x1b[36m▶\x1b[0m ${m}`);
const pass = (m) => console.log(`\x1b[32m✔\x1b[0m ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, timeout = 60000) {
  const t0 = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* retry */
    }
    if (Date.now() - t0 > timeout) throw new Error(`Timed out waiting for ${what}`);
    await sleep(400);
  }
}

function findBrowser() {
  const c = [
    process.env.BROWSER_PATH,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  const found = c.find((p) => existsSync(p));
  if (!found) throw new Error("No Chrome/Edge found. Set BROWSER_PATH.");
  return found;
}

const errors = [];
let browser;
try {
  step("Waiting for server and worker");
  await waitFor(async () => {
    const r = await fetch(`${BASE}/api/health`);
    return r.ok && (await r.json()).workerOnline;
  }, "server + worker", 90000);
  pass("Server and worker online");

  browser = await chromium.launch({ executablePath: findBrowser(), headless: !process.env.E2E_HEADED, args: ["--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

  step("Dashboard");
  await page.goto(BASE);
  // If a corporate web filter shows a warning page for localhost, run with E2E_HEADED=1 and click
  // through it yourself within two minutes.
  await page.getByText("Turn a song and a camera roll into a reel").waitFor({ timeout: process.env.E2E_HEADED ? 120000 : 30000 });
  await page.screenshot({ path: path.join(outDir, "01-dashboard.png") });
  pass("Dashboard renders");

  step("Galleries render previews");
  for (const route of ["templates", "transitions", "effects", "library", "settings", "projects"]) {
    await page.goto(`${BASE}/${route}`);
    await page.waitForLoadState("networkidle");
    await sleep(500);
    await page.screenshot({ path: path.join(outDir, `02-${route}.png`) });
  }
  pass("All sidebar pages render");

  step("Create a reel");
  await page.goto(BASE);
  await page.getByRole("button", { name: "Create a reel" }).click();
  await page.waitForURL(/\/editor\//);
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Add photos & videos").first().waitFor();
  await page.screenshot({ path: path.join(outDir, "03-wizard-clips.png") });

  step("Upload photos and videos");
  const media = readdirSync(samples).filter((f) => /\.(jpg|png|mp4|mov)$/i.test(f)).map((f) => path.join(samples, f));
  await dialog.locator('input[type="file"]').first().setInputFiles(media);
  await waitFor(async () => (await dialog.getByText("In this reel").count()) > 0 && (await dialog.getByText("Processing…").count()) === 0, "media processing", 180000);
  await page.screenshot({ path: path.join(outDir, "04-wizard-media.png") });
  pass(`${media.length} files uploaded and processed`);
  await dialog.getByRole("button", { name: "Next" }).click();

  step("Upload music → beat analysis");
  await dialog.locator('input[type="file"]').first().setInputFiles(path.join(samples, "music.wav"));
  await dialog.locator("[data-beat-plan]").waitFor({ timeout: 180000 });
  await dialog.locator("[data-more-options-open]").click();
  await dialog.locator("[data-option=Beats]").click();
  await dialog.getByText("Tempo").waitFor();
  const bpmText = await dialog.locator("text=/\\d+ BPM/").first().textContent();
  await page.screenshot({ path: path.join(outDir, "05-wizard-beats.png") });
  pass(`Beat analysis done: ${bpmText}`);
  await dialog.getByRole("button", { name: "Done" }).click();
  await dialog.getByRole("button", { name: "Next" }).click();

  step("Style → more options → make");
  await dialog.getByText("Pick a style").waitFor();
  await dialog.getByRole("button", { name: /^Dynamic/ }).click();
  await sleep(800);
  await page.screenshot({ path: path.join(outDir, "06-wizard-style.png") });
  await dialog.locator("[data-option=Details]").click();
  await dialog.getByRole("button", { name: "15s" }).click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await dialog.locator("[data-option=Text]").click();
  await dialog.getByPlaceholder("e.g. Summer ’26").fill("E2E Test");
  await dialog.getByRole("button", { name: "Done" }).click();
  await dialog.getByRole("button", { name: "Make reel", exact: true }).click();
  await dialog.getByText("Your reel is ready").waitFor({ timeout: 30000 });
  await page.screenshot({ path: path.join(outDir, "07-wizard-done.png") });
  pass("Reel generated");

  step("Playback");
  await dialog.getByRole("button", { name: "Watch it" }).click();
  await sleep(2500);
  await page.screenshot({ path: path.join(outDir, "08-editor-playing.png") });
  await page.keyboard.press("Space");
  const clips = await page.locator("[data-clip-type=media]").count();
  if (clips < 3) throw new Error(`Expected several media clips, found ${clips}`);
  const brightness = await page.evaluate(() => {
    const c = document.querySelector("[data-preview-root] canvas");
    const g = c.getContext("2d");
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4 * 97) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / (4 * 97)) / 3;
  });
  if (brightness < 8) throw new Error(`Preview looks black (mean ${brightness.toFixed(1)})`);
  pass(`Preview renders (${clips} media clips, mean brightness ${brightness.toFixed(0)})`);

  step("Edit: select, duplicate, undo, split");
  const first = page.locator("[data-track=v1][data-clip-type=media]").nth(1);
  await first.click();
  await page.keyboard.press("Control+d");
  await waitFor(async () => (await page.locator("[data-clip-type=media]").count()) === clips + 1, "duplicate");
  await page.keyboard.press("Control+z");
  await waitFor(async () => (await page.locator("[data-clip-type=media]").count()) === clips, "undo");
  await page.keyboard.press("Control+Shift+z");
  await waitFor(async () => (await page.locator("[data-clip-type=media]").count()) === clips + 1, "redo");
  await page.keyboard.press("Control+z");
  await page.screenshot({ path: path.join(outDir, "09-editor-selected.png") });
  pass("Duplicate / undo / redo work");

  step("Inspector tabs");
  await first.click();
  for (const tab of ["Transform", "Motion", "Look", "Transition", "Clip"]) {
    await page.getByRole("button", { name: tab, exact: true }).first().click();
    await sleep(150);
  }
  await page.getByRole("button", { name: "Transition", exact: true }).first().click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).first().click().catch(() => {});
  await page.screenshot({ path: path.join(outDir, "10-inspector-transition.png") });
  pass("Inspector panels open");

  step("Autosave");
  await waitFor(async () => (await page.getByText(/Saved/).count()) > 0, "autosave", 15000);
  pass("Project autosaved");

  step("Export (quick draft)");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const exp = page.getByRole("dialog");
  await exp.getByRole("button", { name: /Quick draft/ }).click();
  await exp.getByRole("button", { name: "Export MP4" }).click();
  await sleep(4000);
  await page.screenshot({ path: path.join(outDir, "11-export-progress.png") });
  await exp.getByText("Export ready · verified").waitFor({ timeout: 300000 });
  const href = await exp.getByRole("link").first().getAttribute("href");
  const res = await fetch(`${BASE}${href}`);
  const size = Number(res.headers.get("content-length"));
  if (!res.ok || res.headers.get("content-type") !== "video/mp4" || size < 50000) throw new Error(`Bad download: ${res.status} ${res.headers.get("content-type")} ${size}`);
  await page.screenshot({ path: path.join(outDir, "12-export-done.png") });
  pass(`Export downloaded: ${(size / 1024 / 1024).toFixed(1)} MB`);

  step("Reload keeps the project");
  await page.reload();
  await page.locator("[data-clip-type=media]").first().waitFor();
  pass("Project restored after reload");

  const real = errors.filter((e) => !/favicon|Failed to load resource.*404/.test(e));
  if (real.length) {
    console.log("\nBrowser errors:\n" + real.map((e) => `  ${e}`).join("\n"));
    throw new Error(`${real.length} browser error(s)`);
  }
  console.log(`\n\x1b[32mE2E passed.\x1b[0m Screenshots: ${outDir}`);
} catch (e) {
  console.error(`\n\x1b[31mE2E failed:\x1b[0m ${e.message}`);
  if (errors.length) console.error(errors.slice(0, 20).join("\n"));
  try {
    const pages = browser?.contexts().flatMap((c) => c.pages()) ?? [];
    if (pages[0]) await pages[0].screenshot({ path: path.join(outDir, "failure.png") });
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  cleanup();
}
