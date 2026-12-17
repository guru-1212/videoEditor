"use client";
/**
 * Timed lyrics from LRCLIB (lrclib.net): a free community library, no key and no account. Only the
 * song name the user searches for is sent.
 */

export interface LyricsHit {
  id: number;
  title: string;
  artist: string;
  /** Length of the song in seconds (0 = not known). */
  duration: number;
  /** LRC text with a time per line, when the library has it. */
  synced: string | null;
  /** The words without times. */
  plain: string | null;
}

interface LrcLibRow {
  id: number;
  trackName?: string;
  artistName?: string;
  duration?: number | null;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const HOST = "https://lrclib.net";

/**
 * Songs matching `query`: timed ones first, then those whose length is closest to the user's song.
 * Throws a user-readable Error.
 */
export async function searchLyrics(query: string, songLength = 0): Promise<LyricsHit[]> {
  let rows: LrcLibRow[];
  try {
    const res = await fetch(`${HOST}/api/search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(25_000) });
    if (!res.ok) throw new Error(String(res.status));
    rows = (await res.json()) as LrcLibRow[];
  } catch {
    throw new Error("Couldn't reach the lyrics library. Check the internet and try again.");
  }
  const hits = rows
    .map((r) => ({ id: r.id, title: r.trackName ?? "", artist: r.artistName ?? "", duration: Math.round(r.duration ?? 0), synced: r.syncedLyrics || null, plain: r.plainLyrics || null }))
    .filter((h) => h.synced || h.plain);
  const off = (h: LyricsHit) => (songLength && h.duration ? Math.abs(h.duration - songLength) : 1e6);
  // The same song is often listed many times: keep one of each title, artist and length.
  const seen = new Set<string>();
  return hits
    .sort((a, b) => Number(!a.synced) - Number(!b.synced) || off(a) - off(b))
    .filter((h) => {
      const key = `${h.title}|${h.artist}|${Math.round(h.duration / 3)}|${!!h.synced}`.toLowerCase();
      return seen.has(key) ? false : !!seen.add(key);
    })
    .slice(0, 12);
}
