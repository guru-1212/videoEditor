/** "Clean voice", the part without a screen: which files are done, and what an "AI Talk" ball follows then. */
import type { AiTalkVoice, Asset, Project } from "./types";

/** It has a cleaned sound, made by the noise remover the app has now. */
export const isCleaned = (a: Asset | undefined): boolean => !!a?.files.voice && !!a.voiceMade;

type Assets = Record<string, Asset | undefined>;

/** Recordings (in the setup and in the reel) that still have the loudness, or the speakers, of the noisy sound. */
function behind(p: Project, assets: Assets): { voice: AiTalkVoice; asset: Asset }[] {
  const on = new Set(p.clips.flatMap((c) => (c.voice && c.assetId ? [c.assetId] : [])));
  return [p.talk?.voices, ...p.clips.map((c) => c.fx?.talk?.voices)].flatMap((list) =>
    (list ?? []).flatMap((voice) => {
      const asset = assets[voice.assetId];
      const heard = asset?.voiceHeard;
      if (!asset || !isCleaned(asset) || !heard?.parts.length || !(p.talk?.clean || on.has(voice.assetId))) return [];
      return voice.level !== heard.level || (voice.marked === false && JSON.stringify(voice.parts) !== JSON.stringify(heard.parts)) ? [{ voice, asset }] : [];
    }),
  );
}

export const hearsNoise = (p: Project, assets: Assets): boolean => behind(p, assets).length > 0;

/** The ball follows the voice alone from here on, not the noise around it. What the user marked stays. Changes `p`. */
export function followClean(p: Project, assets: Assets): void {
  for (const { voice, asset } of behind(p, assets)) {
    voice.level = asset.voiceHeard!.level;
    if (voice.marked === false) voice.parts = asset.voiceHeard!.parts.map((x) => ({ ...x }));
  }
}
