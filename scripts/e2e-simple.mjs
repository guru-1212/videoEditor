#!/usr/bin/env node
/**
 * The "Simple" template, tapped through in the phone build at phone size: video, song, words, make
 * (nothing is cut) → a cut by hand → regenerate keeps it → export, then the MP4's length and sound
 * are measured. Then the same without a song: the video keeps its own sound.
 *
 *   npm run build:mobile && node scripts/e2e-simple.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own test video. Pictures go to samples/e2e/simple-*.png.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const web = path.resolve("out-mobile");
const outDir = path.resolve("samples/e2e");
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-simple-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
/** 9.4 s, not a whole number of beats, with a low tone as its own sound. */
const film = path.join(tmp, "film.mp4");
ff("-f", "lavfi", "-i", "testsrc2=s=540x960:r=30:d=9.4", "-f", "lavfi", "-i", "sine=f=300:r=44100:d=9.4", ...x264, film);
/** A 120 BPM click song, high notes only (2 kHz and up), so it can't be mistaken for the talk. */
const song = path.join(tmp, "song.wav");
ff("-f", "lavfi", "-i", "aevalsrc='0.7*sin(2*PI*2600*t)*exp(-18*mod(t,0.5))+0.25*sin(2*PI*3300*t)*exp(-6*mod(t,2))':s=44100:d=40", song);

const TYPES = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", txt: "text/plain", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", woff2: "font/woff2", ttf: "font/ttf", wasm: "application/wasm" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
  const file = [p, `${p}.html`, `${p}/index.html`, "index.html"].slice(0, p ? 3 : 4).map((f) => path.join(web, f)).find((f) => f.startsWith(web) && existsSync(f) && statSync(f).isFile());
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[file.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const step = (m) => console.log(`▶ ${m}`);
const ok = (cond, m) => {
  if (!cond) throw new Error(`Failed: ${m}`);
  console.log(`✔ ${m}`);
};
const exe = [process.env.BROWSER_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: !process.env.E2E_HEADED, args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
page.setDefaultTimeout(30000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `simple-${name}.png`) });
  // A step wider than the phone slides sideways and loses its left edge.
  const wide = await page.evaluate(() => [...document.querySelectorAll("[role=dialog]")].some((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0));
  ok(!wide, `${name}: the step is not wider than the phone`);
};


const d = page.getByRole("dialog");
const next = d.locator("[data-wizard-next]");
/** The newest reel on the device, read from its saved file (after autosave). */
const saved = async () => {
  await page.waitForTimeout(2200);
  return page.evaluate(async () => {
    const out = [];
    const walk = async (dir) => {
      for await (const h of dir.values()) {
        if (h.kind === "directory") await walk(h);
        else if (h.name.endsWith(".json")) {
          const j = JSON.parse(await (await h.getFile()).text());
          if (j.wizardStep !== undefined && j.clips) out.push(j);
        }
      }
    };
    await walk(await navigator.storage.getDirectory());
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  });
};
const row = (p) => p.clips.filter((c) => c.trackId === "v1").sort((a, b) => a.start - b.start);
const count = (p, t) => p.clips.filter((c) => c.trackId === t).length;
const start = async () => {
  await page.goto(BASE);
  await page.locator("[data-start-simple]").click();
  await page.waitForURL(/editor/);
  await d.locator("input[type=file]").first().setInputFiles(film);
  await page.waitForFunction(() => !document.querySelector("[data-wizard-next]").disabled, null, { timeout: 60000 });
};
const exportReel = async (name) => {
  await page.getByRole("button", { name: "Export" }).first().click();
  await d.getByRole("button", { name: /Quick draft/ }).click();
  await d.getByRole("button", { name: "Export MP4" }).click();
  await d.getByText("Export ready · verified").waitFor({ timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), d.getByText("Download", { exact: true }).click()]);
  const mp4 = path.join(outDir, name);
  await dl.saveAs(mp4);
  await page.keyboard.press("Escape");
  const rms = (filter) => {
    const b = ff("-ss", "0.5", "-t", "6", "-i", mp4, "-af", filter, "-ac", "1", "-ar", "44100", "-f", "f32le", "-");
    const s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
    return Math.sqrt(s.reduce((x, v) => x + v * v, 0) / s.length);
  };
  const frames = ff("-i", mp4, "-map", "0:v", "-vf", "scale=8:8", "-pix_fmt", "gray", "-f", "rawvideo", "-").length / 64;
  return { mp4, seconds: frames / 30, high: rms("highpass=f=2000:p=2,highpass=f=2000:p=2"), low: rms("lowpass=f=600:p=2,lowpass=f=600:p=2") };
};

