#!/usr/bin/env node
/**
 * The "Beat Glow" template, tapped through in the phone build at phone size: a video → a song → every
 * ready look → make → change it on the timeline → export, then the MP4's light is measured on the
 * beats and between them. Then: put on, changed and taken off from Effects in a "Simple" reel.
 *
 *   npm run build:mobile && GLOW_FILM=someone-training.mp4 node scripts/e2e-glow.mjs      (E2E_HEADED=1 to watch it)
 *
 * Without GLOW_FILM a plain grey video is used: then nobody is found, and the light only colours the picture.
 * Makes its own 120 BPM song; GLOW_SONG=file.mp3 uses a real one, GLOW_HD=1 exports in full size. Pictures go to samples/e2e/glow-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-glow-"));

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
const song = process.env.GLOW_SONG ? path.resolve(process.env.GLOW_SONG) : SONG;
const film = process.env.GLOW_FILM ? path.resolve(process.env.GLOW_FILM) : path.join(tmp, "film.mp4");
if (!process.env.GLOW_FILM) ff("-f", "lavfi", "-i", "color=c=0x808080:s=540x960:r=30:d=12", "-f", "lavfi", "-i", "sine=f=300:d=12", ...x264, "-shortest", film);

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
  await page.screenshot({ path: path.join(outDir, `glow-${name}.png`) });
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
  if (!process.env.GLOW_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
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

try {
  step("A video, a song and a look");
  await page.goto(BASE);
  await page.locator("[data-start-glow]").click();
  await page.waitForURL(/editor/);
  await d.locator("[data-wizard-steps]").waitFor();
  const names = (await d.locator("[data-wizard-steps] li").allInnerTexts()).map((x) => x.replace(/[^A-Za-z ]/g, "").trim()).join();
  ok(names.startsWith("Video,Song,Light,Make"), `steps: ${names}`);
  await d.locator("input[type=file]").first().setInputFiles(film);
  await ready();
  await next.click();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[role=dialog] audio"), null, { timeout: 60000 });
  await ready();
  await next.click();
  await d.locator("[data-glow-looks]").waitFor();
  // The samples move: one picture is dark, so the brightest of a few is kept.
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-glow-look="ring"] canvas');
    const px = c?.getContext("2d").getImageData(0, 0, c.width, c.height * 0.3).data;
    let n = 0;
    if (px) for (let i = 0; i < px.length; i += 4) n += px[i] + px[i + 1] + px[i + 2] > 380;
    return n > 60;
  }, null, { timeout: 15000, polling: 60 });
  await shot("1-looks");
  const looks = await d.locator("[data-glow-look]").evaluateAll((l) => l.map((e) => e.dataset.glowLook));
  ok(looks.length === 8, `8 looks: ${looks.join(", ")}`);
  for (const id of looks) {
    const b = d.locator(`[data-glow-look="${id}"]`);
    await b.scrollIntoViewIfNeeded();
    await b.tap();
    ok((await b.getAttribute("aria-pressed")) === "true", `${id} is picked`);
  }
  await d.locator('[data-glow-look="ring"]').tap();
  await d.locator("[data-glow-controls]").scrollIntoViewIfNeeded();
  await shot("2-controls");
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 90000 });
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(6000);
  await shot("3-playing");
  await page.keyboard.press("Space");

  step("One layer over the whole video, on the beats");
  const p = await saved();
  const [l] = layers(p);
  const main = p.clips.filter((c) => c.trackId === "v1");
  const len = Math.max(...main.map((c) => c.start + c.duration));
  ok(layers(p).length === 1 && main.length === 1 && l.start === 0 && Math.abs(l.duration - len) < 0.01, `one clip and one light layer, ${len} s`);
  const { hits, drop } = l.fx.glow.song;
  ok(hits.length > 10, `${hits.length} beats, big moment: ${JSON.stringify(drop)}`);
  console.log("  first beats", hits.slice(0, 6).map((h) => `${h.t}${h.clap ? "c" : "k"}`).join(" "));

  step("Change it on the timeline");
  await page.locator(`[data-clip="${l.id}"]`).tap();
  await page.waitForTimeout(1200);
  await shot("4-timeline");

  step("Export");
  const out = await exportReel("glow-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(0)} s`);
  const inReel = hits.filter((h) => !h.clap && h.t > 1 && h.t < len - 1 && (!drop || h.t < drop.from - 1.2));
  let up = 0;
  for (const h of inReel.slice(0, 8)) {
    const [on, off] = [out.light(h.t + 0.07, 0, 0, 1, 1), out.light(h.t - 0.05, 0, 0, 1, 1)];
    console.log(`  ${h.t.toFixed(2)} s: ${off} → ${on}`);
    up += on > off + 2;
  }
  ok(up >= Math.min(8, inReel.length) - 1, `the picture lights up on ${up} of ${Math.min(8, inReel.length)} kicks`);
  const at = [inReel[1].t - 0.05, inReel[1].t + 0.07, inReel[1].t + 0.57, ...(drop && drop.from < len ? [drop.from - 0.2, drop.from + 0.08, drop.from + 1.08] : [])];
  at.forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...at.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${at.length}`, path.join(outDir, "glow-5-frames.png"));

  step("From Effects, in a reel of another template");
  await page.goto(BASE);
  await page.locator("[data-start-simple]").click();
  await page.waitForURL(/editor/);
  await d.locator("input[type=file]").first().setInputFiles(film);
  await ready();
  await next.click();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[role=dialog] audio"), null, { timeout: 60000 });
  await ready();
  await next.click();
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 90000 });
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(800);
  await page.keyboard.press("Space");
  ok(layers(await saved()).length === 0, "no light at first");
  await page.getByText("Effects", { exact: true }).last().tap();
  const look = (id) => page.locator(`[data-glow-look="${id}"]`).last();
  await look("red").scrollIntoViewIfNeeded();
  await shot("6-effects");
  await look("red").tap();
  let q = await saved();
  ok(layers(q).length === 1 && layers(q)[0].fx.glow.light === "soft" && layers(q)[0].fx.glow.song.hits.length > 10, "one tap puts it on the whole reel, on the beats");
  if (!(await look("hex").isVisible())) await page.getByText("Effects", { exact: true }).last().tap();
  await look("hex").tap();
  q = await saved();
  ok(layers(q).length === 1 && layers(q)[0].fx.glow.light === "hex", "another look changes it, no second layer");
  await page.locator("[data-glow-remove]").last().tap();
  ok(layers(await saved()).length === 0, "taken off again");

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
