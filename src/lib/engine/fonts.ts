/**
 * Bundled open-source fonts (SIL OFL, see public/fonts/LICENSE-*.txt). The browser loads them
 * with @font-face and the export worker registers the same files, so titles render identically.
 */
export interface FontFile {
  family: string;
  weight: number;
  file: string;
}

export const FONT_FILES: FontFile[] = [
  { family: "Inter", weight: 400, file: "Inter_400Regular.ttf" },
  { family: "Inter", weight: 600, file: "Inter_600SemiBold.ttf" },
  { family: "Inter", weight: 800, file: "Inter_800ExtraBold.ttf" },
  { family: "Inter", weight: 900, file: "Inter_900Black.ttf" },
  { family: "Montserrat", weight: 400, file: "Montserrat_400Regular.ttf" },
  { family: "Montserrat", weight: 700, file: "Montserrat_700Bold.ttf" },
  { family: "Montserrat", weight: 900, file: "Montserrat_900Black.ttf" },
  { family: "Bebas Neue", weight: 400, file: "BebasNeue_400Regular.ttf" },
  { family: "Playfair Display", weight: 400, file: "PlayfairDisplay_400Regular.ttf" },
  { family: "Playfair Display", weight: 700, file: "PlayfairDisplay_700Bold.ttf" },
  { family: "Dancing Script", weight: 400, file: "DancingScript_400Regular.ttf" },
  { family: "Dancing Script", weight: 700, file: "DancingScript_700Bold.ttf" },
  { family: "Oswald", weight: 400, file: "Oswald_400Regular.ttf" },
  { family: "Oswald", weight: 700, file: "Oswald_700Bold.ttf" },
  { family: "Anton", weight: 400, file: "Anton_400Regular.ttf" },
];

export const FONT_FAMILIES = [...new Set(FONT_FILES.map((f) => f.family))];

/** CSS font stack for a family (always falls back to bundled Inter). */
export function fontStack(family: string): string {
  return `"${family.replace(/"/g, "")}", "Inter", sans-serif`;
}
