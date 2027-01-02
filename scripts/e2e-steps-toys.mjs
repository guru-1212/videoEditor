#!/usr/bin/env node
/**
 * The toy cricketers of a "Beat Steps" reel, tapped through in the phone build at phone size (and on a narrow phone):
 * the ready look, twelve figures and the mixed ones, one that is chosen without a connection, ready colours and single
 * colours that stay with their figure, what is said where there is no room for them, and the exported MP4.
 *
 *   npm run build:mobile && node scripts/e2e-steps-toys.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own 120 BPM song. Pictures go to samples/e2e/toys-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-toys-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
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
  await page.screenshot({ path: path.join(outDir, `toys-${name}.png`) });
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
const strip = (mp4, times, name) => {
  times.forEach((t, i) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...times.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${times.length}`, path.join(outDir, `toys-${name}.png`));
};

/** The figures of a reel, as it is saved. */
const toys = async () => (await saved()).steps.look.toys;
const box = d.locator("[data-steps-toys]");
const making = d.locator("[data-making-name]");
/** Until the figures that were chosen are there. How long that took, in seconds. */
const made = async () => {
  const from = Date.now();
  await page.waitForTimeout(400);
  await making.waitFor({ state: "detached", timeout: 60000 });
  return (Date.now() - from) / 1000;
};
const pick = async (id) => {
  await choose(`figure-${id}`);
  const took = await made();
  await page.waitForTimeout(700);
  ok((await toys()).figure === id, `${id}: chosen, and there after ${took.toFixed(1)} s`);
};
/** The longest time the page stood still since it was last asked (ms). */
const stood = () => page.evaluate(() => {
  const most = Math.round(Math.max(0, ...window.long));
  window.long = [];
  return most;
});

