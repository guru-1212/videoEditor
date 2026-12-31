"use client";
import { newGlow } from "@/lib/engine/beat-glow";
import { nextBack } from "./back-prefs";
import { applyStyleChoice } from "@/lib/engine/styles";
import type { AiTalkSetup, AskSetup, BeatStepsSetup, StyleId, StyleSettings, WaterSetup } from "@/lib/engine/types";
import { editorHref } from "@/lib/local/mode";
import { api } from "./api";
import { askPrefs, nextAsk, type AskKind } from "./ask-prefs";
import { usePrefs } from "./prefs";
import { nextSteps, nextStepsStyle } from "./steps-prefs";
import { nextTalk } from "./talk-prefs";
import { nextWater, nextWaterStyle } from "./water-prefs";

/** Create an "Ask ChatGPT" or "Challenge" reel (the next day of the series, with the last reel's song and look) and return its URL. */
export async function createAskReel(kind: AskKind = "ask"): Promise<string> {
  const ask = nextAsk(kind);
  const last = askPrefs(kind);
  return createReel({ name: `${kind === "challenge" ? "Challenge" : "Ask ChatGPT"} · Day ${ask.day}`, styleId: "oneTake", ask, style: { songPart: "best", ...last.style }, songId: last.songId });
}

/** Create an "AI Talk" reel (with the small line and the colours of the last one) and return its URL. */
export const createTalkReel = (): Promise<string> => createReel({ name: "AI Talk", styleId: "simple", talk: nextTalk() });

/** Create a "Beat Steps" reel (with the look of the last one) and return its URL. */
export const createStepsReel = (): Promise<string> => createReel({ name: "Beat Steps", styleId: "simple", steps: nextSteps(), style: nextStepsStyle() });

/** Create a "Water drops" reel (with the water of the last one) and return its URL. */
export const createWaterReel = (): Promise<string> => createReel({ name: "Water drops", styleId: "simple", water: nextWater(), style: nextWaterStyle() });

/** Create a "Beat Glow" reel: the whole video, dark, with a light behind the person on the beat. */
export const createGlowReel = (): Promise<string> => createReel({ name: "Beat Glow", styleId: "simple", style: { glow: newGlow(), beatFx: false } });

/** Create a "Backlight" reel (with the light of the last one): black, with a soft light behind the person on every beat. */
export const createBackReel = (): Promise<string> => createReel({ name: "Backlight", styleId: "simple", style: { ...nextBack(), songPart: "best", beatFx: false } });

/** Create a project from the user's defaults (optionally with a style) and return the editor URL. */
export async function createReel(opts: { name?: string; styleId?: StyleId | "auto"; textTemplate?: string; ask?: AskSetup; talk?: AiTalkSetup; steps?: BeatStepsSetup; water?: WaterSetup; style?: Partial<StyleSettings>; songId?: string | null } = {}): Promise<string> {
  const p = await api.createProject(opts.name);
  const prefs = usePrefs.getState();
  // The template's own text template (and, for the user's own templates, a copy of the template).
  const style = { ...p.style, reelLength: prefs.reelLength };
  applyStyleChoice(style, opts.styleId ?? prefs.styleId);
  if (opts.textTemplate) style.textTemplate = opts.textTemplate;
  Object.assign(style, opts.style);
  // The last song, when it is still in the library (its beats are found when the reel opens).
  const song = opts.songId ? (await api.listAssets([opts.songId]).catch(() => [])).find((a) => a.id === opts.songId && a.kind === "audio") : undefined;
  await api.saveProject({
    ...p,
    ...(opts.ask ? { ask: opts.ask } : {}),
    ...(opts.talk ? { talk: opts.talk } : {}),
    ...(opts.steps ? { steps: opts.steps } : {}),
    ...(opts.water ? { water: opts.water } : {}),
    ...(song ? { audioAssetId: song.id } : {}),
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
