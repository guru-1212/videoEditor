#!/usr/bin/env node
/**
 * The phone app, used with a real finger (touch events) in the phone build at phone size: swiping,
 * splitting, trimming, dragging, the bars and panels, every setting on one clip and on several, the
 * guided setup and the home tabs.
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
const web = path.resolve(process.env.WEB ?? "out-mobile");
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

/** The bar's button each panel is a tab of (the others have a button of their own). */
const GROUP = { adjust: "filter", opacity: "fx", blur: "fx", position: "crop", rotate: "crop", bg: "crop", steady: "motion", chroma: "cutout" };
const IN_MORE = ["duplicate", "replace", "copyStyle", "lock", "row", "overlay", "swapBack", "swapNext", "again", "edit", "deleteGap", "deleteFill"];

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
  // Opened and calm, as when a person starts: the other pages keep the computer busy.
  await page.evaluate(() => new Promise((done) => requestIdleCallback(() => requestIdleCallback(done))));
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
      // The part of it that can be seen, clear of the row names, the white edges and the + on a cut.
      const seen = (b) => [Math.max(90, b.x + 24), Math.min(370, b.x + b.width - 24)];
      let b = await box(c);
      if (seen(b)[1] - seen(b)[0] < 8) {
        await el(c).evaluate((e) => e.scrollIntoView({ inline: "center", block: "nearest" }));
        await sleep(150);
        b = await box(c);
      }
      const [from, to] = seen(b);
      await page.touchscreen.tap((from + to) / 2, b.y + b.height - 12);
      await sleep(300);
    },
    /** Put a finger on (x, y), move it by dx, look (`during`), and lift it. */
    drag: async (x, y, dx, during, hold = 0) => {
      await touch("touchStart", x, y);
      await sleep(hold);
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
    /** Hold until the clip lifts, then drag it. */
    carry: (x, y, dx, during) => t.drag(x, y, dx, during, 800),
    /** Put the line on `seconds`, for checks that need an exact place. */
    goto: async (seconds, z) => {
      await page.locator("[data-row=v1]").evaluate((e, x) => void (e.closest(".overflow-auto").scrollLeft = x), seconds * z);
      await sleep(300);
    },
    /** Swipe the timeline by `seconds`; positive goes on in the reel. */
    swipe: async (seconds, z) => {
      const b = await page.locator("[data-row=v1]").boundingBox();
      // Sent without waiting for the page: a real finger doesn't wait for a busy phone either.
      const y = b.y + b.height / 2;
      const sent = [touch("touchStart", 240, y)];
      for (let i = 1; i <= 12; i++) {
        await sleep(16);
        sent.push(touch("touchMove", 240 - (seconds * z * i) / 12, y));
      }
      await sleep(100);
      sent.push(touch("touchEnd"));
      await Promise.all(sent);
      await sleep(600); // it glides on a little
    },
    /** Where the reel stands, as shown under the preview (seconds). */
    time: async () => {
      const [m, s, f] = (await page.locator("[data-phone-transport]").innerText()).trim().split(/[^\d]+/).map(Number);
      return m * 60 + s + f / 30;
    },
    /** Drag a trim handle of clip `c` by `seconds`. */
    trim: async (c, edge, seconds, z, during, nth = 0) => {
      const h = await t.reveal(edge, seconds * z, nth);
      return t.drag(h.x + h.width / 2, h.y + h.height / 2, seconds * z, during);
    },
    /** A trim handle, swiped to where the finger has `room` to drag it. */
    reveal: async (edge, room, nth = 0) => {
      const handle = page.locator(`[data-trim-handle=${edge}]`).nth(nth);
      const mid = (b) => b.x + b.width / 2;
      let h = await handle.boundingBox();
      if (Math.min(mid(h), mid(h) + room) < 90 || Math.max(mid(h), mid(h) + room) > 370) {
        await handle.evaluate((e, by) => {
          const box = e.closest(".overflow-auto");
          box.scrollLeft += e.getBoundingClientRect().x - 235 + by / 2;
        }, room);
        await sleep(300);
        h = await handle.boundingBox();
      }
      return h;
    },
    select: async (...ids) => {
      await t.tap(ids[0]);
      if (ids.length < 2) return;
      await page.locator("[data-select-mode]").tap();
      for (const c of ids.slice(1)) await t.tap(c);
    },
    tool: async (name) => {
      const strip = (n) => page.locator(`[data-tool-strip] [data-tool="${n}"]`);
      const inMore = IN_MORE.includes(name);
      const button = strip(inMore ? "more" : (GROUP[name] ?? name));
      if ((await button.getAttribute("aria-pressed")) !== "true") await button.tap();
      await sleep(150);
      if (inMore) await page.locator(`[data-tool-sheet] [data-tool="${name}"]`).tap();
      const tab = page.locator(`[data-tool-tab="${name}"]`);
      if (await tab.count()) await tab.tap();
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
  const seen = await t.trim("A", "end", -0.7, z, async () => ({ badge: await t.page.locator("[data-trim-badge]").innerText(), width: (await t.box("A")).width / z }));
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
  const picture = () => t.page.locator("canvas").first().evaluate((c) => c.toDataURL("image/jpeg", 0.5).length + c.toDataURL("image/jpeg", 0.5).slice(2000, 2400));
  await t.reveal("start", 1.1 * z);
  const before = { strip: await strip(), x: (await t.box("B")).x, picture: await picture() };
  const seen = await t.trim("B", "start", 1.1, z, async () => {
    await sleep(500);
    await t.shot("trimming");
    return { strip: await strip(), x: (await t.box("B")).x, picture: await picture() };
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
  const held = await t.carry(x, b.y + 25, 385 - x, async () => {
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
    const names = (sel, key) => t.page.locator(sel).evaluateAll((l, k) => l.map((e) => e.dataset[k]), key);
    // Every button of the bar, then every tab of its panel.
    const tools = [];
    for (const b of await names("[data-tool-strip] [data-tool]", "tool")) {
      out[b] = [];
      if (["split", "delete", "pasteStyle"].includes(b)) continue;
      await t.tool(b);
      if (b === "more") for (const x of await names("[data-tool-sheet] [data-tool]", "tool")) out[x] = [];
      else {
        const tabs = await names("[data-tool-tab]", "toolTab");
        tools.push(...(tabs.length ? tabs : [b]));
      }
    }
    for (const name of tools) {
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
  // (Only for one clip: swap it with its neighbour, select the rest of its row.)
  const alone = ["swapBack", "swapNext", "row"];
  const own = /keyframe|^Source in|^Start$|Follow something|^Words$|^Now|different|for shake$/i;
  const missing = (one, many) => Object.entries(one).flatMap(([name, list]) => (many[name] ? list.filter((x) => !own.test(x) && !many[name].includes(x)).map((x) => `${name}: ${x}`) : alone.includes(name) ? [] : [name]));
  await t.select("A");
  const one = await look();
  await t.shot("tools-one");
  await t.page.locator("[data-select-mode]").tap();
  await t.tap("B");
  const many = await look();
  await t.shot("tools-many");
  await t.page.locator("[data-select-mode]").tap(); // Done
  await t.page.locator("[data-tool=back]").tap();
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
  await t.page.locator("[data-tool=back]").tap();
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
  const fits = (sel) => t.page.locator(sel).evaluate((e) => [e.scrollWidth, e.clientWidth]);
  const bar = [await fits("[data-phone-topbar]"), await fits("[data-phone-transport]")];
  // The clips themselves, and the names of the rows, are not buttons of the screen.
  const controls = await t.page.locator("button:visible, [role=button]:visible, select:visible").evaluateAll((l) =>
    l.filter((e) => !e.closest("[data-clip], [data-row-head], [data-empty-rows], [data-beat-row], [data-notices], [data-panel-handle]")).map((e) => {
      const r = e.getBoundingClientRect();
      return { name: (e.getAttribute("aria-label") || e.textContent).trim(), w: Math.round(r.width), h: Math.round(r.height) };
    }),
  );
  await t.tap("B");
  const h = await t.page.locator("[data-trim-handle=start]").boundingBox();
  const tools = await t.page.locator("[data-tool-strip] [data-tool]").evaluateAll((l) => l.map((e) => [e.getBoundingClientRect().height, e.textContent.trim()]));
  const nav = await t.page.locator("[data-clip-tools]").evaluate((e) => [e.scrollWidth, e.clientWidth]);
  return [
    ["the rows above the timeline fit the screen", bar.every(([a, b]) => a <= b), bar],
    ["every button of the screen is at least 40 px and has a name", controls.length > 8 && controls.every((c) => c.name && c.w >= 40 && c.h >= 40), controls.filter((c) => !c.name || c.w < 40 || c.h < 40)],
    ["trim handles are at least 28 px wide", h.width >= 28, h.width],
    ["every tool has a name and is at least 44 px high", tools.every(([y, name]) => y >= 44 && name), tools.map((x) => x[0]).slice(0, 3)],
    ["the tool bar fits the screen", nav[0] <= nav[1], nav],
  ];
});

check("Stop, tap, split", reel(), false, async (t) => {
  const z = await t.zoom("A", 3);
  const picture = () => t.page.locator("[data-preview-root] canvas").first().evaluate((c) => c.toDataURL("image/jpeg", 0.5));
  const first = await picture();
  await t.swipe(1.4, z);
  const stopped = await t.time();
  // The new picture has to be read from the video first: how long that takes is printed when it is slow.
  const since = Date.now();
  let moved = false;
  while (!(moved = (await picture()) !== first) && Date.now() - since < 4000) await sleep(50);
  if (Date.now() - since > 500) console.log(`  (the picture came ${Date.now() - since} ms after the swipe)`);
  await t.tap("A");
  const tapped = await t.time();
  await t.tool("split");
  const s = await t.saved();
  const parts = Object.values(s).filter((c) => c.assetId === s.A.assetId && c.start < 3);
  // The next most common jobs: the part after the line is the one selected, so Delete takes it.
  await t.tool("delete");
  const left = Object.values(await t.saved());
  await t.page.locator("[data-reel-tool=split]").tap();
  await sleep(300);
  const said = await t.page.locator("[data-notices]").innerText();
  return [
    ["swiping moves the time and the picture", stopped > 0.7 && moved, [stopped, moved]],
    ["tapping the clip leaves the line where it is", tapped === stopped, [stopped, tapped]],
    ["Split cuts it right there", parts.length === 2 && near(s.A.duration, stopped, 0.035), [parts.length, s.A.duration, stopped]],
    ["Delete then takes the part after the line", left.length === 3 && near(left.find((c) => c.id === "A")?.duration ?? 0, stopped, 0.035), left.map((c) => [c.id, c.duration])],
    ["on a cut, Split says why it can't", /Split/.test(said), said],
  ];
});

check("Swipe over a clip, hold to move it", reel(), false, async (t) => {
  const z = await t.zoom("A", 3);
  await t.tap("A");
  await t.swipe(1, z);
  const swiped = await t.saved();
  const b = await t.box("A");
  await t.carry(Math.max(110, b.x + 40), b.y + 30, 4 * z);
  const s = await t.saved();
  await t.page.locator("[data-tool=back]").tap();
  await t.goto(4, z);
  const row = await t.page.locator("[data-row=v1]").boundingBox();
  await t.drag(255, row.y + 35, 0, null, 800);
  const mode = await t.page.locator("[data-select-mode]").getAttribute("data-select-mode");
  return [
    ["a swipe on the selected clip doesn't move it", swiped.A.start === 0 && swiped.B.start === 3, [swiped.A.start, swiped.B.start]],
    ["held first, it moves", s.A.start > 0 && s.B.start === 0, [s.A.start, s.B.start]],
    ["held and let go, several can be selected", mode === "on", mode],
  ];
});

check("The clip stays in view, and nothing covers the buttons", reel([text("T1", 0.5)]), false, async (t) => {
  const page = t.page;
  const hidden = [];
  for (const id of ["A", "T1"]) {
    await t.tap(id);
    const names = await page.locator("[data-tool-strip] [data-tool]").evaluateAll((l) => l.map((e) => e.dataset.tool).filter((x) => !["split", "delete", "pasteStyle"].includes(x)));
    for (const name of names) {
      await t.tool(name);
      const c = await t.box(id);
      const sheet = await t.sheet.boundingBox();
      const pane = await page.locator("[data-preview-root]").boundingBox();
      if (!c || c.y + c.height > sheet.y + 2 || c.y < pane.y + pane.height || c.x > 380 || c.x + c.width < 70) hidden.push([id, name, c, sheet.y]);
    }
    await page.locator("[data-sheet-done]").tap();
    await page.locator("[data-tool=back]").tap();
  }
  await page.locator("[data-snap]").tap();
  await sleep(200);
  const note = await page.locator("[data-notices]").boundingBox();
  const view = await page.locator("[data-preview-root]").boundingBox();
  await t.tap("A");
  const row = await page.locator("[data-row=v1]").boundingBox();
  const empty = row.y + row.height + 70;
  await page.touchscreen.tap(240, empty);
  await sleep(300);
  const closed = (await page.locator("[data-clip-tools]").count()) === 0;
  return [
    ["the clip is seen above every open tool", hidden.length === 0, hidden],
    ["messages are over the video", note.y >= view.y - 1 && note.y + note.height <= view.y + view.height, [note, view]],
    ["a tap on an empty place closes the tools", closed, closed],
  ];
});

check("Tap things in the picture", reel([text("T1", 0.5)]), false, async (t) => {
  await t.goto(1, await t.zoom("A", 3));
  const c = await t.page.locator("[data-preview-root] canvas").first().boundingBox();
  const [x, y] = [c.x + c.width / 2, c.y + c.height / 2];
  await t.page.touchscreen.tap(x, y);
  await sleep(300);
  const tools = await t.page.locator("[data-tool=textStyle]").count();
  await t.shot("picture-text");
  await t.drag(x, y, 50);
  const s = await t.saved();
  await t.page.touchscreen.tap(c.x + 30, c.y + c.height - 40);
  await sleep(300);
  const video = await t.page.locator("[data-tool-strip] [data-tool=speed]").count();
  return [
    ["tapping the words selects the text", tools === 1, tools],
    ["dragging moves them", s.T1.transform.x > 0.1 && s.A.transform.x === 0, [s.T1.transform.x, s.A.transform.x]],
    ["tapping beside them selects the video", video === 1, video],
  ];
});

check("Bars, panels and filters", reel(), false, async (t) => {
  const page = t.page;
  const reelTools = await page.locator("[data-reel-tool]").evaluateAll((l) => l.map((e) => e.textContent.trim()));
  const blank = [];
  for (const id of ["media", "music", "text", "effects", "styles", "transitions", "reel", "versions"]) {
    await page.locator(`[data-reel-tool=${id}]`).tap();
    await sleep(250);
    if (!(await page.locator("[data-reel-tool=back]").count())) blank.push(id);
  }
  await page.locator("[data-reel-tool=back]").tap();
  await page.locator("[data-more-open]").tap();
  const more = await page.locator("[data-more-panel]").innerText();
  await t.shot("more");
  await page.locator("[data-more-open]").tap();
  await t.tap("A");
  await t.tool("filter");
  await page.locator("[data-look-thumb=own]").first().waitFor();
  const thumbs = await page.locator("[data-look-thumb]").evaluateAll((l) => l.map((e) => e.dataset.lookThumb));
  await t.shot("filters");
  await t.tool("fx");
  const first = await t.sheet.innerText();
  return [
    ["the bar names what can be added", ["Media", "Music", "Text", "Effects", "Style", "Transitions"].every((x, i) => reelTools[i] === x), reelTools],
    ["each opens its panel, with a way back", blank.length === 0, blank],
    ["the rest is under ⋯", ["SCREEN SHAPE", "Before", "Safe zones", "Guided setup", "AI editor"].every((x) => more.toLowerCase().includes(x.toLowerCase())), more],
    ["filters are shown on the clip itself", thumbs.length > 10 && thumbs.every((x) => x === "own"), thumbs.join()],
    ["effects come before copying from a neighbour", first.toLowerCase().indexOf("motion blur") >= 0 && first.toLowerCase().indexOf("motion blur") < first.toLowerCase().indexOf("neighbour"), first.slice(0, 200)],
  ];
});

check("Guided setup in 4 steps, and the home tabs", reel(), false, async (t) => {
  const page = t.page;
  await page.goto(BASE);
  const tabs = await page.locator("[data-phone-tabs] > *").allInnerTexts();
  const cut = await page.locator("[data-phone-tabs] > *").evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).length);
  await page.locator("[data-more-tab]").tap();
  const rest = await page.getByRole("menuitem").allInnerTexts();
  await t.shot("home-more");
  await page.getByRole("menuitem", { name: "Settings" }).tap();
  await page.waitForURL(/settings/);
  await page.locator("[data-phone-tabs] a").first().tap();
  await page.getByRole("button", { name: "New", exact: true }).tap();
  const d = page.getByRole("dialog");
  await d.locator("[data-wizard-steps]").waitFor({ timeout: 20000 });
  const steps = await d.locator("[data-wizard-steps] li").allInnerTexts();
  const next = d.locator("[data-wizard-next]");
  await d.getByRole("button", { name: /^Add from library/ }).tap();
  for (const n of ["vidA.mp4", "photo.jpg"]) await d.getByText(n, { exact: true }).first().tap();
  await d.locator("[data-reel-media]").nth(1).waitFor();
  await d.locator("[data-more-options-open]").tap();
  const options = [];
  const wide = [];
  /** Every page behind "More options" opens, fits the phone, and Done comes back to the step. */
  const pages = async () => {
    for (const id of await d.locator("[data-option]").evaluateAll((l) => l.map((e) => e.dataset.option))) {
      await d.locator(`[data-option="${id}"]`).tap();
      await sleep(250);
      if (id === "Cut") await t.shot("setup-cut");
      // (The touch area of a handle at the very edge may stick out a little; the page can't slide.)
      if (await d.locator("div.overflow-y-auto").first().evaluate((e) => e.scrollWidth > e.clientWidth + 16 || getComputedStyle(e).overflowX !== "hidden")) wide.push(id);
      await next.tap();
      await d.locator(`[data-option="${id}"]`).waitFor();
      options.push(id);
    }
  };
  await t.shot("setup-clips");
  await pages();
  await next.tap();
  await d.getByText("Add your music").waitFor();
  await t.shot("setup-song");
  await next.tap();
  await d.locator("[data-style-list]").waitFor();
  await pages();
  await t.shot("setup-style");
  await d.getByRole("button", { name: "Make reel", exact: true }).tap();
  await d.getByText("Your reel is ready").waitFor();
  await d.getByRole("button", { name: "Watch it" }).tap();
  const made = await page.locator("[data-clip]").count();
  return [
    ["four tabs, no name cut off", tabs.map((x) => x.trim()).join() === "Home,Projects,Templates,More" && cut === 0, [tabs, cut]],
    ["the other pages are under More", ["Post", "Media Library", "Transitions", "Effects", "Settings", "What's new"].every((x) => rest.includes(x)), rest],
    ["the setup has 4 named steps", steps.map((x) => x.replace(/[\d\s]/g, "")).join() === "Clips,Song,Style,Make", steps],
    ["every other page is still there", ["Cut", "Order", "Steady", "Name", "Filter", "Beat FX", "Text", "Details"].every((x) => options.includes(x)), options],
    ["and none is wider than the phone", wide.length === 0, wide],
    ["it makes a reel", made > 0, made],
  ];
});

check("Find a feature points at the right place", reel(), false, async (t) => {
  const page = t.page;
  // One of each kind: a clip's tool, a tab of a tool, a panel, the ⋯ panel, the whole reel.
  const lost = [];
  for (const [ask, id] of [["glow on photo", "clip-glow"], ["green screen", "green-screen"], ["crop photo", "crop"], ["filter", "look"], ["stickers", "stickers"], ["trim at white line", "trim-here"], ["hold to compare", "hold-compare"], ["watermark", "watermark"], ["guided setup", "wizard"]]) {
    if (!(await page.locator("[data-more-panel]").count())) await page.locator("[data-more-open]").tap();
    await page.locator("[data-more-panel] [data-ask-open]").tap();
    await page.locator("[data-ask-input]").fill(ask);
    await page.locator(`[data-ask-result=${id}] [data-ask-show]`).tap();
    const found = await page.locator(".help-glow").first().waitFor({ timeout: 2500 }).then(() => true, () => false);
    if (!found) lost.push(id);
    if (await page.locator("[data-tool-sheet]").count()) await page.locator("[data-sheet-done]").tap();
  }
  return [["each one lights up where it is", lost.length === 0, lost]];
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
  await Promise.all(Array.from({ length: Number(process.env.E2E_PAGES || 2) }).map(async () => {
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
