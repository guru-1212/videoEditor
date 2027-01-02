#!/usr/bin/env node
/**
 * Draws the pictures of all 3D choices of "Beat Steps" into public/steps (needs a computer with a graphics
 * chip; it opens Edge or Chrome without a window). Run it after changing how the 3D scene looks.
 *
 *   node scripts/steps-tiles.mjs            all
 *   node scripts/steps-tiles.mjs ball-      only those that start with "ball-"
 *   SHEET=sheet.jpg node scripts/steps-tiles.mjs      also all of them on one picture
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "public/steps");
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), "steps-tiles-"));
const code = `
import { load3D, loadSigns, loadToys } from "@/lib/client/steps-3d";
import { sampleClips } from "@/lib/engine/beat-steps";
import { shotOf, TILES } from "@/lib/client/steps-shots";
import { takePicture } from "@/lib/client/steps-tiles";
window.tiles = { ids: TILES, load: load3D, take: async (id) => { const shot = shotOf("3d", id); const clips = sampleClips(shot.look); await loadSigns(clips); await loadToys(clips); return takePicture(shot, id.startsWith("wear-") ? 160 : 240, shot.toys ? 1080 : shot.thing ? 900 : 540, true); } };`;
// The app's own fonts, for the names on the wall.
const fonts = readFileSync(path.join(root, "src/app/globals.css"), "utf8").split("\n").filter((l) => l.startsWith("@font-face")).join("\n")
  .replace(/url\("\/fonts\/([^"]+)"\)/g, (_, f) => `url("data:font/ttf;base64,${readFileSync(path.join(root, "public/fonts", f)).toString("base64")}")`);
await build({
  stdin: { contents: code, resolveDir: root, loader: "ts" },
  bundle: true,
  outfile: path.join(tmp, "page.js"),
  format: "iife",
  tsconfig: path.join(root, "tsconfig.json"),
  absWorkingDir: root,
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: 'window.process={env:{NODE_ENV:"production"}};' },
  loader: { ".wasm": "empty" },
  external: ["node:*"],
  logLevel: "error",
});
const exe = [process.env.BROWSER_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.addStyleTag({ content: fonts });
  await page.addScriptTag({ path: path.join(tmp, "page.js") });
  if (!(await page.evaluate(() => window.tiles.load()))) throw new Error("This computer can't draw 3D.");
  const ids = (await page.evaluate(() => window.tiles.ids)).filter((id) => id.startsWith(process.argv[2] ?? ""));
  let size = 0;
  for (const id of ids) {
    const jpg = Buffer.from((await page.evaluate((x) => window.tiles.take(x), id)).split(",")[1], "base64");
    writeFileSync(path.join(out, `${id}.jpg`), jpg);
    size += jpg.length;
  }
  console.log(`${ids.length} pictures, ${Math.round(size / 1024)} KB`);
  if (process.env.SHEET) {
    await page.setContent(`<body style="margin:0;background:#111;color:#fff;font:14px sans-serif;display:grid;grid-template-columns:repeat(12,150px)"></body>`);
    await page.setViewportSize({ width: 1800, height: 172 * Math.ceil(ids.length / 12) });
    for (const id of ids) await page.evaluate(([n, u]) => document.body.insertAdjacentHTML("beforeend", `<div><img width=150 height=150 src="${u}"><div>${n}</div></div>`), [id, await page.evaluate((x) => window.tiles.take(x), id)]);
    await page.screenshot({ path: process.env.SHEET, type: "jpeg", quality: 88 });
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
