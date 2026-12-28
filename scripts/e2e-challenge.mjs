#!/usr/bin/env node
/**
 * The "ChatGPT challenge" template, tapped through in the phone build at phone size: the dare with
 * its voices cleaned → pasted words → videos → cut → counting reps → reaction → song → make →
 * export, then the MP4's sound is measured part by part.
 *
 *   npm run build:mobile && node scripts/e2e-challenge.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own test videos. Pictures go to samples/e2e/challenge-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-challenge-"));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
};
const x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
/** A talk in a noisy room: a loud voice (300 Hz) at 1-4 s, a quiet one (500 Hz) at 6-9 s, hiss all the time. */
const talk = (name, d, loud, quiet) => {
  const f = path.join(tmp, name);
  const on = ([a, b], v) => `volume='if(between(t,${a},${b}),${v},0)':eval=frame`;
  ff("-f", "lavfi", "-i", `testsrc2=s=540x960:r=30:d=${d}`, "-f", "lavfi", "-i", `sine=f=300:r=48000:d=${d}`, "-f", "lavfi", "-i", `sine=f=500:r=48000:d=${d}`, "-f", "lavfi", "-i", `anoisesrc=a=0.012:c=white:r=48000:d=${d}`,
    "-filter_complex", `[1:a]${on(loud, 3)},tremolo=f=4:d=0.6[l];[2:a]${on(quiet, 0.5)},tremolo=f=4:d=0.6[q];[l][q][3:a]amix=inputs=3:normalize=0[a]`, "-map", "0:v", "-map", "[a]", ...x264, f);
  return f;
};
const chat = talk("chat.mp4", 11, [1, 4], [6, 9]);
const react = talk("react.mp4", 7, [1, 2.5], [3, 5]);
/** The challenge: 24 s with a low hum of its own (110 Hz), and two close-ups. */
const video = (name, d, size, hue) => {
  const f = path.join(tmp, name);
  ff("-f", "lavfi", "-i", `testsrc=s=${size}:r=30:d=${d}`, "-f", "lavfi", "-i", `sine=f=110:r=48000:d=${d}`, "-vf", `hue=h=${hue}`, ...x264, f);
  return f;
};
const main = video("challenge.mp4", 24, "540x960", 0);
const close = [video("face.mp4", 6, "960x540", 120), video("grip.mp4", 6, "540x960", 220)];
/** A 120 BPM click song, high notes only (2.6 kHz and up). */
const song = path.join(tmp, "song.wav");
ff("-f", "lavfi", "-i", "aevalsrc='0.7*sin(2*PI*2600*t)*exp(-18*mod(t,0.5))+0.25*sin(2*PI*3300*t)*exp(-6*mod(t,2))':s=44100:d=50", song);
const ANSWER = "Here you go!\nDAY: 4\nWORKOUT: Leg day\nHOOK: Kya main ye kar paunga?\nCHALLENGE: 12 squats bina ruke\nTARGET: 12 reps\nTIME: 1 minute\nPASS: Bola tha na!\nFAIL: Kal phir aaunga\nQUESTION: Tum kitne kar sakte ho?";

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
  await page.screenshot({ path: path.join(outDir, `challenge-${name}.png`) });
  // A step wider than the phone slides sideways and loses its left edge.
  const wide = await page.evaluate(() => [...document.querySelectorAll("[role=dialog]")].some((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0));
  ok(!wide, `${name}: the step is not wider than the phone`);
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll("[data-wizard-steps] li")].map((e) => Math.round(e.getBoundingClientRect().top))).size);
  ok(rows <= 1, "the steps are on one line");
};

