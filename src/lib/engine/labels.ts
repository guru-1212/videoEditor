import type { ClipEffectType, FxKind, TextAnimation, TextOutAnimation } from "./types";

export const FX_KINDS: Record<FxKind, { label: string; description: string; beat: boolean }> = {
  flash: { label: "Flash", description: "White (or coloured) flash on the hit", beat: true },
  zoomPunch: { label: "Zoom punch", description: "Quick zoom kick on the beat", beat: true },
  shake: { label: "Camera shake", description: "Short burst of handheld shake", beat: true },
  rgbSplit: { label: "RGB split", description: "Chromatic glitch offset", beat: true },
  blurPulse: { label: "Blur pulse", description: "Soft blur that clears on the beat", beat: true },
  blur: { label: "Blur", description: "Steady blur over the picture below it (text stays sharp); can clear at its end", beat: false },
  strobe: { label: "Strobe", description: "Rapid flicker for drops", beat: true },
  impact: { label: "Big combo", description: "Flash, zoom punch and shake together, for the drop", beat: true },
  buildUp: { label: "Build-up", description: "Shake and zoom that grow stronger until the drop", beat: true },
  letterbox: { label: "Letterbox", description: "Cinematic bars slide in", beat: false },
  adjust: { label: "Adjustment layer", description: "Colour look applied to everything below", beat: false },
  light: { label: "Light", description: "Cinematic light, neon or atmosphere over the picture", beat: false },
  aiTalk: { label: "Talking ball", description: "A ball of energy that grows and sparks with the voices", beat: false },
  beatSteps: { label: "Beat steps", description: "A glowing ball falls from step to step, one landing on every beat", beat: false },
  water: { label: "Water drops", description: "Drops fall on the photo on the beat, and their rings bend it a little", beat: false },
  beatGlow: { label: "Beat Glow", description: "The video goes dark, and a light behind you hits on every beat", beat: false },
};

/** Beat effects a beat-effect layer can be switched to (lights and colour layers have their own panels). */
export const BEAT_FX_KINDS = (Object.keys(FX_KINDS) as FxKind[]).filter((k) => k !== "adjust" && k !== "light" && k !== "blur" && k !== "aiTalk" && k !== "beatSteps" && k !== "water" && k !== "beatGlow");

export const FX_KIND_IDS = Object.keys(FX_KINDS) as FxKind[];

export const CLIP_EFFECTS: Record<ClipEffectType, { label: string; description: string }> = {
  motionBlur: { label: "Motion blur", description: "Smears fast camera moves like a real shutter" },
  shake: { label: "Shake", description: "Continuous handheld jitter" },
  rgbSplit: { label: "RGB split", description: "Chromatic aberration" },
  glow: { label: "Glow", description: "Dreamy bloom on highlights" },
  pixelate: { label: "Pixelate", description: "Retro mosaic" },
};

export const CLIP_EFFECT_IDS = Object.keys(CLIP_EFFECTS) as ClipEffectType[];

export const TEXT_ANIMATIONS: Record<TextAnimation, string> = {
  none: "None",
  fade: "Fade",
  pop: "Pop",
  slideUp: "Slide up",
  typewriter: "Typewriter",
  tracking: "Tracking in",
  blurIn: "Blur in",
  smallZoom: "Small text zoom",
  slideDown: "Slide down",
  bounce: "Bounce in",
  zoomOut: "Zoom out (from big)",
  wordByWord: "Word by word",
  wave: "Letter wave",
  glitch: "Glitch",
};

export const TEXT_OUT_ANIMATIONS: Record<TextOutAnimation, string> = {
  fade: "Fade out",
  none: "None (cut)",
  slideUp: "Slide up",
  slideDown: "Slide down",
  zoomIn: "Zoom & fade",
  shrink: "Shrink",
  blurOut: "Blur out",
};
