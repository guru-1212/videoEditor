"use client";
/**
 * "Clean voice": clips (and the recordings of an "AI Talk" reel) that are switched to it get their
 * cleaned sound made here, one file at a time, while the user goes on working. Until it is there
 * they play their own sound; the export waits for it.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { useEditor } from "@/lib/editor/store";
import { followClean, hearsNoise, isCleaned } from "@/lib/engine/clean-voice";
import type { Asset, Project } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";

/** How far each file is (0..1), and the files that couldn't be cleaned (tried again when switched on again). */
export const useCleaning = create<{ at: Record<string, number>; failed: string[] }>()(() => ({ at: {}, failed: [] }));

const S = () => useEditor.getState();

/** The videos of a reel whose own sound is cleaned as a whole ("Simple" without a song): the ones it is made of. */
export function ownSound(p: Project, assets: Record<string, Asset>): string[] {
  const picked = p.media.some((m) => m.selected) ? p.media.filter((m) => m.selected) : p.media;
  return picked.flatMap((m) => (assets[m.assetId]?.hasAudio ? [m.assetId] : []));
}

/** Files that should have a cleaned sound and don't. */
export function toClean(p: Project, assets: Record<string, Asset>): string[] {
  const ids = new Set<string>();
  for (const c of p.clips) if (c.voice && c.assetId) ids.add(c.assetId);
  if (p.talk?.clean) for (const v of p.talk.voices) ids.add(v.assetId);
  if (p.cleanVoice && !p.audioAssetId) for (const id of ownSound(p, assets)) ids.add(id);
  return [...ids].filter((id) => {
    const a = assets[id];
    return a?.status === "ready" && !isCleaned(a) && !a.voiceFailed && (a.kind === "audio" || !!a.hasAudio);
  });
}

/** Switched on again: another try. */
export function tryAgain(ids: string[]) {
  useCleaning.setState((s) => ({ failed: s.failed.filter((id) => !ids.includes(id)) }));
  useEditor.setState((s) => ({ assets: { ...s.assets, ...Object.fromEntries(ids.flatMap((id) => (s.assets[id]?.voiceFailed ? [[id, { ...s.assets[id], voiceFailed: undefined }]] : []))) } }));
}

let busy = false;
async function clean(asset: Asset) {
  busy = true;
  const set = (f: number) => useCleaning.setState((s) => ({ at: { ...s.at, [asset.id]: f } }));
  set(0);
  const { makeCleanVoice, FileChanged } = await import("@/lib/local/voice");
  try {
    const next = await makeCleanVoice(asset, { onProgress: set });
    if (S().assets[next.id]?.files.original === next.files.original) putClean(next);
    else await S().refreshAssets([next.id]);
  } catch (e) {
    if (e instanceof FileChanged) {
      // Replaced: the new file gets its turn. Deleted: nothing left to do.
      await S().refreshAssets([asset.id]).catch(() => {});
      if (S().assets[asset.id]?.files.original !== asset.files.original) return;
    } else S().notify(`Couldn't clean the voice in ${asset.name} (${(e as Error).message}). Its own sound is used.`, "info");
    useCleaning.setState((s) => ({ failed: [...s.failed, asset.id] }));
  } finally {
    busy = false;
    useCleaning.setState((s) => {
      const at = { ...s.at };
      delete at[asset.id];
      return { at };
    });
  }
}

/** The file as the cleaning left it, for the open reel. */
export const putClean = ({ id, files, voiceMade, voiceHeard, voiceFailed }: Asset) =>
  useEditor.setState((s) => (s.assets[id] ? { assets: { ...s.assets, [id]: { ...s.assets[id], voiceMade, voiceHeard, voiceFailed, files: { ...s.assets[id].files, voice: files.voice } } } } : s));

/** In the editor of reel `id`: works through the files that need cleaning. */
export function useCleanVoices(id: string) {
  const open = (s: ReturnType<typeof S>) => (LOCAL_MODE && s.project?.id === id ? s.project : null);
  const next = useEditor((s) => (open(s) ? toClean(s.project!, s.assets).join() : ""));
  // Also after an undo, or when the cleaning ended while another reel was open.
  const noisy = useEditor((s) => !!open(s) && hearsNoise(s.project!, s.assets));
  useEffect(() => {
    if (noisy) S().update((d) => followClean(d as Project, S().assets), { history: false });
  }, [noisy]);
  const failed = useCleaning((s) => s.failed);
  const working = useCleaning((s) => Object.keys(s.at).length > 0);
  useEffect(() => {
    const id = next.split(",").find((x) => x && !failed.includes(x));
    if (id && !busy) void clean(S().assets[id]);
  }, [next, failed, working]);
}
