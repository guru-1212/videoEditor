#!/usr/bin/env node
/**
 * The "Backlight" template, tapped through in the phone build at phone size: a video → a song → the
 * light on the user's own picture, ready looks, own changes, a saved look → make → export, then the
 * MP4's light is measured on the beats, and that the corners are black. Then a photo: it stays for the length asked for.
 *
 *   npm run build:mobile && BACK_FILM=someone.mp4 BACK_PHOTO=someone.jpg node scripts/e2e-back.mjs      (E2E_HEADED=1 to watch it)
 *
 * Without them plain grey ones are used: nobody is found, and the light shows the picture itself. Pictures go to samples/e2e/back-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-back-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
/** 30 s at 120 BPM: a kick on 1 and 3, a clap on 2 and 4; soft for 8 s, then loud. */
const SONG = path.join(tmp, "song.wav");
{
  const rate = 44100;
  const x = new Float32Array(rate * 30);
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    const b = t % 0.5;
    const n = Math.floor(t / 0.5);
    const loud = t >= 8 ? 1 : 0.35;
    x[i] = loud * 0.5 * ((n % 2 ? 0 : 1) * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-b * 30)) * b) * Math.exp(-b * 9) + (n % 2 ? 0.6 * (Math.random() * 2 - 1) * Math.exp(-b * 22) : 0) + (t >= 8 ? 0.2 : 0.08) * Math.sin(2 * Math.PI * [220, 174.6, 261.6, 196][Math.floor(n / 4) % 4] * t));
  }
  writeFileSync(`${SONG}.f32`, Buffer.from(x.buffer));
  ff("-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", `${SONG}.f32`, SONG);
}
const song = process.env.BACK_SONG ? path.resolve(process.env.BACK_SONG) : SONG;
const film = process.env.BACK_FILM ? path.resolve(process.env.BACK_FILM) : path.join(tmp, "film.mp4");
if (!process.env.BACK_FILM) ff("-f", "lavfi", "-i", "color=c=0x808080:s=540x960:r=30:d=12", "-f", "lavfi", "-i", "sine=f=300:d=12", ...x264, "-shortest", film);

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
page.on("console", (m) => /where the time went/.test(m.text()) && console.log("  " + m.text()));
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `back-${name}.png`) });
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
  if (!process.env.BACK_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
  const t0 = Date.now();
  await d.getByRole("button", { name: "Export MP4" }).click();
  await d.getByText("Export ready · verified").waitFor({ timeout: 400000 });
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

const layers = (p) => p.clips.filter((c) => c.fx?.kind === "beatGlow");
const ready = (ms = 90000) => page.waitForFunction(() => !document.querySelector("[data-wizard-next]").disabled, null, { timeout: ms });

const photo = process.env.BACK_PHOTO ? path.resolve(process.env.BACK_PHOTO) : path.join(tmp, "photo.png");
if (!process.env.BACK_PHOTO) ff("-f", "lavfi", "-i", "color=c=0x909090:s=600x900", "-frames:v", "1", photo);
const start = async (file) => {
  await page.goto(BASE);
  await page.locator("[data-start-back]").click();
  await page.waitForURL(/editor/);
  await d.locator("[data-wizard-steps]").waitFor();
  await d.locator("input[type=file]").first().setInputFiles(file);
  await ready();
  await next.click();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[role=dialog] audio"), null, { timeout: 60000 });
  await ready();
  await next.click();
  await d.locator("canvas[data-back-preview=on]").waitFor({ timeout: 60000 });
};
/** The most light in the preview for a while. */
const shines = () => page.waitForFunction(() => {
  const c = document.querySelector("canvas[data-back-preview]");
  const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < px.length; i += 40) n += px[i] > 90;
  return n > 100;
}, null, { timeout: 40000, polling: 60 });
const make = async () => {
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 90000 });
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(1200);
  await page.keyboard.press("Space");
};

try {
  step("A video: its own picture in the light");
  await start(film);
  await shines();
  await page.waitForTimeout(3500);
  await shines();
  await shot("1-light");
  for (const id of ["alone", "power", "reveal", "stage"]) {
    const b = d.locator(`[data-back-look="${id}"]`);
    await b.scrollIntoViewIfNeeded();
    await b.tap();
    ok((await b.getAttribute("aria-pressed")) === "true", `${id} is picked`);
  }
  ok((await d.locator("[data-back-save]").count()) === 0, "a ready look needs no saving");
  await d.locator("[data-back-controls]").getByText("Strong beats").tap();
  await d.locator("[data-back-save]").tap();
  ok((await d.locator('[data-back-look^="mine-"]').getAttribute("aria-pressed")) === "true", "my own mix is saved as a look");
  await d.locator("[data-back-controls]").getByText("Every beat").tap();
  await d.locator("[data-back-controls]").scrollIntoViewIfNeeded();
  await shot("2-controls");
  await make();
  const p = await saved();
  const [l] = layers(p);
  const main = p.clips.filter((c) => c.trackId === "v1");
  const len = Math.max(...main.map((c) => c.start + c.duration));
  ok(layers(p).length === 1 && main.length === 1 && l.fx.glow.back && l.fx.glow.back.on === "all" && Math.abs(l.duration - len) < 0.01, `one clip and one light, ${len} s`);
  await page.locator(`[data-clip="${l.id}"]`).tap();
  await page.waitForTimeout(700);
  await shot("3-timeline");

  step("Export");
  const out = await exportReel("back-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(0)} s`);
  const from = l.fx.glow.song.from;
  const beats = l.fx.glow.song.hits.map((h) => h.t - from).filter((t) => t > 1 && t < len - 1).slice(0, 8);
  let up = 0;
  for (const t of beats) {
    const [on, off] = [out.light(t + 0.02, 0.15, 0.1, 0.7, 0.6), out.light(t - 0.14, 0.15, 0.1, 0.7, 0.6)];
    console.log(`  ${t.toFixed(2)} s: ${off} → ${on}`);
    up += on > off;
  }
  ok(up >= beats.length - 1, `brighter on ${up} of ${beats.length} beats`);
  ok([0, 0.9].every((x) => out.light(3, x, 0.94, 0.1, 0.06) <= 6), "the lower corners are black");
  const at = [0, 2, 4].flatMap((i) => (beats[i] ? [beats[i] - 0.14, beats[i] + 0.02] : []));
  at.forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...at.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${at.length}`, path.join(outDir, "back-4-frames.png"));

  step("A photo stays for the length asked for");
  await start(photo);
  await d.getByText("10 s", { exact: true }).first().tap();
  await shines();
  await page.waitForTimeout(2500);
  await shines();
  await shot("5-photo");
  await make();
  const q = await saved();
  const row = q.clips.filter((c) => c.trackId === "v1");
  ok(row.length === 1 && Math.abs(row[0].duration - 10) < 0.05 && layers(q)[0].fx.glow.back, `one photo for ${row[0].duration} s, with the light`);

  step("From Effects: taken off and put on again");
  await page.getByText("Effects", { exact: true }).last().tap();
  await page.locator("[data-back-remove]").last().scrollIntoViewIfNeeded();
  await page.locator("[data-back-remove]").last().tap();
  ok(layers(await saved()).length === 0, "the light is off");
  if (!(await page.locator('[data-back-look="moon"]').last().isVisible())) await page.getByText("Effects", { exact: true }).last().tap();
  await page.locator('[data-back-look="moon"]').last().tap();
  const again = layers(await saved());
  ok(again.length === 1 && again[0].fx.glow.back && Math.abs(again[0].duration - 10) < 0.1, "one light again, over the whole reel");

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
