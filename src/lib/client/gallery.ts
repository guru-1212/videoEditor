"use client";
/** Saving finished reels on the phone: by itself when an export is done, or with the button. */
import { create } from "zustand";
import { androidBridge, LOCAL_MODE } from "@/lib/local/mode";

interface Saving {
  /** What to tell the user about each exported file. */
  said: Record<string, string>;
  busy: Record<string, boolean>;
}
export const useSaving = create<Saving>()(() => ({ said: {}, busy: {} }));

const secs = (s: number) => (s < 10 ? `${(Math.round(s * 10) / 10).toFixed(1)} s` : `${Math.round(s)} s`);
const say = (key: string, text: string) => useSaving.setState((s) => ({ said: { ...s.said, [key]: text } }));

/** Saves an exported file once; a second tap while it is being saved does nothing. Returns what the phone said about it, or null when it did not work. */
export async function saveReel(key: string): Promise<string | null> {
  if (useSaving.getState().busy[key]) return null;
  useSaving.setState((s) => ({ busy: { ...s.busy, [key]: true } }));
  say(key, "Saving…");
  const t0 = performance.now();
  try {
    const { saveToDevice } = await import("@/lib/local/save");
    const msg = await saveToDevice(key, (f) => say(key, `Saving… ${Math.round(f * 100)}%`));
    say(key, `${msg} · took ${secs((performance.now() - t0) / 1000)}`);
    return msg;
  } catch (e) {
    say(key, `Could not save: ${(e as Error).message}`);
    return null;
  } finally {
    useSaving.setState((s) => ({ busy: { ...s.busy, [key]: false } }));
  }
}

/** In the phone app a finished reel goes to the gallery without a tap. (A browser would ask, or download it twice.) */
export const savesItself = () => LOCAL_MODE && !!androidBridge();
