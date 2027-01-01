/** The name of an exported video: what it is made with, the date and the time. Pure. */
import { looksOf } from "./beat-steps";
import { glowClips } from "./beat-glow";
import { findStyle } from "./styles";
import type { Project } from "./types";

/** Letters a file name can have on every phone and computer. */
export const fileSafe = (s: string) => s.normalize("NFKD").replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60);

/** The theme or template a reel was made with. */
export function themeName(p: Project): string {
  if (p.steps) return looksOf(p.steps.look.style).find((l) => l.id === p.steps!.preset)?.name ?? "Beat Steps";
  if (p.water) return "Water drops";
  if (p.talk) return "AI Talk";
  if (p.ask) return "Ask ChatGPT";
  const glow = p.style.glow ?? glowClips(p.clips)[0]?.fx?.glow;
  if (glow) return glow.back ? "Backlight" : "Beat Glow";
  const { presetId, custom } = p.style;
  return findStyle(presetId === "auto" ? p.generation?.styleId : presetId, custom)?.name ?? "Reel";
}

const two = (n: number) => String(n).padStart(2, "0");
/** As in "Light-tubes_2027-01-01_18-30". */
export const autoName = (p: Project, now: Date): string =>
  `${fileSafe(themeName(p)).slice(0, 40) || "Reel"}_${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}`;

/** The user's own name when there is one. */
export const exportName = (p: Project, now: Date): string => fileSafe(p.exportSettings.fileName) || autoName(p, now);
