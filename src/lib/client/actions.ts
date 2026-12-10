"use client";
import { STYLES } from "@/lib/engine/styles";
import type { StyleId } from "@/lib/engine/types";
import { editorHref } from "@/lib/local/mode";
import { api } from "./api";
import { usePrefs } from "./prefs";

/** A reel template's own text template (undefined for plain styles). */
const templateText = (id: StyleId | "auto") => (id === "auto" ? undefined : STYLES[id]?.textTemplate);

/** Create a project from the user's defaults (optionally with a style) and return the editor URL. */
export async function createReel(opts: { name?: string; styleId?: StyleId | "auto"; textTemplate?: string } = {}): Promise<string> {
  const p = await api.createProject(opts.name);
  const prefs = usePrefs.getState();
  await api.saveProject({
    ...p,
    settings: { ...p.settings, aspectRatio: prefs.aspectRatio, safeZones: prefs.safeZones },
    style: { ...p.style, presetId: opts.styleId ?? prefs.styleId, reelLength: prefs.reelLength, textTemplate: opts.textTemplate ?? templateText(opts.styleId ?? prefs.styleId) ?? p.style.textTemplate },
    exportSettings: { ...p.exportSettings, resolution: prefs.resolution, fps: prefs.fps, quality: prefs.quality, aspectRatio: prefs.aspectRatio },
  });
  return editorHref(p.id);
}