try {
  step("Setup: video, song, words");
  await start();
  ok((await d.locator("[data-wizard-steps] li").allInnerTexts()).map((x) => x.replace(/[^A-Za-z]/g, "")).join() === "Video,Song,Text,Make", "four steps: Video, Song, Text, Make");
  await shot("1-video");
  await next.click();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[role=dialog] audio"), null, { timeout: 60000 });
  await shot("2-song");
  await next.click();
  await d.getByPlaceholder(/Summer/).fill("Day one");
  await d.locator("[data-more-options-open]").click();
  ok((await d.locator("[data-option]").evaluateAll((l) => l.map((e) => e.dataset.option))).join() === "Filter,Beat FX,Details", "More options: filter, beat effects, length and feel");
  await d.locator("[data-option='Beat FX']").click();
  await d.locator("[data-wizard-beatfx]").waitFor();
  await next.click();
  await d.getByPlaceholder(/Summer/).waitFor();
  await shot("3-text");
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 60000 });
  await shot("4-done");
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Space");

  step("Nothing is cut");
  const p = await saved();
  const len = row(p)[0].duration;
  ok(row(p).length === 1 && Math.abs(len - 9.4) < 0.1, `one clip, the whole video (${len} s)`);
  ok(count(p, "a1") === 1 && count(p, "fx") > 0 && p.clips.some((c) => c.text?.content === "Day one"), `the song, ${count(p, "fx")} beat effects and the words`);
  await shot("5-timeline");

  step("A cut by hand, then make it again");
  await page.locator(`[data-clip="${row(p)[0].id}"]`).tap();
  await page.locator("[data-tool=split]").tap();
  const cut = row(await saved()).map((c) => [c.start, c.sourceIn, c.duration]);
  ok(cut.length === 2 && Math.abs(cut[0][2] + cut[1][2] - len) < 0.05, `split at ${cut[0][2]} s, nothing lost`);
  await page.locator("[data-more-open]").tap();
  await page.getByText("New variation").tap();
  const again = await saved();
  ok(JSON.stringify(row(again).map((c) => [c.start, c.sourceIn, c.duration])) === JSON.stringify(cut), "New variation keeps the cut");
  ok(count(again, "fx") > 0, "and still has beat effects");

  step("Export");
  const out = await exportReel("simple-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s`);
  ok(out.high > 0.02 && out.low < 0.01, "the song is heard, the video's own sound is off");
  [0.3, 2.3, 4.5, 8.8].forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...[0, 1, 2, 3].flatMap((i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", "hstack=inputs=4", path.join(outDir, "simple-6-frames.png"));

  step("Without a song");
  await start();
  await next.click();
  await d.getByText("No song: keep the video’s own sound").click();
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 60000 });
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Space");
  const q = await saved();
  ok(row(q).length === 1 && count(q, "fx") === 0 && count(q, "a1") === 0, "one whole clip, no beat effects");
  const own = await exportReel("simple-own-sound.mp4");
  ok(own.low > 0.02, "the video's own sound is heard");

  if (errors.length) throw new Error(`Page errors:\n${errors.join("\n")}`);
  console.log(`\nPassed. Pictures: ${outDir}`);
} catch (e) {
  console.error(`\n${e.message}`);
  if (errors.length) console.error(errors.join("\n"));
  await shot("failure").catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
