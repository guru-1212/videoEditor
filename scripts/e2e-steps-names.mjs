#!/usr/bin/env node
/**
 * A name in 3D letters on the wall of a "Beat Steps" reel, and the 3D objects, tapped through in the phone build at
 * phone size (and on a narrow phone): typing is one step back with Undo, letters, colours, size and place are chosen
 * and saved, and the exported MP4 has the name at the start and at the end.
 *
 *   npm run build:mobile && node scripts/e2e-steps-names.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own 120 BPM song. Pictures go to samples/e2e/names-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-names-"));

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
/** Counts the pictures that are copied onto a canvas: none when nothing moves. */
await page.addInitScript(() => {
  window.drawn = 0;
  const was = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...a) {
    window.drawn++;
    return was.apply(this, a);
  };
});
const slow = await page.context().newCDPSession(page);
/** As slow as a weak phone: 1 = this computer. */
const pace = (rate) => slow.send("Emulation.setCPUThrottlingRate", { rate });
const quiet = async () => {
  const from = await page.evaluate(() => window.drawn);
  await page.waitForTimeout(1500);
  return (await page.evaluate(() => window.drawn)) - from;
};
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `names-${name}.png`) });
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
/** How much of a part of the picture (from the top, 0..1) glows like lava, in %. */
const lava = (mp4, t, top, low) => {
  const px = ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", `crop=iw:ih*${low - top}:0:ih*${top},scale=108:-2:flags=area`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-");
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i] > 80 && px[i] > px[i + 1] * 1.15 && px[i + 1] > px[i + 2] * 1.02) n++;
  return Math.round((n / (px.length / 3)) * 1000) / 10;
};
const strip = (mp4, times, name) => {
  times.forEach((t, i) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...times.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${times.length}`, path.join(outDir, `names-${name}.png`));
};

const sign = (p) => p.steps.look.sign;
const field = d.locator("[data-steps-sign-text]");

try {
  step("A name");
  await toLook();
  await pictures();
  await field.scrollIntoViewIfNeeded();
  await shot("1-empty");
  await pace(4);
  const began = Date.now();
  await field.tap();
  await field.pressSequentially("@your", { delay: 60 });
  await page.waitForTimeout(700);
  await field.pressSequentially("_name", { delay: 60 });
  await page.waitForTimeout(700);
  await field.blur();
  const making = d.locator("[data-making-name]");
  const waits = await making.isVisible();
  if (waits) await shot("2-making");
  await making.waitFor({ state: "detached", timeout: 30000 });
  console.log(`  four times slower: there ${((Date.now() - began) / 1000).toFixed(1)} s after the first tap${waits ? ", with a sign until then" : ""}`);
  await pace(1);
  ok((await field.inputValue()) === "@your_name" && sign(await saved()).text === "@your_name", "typed with a pause, and saved");
  await d.locator("[data-steps-sign]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await shot("2-typed");

  step("Letters, colour, size, place");
  ok((await d.locator("[data-steps-choice^=sign-]").count()) === 6, "first the 6 film titles");
  await d.locator("[data-steps-sign-more]").tap();
  await pictures();
  ok((await d.locator("[data-steps-choice^=sign-]").count()) === 19, "then all 19");
  await choose("sign-metal");
  await d.locator("[data-steps-sign-color]").nth(1).tap();
  await page.waitForTimeout(900);
  await shot("3-metal");
  const metal = sign(await saved());
  ok(metal.style === "metal" && !!metal.color, `metal in another colour (${metal.color})`);
  await choose("sign-lava");
  const box = d.locator("[data-steps-sign]");
  await box.getByText("Large", { exact: true }).tap();
  await box.getByText("Start and end", { exact: true }).tap();
  await box.getByText("On the way too, where the wall has room").tap();
  const chosen = sign(await saved());
  ok(chosen.style === "lava" && !chosen.color && chosen.size === 1.2 && chosen.where === "both" && chosen.way, "lava, large, start and end, on the way too");
  await shot("4-lava");

  step("3D objects");
  await tab("Scene");
  await choose("art-objects");
  await d.locator("[data-steps-objects]").waitFor();
  await pictures();
  await choose("object-rocket");
  await choose("object-heart");
  await page.waitForTimeout(1200);
  await shot("5-objects");
  const { art } = (await saved()).steps.look;
  ok(art.on && art.set === "objects" && art.objects.includes("rocket") && !art.objects.includes("heart"), `chosen: ${art.objects.join(", ")}`);

  step("A narrow phone");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(500);
  await shot("6-narrow-objects");
  await field.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await shot("7-narrow-name");
  await page.setViewportSize({ width: 412, height: 892 });

  step("The saved video");
  await makeIt();
  await watch();
  const p = await saved();
  ok(ball(p).fx.steps.sign.text === "@your_name", "the name is in the reel");
  await shot("8-timeline");
  const out = await exportReel("names-reel.mp4");
  const len = ball(p).duration;
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  strip(out.mp4, [0, 0.7, 2, len / 2, len - 1.5, len - 0.3], "9-frames");
  const [first, mid, last] = [lava(out.mp4, 0, 0.08, 0.4), lava(out.mp4, 2, 0.08, 0.4), lava(out.mp4, len - 0.3, 0.08, 0.85)];
  ok(first > 2 && first > mid * 2, `the name is there at the start (${first} % glows, later ${mid} %)`);
  ok(last > 2, `and at the end (${last} %)`);

  step("Another name on the timeline");
  await page.locator(`[data-clip="${ball(p).id}"]`).tap();
  await page.waitForTimeout(500);
  await page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first().tap();
  const there = page.locator("[data-steps-sign-text]");
  await there.waitFor();
  await there.fill("");
  await there.pressSequentially("Two", { delay: 60 });
  await page.waitForTimeout(900);
  await there.pressSequentially(" words", { delay: 60 });
  await page.waitForTimeout(900);
  await page.locator("[data-making-name]").waitFor({ state: "detached" });
  await page.waitForTimeout(2500);
  ok((await quiet()) === 0, "the picture stands still when the name is ready");
  await shot("10-panel");
  await page.getByRole("radio", { name: "Flat glow" }).or(page.getByRole("button", { name: "Flat glow" })).first().tap();
  // (The little pictures of the flat look are drawn now; only then it can be quiet.)
  await page.waitForFunction(() => [...document.querySelectorAll("[data-steps-choice]")].every((b) => b.querySelector("img")), null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  ok((await quiet()) === 0, "and in the flat look too");
  ok(await page.locator("[data-steps-sign-why]").isVisible(), "which says why there is no name");
  await page.getByRole("button", { name: "Switch to real 3D" }).tap();
  await page.waitForTimeout(600);
  await there.blur();
  const now = async () => ball(await saved()).fx.steps.sign.text;
  ok((await now()) === "Two words", "typed with a pause, and in the reel");
  const undo = (key) => page.evaluate((shiftKey) => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey, bubbles: true })), key);
  await page.keyboard.press("Escape");
  await undo(false);
  await undo(false);
  await undo(false);
  ok((await now()) === "@your_name", "Undo takes the two looks back, and all that was typed in one step");
  await undo(true);
  ok((await now()) === "Two words", "and Redo brings it again");

  step("The next reel");
  await toLook();
  ok((await field.inputValue()) === "Two words", "starts with the same name");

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
