#!/usr/bin/env node
/**
 * The "AI Talk" template, tapped through in the phone build at phone size: a recording of two voices →
 * who talks when → title and colours → make → change the ball on the timeline → export, then the MP4's
 * length, sound and picture are measured. Then: two files of one talk, an own picture, a wide video,
 * and a silent file.
 *
 *   npm run build:mobile && node scripts/e2e-talk.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own voices (two throats saying vowels, in the noise of a fan); TALK_AUDIO=file.wav uses a real recording instead, whose
 * speakers are given as TALK_WHO=ababa. Pictures go to samples/e2e/talk-*.png.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { RATE, voice } from "./test-voice.mjs";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const web = path.resolve("out-mobile");
const outDir = path.resolve(process.env.E2E_OUT ?? "samples/e2e");
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-talk-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
const LONG = 9.6;
const LOW = voice(LONG, 112, 1, [[0.2, 2.2], [5.2, 7.2]]);
const HIGH = voice(LONG, 205, 1.16, [[2.7, 4.7], [7.7, 9.2]]);
let fan = 0;
const FAN = LOW.map(() => (fan += 0.05 * (Math.random() * 2 - 1 - fan)) * 0.35 + (Math.random() * 2 - 1) * 0.012);
const wav = (name, ...sounds) => {
  const f = path.join(tmp, name);
  const x = Float32Array.from(LOW, (_, i) => sounds.reduce((s, y) => s + y[i], 0));
  writeFileSync(`${f}.f32`, Buffer.from(x.buffer));
  ff("-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", `${f}.f32`, f);
  return f;
};
const mixed = process.env.TALK_AUDIO ? path.resolve(process.env.TALK_AUDIO) : wav("talk.wav", LOW, HIGH, FAN);
const WHO = process.env.TALK_WHO ?? "abab";
const [one, two] = [wav("one.wav", LOW), wav("two.wav", HIGH)];
const silent = wav("silent.wav");
const film = path.join(tmp, "film.mp4");
ff("-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=9.6", "-i", one, ...x264, "-shortest", film);
const photo = path.join(tmp, "photo.png");
ff("-f", "lavfi", "-i", "color=c=0x30a060:s=900x600", "-frames:v", "1", photo);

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
  await page.screenshot({ path: path.join(outDir, `talk-${name}.png`) });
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
const audio = (p) => p.clips.filter((c) => c.type === "audio").sort((a, b) => a.start - b.start);
const start = async (...files) => {
  await page.goto(BASE);
  await page.locator("[data-start-talk]").click();
  await page.waitForURL(/editor/);
  for (const f of files) {
    const n = await d.locator("[data-talk-voice]").count();
    await d.locator("input[type=file]").first().setInputFiles(f);
    await page.waitForFunction((k) => document.querySelectorAll("[data-talk-voice]").length > k, n, { timeout: 60000 });
  }
};
const ready = () => page.waitForFunction(() => !document.querySelector("[data-wizard-next]").disabled, null, { timeout: 60000 });
const steps = async () => (await d.locator("[data-wizard-steps] li").allInnerTexts()).map((x) => x.replace(/[^A-Za-z ]/g, "").trim()).join();
const makeIt = async () => {
  await ready();
  await next.click();
  await d.getByText("Your reel is ready").waitFor({ timeout: 60000 });
};
const watch = async () => {
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(1200);
  await page.keyboard.press("Space");
};
const exportReel = async (name) => {
  await page.getByRole("button", { name: "Export" }).first().click();
  await d.getByRole("button", { name: /Quick draft/ }).click();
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

try {
  step("One recording with both voices");
  await start(mixed);
  ok((await steps()).startsWith("Voices,Who talks,Look,Make"), `steps: ${await steps()}`);
  await shot("1-voices");
  step("The noise goes while the user goes on");
  const cleaned = () => d.locator("[data-clean-voice-switch=ready]").waitFor({ timeout: 90000 });
  const c0 = Date.now();
  await cleaned();
  ok(true, `cleaned (${((Date.now() - c0) / 1000).toFixed(1)} s more)`);
  const sound = () => d.locator("[data-talk-voice] audio").evaluate((a) => a.src);
  const after = await sound();
  await d.getByRole("button", { name: "Listen", exact: true }).tap();
  await page.waitForFunction(() => document.querySelector("[data-talk-voice] audio").currentTime > 0.8, null, { timeout: 10000 });
  await d.locator("[data-clean-voice-switch] [role=switch]").tap();
  await page.waitForTimeout(700);
  const before = await d.locator("[data-talk-voice] audio").evaluate((a) => ({ src: a.src, t: a.currentTime, paused: a.paused }));
  ok(before.src !== after && !before.paused && before.t > 0.8, `switched off while playing: the noisy sound goes on from the same place (${before.t.toFixed(1)} s)`);
  await d.locator("[data-clean-voice-switch] [role=switch]").tap();
  await page.waitForTimeout(500);
  ok((await sound()) === after, "and on again");
  await shot("1b-clean");
  await next.click();
  const strip = d.locator("[data-talk-strip] [data-who]");
  await strip.first().waitFor();
  const who = async () => (await strip.evaluateAll((l) => l.map((e) => e.dataset.who))).join("");
  const turns = (s) => s.replace(/(.)\1+/g, "$1");
  ok(turns(await who()) === WHO, `the voices were told apart: ${await who()}`);
  await shot("2-who");

  step("Correct it by hand");
  const heard = await who();
  await strip.first().tap();
  ok((await who())[0] === "b", "tapping a block changes who talks in it");
  await d.getByRole("button", { name: "Take back" }).tap();
  ok((await who()) === heard, "Take back");
  await d.getByRole("button", { name: "Play", exact: true }).tap();
  const pressed = Date.now();
  await page.waitForFunction(() => document.querySelector("[data-talk-strip]").scrollLeft > 60, null, { timeout: 8000 }).catch(() => {});
  ok(await d.locator("[data-talk-strip]").evaluate((e) => e.scrollLeft > 60), `the strip moves with the sound (1.4 s of it after ${((Date.now() - pressed) / 1000).toFixed(1)} s)`);
  await d.locator("[data-talk-mark=b]").tap();
  ok((await who()) !== heard, "“AI 2 talks now” while it plays marks from there on");
  await d.getByRole("button", { name: "Pause", exact: true }).tap();
  await d.getByRole("button", { name: "Take back" }).tap();
  ok((await who()) === heard, "and can be taken back");

  step("Title, colours, picture");
  await next.click();
  await ready();
  await d.locator("canvas[data-talk-preview=on]").waitFor();
  await page.waitForTimeout(700);
  await shot("3-look");
  await d.getByRole("textbox", { name: "Title", exact: true }).fill("Will AI take our jobs?");
  await d.locator("[data-talk-set]").nth(1).tap();
  await page.waitForTimeout(500);
  await d.locator("canvas[data-talk-preview]").scrollIntoViewIfNeeded();
  await shot("4-look-changed");
  await makeIt();
  await shot("5-done");
  await watch();
  await shot("6-timeline");
  const p = await saved();
  const len = audio(p)[0].duration;
  ok(audio(p).length === 1 && p.clips.length === 5 && p.clips.every((c) => c.start === 0 && Math.abs(c.duration - len) < 0.01), `sound, picture, ball and two lines, all ${len} s long, nothing cut`);
  ok(audio(p)[0].voice === true && p.talk.clean === true, "the reel plays the cleaned voices");
  ok(p.clips.some((c) => c.text?.content === "Will AI take our jobs?") && p.clips.some((c) => c.text?.content === "AI vs AI"), "the title and the small line");

  step("Change the ball on the timeline");
  const ball = p.clips.find((c) => c.fx?.kind === "aiTalk");
  await page.locator(`[data-clip="${ball.id}"]`).tap();
  await page.waitForTimeout(500);
  await shot("7-ball-tools");
  const tool = page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first();
  if (await tool.count()) await tool.tap();
  await page.locator("[data-talk-colors]").waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  await shot("8-ball-panel");
  await page.locator("[data-talk-colors] [data-talk-set]").nth(0).tap();
  const changed = await saved();
  ok(changed.clips.find((c) => c.fx?.kind === "aiTalk").fx.talk.colorA !== ball.fx.talk.colorA && changed.talk.look.colorA !== ball.fx.talk.colorA, "new colours, in the reel and in its setup");
  await page.keyboard.press("Escape");

  step("Export");
  const out = await exportReel("talk-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  const parts = changed.talk.voices[0].parts;
  const mid = (w) => { const x = parts.filter((q) => q.who === w).sort((a, b) => b.e - b.s - (a.e - a.s))[0]; return (x.s + x.e) / 2; };
  const [a, b] = [mid("a"), mid("b")];
  const side = (t) => out.light(t, 0.03, 0.38, 0.25, 0.18) / out.light(t, 0.72, 0.38, 0.25, 0.18);
  ok(side(a) > side(b) * 1.5, `the one who talks is lit (left/right ${side(a).toFixed(2)} for AI 1, ${side(b).toFixed(2)} for AI 2)`);
  ok(out.sound(a) > 0.01 && out.sound(b) > 0.01, "both voices are heard");
  if (!process.env.TALK_AUDIO) {
    const now = out.sound(4.8) / out.sound(a);
    ok(now < 0.03, `the fan is gone between the words (${(20 * Math.log10(now)).toFixed(0)} dB under the voice)`);
  }

  step("Clean voice on the timeline");
  const say = audio(changed)[0];
  await page.locator(`[data-clip="${say.id}"]`).tap();
  await page.locator("[data-tool=volume]").tap();
  await page.locator("[data-clean-voice-switch=ready]").waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot("9b-volume");
  await page.locator("[data-clean-voice-switch] [role=switch]").tap();
  ok(audio(await saved())[0].voice === false, "off: the clip plays the recording as it was");
  await page.keyboard.press("Escape");
  [0.05, a, (a + b) / 2, b].forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=360:-1", path.join(tmp, `f${i}.png`)));
  ff(...[0, 1, 2, 3].flatMap((i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", "hstack=inputs=4", path.join(outDir, "talk-9-frames.png"));

  step("Two files of one talk, the first one a video; own picture; wide");
  await start(film, two);
  ok((await steps()).startsWith("Voices,Look,Make"), `no “Who talks” step: ${await steps()}`);
  ok(await d.locator("[data-talk-together] [role=switch], [data-talk-together] input").first().evaluate((e) => e.checked ?? e.getAttribute("aria-checked") === "true"), "the app sees they belong together");
  await shot("10-two-files");
  await next.click();
  await ready();
  ok((await d.getByRole("textbox", { name: "Title", exact: true }).inputValue()) !== "Will AI take our jobs?", "a new video starts without the last title");
  await d.getByRole("button", { name: "YouTube", exact: true }).tap();
  await d.locator("[data-talk-look] input[type=file]").setInputFiles(photo);
  await d.getByText("Back to the template’s picture").waitFor({ timeout: 60000 });
  await ready();
  await page.waitForTimeout(500);
  await shot("11-own-picture");
  await makeIt();
  await watch();
  const q = await saved();
  ok(audio(q).length === 2 && audio(q).every((c) => c.start === 0) && q.settings.aspectRatio === "16:9", "both sounds start together, on two rows");
  ok(q.clips.filter((c) => c.trackId === "v1").length === 1 && q.clips.every((c) => c.type !== "video") && q.clips.find((c) => c.trackId === "v1").assetId === q.talk.picture, "the video's own picture isn't used");
  const wide = await exportReel("talk-wide.mp4");
  ok(Math.abs(wide.seconds - 9.6) < 0.15, `the MP4 is ${wide.seconds.toFixed(2)} s`);
  ff("-ss", "1", "-i", wide.mp4, "-frames:v", "1", path.join(outDir, "talk-12-wide.png"));

  step("A file nobody is heard in");
  await start();
  await d.locator("input[type=file]").first().setInputFiles(silent);
  await page.getByText(/silent\.wav:/).first().waitFor({ timeout: 60000 });
  await shot("13-silent");
  ok((await d.locator("[data-talk-voice]").count()) === 0 && (await next.isDisabled()), `it says so: ${await page.getByText(/silent\.wav:/).first().innerText()}`);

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
