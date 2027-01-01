/** The letters a name on the wall can have, as they are offered: titles like in films first, then rich ones, then simple ones in several colours. */
import type { StepsSignStyle } from "./types";

export interface SignStyle {
  id: StepsSignStyle;
  name: string;
  /** What they are written with, for document.fonts.load. */
  font: string;
  /** `tone`: what the button shows. */
  colors?: { id: string; name: string; tone: [string, string] }[];
}

const BOLD = '900 48px "Montserrat"';
const HIGH = '400 48px "Anton"';
export const SIGN_STYLES: SignStyle[] = [
  { id: "trident", name: "Trident", font: '400 48px "Berkshire Swash"' },
  { id: "tridentgold", name: "Trident in gold", font: '400 48px "Berkshire Swash"' },
  { id: "lava", name: "Lava", font: HIGH },
  { id: "frost", name: "Ice", font: HIGH },
  { id: "quest", name: "Legend", font: '400 48px "Metamorphous"' },
  { id: "castle", name: "Castle", font: '900 48px "Cinzel"' },
  { id: "bulbs", name: "Show lights", font: HIGH },
  { id: "diamonds", name: "Diamonds", font: HIGH },
  { id: "liquid", name: "Liquid chrome", font: '700 48px "Dancing Script"' },
  { id: "halo", name: "Light behind", font: '400 48px "Bebas Neue"' },
  { id: "crystal", name: "Crystal", font: BOLD },
  { id: "retro", name: "Retro", font: HIGH },
  { id: "graffiti", name: "Graffiti", font: BOLD },
  { id: "bricks", name: "Bricks", font: '900 48px "Inter"' },
  { id: "music", name: "Music bars", font: HIGH },
  { id: "metal", name: "Metal", font: BOLD, colors: [{ id: "gold", name: "Gold", tone: ["#f7c061", "#85561f"] }, { id: "chrome", name: "Silver", tone: ["#eef2fa", "#5d6680"] }, { id: "rose", name: "Rose gold", tone: ["#efc4b6", "#8a544c"] }] },
  { id: "neon", name: "Neon sign", font: BOLD, colors: [{ id: "rose", name: "Pink and blue", tone: ["#ff5f9e", "#6fb8ff"] }, { id: "ice", name: "Blue and violet", tone: ["#58b9ff", "#a58bff"] }, { id: "amber", name: "Orange and red", tone: ["#ff9a3c", "#ff6f6a"] }] },
  { id: "balloon", name: "Balloon", font: BOLD, colors: [{ id: "berry", name: "Berry", tone: ["#e0668f", "#8f78e0"] }, { id: "sky", name: "Sky", tone: ["#4f86cf", "#57b3b5"] }, { id: "peach", name: "Peach", tone: ["#d9805f", "#c9607c"] }] },
  { id: "blocks", name: "Soft colours", font: BOLD, colors: [{ id: "calm", name: "Calm", tone: ["#6f8fc2", "#cf7f68"] }, { id: "sand", name: "Sand", tone: ["#eadfcb", "#c98d73"] }, { id: "ink", name: "Ink", tone: ["#e8eaf0", "#5f7099"] }] },
];
export const signStyle = (id: StepsSignStyle): SignStyle => SIGN_STYLES.find((s) => s.id === id) ?? SIGN_STYLES[0];
/** Every font a name in this style is written with: signs its own letters lack are bold ones. */
export const signFonts = (id: StepsSignStyle): string[] => [...new Set([signStyle(id).font, BOLD, '700 48px "Montserrat"'])];
