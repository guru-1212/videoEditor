#!/usr/bin/env node
/**
 * The "Beat Steps" template, tapped through in the phone build at phone size: a song → its beats and
 * part → words → every choice of the look → make → change it on the timeline → export, then the MP4's
 * length and sound are measured, and that the picture lights up on the beats. Then: own photo as the
 * ball, own video behind it, a name at the end, wide; and a song whose beat is hard to find.
 *
 *   npm run build:mobile && node scripts/e2e-steps.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own songs, one of 120 BPM and one without a steady beat; STEPS_SONG=file.mp3 uses a real one, STEPS_HD=1 exports in full size. Pictures go to samples/e2e/steps-*.png.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-steps-"));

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
/** 20 s of single notes that nobody could tap along to. */
const FREE = path.join(tmp, "free.wav");
{
  const rate = 44100;
  const x = new Float32Array(rate * 20);
  for (let t = 0.5, n = 0; t < 19; t += 0.28 + ((((n * 7 + 3) * 7919) % 97) / 97) * 0.85, n++) {
    const at = Math.round(t * rate);
    const hz = 220 * 2 ** ([0, 3, 7, 10, 12, 5][(n * 5) % 6] / 12);
    for (let i = 0; i < rate * 1.2 && at + i < x.length; i++) x[at + i] += 0.35 * Math.sin((2 * Math.PI * hz * i) / rate) * Math.exp((-4 * i) / rate) * Math.min(1, i / 110);
  }
  writeFileSync(`${FREE}.f32`, Buffer.from(x.buffer));
  ff("-f", "f32le", "-ar", String(rate), "-ac", "1", "-i", `${FREE}.f32`, FREE);
}
const film = path.join(tmp, "film.mp4");
ff("-f", "lavfi", "-i", "testsrc2=s=540x960:r=30:d=4", "-f", "lavfi", "-i", "sine=f=300:d=4", ...x264, "-shortest", film);
const photo = path.join(tmp, "photo.png");
ff("-f", "lavfi", "-i", "color=c=0x20ff40:s=600x600", "-frames:v", "1", photo);
const logo = path.join(tmp, "logo.png");
ff("-f", "lavfi", "-i", "color=c=white:s=400x400", "-vf", "drawbox=x=60:y=60:w=280:h=70:color=black:t=fill,drawbox=x=165:y=60:w=70:h=280:color=black:t=fill", "-frames:v", "1", logo);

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
  await page.screenshot({ path: path.join(outDir, `steps-${name}.png`) });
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
/** What the app called the last video. */
let named = "";
const exportReel = async (name) => {
  await page.getByRole("button", { name: "Export" }).first().click();
  if (!process.env.STEPS_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
  const t0 = Date.now();
  await d.getByRole("button", { name: "Export MP4" }).click();
  await d.getByText("Export ready · verified").waitFor({ timeout: 180000 });
  const took = (Date.now() - t0) / 1000;
  const [dl] = await Promise.all([page.waitForEvent("download"), d.getByText("Download", { exact: true }).click()]);
  named = dl.suggestedFilename();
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
/** The line and the range of "Heavy" dragged with a finger's way of moving, in the setup or in the Style panel. Gives back the saved reel. */
const heavy = async (at, landings, open) => {
  const first = await open();
  await at.locator("[data-heavy]").waitFor();
  const line = at.locator("[data-heavy-line]");
  const level = async () => Number(await line.getAttribute("data-heavy-line"));
  const range = async () => (await at.locator("[data-heavy-range]").getAttribute("data-heavy-range")).split("-").map(Number);
  const lit = () => at.locator("[data-heavy-picture] [data-lit]").count();
  const drag = async (el, dx, dy) => {
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(350);
    return landings();
  };
  await at.locator("[data-heavy]").getByRole("button", { name: "All", exact: true }).tap();
  await page.waitForTimeout(300);
  const top = (await drag(line, 0, -200), [await level(), await landings()]);
  ok(top[0] === 0, `line at the top: ${top[1]} landings`);
  const counts = [top[1]];
  for (let i = 0; i < 4; i++) counts.push(await drag(line, 0, 32));
  ok(counts.every((n, i) => !i || n >= counts[i - 1]) && counts[4] > counts[0], `pulled down it lands more and more often: ${counts.join(", ")} (${await level()} dB)`);
  ok((await lit()) === counts[4], "as many bars are lit as the ball lands");
  await at.locator("[data-heavy]").getByRole("button", { name: "Deep", exact: true }).tap();
  await page.waitForTimeout(300);
  ok((await range()).join() === "20,160", "Deep listens from 20 to 160 Hz");
  const [low, high] = [at.locator("[data-heavy-hz=low]"), at.locator("[data-heavy-hz=high]")];
  await drag(high, 90, 0);
  const wider = await range();
  ok(wider[0] === 20 && wider[1] > 250, `the right dot dragged: up to ${wider[1]} Hz`);
  await drag(low, 60, 0);
  const narrower = await range();
  ok(narrower[0] > 35 && narrower[1] === wider[1], `the left dot dragged: from ${narrower[0]} Hz`);
  await drag(low, 300, 0);
  ok((await range())[0] * 1.4 < (await range())[1], "the left dot stops before the right one");
  await line.focus();
  const before = await level();
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  ok((await level()) === before + 1 && (await line.getAttribute("aria-valuenow")) === String(before + 1), "the arrow keys move the line too");
  // Large enough for a finger.
  const size = await at.locator("[data-heavy]").evaluate((e) => [e.querySelector("[data-heavy-line]"), e.querySelector("[data-heavy-track]"), ...e.querySelectorAll("button")].map((x) => Math.round(x.getBoundingClientRect().height)));
  ok(size.every((h) => h >= 40), `everything to touch is at least 40 px high (${size.join(" ")})`);
  await at.locator("[data-heavy]").getByRole("button", { name: "Deep", exact: true }).tap();
  for (let i = 0; i < 3 && (await level()) < -12; i++) await drag(line, 0, -25);
  await at.locator("[data-heavy]").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(700);
  ok(first > 0 && (await landings()) > 0, `${await landings()} landings at ${await level()} dB`);
  await shot(at === d ? "2-heavy" : "10-heavy");
  return saved();
};
const pictures = () => page.waitForFunction(() => [...document.querySelectorAll("[data-steps-choice]")].every((b) => b.querySelector("img")), null, { timeout: 30000 });

try {
  step("Only a song");
  await start();
  const names = (await d.locator("[data-wizard-steps] li").allInnerTexts()).map((x) => x.replace(/[^A-Za-z ]/g, "").trim()).join();
  ok(names.startsWith("Song,Words,Look,Make"), `steps: ${names}`);
  ok(await next.isDisabled(), "it asks for the song first");
  await shot("1-song");
  await d.locator("input[type=file]").first().setInputFiles(song);
  const t0 = Date.now();
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  ok(true, `beats found in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const landings = async () => Number(await d.locator("[data-steps-landings]").getAttribute("data-steps-landings"));
  await d.getByRole("radio", { name: "15s" }).or(d.getByRole("button", { name: /^15/ })).first().tap();
  await page.waitForTimeout(300);
  const n = await landings();
  const about = () => d.locator("[data-steps-on-text]").innerText();
  ok(n > 12 && /steady beat/.test(await about()), `a new reel lands on the beats: ${n} in 15 seconds`);
  ok(!(await d.locator("[data-steps-unsure]").count()), "the beat of this song is clear: nothing is asked");
  const landOn = async (name) => {
    await d.getByRole("radio", { name, exact: true }).or(d.getByRole("button", { name, exact: true })).first().tap();
    await page.waitForTimeout(250);
    return landings();
  };
  const [all_, notes_, half_] = [await landOn("All"), await landOn("Notes"), await landOn("Half")];
  ok(all_ >= notes_ && notes_ >= n && n > half_, `landings: all ${all_}, notes ${notes_}, beats ${n}, half ${half_}`);
  await d.getByText("The ball lands on").first().tap();
  ok((await landings()) === half_, "tapping the heading of the choices changes nothing");
  const own = await heavy(d, landings, () => landOn("Heavy"));
  ok(own.steps.on === "heavy" && own.steps.heavy.line < 0 && own.steps.heavy.high > own.steps.heavy.low, `the line and the range are kept: ${JSON.stringify(own.steps.heavy)}`);
  ok((await landOn("Beats")) === n, "back to Beats");
  await d.locator("[data-steps-song]").scrollIntoViewIfNeeded();
  await shot("2-part");
  const box = await d.locator("[data-steps-part]").boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + 20, { steps: 6 });
  await page.mouse.up();
  ok((await saved()).style.songStart != null, "dragging the part of the song");
  await d.getByText("Best part", { exact: true }).tap();
  await next.click();

  step("Words can be left out");
  await d.locator("[data-steps-words]").waitFor();
  await shot("3-words");
  await next.click();

  step("Every choice of the look");
  await d.locator("canvas[data-steps-preview=on]").waitFor();
  await page.waitForTimeout(600);
  await shot("4-look");
  const seen = () => page.evaluate(() => {
    const c = document.querySelector("canvas[data-steps-preview]");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 40) n += d[i] + d[i + 1] + d[i + 2] > 60;
    return n / (d.length / 40);
  });
  // The best of two seconds: just before the big moment the whole picture goes dark for a moment.
  const drawn3D = async () => {
    let best = 0;
    for (let i = 0; i < 10 && best <= 0.4; i++) {
      best = Math.max(best, await seen());
      if (best <= 0.4) await page.waitForTimeout(200);
    }
    return best;
  };
  ok((await d.locator('[data-steps-choice="look-tubes"][aria-checked=true]').count()) === 1, "a first reel starts with the light tubes");
  ok((await drawn3D()) > 0.4, "tubes: the preview shows its wall");
  await tab("Scene");
  for (const id of ["love", "music", "space", "none", "pets"]) {
    await choose(`art-${id}`);
    await page.waitForTimeout(250);
  }
  await pictures();
  await d.locator("[data-steps-file=art]").setInputFiles([photo, logo]);
  await d.getByLabel("Take photo 2 off the wall").waitFor({ timeout: 60000 });
  await d.locator("[data-steps-art]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot("4-wall-pictures");
  await choose("art-mine");
  await d.getByLabel("Take photo 2 off the wall").tap();
  let art = (await saved()).steps.look.art;
  ok(art.on && art.set === "mine" && art.photos.length === 1, "own photos hang on the wall, and one is taken off again");
  for (const l of ["neon", "stage", "hearts", "home", "winter", "love", "guitar"]) {
    await choose(`look-${l}`);
    await page.waitForTimeout(700);
    if (l === "stage" || l === "winter") await shot(`4-look-${l}`);
    if (l !== "neon") ok((await drawn3D()) > 0.4, `${l}: the preview shows its wall`);
  }
  await choose("look-chrome");
  const all = {
    Ball: ["cricket", "gem", "gold", "rainbow", "bubble", "pearl", "lightning", "fire", "ice", "disco", "swirl", "chrome"],
    Steps: ["tile", "plate", "tube", "rainbow", "band", "glass", "piano", "drum", "guitar", "bars", "wood", "neon", "disc", "laser", "crystal", "chrome"],
    Hits: ["notes", "waves", "break", "lightning", "powder", "powder"],
    Wall: ["smooth", "brick", "curtain", "grid", "hearts", "wood", "color", "sky", "plain"],
    Scene: ["snow", "petals", "dust", "confetti", "rain", "bubbles", "none"],
    End: ["star", "note", "name", "none", "heart"],
  };
  const key = { Ball: "ball", Steps: "step", Hits: "hit", Wall: "wall", Scene: "mood", End: "end" };
  for (const [name, ids] of Object.entries(all)) {
    await tab(name);
    await d.locator(`[data-steps-tab=${{ Ball: "ball", Steps: "steps", Hits: "hits", Wall: "wall", Scene: "scene", End: "end" }[name]}]`).waitFor();
    await d.locator(`[data-steps-choice="${key[name]}-${ids[0]}"]`).scrollIntoViewIfNeeded();
    await pictures();
    await shot(`5-${name.toLowerCase()}`);
    for (const id of ids) {
      await choose(`${key[name]}-${id}`);
      await page.waitForTimeout(120);
    }
    if (name === "Steps") for (const w of ["Side to side", "Stairs", "Mix"]) {
      await d.locator("[data-steps-tab=steps]").getByText(w, { exact: true }).first().tap();
      await page.waitForTimeout(150);
    }
    if (name === "Steps") for (const id of ["rail-pipe", "rail-pins", "rail-curve", "rail-ladder"]) await choose(id);
    if (name === "Scene") for (const id of ["camera-front", "camera-swing", "camera-close", "camera-wide", "camera-deep", "camera-high", "camera-tilt"]) {
      await choose(id);
      await page.waitForTimeout(300);
    }
    ok(true, `${name}: ${ids.length} choices tapped`);
  }
  await tab("End");
  await choose("end-logo");
  await d.locator("[data-steps-file=logo]").setInputFiles(logo);
  await page.waitForTimeout(700);
  await d.locator("[data-steps-show=end]").tap();
  await page.waitForTimeout(3200);
  await shot("6-logo");
  let p = await saved();
  ok(p.steps.look.logoGrid?.length > 4 && p.steps.look.ending === "logo", "the logo became steps");
  await choose("end-heart");
  await d.getByRole("button", { name: "Flat glow" }).or(d.getByRole("radio", { name: "Flat glow" })).first().tap();
  await tab("Steps");
  ok((await d.locator('[data-steps-choice^="step-"]').count()) === 18 && (await d.locator('[data-steps-choice="step-glass"][aria-checked=true]').count()) === 1, "Flat glow lists every step too");
  await pictures();
  await shot("6-glow");
  await choose("step-guitar");
  p = await saved();
  ok(p.steps.look.style === "3d" && p.steps.look.step === "guitar", "a step that needs 3D switches to real 3D");
  await d.getByRole("button", { name: "Real 3D" }).or(d.getByRole("radio", { name: "Real 3D" })).first().tap();
  for (let i = 0; i < 5; i++) {
    await d.locator("[data-steps-surprise]").tap();
    await page.waitForTimeout(500);
  }
  await shot("6-surprise");
  await choose("look-chrome");
  await d.locator("[data-steps-sound]").tap();
  await page.waitForTimeout(1500);
  ok(await page.evaluate(() => !!document.querySelector("[data-steps-sound][aria-pressed=true]")), "Hear it");
  await d.locator("[data-steps-sound]").tap();
  await d.getByRole("textbox", { name: "Title above the ball" }).fill("Wait for the drop");
  await makeIt();
  await shot("7-done");
  await watch();
  await shot("8-timeline");
  p = await saved();
  const len = ball(p).duration;
  ok(Math.abs(len - 15) < 0.05 && p.clips.filter((c) => c.type === "audio").length === 1 && p.clips.some((c) => c.text?.content === "Wait for the drop"), `song, ball and title, ${len} s long`);

  step("Change it on the timeline");
  await page.locator(`[data-clip="${ball(p).id}"]`).tap();
  await page.waitForTimeout(500);
  await shot("9-tools");
  await page.locator("[data-tool=effect], [data-tool=fx], [data-tool=beatfx], [data-tool=look]").first().tap();
  await page.locator("[data-steps-look]").waitFor({ timeout: 8000 });
  await pictures();
  await shot("10-panel");
  await page.locator('[data-steps-choice="ball-fire"]').tap();
  let q = await saved();
  ok(ball(q).fx.steps.ball === "fire" && q.steps.look.ball === "fire", "another ball, in the reel and in its setup");
  await page.locator('[data-steps-choice="ball-chrome"]').tap();
  await page.keyboard.press("Escape");
  q = await saved();
  // The Style panel: only heavy beats in a reel that is made already, and back with one Undo for each drag.
  const old = ball(q).fx.steps.song;
  await page.locator('[data-reel-tool="styles"]').tap();
  const style = page.locator("[data-steps-song]");
  await style.waitFor();
  const count = async () => Number(await style.locator("[data-steps-landings]").getAttribute("data-steps-landings"));
  const mine = await heavy(style, count, async () => {
    await style.getByRole("button", { name: "Heavy", exact: true }).tap();
    await page.waitForTimeout(300);
    return count();
  });
  const rolled = ball(mine).fx.steps.song;
  ok(rolled.roll > 0 && rolled.hits.length < old.hits.length, `the reel on the timeline follows: ${rolled.hits.length} landings in the whole song instead of ${old.hits.length}`);
  {
    const at = () => style.locator("[data-heavy-line]").getAttribute("data-heavy-line");
    const was = await at();
    const b = await style.locator("[data-heavy-line]").boundingBox();
    await page.mouse.move(b.x + 60, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, b.y + b.height / 2 + 40, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const moved = await at();
    await page.getByRole("button", { name: /^Undo/ }).first().click();
    await page.waitForTimeout(300);
    ok(moved !== was && (await at()) === was, `one Undo takes back the whole drag (${was} → ${moved} → ${await at()} dB)`);

    // With real fingers: scrolling that starts on the pitch track, and a second finger.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, ...fingers) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: fingers.map(([id, x, y]) => ({ id, x, y })) });
    const undo = page.getByRole("button", { name: /^Undo/ }).first();
    const redo = page.getByRole("button", { name: /^Redo/ }).first();
    const range = () => style.locator("[data-heavy-range]").getAttribute("data-heavy-range");
    const middle = async (sel) => {
      const b = await style.locator(sel).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    await style.locator("[data-heavy-track]").evaluate((e) => e.scrollIntoView({ block: "center" }));
    const before = await range();
    ok(await redo.isEnabled(), "there is something to redo");
    const [tx, ty] = await middle("[data-heavy-track]");
    await touch("touchStart", [0, tx, ty]);
    for (let i = 1; i <= 12; i++) {
      await touch("touchMove", [0, tx + i * 4, ty + i * 9]);
      await page.waitForTimeout(16);
    }
    await touch("touchEnd");
    await page.waitForTimeout(400);
    const [, scrolled] = await middle("[data-heavy-track]");
    ok(scrolled - ty > 30 && (await range()) === before && (await redo.isEnabled()), `scrolling that starts on the pitch track (${Math.round(scrolled - ty)} px) changes nothing, and Redo is still there`);

    await style.locator("[data-heavy-track]").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const [[lx, ly], [hx]] = [await middle("[data-heavy-hz=low]"), await middle("[data-heavy-hz=high]")];
    await touch("touchStart", [0, lx, ly]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [0, lx + i * 6, ly]);
    await touch("touchStart", [0, lx + 36, ly], [1, hx, ly]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [0, lx + 36, ly], [1, hx + i * 12, ly]);
    await touch("touchEnd", [0, lx + 36, ly]);
    await touch("touchEnd");
    await page.waitForTimeout(400);
    const [was2, now2] = [before, await range()].map((v) => v.split("-").map(Number));
    ok(now2[0] > was2[0] && now2[1] === was2[1], `a second finger on the other dot changes nothing: ${before} → ${await range()} Hz`);
    await undo.click();
    await page.waitForTimeout(300);
    ok((await range()) === before, "and one Undo takes the drag back");

    // At the end of the track there is no further: nothing to undo either.
    const high = style.locator("[data-heavy-hz=high]");
    await high.press("End");
    await style.locator("[data-heavy-line]").press("ArrowUp");
    await undo.click();
    await high.press("End");
    await page.waitForTimeout(150);
    ok((await range()).endsWith("-11000") && (await redo.isEnabled()), "End at the end of the track keeps Redo");
    await style.locator("[data-heavy]").getByRole("button", { name: "Deep", exact: true }).tap();
  }
  await style.getByRole("button", { name: "Beats", exact: true }).tap();
  q = await saved();
  ok(JSON.stringify(ball(q).fx.steps.song) === JSON.stringify(old), "back to Beats: the same landings as before");
  await page.locator('[data-reel-tool="back"]').tap();

  step("Export");
  const out = await exportReel("steps-reel.mp4");
  ok(Math.abs(out.seconds - len) < 0.1, `the MP4 is ${out.seconds.toFixed(2)} s, made in ${out.took.toFixed(1)} s`);
  ok(/^Chrome_\d{4}-\d\d-\d\d_\d\d-\d\d\.mp4$/.test(named), `its name: ${named}`);
  const from = q.clips.find((c) => c.type === "audio").sourceIn;
  const hits = ball(q).fx.steps.song.hits.map((h) => ({ ...h, at: h.t - from })).filter((h) => h.at > 0.4 && h.at < len - 3.6);
  // The brightness of every picture (from 36 x 64 fields: finer than whole steps of 1/255). It falls between landings, and each one lifts it.
  const px = ff("-i", out.mp4, "-map", "0:v", "-vf", "fps=30,scale=36:64:flags=area", "-pix_fmt", "gray", "-f", "rawvideo", "-");
  const mean = (f) => px.subarray(f * 2304, (f + 1) * 2304).reduce((x, v) => x + v, 0) / 2304;
  const jump = (t) => Math.round((Math.max(mean(Math.ceil(t * 30)), mean(Math.ceil(t * 30) + 1)) - mean(Math.floor(t * 30) - 1)) * 100) / 100;
  const on = hits.filter((h) => jump(h.at) >= 0.3).length;
  // The same between the landings, to be sure that this measures the landings.
  const quiet = hits.slice(1).flatMap((h, i) => (h.at - hits[i].at > 0.4 ? [jump(hits[i].at + 0.24)] : []));
  if (quiet.length) console.log(`  (light: ${hits.map((h) => jump(h.at)).join(" ")} · between: ${quiet.join(" ")})`);
  ok(on >= hits.length * 0.85, `the picture lights up on ${on} of ${hits.length} beats`);
  if (!process.env.STEPS_SONG) ok(Math.abs(ball(q).fx.steps.song.drop - 19) < 0.3, `the ball bursts where the song gets loud (${ball(q).fx.steps.song.drop} s)`);
  ok(out.sound(hits[2].at) > 0.02, "the song is heard");
  const grab = [0.02, hits[4].at + 0.06, hits[9].at + 0.2, (ball(q).fx.steps.song.drop ?? from + 7) - from + 0.15, len - 2.2, len - 0.9];
  grab.forEach((t, i) => ff("-ss", String(t), "-i", out.mp4, "-frames:v", "1", "-vf", "scale=300:-1", path.join(tmp, `f${i}.png`)));
  ff(...grab.flatMap((_, i) => ["-i", path.join(tmp, `f${i}.png`)]), "-filter_complex", `hstack=inputs=${grab.length}`, path.join(outDir, "steps-11-frames.png"));

  step("Own photo as the ball, own video behind, a name, wide");
  await start();
  ok(!(await saved())?.audioAssetId, "a new reel starts without the last song");
  await d.locator("input[type=file]").first().setInputFiles(FREE);
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  const unsure = d.locator("[data-steps-unsure]");
  ok(/steady beat/.test(await about()) && (await unsure.isVisible()), "a song whose beat is hard to find: the beats are kept, and the notes are offered");
  await unsure.scrollIntoViewIfNeeded();
  await shot("12-unsure");
  const few = await landings();
  await unsure.getByRole("button", { name: "Add the notes" }).tap();
  await page.waitForTimeout(300);
  ok(/every note/.test(await about()) && (await landings()) > few && !(await unsure.count()), `one tap adds them: ${few} → ${await landings()} landings`);
  await d.locator("input[type=file]").first().setInputFiles(song);
  await d.locator("[data-song-beats]").waitFor();
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  ok(/every note/.test(await about()), "another song: the notes stay chosen");
  await next.click();
  await next.click();
  await d.locator("canvas[data-steps-preview=on]").waitFor();
  await choose("ball-photo");
  await d.locator("[data-steps-file=photo]").setInputFiles(photo);
  await d.getByText("Another photo or logo").waitFor({ timeout: 60000 });
  await tab("Wall");
  await choose("wall-video");
  await d.locator("[data-steps-tab=wall] input[type=file]").first().setInputFiles(film);
  await page.waitForFunction(() => /film\.mp4/.test(document.querySelector("[data-steps-tab=wall] ul")?.textContent ?? ""), null, { timeout: 60000 });
  await tab("End");
  await choose("end-name");
  await d.getByRole("textbox", { name: "Name at the end" }).fill("साई");
  await page.waitForTimeout(3000);
  await shot("12-own");
  await d.getByRole("button", { name: "YouTube", exact: true }).or(d.getByRole("radio", { name: "YouTube", exact: true })).first().tap();
  await makeIt();
  await watch();
  const w = await saved();
  ok(w.clips.filter((c) => c.type === "media").length >= 1 && w.clips.filter((c) => c.type === "media").every((c) => c.volume === 0) && ball(w).assetId && w.settings.aspectRatio === "16:9", "own video without its sound, own ball, wide");
  const wide = await exportReel("steps-wide.mp4");
  const at = 4.3;
  const rgb = ff("-ss", String(at), "-i", wide.mp4, "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-");
  let green = 0;
  for (let i = 0; i < rgb.length; i += 3) if (rgb[i + 1] > 150 && rgb[i + 1] > rgb[i] + 60 && rgb[i + 1] > rgb[i + 2] + 60) green++;
  ok(green > 60, `the photo is on the ball in the MP4 (${green} green dots)`);
  [1.5, at, wide.seconds - 1].forEach((t, i) => ff("-ss", String(t), "-i", wide.mp4, "-frames:v", "1", "-vf", "scale=640:-1", path.join(tmp, `w${i}.png`)));
  ff(...[0, 1, 2].flatMap((i) => ["-i", path.join(tmp, `w${i}.png`)]), "-filter_complex", "vstack=inputs=3", path.join(outDir, "steps-13-wide.png"));

  step("Up and down: the ball strikes tiles above it");
  await start();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  ok(/every note/.test(await about()), "the notes, once chosen, are there in the next reel too");
  await landOn("Beats");
  await next.click();
  await next.click();
  await d.locator("canvas[data-steps-preview=on]").waitFor();
  await d.getByRole("button", { name: "Reel", exact: true }).or(d.getByRole("radio", { name: "Reel", exact: true })).first().tap();
  for (const l of ["plates", "updowncool", "updown"]) {
    await choose(`look-${l}`);
    await page.waitForTimeout(900);
    await shot(`13-${l}`);
  }
  let now = (await saved()).steps.look;
  ok(now.step === "tile" && now.way === "updown" && now.ball === "cricket" && now.wall === "smooth" && !now.art?.on, "the look has its tiles, its way, the cricket ball and the plain wall");
  await tab("Steps");
  const kinds = await d.locator('[data-steps-choice^="step-"]').evaluateAll((l) => l.map((x) => x.dataset.stepsChoice));
  ok(["step-tile", "step-plate", "step-tube", "step-calm"].every((k) => kinds.includes(k)) && kinds.length === 18, `all ${kinds.length} steps are in the list`);
  const lost = [];
  for (const k of kinds) {
    await choose(k);
    await page.waitForTimeout(250);
    now = (await saved()).steps.look;
    if (now.way !== "updown" || now.step !== (k === "step-calm" ? "tube" : k.slice(5)) || (await d.locator(`[data-steps-choice="${k}"][aria-checked=true]`).count()) !== 1) lost.push(k);
    if (["step-plate", "step-tube", "step-drum"].includes(k)) await shot(`13-up-${k}`);
  }
  ok(!lost.length, `the ball keeps going up and down with each of them ${lost.join(" ")}`);
  await d.locator("[data-steps-tab=steps]").getByText("Side to side", { exact: true }).tap();
  now = (await saved()).steps.look;
  ok(now.way === "zigzag" && now.camera === "tilt" && now.rail === "ladder", "another way brings back the usual camera and rail");
  await d.locator("[data-steps-tab=steps]").getByText("Up & down", { exact: true }).tap();
  await choose("look-chrome");
  now = (await saved()).steps.look;
  ok(now.way === "updown" && now.step === "chrome", "chosen by hand, up and down stays with another ready look");
  await choose("look-updown");
  await tab("End");
  await choose("end-heart");
  // Minus and plus: in the setup, and beside the video on the timeline.
  for (let i = 0; i < 3; i++) await d.getByRole("button", { name: "Smaller in the video" }).tap();
  ok((await d.locator("[data-reel-zoom]").getAttribute("data-reel-zoom")) === "70%", "minus three times: 70 %");
  await shot("13-zoom-setup");
  await makeIt();
  await watch();
  const size = page.locator("[data-preview-root] [data-reel-zoom]");
  ok((await size.getAttribute("data-reel-zoom")) === "70%", "the reel has the size of the setup");
  await size.getByRole("button", { name: "Smaller in the video" }).tap();
  const small = ball(await saved()).fx.steps;
  ok(small.zoom === 0.6 && small.there, "one more on the timeline: 60 %, and every step is there");
  await shot("13-zoom-editor");
  // What is on the screen now, as 36 x 64 greys. One picture of the MP4 must be the same.
  const screen = await page.evaluate(() => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [36, 64];
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    const big = document.querySelector("[data-preview-root] canvas");
    // (In halves: one big step down would leave out most of it.)
    let from = big;
    while (from.width > 72) {
      const half = document.createElement("canvas");
      [half.width, half.height] = [Math.ceil(from.width / 2), Math.ceil(from.height / 2)];
      half.getContext("2d").drawImage(from, 0, 0, half.width, half.height);
      from = half;
    }
    x.drawImage(from, 0, 0, 36, 64);
    const d = x.getImageData(0, 0, 36, 64).data;
    return Array.from({ length: 36 * 64 }, (_, i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  });
  const upReel = await exportReel("steps-up.mp4");
  {
    const px = ff("-i", upReel.mp4, "-map", "0:v", "-vf", "fps=30,scale=36:64:flags=area", "-pix_fmt", "gray", "-f", "rawvideo", "-");
    const off = Array.from({ length: px.length / 2304 }, (_, f) => screen.reduce((a, v, i) => a + Math.abs(v - px[f * 2304 + i]), 0) / 2304);
    const best = Math.min(...off);
    const usual = [...off].sort((a, b) => a - b)[off.length >> 1];
    ok(best < 4 && best < usual * 0.6, `the saved video looks as on the screen (${best.toFixed(1)} of 255 apart; other moments ${usual.toFixed(1)})`);
  }
  ok(/^Up-down_\d{4}-/.test(named) && Math.abs(upReel.seconds - 15) < 0.1, `${named}, made in ${upReel.took.toFixed(1)} s`);
  ff("-i", upReel.mp4, "-vf", "fps=5,scale=150:-1,tile=15x5", "-frames:v", "1", path.join(outDir, "steps-13-up.png"));

  step("Inside the phone app: light tubes, saved to the gallery without a tap");
  // Stands for the Android app around the page.
  await page.addInitScript(() => {
    window.__gallery = [];
    const open = {};
    window.ReelStudioAndroid = {
      saveStart: (name, mime) => ((open[name] = { name, mime, size: 0 }), name),
      saveChunk: (id, b64) => void (open[id].size += atob(b64).length),
      saveFinish: (id) => (window.__gallery.push(open[id]), "Saved to your gallery"),
      saveAbort: () => {},
    };
  });
  await start();
  await d.locator("input[type=file]").first().setInputFiles(song);
  await d.locator("[data-steps-song]").waitFor({ timeout: 90000 });
  await ready();
  await next.click();
  await next.click();
  await d.locator("canvas[data-steps-preview=on]").waitFor();
  await d.getByRole("button", { name: "Reel", exact: true }).or(d.getByRole("radio", { name: "Reel", exact: true })).first().tap();
  await choose("look-tubes");
  await tab("End");
  await choose("end-heart");
  await makeIt();
  await watch();
  await page.getByRole("button", { name: "Export" }).first().click();
  ok(/^Light-tubes_\d{4}-/.test(await d.getByLabel("File name").getAttribute("placeholder")), "the name is shown before the export");
  if (!process.env.STEPS_HD) await d.getByRole("button", { name: /Quick draft/ }).click();
  await d.getByRole("button", { name: "Export MP4" }).click();
  await d.getByText(/^Saved to your gallery/).first().waitFor({ timeout: 180000 });
  await shot("14-gallery");
  const kept = await page.evaluate(() => window.__gallery);
  ok(kept.length === 1 && kept[0].size > 100000 && /^Light-tubes_\d{4}-\d\d-\d\d_\d\d-\d\d\.mp4$/.test(kept[0].name), `saved once, by itself: ${kept[0]?.name}, ${Math.round(kept[0]?.size / 1024)} KB`);
  ok(await d.getByText("Save to gallery again").count(), "it can be saved again");
  // Another reel is opened while this one is being made, and it has a name of its own.
  await d.getByLabel("File name").fill("my trip");
  await d.getByRole("button", { name: "Export MP4" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Escape");
  await page.getByLabel("Back to the start screen").click();
  const other = page.locator('a[href*="editor"]').filter({ hasNotText: /^\s*$/ }).nth(1);
  await other.waitFor();
  const was = await page.evaluate(() => window.__gallery.length);
  await other.click();
  await page.waitForURL(/editor/);
  ok(was === 1, "the other reel is opened while the first is still being made");
  await page.waitForFunction(() => window.__gallery.length > 1, null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  const inGallery = await page.evaluate(() => window.__gallery.map((g) => g.name));
  ok(inGallery.length === 2 && inGallery[1] === "my-trip.mp4", `it is saved once as well: ${inGallery[1]}`);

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
