import { describe, expect, it } from "vitest";
import { buildOf, LATEST_APK_URL, newestRelease, updateFor } from "@/lib/client/app-update";
import { mergeStorage, safeStoredPath, TEMPLATES_KEY } from "@/lib/local/full-backup";

const rel = (n: number, apk = true) => ({
  tag_name: `android-v1.0.${n}`,
  html_url: `https://github.com/guru-1212/videoEditor/releases/tag/android-v1.0.${n}`,
  assets: apk ? [{ name: `ReelStudio-1.0.${n}.apk`, browser_download_url: `https://github.com/guru-1212/videoEditor/releases/download/android-v1.0.${n}/ReelStudio-1.0.${n}.apk` }] : [],
});

describe("app updates", () => {
  it("reads build numbers", () => {
    expect(buildOf("1.0.18")).toBe(18);
    expect(buildOf("dev")).toBeNull();
    expect(buildOf("2.1.0")).toBeNull();
  });

  it("finds the newest Android release and its APK", () => {
    const u = newestRelease([rel(17), rel(20), { tag_name: "v3.0.0" }, rel(19), { ...rel(25), draft: true }]);
    expect(u).toMatchObject({ version: "1.0.20", build: 20 });
    expect(u?.url).toMatch(/ReelStudio-1\.0\.20\.apk$/);
  });

  it("uses the one fixed link when the release has the fixed-name APK", () => {
    const r = rel(68);
    r.assets.push({ name: "ReelStudio.apk", browser_download_url: "https://github.com/guru-1212/videoEditor/releases/download/android-v1.0.68/ReelStudio.apk" });
    expect(newestRelease([r, rel(67)])?.url).toBe(LATEST_APK_URL);
    expect(LATEST_APK_URL).toBe("https://github.com/guru-1212/videoEditor/releases/latest/download/ReelStudio.apk");
  });

  it("falls back to the release page when there is no APK", () => {
    expect(newestRelease([rel(21, false)])?.url).toMatch(/releases\/tag\/android-v1\.0\.21$/);
    expect(newestRelease({ message: "rate limited" })).toBeNull();
  });

  it("only offers newer builds, never in dev", () => {
    const n = newestRelease([rel(20)]);
    expect(updateFor("1.0.18", n)?.version).toBe("1.0.20");
    expect(updateFor("1.0.20", n)).toBeNull();
    expect(updateFor("1.0.22", n)).toBeNull();
    expect(updateFor("dev", n)).toBeNull();
  });
});

describe("back up everything", () => {
  const tpl = (...ids: string[]) => JSON.stringify({ state: { templates: ids.map((id) => ({ preset: { id, name: id } })) }, version: 1 });

  it("adds missing entries and keeps the phone's own", () => {
    const out = mergeStorage({ "reel-prefs": "mine" }, { "reel-prefs": "old", "rs-whatsnew-marks": "{}" });
    expect(out).toEqual({ "rs-whatsnew-marks": "{}" });
  });

  it("merges templates by id", () => {
    const out = mergeStorage({ [TEMPLATES_KEY]: tpl("my-a") }, { [TEMPLATES_KEY]: tpl("my-a", "my-b") });
    const ids = (JSON.parse(out[TEMPLATES_KEY]) as { state: { templates: { preset: { id: string } }[] } }).state.templates.map((t) => t.preset.id);
    expect(ids).toEqual(["my-a", "my-b"]);
    expect(mergeStorage({ [TEMPLATES_KEY]: tpl("my-a") }, { [TEMPLATES_KEY]: tpl("my-a") })).toEqual({});
    expect(mergeStorage({}, { [TEMPLATES_KEY]: tpl("my-c") })[TEMPLATES_KEY]).toBe(tpl("my-c"));
  });

  it("only restores the app's own kinds of paths", () => {
    expect(safeStoredPath("projects/prj_1.json")).toBe(true);
    expect(safeStoredPath("assets/a1/original.mp4")).toBe(true);
    expect(safeStoredPath("library.json")).toBe(true);
    expect(safeStoredPath("../evil")).toBe(false);
    expect(safeStoredPath("assets/../x")).toBe(false);
    expect(safeStoredPath("renders/j1/reel.mp4")).toBe(false);
    expect(safeStoredPath("assets/a b$/x")).toBe(false);
  });
});
