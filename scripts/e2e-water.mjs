#!/usr/bin/env node
/**
 * The "Water drops" template, tapped through in the phone build at phone size: a photo → a song →
 * the water, with its live preview and the places where drops fall → make → change it on the timeline
 * → export. Then the MP4 is measured: no cut or jump, water on the beats, rest in the silence. Then
 * three photos of different shapes.
 *
 *   npm run build:mobile && node scripts/e2e-water.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own photos and 120 BPM song; WATER_SONG=file.mp3 and WATER_PHOTO=photo.jpg use real ones,
 * WATER_HD=1 exports in full size. Pictures go to samples/e2e/water-*.png.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const web = path.resolve(process.env.WEB ?? "out-mobile");
const outDir = path.resolve(process.env.E2E_OUT ?? "samples/e2e");
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-water-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
/** 40 s at 120 BPM: soft for 16 s, silent for 3 s, then loud. */
const SONG = path.join(tmp, "song.wav");
{
  const rate = 44100;
  const x = new Float32Array(rate * 40);
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    const b = t % 0.5;
    const n = Math.floor(t / 0.5);
    if (t >= 16 && t < 19) continue;
    const loud = t >= 19 ? 1 : 0.4;
    x[i] = loud * 0.5 * ((n % 4 === 0 ? 1 : 0.7) * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-b * 30)) * b) * Math.exp(-b * 9) + (n % 2 ? 0.35 * (Math.random() * 2 - 1) * Math.exp(-b * 22) : 0) + 0.12 * Math.sin(2 * Math.PI * [220, 174.6, 261.6, 196][Math.floor(n / 4) % 4] * t));
  }
  writeFileSync(`${SONG}.f32`, Buffer.from(x.buffer));
  ff("-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", `${SONG}.f32`, SONG);
}
const song = process.env.WATER_SONG ? path.resolve(process.env.WATER_SONG) : SONG;
const photos = [["1080x1920", 0], ["1600x1000", 2], ["1500x2000", 4]].map(([size, at], i) => {
  const file = path.join(tmp, `photo${i}.jpg`);
  ff("-f", "lavfi", "-i", `mandelbrot=s=${size}:start_scale=${[2.2, 0.6, 0.05][i]}`, "-vf", `trim=start_frame=${at},hue=h=${at * 50},eq=brightness=0.12`, "-frames:v", "1", "-q:v", "3", file);
  return file;
});
if (process.env.WATER_PHOTO) photos[0] = path.resolve(process.env.WATER_PHOTO);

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
const browser = await chromium.launch({ executablePath: exe, headless: !process.env.E2E_HEADED, args: ["--autoplay-policy=no-user-gesture-required", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
page.setDefaultTimeout(30000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `water-${name}.png`) });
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
const exportReel = async (name) => {
  await page.getByRole("button", { name: "Export" }).first().click();
  if (!process.env.WATER_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
  const t0 = Date.now();
  await d.getByRole("button", { name: "Export MP4" }).click();
  await d.getByText("Export ready · verified").waitFor({ timeout: 180000 });
  const took = (Date.now() - t0) / 1000;
  const [dl] = await Promise.all([page.waitForEvent("download"), d.getByText("Download", { exact: true }).click()]);
  const mp4 = path.join(outDir, name);
  await dl.saveAs(mp4);
  await page.keyboard.press("Escape");
  const n = ff("-i", mp4, "-map", "0:v", "-vf", "scale=8:8", "-pix_fmt", "gray", "-f", "rawvideo", "-").length / 64;
  /** Brightness (0-255) of a part of the picture at `t`: x, y, w, h in fractions. */
  const light = (t, x, y, w, h) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},scale=1:1:flags=area`, "-pix_fmt", "gray", "-f", "rawvideo", "-")[0];
  const sound = (t) => {
    const b = ff("-ss", String(t), "-t", "0.3", "-i", mp4, "-ac", "1", "-ar", "16000", "-f", "f32le", "-");
    const s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
    return Math.sqrt(s.reduce((x, v) => x + v * v, 0) / s.length);
  };
  return { mp4, took, seconds: n / 30, light, sound };
};

const layer = (p) => p.clips.find((c) => c.fx?.kind === "water");
const row = (p) => p.clips.filter((c) => c.type === "media").sort((a, b) => a.start - b.start);
const start = async () => {
  await page.goto(BASE);
  await page.locator("[data-start-water]").click();
  await page.waitForURL(/editor/);
  await d.locator("[data-wizard-steps]").waitFor();
};
const ready = (ms = 90000) => page.waitForFunction(() => !document.querySelector("[data-wizard-next]").disabled, null, { timeout: ms });
const pick = (name) => page.getByRole("radio", { name, exact: true }).or(page.getByRole("button", { name, exact: true })).first().tap();
const makeIt = async () => {
  await ready();
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 60000 });
};
/** Every picture of an MP4, small and grey. */
const frames = (mp4, w = 72, h = 128) => {
  const px = ff("-i", mp4, "-map", "0:v", "-vf", `fps=30,scale=${w}:${h}:flags=area`, "-pix_fmt", "gray", "-f", "rawvideo", "-");
  const n = w * h;
  return { n: px.length / n, differ: (a, b) => { let s = 0; for (let i = 0; i < n; i++) s += Math.abs(px[a * n + i] - px[b * n + i]); return s / n; } };
};
/** A cut is one step between two pictures that is much larger than the steps around it; a wave grows and fades. */
const sudden = (f) => {
  const d = Array.from({ length: f.n - 1 }, (_, i) => f.differ(i, i + 1));
  return Math.max(...d.map((v, i) => v - Math.max(d[i - 1] ?? 0, d[i + 1] ?? 0)));
};

try {
  step("One photo and a song");
  await start();
  const names = (await d.locator("[data-wizard-steps] li").allInnerTexts()).map((x) => x.replace(/[^A-Za-z ]/g, "").trim()).join();
  ok(names.startsWith("Photos,Song,Water,Make"), `steps: ${names}`);
  ok(await next.isDisabled(), "it asks for a photo first");
  const files = d.locator("input[type=file]").first();
  ok(!/mp4/.test(await files.getAttribute("accept")), "only photos can be picked");
  await shot("1-photos");
  await files.setInputFiles(photos[0]);
  await ready();
  await next.click();
  ok(await next.isDisabled(), "it asks for the song");
  await d.locator("input[type=file]").first().setInputFiles(song);
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  await d.getByRole("radio", { name: "15s" }).or(d.getByRole("button", { name: /^15/ })).first().tap();
  await d.locator("[data-steps-song]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot("2-song");
  const count = async () => Number(await d.locator("[data-steps-landings]").getAttribute("data-steps-landings"));
  await pick("Beats");
  await page.waitForTimeout(250);
  const beats = await count();
  await pick("Strong");
  await page.waitForTimeout(250);
  ok((await count()) < beats, `fewer drops: ${beats} on the beats, ${await count()} on the strong ones`);
  await pick("Beats + notes");
  await page.waitForTimeout(250);
  ok((await count()) >= beats, `beats and notes: ${await count()}`);
  await shot("2-song");
  await pick("Beats");
  await next.click();

  step("The water");
  await d.locator("canvas[data-water-preview=on]").waitFor();
  await page.waitForTimeout(1200);
  await shot("3-water");
  const look = async () => (await saved()).water.look;
  const slider = d.locator("[data-water-look]").getByRole("slider").first();
  await slider.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  ok((await look()).strength > 0.42, `drop strength ${(await look()).strength}`);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await pick("Off");
  ok((await look()).float === 0, "the float can be turned off");
  await pick("Very slight");
  const photo = d.locator("[data-water-photo]");
  await photo.scrollIntoViewIfNeeded();
  await photo.tap({ position: { x: 30, y: 200 } });
  await photo.tap({ position: { x: 120, y: 160 } });
  const id = (await saved()).media[0].assetId;
  let spots = (await look()).spots[id];
  ok(spots.length === 2 && Math.abs(spots[0].x - 0.2) < 0.02, `two places tapped: ${JSON.stringify(spots)}`);
  await shot("4-places");
  await photo.tap({ position: { x: 120, y: 160 } });
  spots = (await look()).spots[id];
  ok(spots.length === 1, "tapping a mark takes it away");
  await d.locator("[data-water-sound]").tap();
  await page.waitForTimeout(1200);
  ok(await page.evaluate(() => !!document.querySelector("[data-water-sound][aria-pressed=true]")), "Hear it");
  await d.locator("[data-water-sound]").tap();
  await makeIt();
  await shot("5-done");
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Space");
  await shot("6-timeline");
  let p = await saved();
  const len = layer(p).duration;
  ok(row(p).length === 1 && row(p)[0].duration === len && !row(p)[0].transitionIn && !row(p)[0].motion && Math.abs(len - 15) < 0.05, `one still photo for ${len} s`);

  step("Change it on the timeline");
  await page.locator(`[data-clip="${layer(p).id}"]`).tap();
  await page.waitForTimeout(500);
  await shot("7-tools");
  await page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first().tap();
  await page.locator("[data-water-look]").waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  await shot("8-panel");
  await page.locator("[data-water-auto]").tap();
  p = await saved();
  ok(!layer(p).fx.water.spots[id] && !p.water.look.spots[id], "the app chooses the places again, in the reel and in its setup");
  await page.keyboard.press("Escape");

  step("Export");
  const out = await exportReel("water-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  const from = p.clips.find((c) => c.type === "audio").sourceIn;
  const hits = layer(p).fx.water.song.hits.map((h) => ({ ...h, at: h.t - from })).filter((h) => h.at > 0.4 && h.at < len - 0.6);
  const f = frames(out.mp4);
  const jump = sudden(f);
  ok(jump < 2, `no cut or jump anywhere: the most sudden step between two pictures is ${jump.toFixed(2)} of 255`);
  // How much the picture changes over a quarter of a second, from each beat and from where nothing falls.
  const change = (t) => f.differ(Math.max(0, Math.round(t * 30) - 1), Math.min(f.n - 1, Math.round(t * 30) + 7));
  const on = hits.map((h) => change(h.at));
  console.log(`  (change from each beat: ${on.map((v) => v.toFixed(2)).join(" ")})`);
  if (!process.env.WATER_SONG) {
    // The song is silent from 16 to 19 s.
    const still = [17.6, 18, 18.4].map((t) => change(t - from));
    console.log(`  (in the silent part: ${still.map((v) => v.toFixed(2)).join(" ")})`);
    ok(!hits.some((h) => h.t > 16.1 && h.t < 18.9), "no drop falls in the silent part");
    ok(on.reduce((a, b) => a + b, 0) / on.length > 1.5 * (still.reduce((a, b) => a + b, 0) / still.length), "the water moves on the beats, and rests without them");
  }
  ok(out.sound(hits[2].at) > 0.02, "the song is heard");
  const grab = [0.05, hits[3].at - 0.07, hits[3].at + 0.35, (layer(p).fx.water.song.drop ?? from + 7) - from + 0.7, len - 0.05];
  grab.forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=360:-1", path.join(tmp, `f${i}.png`)));
  ff(...grab.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${grab.length}`, path.join(outDir, "water-9-frames.png"));

  step("Three photos of different shapes");
  await start();
  await d.locator("input[type=file]").first().setInputFiles(photos);
  await page.waitForFunction(() => document.querySelectorAll("[data-reel-media]").length === 3, null, { timeout: 60000 });
  await ready();
  await next.click();
  await d.getByText(/Pick from library/).tap();
  await d.locator("[data-steps-song]").waitFor({ timeout: 1500 }).catch(async () => {
    await d.locator("input[type=file]").first().setInputFiles(song);
    await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  });
  await ready();
  await d.getByRole("radio", { name: "15s" }).or(d.getByRole("button", { name: /^15/ })).first().tap();
  await next.click();
  await d.locator("canvas[data-water-preview=on]").waitFor();
  await d.getByText("Opens in a ring").scrollIntoViewIfNeeded();
  await shot("10-photos");
  await makeIt();
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(800);
  await page.keyboard.press("Space");
  p = await saved();
  const list = row(p);
  ok(list.length === 4 && list[3].assetId === list[0].assetId && list.slice(1).every((c) => c.transitionIn.at), `photos at ${list.map((c) => c.start.toFixed(1)).join(", ")} s, and the first one again`);
  ok(list.some((c) => c.fit === "blur"), "the wide photo is shown whole");
  const many = await exportReel("water-photos.mp4");
  const g = frames(many.mp4);
  const cut = sudden(g);
  const ends = g.differ(0, g.n - 1);
  ok(cut < 4 && ends < 6, `no hard cut (most sudden step ${cut.toFixed(2)}), and the end looks like the start (${ends.toFixed(2)})`);
  const mid = list[1].start;
  [mid - 1.2, mid - 0.8, mid - 0.4, mid, mid + 1.2, many.seconds - 0.05].forEach((t, i) => ff("-ss", String(t), "-i", many.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `w${i}.png`)));
  ff(...[0, 1, 2, 3, 4, 5].flatMap((i) => ["-i", path.join(tmp, `w${i}.png`)]), "-filter_complex", "hstack=inputs=6", path.join(outDir, "water-11-photos.png"));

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