try {
  await page.addInitScript(() => {
    window.long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.long.push(e.duration))).observe({ type: "longtask" });
  });
  step("The ready look");
  await toLook();
  await choose("look-toys");
  await made();
  await pictures();
  ok((await saved()).steps.look.step === "toy", "toy cricketers are chosen with one tap");
  await shot("1-look");
  await box.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  ok((await box.getAttribute("data-steps-toys")) === "wooden", "the wooden one comes first");
  await shot("2-box");

  step("Who hits the ball");
  ok((await d.locator("[data-steps-choice^=figure-]").count()) === 8, "first 8 pictures");
  await d.locator("[data-toy-all]").tap();
  await pictures();
  ok((await d.locator("[data-steps-choice^=figure-]").count()) === 13, "then all 12, and the mixed ones");
  await shot("3-all");
  for (const id of ["bee", "dino", "king", "ghost", "mixed"]) {
    await stood();
    await pick(id);
    await shot(`4-${id}`);
    console.log(`  the page stood still for ${await stood()} ms at most`);
  }

  step("No connection");
  await page.context().setOffline(true);
  await choose("figure-teddy");
  const sign = d.locator("[data-making-name=missing]");
  await sign.waitFor({ timeout: 15000 });
  await shot("4-offline");
  const fits = await sign.evaluate((e) => {
    const [a, b] = [e.getBoundingClientRect(), e.parentElement.getBoundingClientRect()];
    return a.left >= b.left && a.right <= b.right && e.scrollWidth <= e.clientWidth;
  });
  ok(/Could not load the figure/.test(await sign.innerText()) && fits, "a figure that can't be loaded: the app says so, and all of it can be read");
  await page.waitForTimeout(3500);
  ok(await sign.isVisible(), "and goes on saying so while it tries again");
  await page.context().setOffline(false);
  await making.waitFor({ state: "detached", timeout: 30000 });
  ok((await toys()).figure === "teddy" && !errors.length, "with the connection back it comes by itself");

  step("Colours");
  await pick("king");
  ok((await d.locator("[data-steps-choice^=wear-king-]").count()) === 8, "8 ready colours for the king");
  await choose("wear-king-3");
  await page.waitForTimeout(600);
  const violet = (await toys()).wear.king;
  ok(violet.robe === "#7a5498", "Violet: a violet cloak");
  await d.locator("[data-toy-more]").tap();
  const slot = (id) => d.locator(`[data-toy-slot="${id}"]`);
  await slot("bat").locator("[data-toy-color]").nth(3).tap();
  await slot("stand").getByText("Mixed", { exact: true }).tap();
  await box.getByText("No beard", { exact: true }).tap();
  await page.waitForTimeout(600);
  await slot("robe").scrollIntoViewIfNeeded();
  await shot("5-colours");
  const own = (await toys()).wear.king;
  ok(own.bat === "#a8714a" && own.stand === "mixed" && own.variant === "young" && own.robe === "#7a5498", "the bat, the stand and the beard, each with one tap");
  await d.locator("[data-steps-colors]").nth(2).scrollIntoViewIfNeeded();
  await d.locator("[data-steps-colors]").nth(2).tap();
  await shot("6-light");
  await pick("bee");
  ok(!(await toys()).wear.bee, "the bee has its own colours");
  await pick("king");
  ok(JSON.stringify((await toys()).wear.king) === JSON.stringify(own), "and the king still has his");

  step("Where there is no room for them");
  await tab("Steps");
  ok(!(await d.getByText("The ball’s way").count()), "the ball’s own ways are not offered: the figures have theirs");
  await choose("idea-almost");
  await page.waitForTimeout(900);
  ok(await d.locator("[data-steps-toys=off]").isVisible(), "“Almost falls” says that wooden steps are there instead");
  await d.locator("[data-steps-toys=off]").scrollIntoViewIfNeeded();
  await shot("7-no-room");
  await choose("idea-almost");
  await made();
  ok((await box.getAttribute("data-steps-toys")) === "king", "switched off, the king is back");

  step("A narrow phone");
  await page.setViewportSize({ width: 360, height: 740 });
  await box.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot("8-narrow");
  const all = await d.locator("[data-steps-choice^=figure-]").evaluateAll((l) => l.map((x) => x.dataset.stepsChoice.slice(7)));
  const cut = new Set();
  for (const id of all) {
    await choose(`figure-${id}`);
    await box.and(d.locator(`[data-steps-toys=${id}]`)).waitFor();
    for (const name of await d.evaluate((e) => [...e.querySelectorAll("[data-steps-choice^=look-] > span:last-child, [data-steps-toys] [data-steps-choice] > span:last-child, [data-toy-variant] button")].filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent))) cut.add(name);
  }
  ok(all.length === 13 && !cut.size, `every ready look, every figure, its colours and its hats: no name is cut off ${[...cut].join(", ")}`);
  await choose("figure-king");
  await made();
  await page.setViewportSize({ width: 412, height: 892 });

  step("The saved video");
  await makeIt();
  await watch();
  const p = await saved();
  ok(ball(p).fx.steps.toys.figure === "king", "the king is in the reel");
  await shot("9-timeline");
  const out = await exportReel("toys-reel.mp4");
  const len = ball(p).duration;
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  ok(out.sound(2) > 0.01, "with the song");
  strip(out.mp4, [0.1, 2, 4.5, len / 2, len - 4, len - 0.3], "10-frames");
  ok(out.light(4, 0, 0, 1, 1) > 12, "and it can be seen");

  step("Another figure on the timeline, and Undo");
  await page.locator(`[data-clip="${ball(p).id}"]`).tap();
  await page.waitForTimeout(500);
  await page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first().tap();
  const panel = page.locator("[data-steps-toys]");
  await panel.waitFor();
  const robot = page.locator("[data-steps-choice=figure-robot]");
  await robot.scrollIntoViewIfNeeded();
  await robot.tap();
  const now = async () => ball(await saved()).fx.steps.toys.figure;
  ok((await now()) === "robot", "the robot takes over");
  await page.waitForTimeout(3000);
  await shot("11-panel");
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })));
  ok((await now()) === "king", "Undo brings the king back");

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
