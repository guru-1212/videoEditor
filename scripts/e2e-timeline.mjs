#!/usr/bin/env node
/**
 * The phone timeline, used with a real finger (touch events) in the phone build at phone size:
 * trimming, dragging, the bottom tool bar, and every setting on one clip and on several.
 *
 *   npm run build:mobile && node scripts/e2e-timeline.mjs      (E2E_HEADED=1 to watch it)
 *
 * Makes its own test media. Pictures go to samples/e2e/timeline-*.png. Takes about a minute.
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
const tmp = mkdtempSync(path.join(os.tmpdir(), "reel-timeline-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ff = (...a) => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...a], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
};
const video = (name, src) => {
  const f = path.join(tmp, `${name}.mp4`);
  ff("-f", "lavfi", "-i", `${src}=s=360x640:r=30:d=10`, "-f", "lavfi", "-i", "sine=f=300:r=44100:d=10", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", f);
  return f;
};
const files = [video("vidA", "testsrc2"), video("vidB", "testsrc"), path.join(tmp, "photo.jpg")];
ff("-f", "lavfi", "-i", "testsrc2=s=720x1280:d=1", "-frames:v", "1", files[2]);

const TYPES = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", txt: "text/plain", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", woff2: "font/woff2", ttf: "font/ttf", wasm: "application/wasm" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
  const file = [p, `${p}.html`, `${p}/index.html`, "index.html"].slice(0, p ? 3 : 4).map((f) => path.join(web, f)).find((f) => f.startsWith(web) && existsSync(f) && statSync(f).isFile());
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[file.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const exe = [process.env.BROWSER_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
// Several pages run side by side: the ones behind must not be slowed down.
const browser = await chromium.launch({ executablePath: exe, headless: !process.env.E2E_HEADED, args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
const ctx = await browser.newContext({ viewport: { width: 393, height: 873 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
ctx.on("weberror", (e) => errors.push(e.error().message));

/* ---- media, once ---- */
const home = await ctx.newPage();
home.setDefaultTimeout(20000);
await home.goto(`${BASE}/library`);
await home.locator("input[type=file]").first().setInputFiles(files);
const assets = await (async () => {
  for (let i = 0; i < 80; i++) {
    const all = await home.evaluate(async () => {
      const out = [];
      const walk = async (d) => {
        for await (const h of d.values()) {
          if (h.kind === "directory") await walk(h);
          else if (h.name.endsWith(".json")) out.push(await (await h.getFile()).text());
        }
      };
      await walk(await navigator.storage.getDirectory());
      return out;
    }).catch(() => []);
    const list = all.flatMap((t) => {
      try {
        const j = JSON.parse(t);
        return Array.isArray(j.assets) ? j.assets : j.files && j.kind ? [j] : [];
      } catch {
        return []; // being written
      }
    });
    if (list.length >= 3 && list.every((a) => a.status === "ready")) return list;
    await sleep(500);
  }
  throw new Error("The test media never got ready");
})();
const [A, B, P] = ["vidA", "vidB", "photo"].map((n) => assets.find((a) => a.name.startsWith(n)));

/* ---- a reel per check ---- */
const beats = Array.from({ length: 80 }, (_, i) => ({ id: `b${i}`, time: i * 0.5, strength: i % 4 ? 0.5 : 0.9, downbeat: i % 4 === 0, locked: false, manual: false }));
const clip = (id, asset, start, duration, x = {}) => ({ id, type: "media", trackId: "v1", assetId: asset.id, start, duration, sourceIn: 0, ...x });
const text = (id, start) => ({ id, type: "text", trackId: "text", start, duration: 1, text: { content: id, font: "Inter", size: 0.08, weight: 800, color: "#ffffff", align: "center", uppercase: false, letterSpacing: 0, shadow: true, animation: "none" } });
const reel = (extra = []) => [clip("A", A, 0, 3, { sourceIn: 2 }), clip("B", B, 3, 3, { sourceIn: 2 }), clip("P", P, 6, 2), ...extra];
let seq = 0;

