#!/usr/bin/env node
/**
 * What makes people watch a "Beat Steps" reel to its end, tapped through in the phone build at phone size:
 * the hidden picture (with the spot shown last), the endless tower and the near miss, all in one reel → make →
 * export, then the MP4 is checked: the spot is dark until the end. The next reel is the next floor, with
 * another look and without the last photo.
 *
 *   npm run build:mobile && node scripts/e2e-steps-ideas.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own 120 BPM song. Pictures go to samples/e2e/ideas-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-ideas-"));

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
const song = process.env.STEPS_SONG ? path.resolve(process.env.STEPS_SONG) : SONG;
const photo = path.join(tmp, "photo.png");
ff("-f", "lavfi", "-i", "color=c=0xd02040:s=600x800", "-vf", "drawbox=x=180:y=160:w=240:h=200:color=0x20ff40:t=fill", "-frames:v", "1", photo);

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
  await page.screenshot({ path: path.join(outDir, `ideas-${name}.png`) });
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
  if (!process.env.STEPS_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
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

const ball = (p) => p.clips.find((c) => c.fx?.kind === "beatSteps");
const start = async () => {
  await page.goto(BASE);
  await page.locator("[data-start-steps]").click();
  await page.waitForURL(/editor/);
  await d.locator("[data-wizard-steps]").waitFor();
};
const ready = (ms = 90000) => page.waitForFunction(() => !document.querySelector("[data-wizard-next]").disabled, null, { timeout: ms });
const makeIt = async () => {
  await ready();
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 60000 });
};
const watch = async () => {
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Space");
};
const choose = async (id) => {
  const b = d.locator(`[data-steps-choice="${id}"]`);
  await b.scrollIntoViewIfNeeded();
  await b.tap();
};
const tab = (name) => d.locator("[data-steps-look]").getByRole("button", { name, exact: true }).or(d.locator("[data-steps-look]").getByRole("radio", { name, exact: true })).or(d.locator("[data-steps-look]").getByRole("tab", { name, exact: true })).first().tap();
const pictures = () => page.waitForFunction(() => [...document.querySelectorAll("[data-steps-choice]")].every((b) => b.querySelector("img")), null, { timeout: 30000 });

/** Sets the song and goes to the look. */
const toLook = async () => {
  await start();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  await d.getByRole("radio", { name: "15s" }).or(d.getByRole("button", { name: /^15/ })).first().tap();
  await next.click();
  await next.click();
  await d.locator("canvas[data-steps-preview=on]").waitFor();
};
const checked = (id) => d.locator(`[data-steps-choice="${id}"]`).getAttribute("aria-checked");
/** How many of 100 dots of a frame are the green field of the photo. */
// (A green light tube has more blue in it than the spot.)
const green = (mp4, t) => {
  const px = ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=108:192:flags=area", "-pix_fmt", "rgb24", "-f", "rawvideo", "-");
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i + 1] > 110 && px[i + 1] > px[i] * 1.8 && px[i + 1] > px[i + 2] * 2.9) n++;
  return Math.round((n / (px.length / 3)) * 1000) / 10;
};

try {
  step("All three in one reel");
  await toLook();
  await pictures();
  await choose("idea-hidden");
  await d.locator("[data-steps-hidden]").waitFor();
  ok((await checked("idea-hidden")) === "true", "the hidden picture is on, and asks for a photo");
  await d.getByText("Choose the photo to hide, or take it off").waitFor();
  await shot("1-photo");
  await d.locator("[data-steps-file=hidden]").setInputFiles(photo);
  const spot = d.locator("[data-steps-spot]");
  await spot.waitFor({ timeout: 60000 });
  await spot.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const b = await spot.boundingBox();
  await page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.32);
  await d.getByRole("textbox", { name: "Under the picture at the end" }).fill("It's green!");
  await page.waitForTimeout(3500);
  await shot("2-hidden");
  await choose("idea-floor");
  await d.locator("[data-steps-floor='1']").waitFor();
  await choose("idea-almost");
  await page.waitForTimeout(1600);
  await shot("3-almost");
  await tab("End");
  await d.getByText("The hidden picture is the end of this reel").waitFor();
  await makeIt();
  await watch();
  const p = await saved();
  const l = ball(p).fx.steps;
  ok(Math.abs(l.hidden.x - 0.5) < 0.03 && Math.abs(l.hidden.y - 0.32) < 0.03 && Math.abs(l.hidden.ratio - 0.75) < 0.01, `the spot that was tapped is saved (${l.hidden.x}, ${l.hidden.y})`);
  ok(l.hidden.text === "It's green!" && l.floor.on && l.floor.n === 1 && l.almost === true, "text, floor and near miss are saved");
  await shot("4-timeline");

  step("The MP4");
  const out = await exportReel("ideas-reel.mp4");
  const len = ball(p).duration;
  ok(Math.abs(out.seconds - len) < 0.1, `it is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  const before = [2, 5, 8, 11].map((t) => green(out.mp4, t));
  const after = green(out.mp4, len - 1);
  ok(Math.max(...before) < after / 2 && after > 1.5, `the spot is hidden until the end (green ${before.join(", ")} %, then ${after} %)`);
  const drop = l.song.drop - p.clips.find((c) => c.type === "audio").sourceIn;
  const grab = [0.3, 4, drop - 0.7, drop + 0.1, len - 1.6, len - 0.25];
  grab.forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...grab.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${grab.length}`, path.join(outDir, "ideas-5-frames.png"));

  step("The next reel is the next floor");
  await toLook();
  await d.locator("[data-steps-floor='2']").waitFor();
  ok(await d.locator("[data-steps-choice^='look-'][aria-checked=true]").getAttribute("data-steps-choice") !== "look-chrome", "with another look");
  ok((await d.locator("[data-steps-spot]").count()) === 0 && (await checked("idea-hidden")) === "true", "and it asks for a new photo");
  await choose("idea-hidden");
  ok((await d.locator("[data-steps-hidden]").count()) === 0, "the picture can be taken off");
  await d.getByRole("button", { name: "One floor more" }).tap();
  await d.locator("[data-steps-floor='3']").waitFor();
  await d.getByRole("button", { name: "Flat glow" }).or(d.getByRole("radio", { name: "Flat glow" })).first().tap();
  await pictures();
  await d.locator("[data-steps-show=start]").tap();
  await page.waitForTimeout(250);
  await shot("6-floor3-flat");
  await makeIt();
  await watch();
  const q = await saved();
  ok(ball(q).fx.steps.floor.n === 3 && !ball(q).fx.steps.hidden.on, "floor 3 is made");
  await page.locator(`[data-clip="${ball(q).id}"]`).tap();
  await page.waitForTimeout(500);
  await page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first().tap();
  await page.locator("[data-steps-ideas]").waitFor({ timeout: 8000 });
  await page.locator('[data-steps-choice="idea-floor"]').tap();
  ok(ball(await saved()).fx.steps.floor.on === false, "and changed on the timeline");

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
