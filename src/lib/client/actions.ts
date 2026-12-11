"use client";
import { applyStyleChoice } from "@/lib/engine/styles";
import type { StyleId } from "@/lib/engine/types";
import { editorHref } from "@/lib/local/mode";
import { api } from "./api";
import { usePrefs } from "./prefs";

/** Create a project from the user's defaults (optionally with a style) and return the editor URL. */
export async function createReel(opts: { name?: string; styleId?: StyleId | "auto"; textTemplate?: string } = {}): Promise<string> {
  const p = await api.createProject(opts.name);
  const prefs = usePrefs.getState();
  // The template's own text template (and, for the user's own templates, a copy of the template).
  const style = { ...p.style, reelLength: prefs.reelLength };
  applyStyleChoice(style, opts.styleId ?? prefs.styleId);
  if (opts.textTemplate) style.textTemplate = opts.textTemplate;
  await api.saveProject({
    ...p,
    settings: {
      ...p.settings,
      aspectRatio: prefs.aspectRatio,
      safeZones: prefs.safeZones,
      ...(prefs.watermarkText.trim() ? { watermark: { text: prefs.watermarkText.trim(), corner: prefs.watermarkOn, endCard: prefs.watermarkOn, position: "tl" as const } } : {}),
    },
    style,
    exportSettings: { ...p.exportSettings, resolution: prefs.resolution, fps: prefs.fps, quality: prefs.quality, aspectRatio: prefs.aspectRatio },
  });
  return editorHref(p.id);
}