async function open(clips, snap, wide) {
  const id = `timeline${++seq}`;
  const at = new Date().toISOString();
  const project = { id, name: id, createdAt: at, updatedAt: at, beats, media: [A, B, P].map((a) => ({ assetId: a.id, selected: true })), clips };
  await home.evaluate(async ([name, body]) => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("projects", { create: true });
    const w = await (await d.getFileHandle(`${name}.json`, { create: true })).createWritable();
    await w.write(body);
    await w.close();
  }, [id, JSON.stringify(project)]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  if (wide) await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${BASE}/editor/open?id=${id}`);
  await page.locator("[data-clip]").first().waitFor({ timeout: 30000 });
  await sleep(800);
  const snapButton = page.locator("[data-snap]");
  if ((await snapButton.getAttribute("data-snap")) !== (snap ? "on" : "off")) await snapButton.tap();
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const el = (c) => page.locator(`[data-clip="${c}"]`);
  const box = (c) => el(c).boundingBox();
  const t = {
    page,
    el,
    box,
    zoom: async (c, seconds) => (await box(c)).width / seconds,
    tap: async (c) => {
      // A changed setting plays its moment: stop it, so the timeline stands still for the tap.
      const pause = page.getByRole("button", { name: "Pause", exact: true });
      if (await pause.count()) await pause.tap();
      await el(c).evaluate((e) => e.scrollIntoView({ inline: "center", block: "nearest" }));
      await sleep(80);
      const b = await box(c);
      await page.touchscreen.tap(Math.min(340, Math.max(100, b.x + b.width / 2)), b.y + b.height - 12);
      await sleep(300);
    },
    /** Put a finger on (x, y), move it by dx, look (`during`), and lift it. */
    drag: async (x, y, dx, during) => {
      await touch("touchStart", x, y);
      for (let i = 1; i <= 12; i++) {
        await touch("touchMove", x + (dx * i) / 12, y);
        await sleep(16);
      }
      await sleep(120);
      const seen = during ? await during() : null;
      await touch("touchEnd");
      await sleep(300);
      return seen;
    },
    /** Drag a trim handle of clip `c` by `seconds`. */
    trim: async (c, edge, seconds, z, during, nth = 0) => {
      const h = await page.locator(`[data-trim-handle=${edge}]`).nth(nth).boundingBox();
      return t.drag(h.x + h.width / 2, h.y + h.height / 2, seconds * z, during);
    },
    select: async (...ids) => {
      await t.tap(ids[0]);
      if (ids.length < 2) return;
      await page.locator("[data-select-mode]").tap();
      for (const c of ids.slice(1)) await t.tap(c);
    },
    tool: async (name) => {
      await page.locator(`[data-tool="${name}"]`).tap();
      await sleep(250);
    },
    sheet: page.locator("[data-tool-sheet]"),
    slide: async (label, v) => {
      const field = page.locator("[data-tool-sheet]").getByLabel(label, { exact: true }).last();
      await field.fill(String(v));
      await field.blur();
      await sleep(80);
    },
    /** The clips as saved on the phone. */
    saved: async () => {
      await sleep(2300);
      const p = JSON.parse(
        await page.evaluate(async (name) => {
          const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("projects");
          return (await (await d.getFileHandle(`${name}.json`)).getFile()).text();
        }, id),
      );
      return Object.fromEntries(p.clips.map((c) => [c.id, c]));
    },
    shot: (name) => page.screenshot({ path: path.join(outDir, `timeline-${name}.png`) }),
  };
  return t;
}

const near = (a, b, by = 0.04) => Math.abs(a - b) <= by;
const checks = [];
/** One reel per check, so they can run side by side. `fn` returns [what, passed, seen] rows. */
const check = (name, clips, snap, fn, wide = false) => checks.push({ name, clips, snap, fn, wide });

check("Trim the end, snap off", reel(), false, async (t) => {
  await t.tap("A");
  const z = await t.zoom("A", 3);
  await t.shot("one-clip");
  const seen = await t.trim("A", "end", -0.7, z, async () => ({ badge: await t.page.locator("[data-trim-badge]").innerText(), width: (await t.box("A")).width / z, line: parseFloat(await t.page.locator("[data-playhead]").evaluate((e) => e.style.left)) }));
  const s = await t.saved();
  await t.page.getByRole("button", { name: /^Undo/ }).tap();
  const back = await t.saved();
  return [
    ["ends exactly where the finger let go", near(s.A.duration, 2.3), s.A.duration],
    ["the next clip follows and keeps its length", near(s.B.start, s.A.duration, 0.002) && near(s.B.duration, 3, 0.002), [s.B.start, s.B.duration]],
    ["the length shows while dragging", /2\.\d+ s/.test(seen.badge) && /−0\.\d+/.test(seen.badge), seen.badge],
    ["the timeline moves while dragging", near(seen.width, 2.3, 0.06), seen.width],
    ["one Undo takes the whole drag back", back.A.duration === 3 && back.B.start === 3, [back.A.duration, back.B.start]],
  ];
});

check("Trim the end, snap on", reel(), true, async (t) => {
  await t.tap("A");
  const z = await t.zoom("A", 3);
  const during = await t.trim("A", "end", -0.7, z, async () => (await t.box("A")).width / z);
  const s = await t.saved();
  return [
    ["lands on the beat nearest to the finger", s.A.duration === 2.5, s.A.duration],
    ["and showed that place while dragging", near(during, s.A.duration, 0.05), during],
  ];
});

check("Trim the start", reel(), false, async (t) => {
  await t.tap("B");
  const z = await t.zoom("B", 3);
  const strip = () => t.el("B").locator("canvas[data-strip]").evaluate((c) => c.dataset.strip);
  const line = () => t.page.locator("[data-playhead]").evaluate((e) => parseFloat(e.style.left));
  const picture = () => t.page.locator("canvas").first().evaluate((c) => c.toDataURL("image/jpeg", 0.5).length + c.toDataURL("image/jpeg", 0.5).slice(2000, 2400));
  const before = { strip: await strip(), x: (await t.box("B")).x, picture: await picture() };
  const seen = await t.trim("B", "start", 1.1, z, async () => {
    await sleep(500);
    await t.shot("trimming");
    return { strip: await strip(), x: (await t.box("B")).x, line: await line(), picture: await picture() };
  });
  const s = await t.saved();
  return [
    ["the video starts at that moment", near(s.B.sourceIn, 3.1), s.B.sourceIn],
    ["the rest is as long as what is left", near(s.B.duration, 1.9), s.B.duration],
    ["the clip after it moves up", near(s.P.start, s.B.start + s.B.duration, 0.002), s.P.start],
    ["the edge stays under the finger", near(seen.x - before.x, 1.1 * z, 5), seen.x - before.x],
    ["the small pictures show the new start", seen.strip.split(",")[0] !== before.strip.split(",")[0], `${before.strip} → ${seen.strip}`],
    ["the preview shows the new first frame", seen.picture !== before.picture, seen.picture !== before.picture],
  ];
});

const slow = { keyframes: { speed: [{ id: "k1", t: 0, v: 0.4, easing: "linear" }, { id: "k2", t: 3, v: 0.4, easing: "linear" }] } };
check("Trim the start of a slow-motion clip", [clip("A", A, 0, 3), clip("B", B, 3, 3, { sourceIn: 2, ...slow })], false, async (t) => {
  await t.tap("B");
  await t.trim("B", "start", 1, await t.zoom("B", 3));
  const s = await t.saved();
  return [["the video starts at the picture under the finger", near(s.B.sourceIn, 2.4), s.B.sourceIn]];
});

check("The first clip shows more of its video", reel(), false, async (t) => {
  await t.tap("A");
  await t.trim("A", "start", -0.5, await t.zoom("A", 3));
  const s = await t.saved();
  return [["its start moves back", near(s.A.sourceIn, 1.5) && near(s.A.duration, 3.5) && s.A.start === 0, [s.A.sourceIn, s.A.duration]]];
});

check("Overlay row", reel([clip("O1", A, 0.6, 1.2, { trackId: "v2" }), clip("O2", B, 2.2, 1.4, { trackId: "v2" })]), false, async (t) => {
  await t.tap("O1");
  await t.trim("O1", "end", 1.2, await t.zoom("O1", 1.2));
  const s = await t.saved();
  return [["an edge stops at the next clip", near(s.O1.start + s.O1.duration, 2.2, 0.002) && s.O2.start === 2.2, s.O1.start + s.O1.duration]];
});

check("Drag to the screen's edge", reel(Array.from({ length: 8 }, (_, i) => clip(`X${i}`, P, 8 + i * 2, 2))), false, async (t) => {
  await t.tap("A");
  const scroll = () => t.el("A").evaluate((e) => e.closest(".overflow-auto").scrollLeft);
  const b = await t.box("A");
  const x = Math.max(120, b.x + 40);
  const held = await t.drag(x, b.y + 25, 385 - x, async () => {
    const was = await scroll();
    await sleep(1200);
    return [was, await scroll()];
  });
  const s = await t.saved();
  return [
    ["the timeline scrolls while held there", held[1] - held[0] > 200, held],
    ["and the clip lands far along", s.A.start >= 8, s.A.start],
  ];
});

check("Two clips: volume, trim, drag", reel(), false, async (t) => {
  await t.select("A", "B");
  await t.tool("volume");
  await t.shot("volume-of-two");
  await t.slide("Clip volume", 0.4);
  await t.page.locator("[data-sheet-done]").tap();
  await t.page.locator("[data-select-mode]").tap(); // Done
  const z = await t.zoom("A", 3);
  const handles = await t.page.locator("[data-trim-handle]").count();
  await t.trim("A", "end", -0.5, z);
  const s = await t.saved();
  return [
    ["the volume goes on both", s.A.volume === 0.4 && s.B.volume === 0.4, [s.A.volume, s.B.volume]],
    ["both have trim handles", handles === 4, handles],
    ["one drag trims both the same", near(s.A.duration, 2.5) && near(s.B.duration, s.A.duration, 0.002) && near(s.B.start, s.A.duration, 0.002), [s.A.duration, s.B.start, s.B.duration]],
  ];
});

check("Every tool, one clip and several", reel([text("T1", 0.5), text("T2", 4)]), false, async (t) => {
  /** Every tool in the bar and every control in its panel. */
  const look = async () => {
    const out = {};
    const tools = await t.page.locator("[data-tool-strip] [data-tool]").evaluateAll((l) => l.map((e) => e.dataset.tool));
    for (const name of tools) {
      out[name] = [];
      if (["split", "delete", "duplicate", "replace", "overlay", "copyStyle", "pasteStyle", "lock"].includes(name)) continue;
      await t.tool(name);
      out[name] = await t.sheet.evaluate((s) => {
        const label = (e) => e.getAttribute("aria-label") || e.dataset.look || e.dataset.motion || e.dataset.transition || e.textContent.trim() || e.closest("label")?.textContent.trim() || e.type;
        // Without the tick marks, and the plural of some titles.
        return [...new Set([...s.querySelectorAll("button,input,select,textarea")].map((e) => label(e).replace(/[✓]|\d+\/\d+/g, "").trim()).filter(Boolean))];
      });
    }
    await t.page.locator("[data-sheet-done]").tap();
    return out;
  };
  // Belongs to one clip or one moment: its own words, its own start, keyframes, one thing to follow.
  const own = /keyframe|^Source in|^Start$|Follow something|^Words$|^Now|different|for shake$/i;
  const missing = (one, many) => Object.entries(one).flatMap(([name, list]) => (many[name] ? list.filter((x) => !own.test(x) && !many[name].includes(x)).map((x) => `${name}: ${x}`) : [name]));
  await t.select("A");
  const one = await look();
  await t.shot("tools-one");
  await t.page.locator("[data-select-mode]").tap();
  await t.tap("B");
  const many = await look();
  await t.shot("tools-many");
  await t.page.locator("[data-select-clear]").tap();
  await t.select("T1");
  const oneText = await look();
  await t.page.locator("[data-select-mode]").tap();
  await t.tap("T2");
  const manyText = await look();
  const lost = [...missing(one, many), ...missing(oneText, manyText)];
  const count = (x) => Object.values(x).reduce((n, l) => n + l.length, 0);
  return [
    ["a video has all the tools", ["split", "trim", "delete", "speed", "volume", "filter", "adjust", "fx", "motion", "transition", "crop", "rotate", "position", "bg", "blur", "opacity", "cutout", "chroma", "replace"].every((x) => x in one), Object.keys(one).join()],
    ["nothing is missing for several videos", missing(one, many).length === 0, missing(one, many)],
    ["nothing is missing for several texts", missing(oneText, manyText).length === 0, lost],
    [`compared ${Object.keys(one).length} tools with ${count(one)} settings, and ${Object.keys(oneText).length} with ${count(oneText)} for text`, count(one) > 100 && count(oneText) > 10, [count(one), count(oneText)]],
  ];
});

check("Settings reach every selected clip", reel(), false, async (t) => {
  await t.select("A", "B", "P");
  await t.tool("opacity");
  await t.slide("Opacity", 50);
  await t.tool("adjust");
  await t.slide("Brightness", 0.3);
  await t.tool("rotate");
  await t.page.locator("[data-turn=right]").tap();
  await t.tool("blur");
  await t.slide("Blur", 6);
  await t.tool("filter");
  await t.page.locator("[data-tool-sheet] [data-look=noir]").tap();
  await t.tool("fx");
  await t.sheet.getByRole("switch").first().tap();
  await t.tool("crop");
  await t.page.locator("[data-crop=left]").tap();
  await t.tool("motion");
  await t.page.locator("[data-tool-sheet] [data-motion=zoomIn]").tap();
  await t.tool("position");
  await t.slide("Position X", 20);
  const s = await t.saved();
  const all = (f) => ["A", "B", "P"].every((id) => f(s[id]));
  const v = (f) => ["A", "B", "P"].map((id) => f(s[id]));
  return [
    ["opacity", all((c) => c.transform.opacity === 0.5), v((c) => c.transform.opacity)],
    ["brightness", all((c) => c.color.brightness === 0.3), v((c) => c.color.brightness)],
    ["turned 90°", all((c) => c.transform.rotation === 90), v((c) => c.transform.rotation)],
    ["blur", all((c) => c.transform.blur === 6), v((c) => c.transform.blur)],
    ["filter", all((c) => c.look === "noir"), v((c) => c.look)],
    ["effect", all((c) => c.effects.length === 1 && c.effects[0].enabled), v((c) => c.effects.length)],
    ["crop", all((c) => c.crop?.id === "left"), v((c) => c.crop?.id)],
    ["motion", all((c) => (c.keyframes.scaleX ?? []).length > 1), v((c) => (c.keyframes.scaleX ?? []).length)],
    ["position", all((c) => (c.keyframes.x?.length ? c.keyframes.x[0].v : c.transform.x) === 0.2), v((c) => c.transform.x)],
  ];
});

check("+ between clips, rows, copy a style", reel(), false, async (t) => {
  const rows = () => t.page.locator("[data-row]").count();
  const hidden = await rows();
  await t.page.locator("[data-empty-rows]").tap();
  const shown = await rows();
  await t.page.locator("[data-empty-rows]").tap();
  await t.shot("nothing-selected");
  await t.page.locator('[data-cut-add="B"]').tap();
  await sleep(300);
  const opened = await t.sheet.getAttribute("data-tool-sheet");
  await t.shot("transition");
  await t.page.locator("[data-tool-sheet] [data-transition=slide], [data-tool-sheet] [data-transition=crossfade], [data-tool-sheet] [data-transition=fade]").first().tap();
  await t.tool("filter");
  await t.page.locator("[data-tool-sheet] [data-look=noir]").tap();
  await t.page.locator("[data-sheet-done]").tap();
  await t.tool("copyStyle");
  await t.page.locator("[data-select-clear]").tap();
  await t.select("A", "P");
  await t.tool("pasteStyle");
  const s = await t.saved();
  return [
    ["empty rows are hidden, and one tap shows them", hidden === 1 && shown === 8, [hidden, shown]],
    ["+ opens the transitions", opened === "transition", opened],
    ["and puts one on that cut", !!s.B.transitionIn, s.B.transitionIn?.type],
    ["a copied style is pasted on the others", s.A.look === "noir" && s.P.look === "noir", [s.A.look, s.P.look]],
  ];
});

check("Sizes for a finger", reel(), true, async (t) => {
  const bar = await t.page.locator("[data-phone-toolbar]").evaluate((e) => [e.scrollWidth, e.clientWidth]);
  await t.tap("B");
  const h = await t.page.locator("[data-trim-handle=start]").boundingBox();
  const tools = await t.page.locator("[data-tool-strip] [data-tool]").evaluateAll((l) => l.map((e) => [e.getBoundingClientRect().height, e.textContent.trim()]));
  const nav = await t.page.locator("[data-clip-tools]").evaluate((e) => [e.scrollWidth, e.clientWidth]);
  return [
    ["the top row fits the screen", bar[0] <= bar[1], bar],
    ["trim handles are at least 28 px wide", h.width >= 28, h.width],
    ["every tool has a name and is at least 44 px high", tools.every(([y, name]) => y >= 44 && name), tools.map((x) => x[0]).slice(0, 3)],
    ["the tool bar fits the screen", nav[0] <= nav[1], nav],
  ];
});

check("Wide screen, with a mouse", reel([text("T1", 0.5)]), false, async (t) => {
  const click = async (c, more) => {
    const b = await t.box(c);
    if (more) await t.page.keyboard.down("Shift");
    await t.page.mouse.click(b.x + b.width / 2, b.y + b.height - 10);
    if (more) await t.page.keyboard.up("Shift");
    await sleep(200);
  };
  await click("A");
  await click("B", true);
  await click("T1", true);
  const panel = t.page.locator("aside").last();
  const groups = await panel.locator("[data-group]").allInnerTexts();
  await panel.getByLabel("Clip volume", { exact: true }).fill("0.25");
  // Looking at a field without typing must not make the clips alike.
  await click("P", true);
  await panel.getByLabel("Duration", { exact: true }).focus();
  await panel.getByLabel("Duration", { exact: true }).blur();
  await panel.locator("[data-group=text]").click();
  await panel.getByRole("switch").first().click(); // UPPERCASE
  await t.shot("wide");
  const s = await t.saved();
  return [
    ["the panel names what it changes", groups.join() === "2 photos / videos,1 text", groups],
    ["both videos get the volume", s.A.volume === 0.25 && s.B.volume === 0.25, [s.A.volume, s.B.volume]],
    ["a field that was only looked at changes nothing", s.A.duration === 3 && s.P.duration === 2, [s.A.duration, s.P.duration]],
    ["the text's settings are there too", s.T1.text.uppercase === true, s.T1.text.uppercase],
  ];
}, true);

/* ---- run ---- */
const only = process.argv[2];
let failed = 0;
const run = async ({ name, clips, snap, fn, wide }) => {
  let rows;
  let t;
  try {
    t = await open(clips, snap, wide);
    rows = await fn(t);
  } catch (e) {
    rows = [[e.message.split("\n").slice(0, 3).join(" "), false, ""]];
    await t?.shot(`failure-${name.replace(/\W+/g, "-")}`).catch(() => {});
  }
  await t?.page.close().catch(() => {});
  failed += rows.filter((r) => !r[1]).length;
  console.log(`▶ ${name}\n${rows.map(([what, good, seen]) => `  ${good ? "✔" : "✘"} ${what}${good ? "" : `   got: ${JSON.stringify(seen)}`}`).join("\n")}`);
};
try {
  const queue = checks.filter((c) => !only || c.name.toLowerCase().includes(only.toLowerCase()));
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (queue.length) await run(queue.shift());
  }));
  if (errors.length) {
    failed++;
    console.log(`✘ Page errors:\n${[...new Set(errors)].join("\n")}`);
  }
  console.log(failed ? `\n${failed} failed.` : `\nPassed. Pictures: ${outDir}`);
  process.exitCode = failed ? 1 : 0;
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