try {
  step("Start the template");
  await page.goto(BASE);
  await page.locator("[data-start-challenge]").click();
  await page.waitForURL(/editor/);
  const d = page.getByRole("dialog");
  const next = d.getByRole("button", { name: /^(Next|Next video|Make reel)$/ });
  const onScreen = async (sel, m) => {
    const b = await d.locator(sel).boundingBox();
    ok(b && b.y > 0 && b.y + b.height < (await next.boundingBox()).y, m);
  };

  step("The dare");
  await d.locator("[data-ask-chat] input[type=file]").setInputFiles(chat);
  await d.getByText("Cut out the silent gaps").waitFor({ timeout: 60000 });
  await d.locator("[data-clean-voice]").waitFor({ state: "attached" });
  ok(true, "the voices were cleaned");
  const long = parseFloat((await d.locator("[data-chat-length] b").textContent()) ?? "0");
  ok(long > 5.8 && long < 7.4, `the talk is ${long} s without its gaps (11 s before)`);
  await shot("1-chat");
  await next.click();

  step("The words");
  await shot("2a-empty");
  await d.getByRole("button", { name: "Copy the request" }).click();
  await d.getByRole("textbox", { name: "ChatGPT’s answer" }).fill(ANSWER);
  const field = (n) => d.getByRole("textbox", { name: n, exact: true }).inputValue();
  ok((await field("Challenge")) === "12 squats bina ruke" && (await field("Target")) === "12 reps" && (await field("When you pass")) === "Bola tha na!", "every field is filled in from the answer");
  await shot("2-words");
  await next.click();

  step("The videos");
  await d.locator("[data-ask-clips] input[type=file]").setInputFiles(main);
  await d.locator("[data-ask-clip]").first().waitFor();
  await d.locator("[data-ask-clips] input[type=file]").setInputFiles(close);
  await d.locator("[data-ask-clip]").nth(2).waitFor();
  await page.waitForFunction(() => !document.querySelector("[role=dialog]").textContent.includes("Getting"), null, { timeout: 60000 });
  await shot("3-videos");
  await next.click();

  step("Cut");
  ok(Math.abs(parseFloat(await d.locator("[data-cut-length]").textContent()) - 24) < 0.2, "the challenge starts whole");
  await shot("4-cut");
  await next.click();
  ok(Math.abs(parseFloat(await d.locator("[data-cut-length]").textContent()) - 2) < 0.2, "a close-up starts on 2 s");
  await next.click();
  await next.click();

  step("Count");
  await onScreen("[data-tap]", "the tap button is on the screen without scrolling");
  const result0 = await d.getByRole("button", { name: "Failed" }).or(d.getByRole("radio", { name: "Failed" })).first().boundingBox();
  ok(result0.y + result0.height < (await next.boundingBox()).y, "and so is Passed / Failed");
  await page.waitForTimeout(500);
  const tap = d.locator("[data-tap]");
  await tap.click(); // starts the video
  await d.getByRole("button", { name: /^Speed/ }).click();
  await d.getByRole("button", { name: /^Speed/ }).click(); // 2x
  await page.waitForTimeout(400);
  for (let i = 0; i < 12; i++) {
    await tap.dispatchEvent("pointerdown");
    await page.waitForTimeout(800);
  }
  const counted = (await d.locator("[data-rep-count]").textContent()).trim();
  ok(counted === "12/12", `12 taps count as ${counted}`);
  await shot("5-count");
  await next.click();

  step("The reaction");
  await d.locator("[data-ask-react] input[type=file]").setInputFiles(react);
  await d.getByText("Cut out the silent gaps").waitFor({ timeout: 60000 });
  await shot("6-reaction");
  await next.click();

  step("Song and look");
  await d.locator("[data-ask-song] input[type=file]").first().setInputFiles(song);
  await page.waitForFunction(() => document.querySelector("[data-ask-song] audio") && !document.querySelector("[data-ask-song]").textContent.includes("Finding the beats"), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await shot("7a-song");
  await next.click();
  await d.getByText("Your reel is ready").waitFor();
  await shot("7-done");
  await d.getByRole("button", { name: "Watch it" }).click();
  await page.waitForTimeout(2500);
  // The preview plays the cleaned voice from its own file, and no video sound with it.
  await page.keyboard.press("Space").catch(() => {});

  step("The project");
  await page.waitForTimeout(2200); // autosave
  const p = await page.evaluate(async () => {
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
  const row = p.clips.filter((c) => c.trackId === "v1").sort((a, b) => a.start - b.start);
  const end = (c) => c.start + c.duration;
  console.log("  ", row.map((c) => `${c.ask ?? (c.duck != null ? "LAST REPS" : "challenge")} ${c.duration.toFixed(1)}s`).join(" · "));
  const work = row.filter((c) => !c.ask);
  const reps = work.at(-2);
  const result = work.at(-1);
  const music = p.clips.find((c) => c.trackId === "a1");
  ok(p.ask.day === 4 && p.ask.challenge.taps.length === 12, "day 4, 12 reps");
  ok(Math.abs(music.start - work[0].start) < 0.02 && Math.abs(end(music) - end(result)) < 0.1, `the song plays with the challenge only, ${music.start.toFixed(1)}-${end(music).toFixed(1)} s`);
  const texts = p.clips.filter((c) => c.text).map((c) => c.text.content);
  ok(texts.includes("12/12") && texts.includes("Passed"), "the counter ends on 12/12, then Passed");
  const missing = [...new Set(p.clips.map((c) => c.assetId).filter((x) => x?.includes("#")))];
  ok(!missing.length, "no made-up video ids are left in the project");

  step("Export");
  await page.getByRole("button", { name: "Export" }).first().click();
  const exp = page.getByRole("dialog");
  await exp.getByRole("button", { name: /Quick draft/ }).click();
  await exp.getByRole("button", { name: "Export MP4" }).click();
  await exp.getByText("Export ready · verified").waitFor({ timeout: 240000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), exp.getByText("Download", { exact: true }).click()]);
  const mp4 = path.join(outDir, "challenge-reel.mp4");
  await dl.saveAs(mp4);
  const rms = (from, to, filter) => {
    const b = ff("-ss", String(from), "-t", String(to - from), "-i", mp4, "-af", filter, "-ac", "1", "-ar", "44100", "-f", "f32le", "-");
    const s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
    return Math.sqrt(s.reduce((x, v) => x + v * v, 0) / s.length);
  };
  const high = "highpass=f=2000:p=2,highpass=f=2000:p=2";
  const voices = "highpass=f=230:p=2,lowpass=f=700:p=2";
  const hum = "lowpass=f=140:p=2,lowpass=f=140:p=2";
  const dares = row.filter((c) => c.ask === "chat");
  const loud = rms(dares[0].start + 0.5, dares[0].start + 2.5, voices);
  const quiet = rms(dares.at(-1).start + 0.6, dares.at(-1).start + 2.6, voices);
  ok(loud > 0.05 && quiet > 0.05 && Math.max(loud / quiet, quiet / loud) < 1.6, `both voices are as loud (${loud.toFixed(3)} and ${quiet.toFixed(3)}; recorded 6 times apart)`);
  const hiss = rms(dares[0].start + 0.5, dares[0].start + 2.5, high);
  ok(hiss < loud * 0.12, `little hiss under the voices (${hiss.toFixed(4)})`);
  const songOn = rms(work[0].start + 0.2, reps.start - 0.1, high);
  const songLow = rms(reps.start + 0.4, result.start - 0.1, high);
  const songBack = rms(result.start + 0.1, end(result) - 0.6, high);
  ok(songOn > 0.02, "the song is heard on the challenge");
  ok(songLow < songOn * 0.45 && songLow > songOn * 0.12, `low under the last reps (${(songLow / songOn).toFixed(2)} of it)`);
  ok(songBack > songLow * 1.8, "and back with the result");
  ok(rms(reps.start + 0.4, result.start - 0.1, hum) > 0.03, "the gym is heard on the last reps");
  ok(rms(work[0].start + 0.2, reps.start - 0.1, hum) < 0.01, "and not before them");
  const said = row.find((c) => c.ask === "react");
  ok(rms(said.start + 0.3, end(said) - 0.2, voices) > 0.05, "the reaction is heard");
  ok(rms(said.start + 0.2, end(said) - 0.2, high) < songOn * 0.1, "without the song");
  const at = [0.8, dares[0].start + 1, work[0].start - 0.5, work[1].start + 0.5, work[2].start + 0.8, result.start - 0.4, result.start + 0.7, end(row.at(-1)) - 0.6];
  at.forEach((t, i) => ff("-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "scale=270:-1", path.join(tmp, `f${i}.png`)));
  ff(...at.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${at.length}`, path.join(outDir, "challenge-8-frames.png"));

  step("The next day");
  await page.goto(BASE);
  await page.locator("[data-start-challenge]").click();
  await page.waitForURL(/editor/);
  ok((await page.getByLabel("Day", { exact: true }).last().inputValue()) === "5", "the next challenge is day 5");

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
