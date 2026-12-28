#!/usr/bin/env node
/**
 * The "Ask ChatGPT" template and the Cut step, tapped through in the phone build (the one inside
 * the Android app) at phone size: chat → list → clips → cut → song → make → timeline edit →
 * export, then the MP4's sound is measured: voices only before the song, the song after.
 *
 *   npm run build:mobile && node scripts/e2e-ask.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own test videos. Pictures go to samples/e2e/ask-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-ask-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
/** Talk (a 300 Hz tone) at 1–3.5, 6–9 and 11–12.5 s of 14. */
const chat = path.join(tmp, "chat.mp4");
ff("-f", "lavfi", "-i", "testsrc2=s=540x960:r=30:d=14", "-f", "lavfi", "-i", "sine=f=300:r=44100:d=14", "-filter_complex", "[1:a]volume='if(between(t,1,3.5)+between(t,6,9)+between(t,11,12.5),1,0.004)':eval=frame[a]", "-map", "0:v", "-map", "[a]", ...x264, chat);
const gym = [1, 2, 3].map((i) => {
  const f = path.join(tmp, `gym${i}.mp4`);
  ff("-f", "lavfi", "-i", `testsrc=s=${i === 2 ? "960x540" : "540x960"}:r=30:d=12`, "-f", "lavfi", "-i", "anoisesrc=a=0.1:d=12", "-vf", `hue=h=${i * 100}`, ...x264, f);
  return f;
});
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
const page = await browser.newPage({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, acceptDownloads: true });
page.setDefaultTimeout(30000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, `ask-${name}.png`) });
  // A step wider than the phone slides sideways and loses its left edge.
  const wide = await page.evaluate(() => [...document.querySelectorAll("[role=dialog]")].some((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0));
  ok(!wide, `${name}: the step is not wider than the phone`);
};

