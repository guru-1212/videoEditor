#!/usr/bin/env node
/**
 * The two "Beat Steps" ideas that are a whole reel of their own, tapped through in the phone build at phone size:
 * two balls with two photos and names (they meet at the big moment and end in a heart), then the user's own place
 * with tapped things. Both are exported, and the MP4s are checked: the colours of both balls, and the light of the hits.
 *
 *   npm run build:mobile && node scripts/e2e-steps-pair.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own 120 BPM song and photos. Pictures go to samples/e2e/pair-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-pair-"));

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
const flat = (name, color, extra = "null") => {
  const file = path.join(tmp, name);
  ff("-f", "lavfi", "-i", `color=c=${color}:s=600x800`, "-vf", extra, "-frames:v", "1", file);
  return file;
};
const red = flat("red.png", "0xe01818");
const green = flat("green.png", "0x18c828");
const room = flat("room.png", "0x808080", "drawbox=x=60:y=500:w=180:h=20:color=0xc0c0c0:t=fill,drawbox=x=360:y=380:w=180:h=20:color=0xc0c0c0:t=fill");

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
  await page.screenshot({ path: path.join(outDir, `pair-${name}.png`) });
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
/** Where a colour is in a frame: how much of the picture it fills (%), and its middle from left (0) to right (1). */
const find = (mp4, t, is) => {
  const px = ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=108:192:flags=area", "-pix_fmt", "rgb24", "-f", "rawvideo", "-");
  let [n, x] = [0, 0];
  for (let i = 0; i < px.length; i += 3) if (is(px[i], px[i + 1], px[i + 2])) (n++, (x += (i / 3) % 108));
  return { part: Math.round((n / (px.length / 3)) * 1000) / 10, x: n ? x / n / 108 : NaN };
};
const isRed = (r, g, b) => r > 90 && r > g * 1.9 && r > b * 1.9;
const isGreen = (r, g, b) => g > 90 && g > r * 1.7 && g > b * 1.5;
const strip = (mp4, times, name) => {
  times.forEach((t, i) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...times.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${times.length}`, path.join(outDir, `pair-${name}.png`));
};

try {
  step("Two balls");
  await toLook();
  await pictures();
  await choose("idea-hidden");
  await choose("idea-pair");
  await d.locator("[data-steps-pair]").waitFor();
  ok((await checked("idea-pair")) === "true" && (await checked("idea-hidden")) === "false", "two balls are on, and the hidden picture went off");
  for (const [who, file] of [[1, red], [2, green]]) {
    await d.locator(`[data-steps-file=pair-${who}]`).setInputFiles(file);
    await d.locator(`[data-steps-pair] img[alt="Ball ${who}"]`).waitFor({ timeout: 60000 });
  }
  await d.getByRole("textbox", { name: "Names under the heart" }).fill("Aarav & Meera");
  await d.getByLabel("Colour of ball 2").fill("#ff66aa");
  await d.locator("[data-steps-pair]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await shot("1-photos");
  await tab("End");
  await page.waitForTimeout(400);
  await shot("2-end-tab");
  await makeIt();
  await watch();
  const p = await saved();
  const l = ball(p).fx.steps;
  ok(l.ball === "photo" && l.photo && l.pair.on && l.pair.photo && l.pair.photo !== l.photo, "both photos are saved");
  ok(l.pair.text === "Aarav & Meera" && l.pair.color === "#ff66aa", "names and colour are saved");
  await shot("3-timeline");
  const out = await exportReel("pair-reel.mp4");
  const len = ball(p).duration;
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  const drop = l.song.drop - p.clips.find((c) => c.type === "audio").sourceIn;
  const early = [1.2, 2.2, 3.2].map((t) => [find(out.mp4, t, isRed), find(out.mp4, t, isGreen)]);
  ok(early.every(([a, b]) => a.part > 0.3 && b.part > 0.3 && a.x < b.x), `first the red one is left and the green one right (${early.map(([a, b]) => `${a.x.toFixed(2)}/${b.x.toFixed(2)}`).join(", ")})`);
  const end = [find(out.mp4, len - 0.7, isRed), find(out.mp4, len - 0.7, isGreen)];
  ok(end.every((e) => e.part > 0.3), `both are in the last picture (${end.map((e) => e.part).join(" % and ")} %)`);
  strip(out.mp4, [1.2, 3.2, drop - 0.2, drop + 0.1, drop + 1.6, len - 0.5], "4-frames");

  step("Your own place");
  await toLook();
  await pictures();
  if ((await checked("idea-pair")) === "true") await choose("idea-pair");
  await choose("idea-place");
  await d.locator("[data-steps-place]").waitFor();
  await d.getByText("Choose a photo of your place, or take it off").waitFor();
  await shot("5-place");
  await d.locator("[data-steps-file=place]").setInputFiles(room);
  const map = d.locator("[data-steps-places]");
  await map.waitFor({ timeout: 60000 });
  const put = async (x, y) => {
    await map.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const b = await map.boundingBox();
    await page.touchscreen.tap(b.x + b.width * x, b.y + b.height * y);
    await page.waitForTimeout(200);
  };
  await put(0.25, 0.625);
  await put(0.75, 0.475);
  await put(0.5, 0.25);
  await d.locator("[data-steps-place='3']").waitFor();
  await put(0.5, 0.25);
  await d.locator("[data-steps-place='2']").waitFor();
  ok(true, "three places tapped, one taken away again");
  await page.waitForTimeout(1200);
  await shot("6-places");
  await makeIt();
  await watch();
  const q = await saved();
  const s = ball(q).fx.steps;
  ok(s.place.on && s.place.spots.length === 2 && Math.abs(s.place.spots[0].x - 0.25) < 0.03 && Math.abs(s.place.spots[1].y - 0.475) < 0.03 && Math.abs(s.place.ratio - 0.75) < 0.01, `the places are saved (${s.place.spots.map((x) => `${x.x}, ${x.y}`).join(" · ")})`);
  await shot("7-timeline");
  const res = await exportReel("place-reel.mp4");
  ok(Math.abs(res.seconds - ball(q).duration) < 0.1, `the MP4 is ${res.seconds.toFixed(2)} s, made in ${res.took.toFixed(1)} s`);
  // The photo fills the height; its sides are cut away.
  const cut = (x) => 0.5 + (x - 0.5) * (0.75 / (9 / 16));
  const lights = Array.from({ length: 12 }, (_, i) => 5 + i / 6).map((t) => [res.light(t, cut(0.25) - 0.06, 0.64, 0.12, 0.05), res.light(t, cut(0.75) - 0.06, 0.49, 0.12, 0.05)]);
  for (const k of [0, 1]) {
    const v = lights.map((x) => x[k]);
    ok(Math.max(...v) > Math.min(...v) * 1.3 + 5, `place ${k + 1} lights up on its hits (${v.join(" ")})`);
  }
  strip(res.mp4, [0.4, 5, 5.17, 5.5, 5.67, ball(q).duration - 0.4], "8-place-frames");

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
