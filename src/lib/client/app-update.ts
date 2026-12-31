/**
 * "A new version is ready" (Android app): looks at the GitHub Releases page for a newer APK.
 * Tapping Update opens the APK link in the phone's browser; Android's installer then shows
 * "Update" and keeps everything, as long as both APKs are signed with the same key (the
 * GitHub build does that when the signing secrets are set).
 *
 * Only the public releases list is fetched: nothing about the user or the phone is sent.
 * Offline or rate-limited, it simply says nothing. Checked at most every few hours.
 */
export const RELEASES_URL = "https://github.com/guru-1212/videoEditor/releases";
/** Every build uploads its APK under this name too (.github/workflows/android.yml), so the link below never changes. */
const LATEST_APK = "ReelStudio.apk";
/** The one download link: GitHub always answers it with the newest release's APK. */
export const LATEST_APK_URL = `${RELEASES_URL}/latest/download/${LATEST_APK}`;
const API = "https://api.github.com/repos/guru-1212/videoEditor/releases?per_page=20";
const CACHE_KEY = "rs-update-check";
const SKIP_KEY = "rs-update-skip";
const EVERY_MS = 6 * 60 * 60 * 1000;

export interface AppUpdate {
  version: string;
  build: number;
  /** The .apk download, or the release page when it has no APK. */
  url: string;
  page: string;
}

/** Build number of an "1.0.N" version, or null for "dev" and other builds. */
export function buildOf(version: string): number | null {
  const m = /^1\.0\.(\d+)$/.exec(version.trim());
  return m ? Number(m[1]) : null;
}

interface GhRelease {
  tag_name?: string;
  draft?: boolean;
  html_url?: string;
  assets?: { name?: string; browser_download_url?: string }[];
}

/** The newest Android release in a GitHub releases list. */
export function newestRelease(list: unknown): AppUpdate | null {
  if (!Array.isArray(list)) return null;
  let best: AppUpdate | null = null;
  for (const r of list as GhRelease[]) {
    const m = /^android-v(1\.0\.(\d+))$/.exec(r?.tag_name ?? "");
    if (!m || r.draft) continue;
    const build = Number(m[2]);
    if (best && best.build >= build) continue;
    const apk = r.assets?.find((a) => a.name?.toLowerCase().endsWith(".apk") && a.browser_download_url?.startsWith("https://github.com/"));
    const page = r.html_url?.startsWith("https://github.com/") ? r.html_url : RELEASES_URL;
    best = { version: m[1], build, url: r.assets?.some((a) => a.name === LATEST_APK) ? LATEST_APK_URL : (apk?.browser_download_url ?? page), page };
  }
  return best;
}

/** The newer release, if there is one. */
export function updateFor(installed: string, newest: AppUpdate | null): AppUpdate | null {
  const mine = buildOf(installed);
  return mine !== null && newest && newest.build > mine ? newest : null;
}

/** Asks GitHub (or the recent answer) for the newest release. `force` skips the cache. */
export async function checkForUpdate(installed: string, force = false): Promise<AppUpdate | null> {
  if (buildOf(installed) === null) return null;
  if (!force) {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null") as { at: number; newest: AppUpdate | null } | null;
      if (c && Date.now() - c.at < EVERY_MS) return updateFor(installed, c.newest);
    } catch {
      /* re-check */
    }
  }
  const res = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const newest = newestRelease(await res.json());
  localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), newest }));
  return updateFor(installed, newest);
}

/** "Later" on the banner hides it until an even newer version comes out. */
export const skipUpdate = (u: AppUpdate) => localStorage.setItem(SKIP_KEY, String(u.build));
export const isSkipped = (u: AppUpdate) => Number(localStorage.getItem(SKIP_KEY) || 0) >= u.build;