try {
  step("Start the template");
  await page.goto(BASE);
  await page.locator("[data-start-ask]").click();
  await page.waitForURL(/editor/);
  const d = page.getByRole("dialog");
  const next = d.getByRole("button", { name: /^(Next|Next video|Make reel)$/ });

  step("Chat");
  await d.locator("[data-ask-chat] input[type=file]").setInputFiles(chat);
  await d.getByText("Cut out the silent gaps").waitFor();
  const long = parseFloat((await d.locator("[data-chat-length] b").textContent()) ?? "0");
  ok(long > 7 && long < 8.8, `the talk is ${long} s without its gaps (14 s before)`);
  await page.waitForTimeout(500);
  await shot("1-chat");
  ok((await d.locator("[data-cut-strip]").boundingBox()).y < (await next.boundingBox()).y - 50, "the talk's handles are on the screen too");
  await d.getByLabel("Day", { exact: true }).fill("12");
  await page.keyboard.press("Enter");
  await next.click();

  step("List");
  await d.getByRole("textbox", { name: "ChatGPT’s answer" }).fill("Here's your shoulder day:\n1. **Shoulder press** - 4 sets of 10 reps\n2. Lateral raise 3x12\n3. Shrugs 4x15\nEnjoy!");
  ok((await d.locator("[data-exercise]").count()) === 3, "3 exercises read from the answer");
  await shot("2-list");
  await next.click();

  step("Clips");
  await d.locator("[data-ask-clips] input[type=file]").setInputFiles(gym);
  await d.locator("[data-ask-clip]").nth(2).waitFor();
  await page.waitForFunction(() => !document.querySelector("[role=dialog]").textContent.includes("Getting"), null, { timeout: 60000 });
  await shot("3-clips");
  await next.click();

  step("Cut");
  // The handles have to be on the screen without scrolling.
  const bar = await d.locator("[data-cut-strip]").boundingBox();
  const foot = await next.boundingBox();
  ok(bar.y + bar.height < foot.y - 12, "the picture and the handles fit on a phone screen");
  const edge = async (name, dx) => {
    const b = await d.locator(`[data-cut-edge=${name}]`).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
  };
  const length = async () => parseFloat((await d.locator("[data-cut-length]").textContent()) ?? "0");
  const before = await length();
  ok(Math.abs(before - 5) < 0.2, `starts on the best ${before} s`);
  await edge("out", -20);
  const after = await length();
  ok(after < before - 0.3, `dragging the end makes the part ${after} s`);
  await next.click();
  await page.waitForTimeout(700);
  const box = await d.locator("[data-cut-frame]").boundingBox();
  const where = () => d.locator("[data-cut-frame] video").evaluate((v) => v.style.transform);
  const was = await where();
  await page.mouse.move(box.x + 90, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 100, { steps: 5 });
  await page.mouse.up();
  ok((await where()) !== was, "dragging the picture places it in the frame");
  await shot("4-cut");
  await next.click();
  await page.waitForTimeout(200);
  await next.click();

  step("Song and look");
  await d.locator("[data-ask-song] input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[data-ask-song] audio") && !document.querySelector("[data-ask-song]").textContent.includes("Finding the beats"), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await shot("5-song");
  await next.click();
  await d.getByText("Your reel is ready").waitFor();
  await shot("6-done");
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press("Space").catch(() => {});

  step("The project");
  const saved = async () => {
    await page.waitForTimeout(2200); // autosave
    return page.evaluate(async () => {
      const out = [];
      const walk = async (dir) => {
        for await (const h of dir.values()) {
          if (h.kind === "directory") await walk(h);
          else if (h.name.endsWith(".json")) {
            const j = JSON.parse(await (await h.getFile()).text());
            if (j.ask && j.clips) out.push(j);
          }
        }
      };
      await walk(await navigator.storage.getDirectory());
      return out[0];
    });
  };
  const p = await saved();
  const main = p.clips.filter((c) => c.trackId === "v1").sort((a, b) => a.start - b.start);
  const music = p.clips.find((c) => c.trackId === "a1");
  ok(main.map((c) => c.ask ?? "gym").join() === "hook,chat,chat,chat,list,gym,gym,gym", "hook, 3 talking parts, list, 3 exercises");
  ok(p.ask.day === 12, "day 12");
  const first = main.find((c) => !c.ask);
  ok(Math.abs(music.start - first.start) < 0.02, `the song starts with the workout, at ${first.start} s`);
  ok(main.filter((c) => !c.ask)[1].crop?.id === "frame", "the second clip is framed as it was placed");

  const lane = await page.evaluate(() => {
    const s = [...document.querySelectorAll("[data-section]")].map((e) => parseFloat(e.style.left));
    return { n: s.length, first: Math.min(...s), beat: Math.min(...[...document.querySelectorAll("[title^=Downbeat],[title^=Beat]")].map((e) => parseFloat(e.style.left))) };
  });
  ok(lane.first === Infinity || lane.first >= lane.beat - 60, `the Beats row shows no song under the talk (${lane.n} parts drawn)`);

  step("Export");
  await page.getByRole("button", { name: "Export" }).first().click();
  const exp = page.getByRole("dialog");
  await exp.getByRole("button", { name: /Quick draft/ }).click();
  await exp.getByRole("button", { name: "Export MP4" }).click();
  await exp.getByText("Export ready · verified").waitFor({ timeout: 240000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), exp.getByText("Download", { exact: true }).click()]);
  const mp4 = path.join(outDir, "ask-reel.mp4");
  await dl.saveAs(mp4);

  /** Loudness (RMS) of the exported sound between two moments, in one frequency range. */
  const rms = (from, to, filter) => {
    const b = ff("-ss", String(from), "-t", String(to - from), "-i", mp4, "-af", filter, "-ac", "1", "-ar", "44100", "-f", "f32le", "-");
    const s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
    return Math.sqrt(s.reduce((x, v) => x + v * v, 0) / s.length);
  };
  const high = "highpass=f=2000:p=2,highpass=f=2000:p=2";
  const low = "lowpass=f=600:p=2,lowpass=f=600:p=2";
  const talk = main.filter((c) => c.ask === "chat");
  const a = talk[0].start;
  const list = main.find((c) => c.ask === "list");
  const song1 = rms(first.start + 0.2, first.start + 5, high);
  ok(rms(a + 0.3, a + 2, low) > 0.02, "the talk is heard");
  ok(rms(a + 0.1, list.start, high) < song1 * 0.08, "no song during the talk");
  ok(rms(list.start + 0.2, first.start - 0.1, "anull") < 0.004, "the list is silent");
  ok(song1 > 0.02, "the song is heard on the workout");
  ok(rms(first.start + 0.5, first.start + 5, low) < 0.01, "the gym clips' own sound is off");
  const at = { hook: 0.5, chat: a + 1, list: first.start - 0.4, workout: first.start + 1.5, second: main.at(-2).start + 1.5, end: main.at(-1).start + main.at(-1).duration - 0.7 };
  Object.values(at).forEach((t, i) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=360:-1", path.join(tmp, `f${i}.png`)));
  ff(...Object.keys(at).flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${Object.keys(at).length}`, path.join(outDir, "ask-7-frames.png"));
  await page.keyboard.press("Escape");
  await shot("8-timeline");

  step("The next day");
  await page.goto(BASE);
  await page.locator("[data-start-ask]").click();
  await page.waitForURL(/editor/);
  ok((await page.getByLabel("Day", { exact: true }).last().inputValue()) === "13", "the next reel is day 13");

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
