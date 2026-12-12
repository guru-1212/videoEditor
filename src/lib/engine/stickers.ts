/**
 * Stickers: emoji and small call-to-action badges, added as text clips so they animate, drag,
 * follow things in the video (motion tracking) and export like any text.
 */
import type { TextSpec } from "./types";

export interface Sticker {
  id: string;
  label: string;
  /** What the button shows. */
  show: string;
  spec: Partial<TextSpec>;
  duration: number;
}

const emoji = (id: string, label: string, e: string, animation: TextSpec["animation"] = "pop"): Sticker => ({
  id,
  label,
  show: e,
  spec: { content: e, font: "Inter", size: 0.11, weight: 400, animation, animationOut: "shrink", shadow: false, uppercase: false, letterSpacing: 0, background: null },
  duration: 2,
});

const badge = (id: string, label: string, text: string, color: string, background: string): Sticker => ({
  id,
  label,
  show: text,
  spec: { content: text, font: "Montserrat", size: 0.04, weight: 900, color, background, animation: "bounce", animationOut: "shrink", shadow: false, uppercase: true, letterSpacing: 0.02 },
  duration: 2.5,
});

export const STICKERS: Sticker[] = [
  emoji("heart", "Heart", "❤️"),
  emoji("fire", "Fire", "🔥"),
  emoji("star", "Star", "⭐"),
  emoji("sparkles", "Sparkles", "✨"),
  emoji("hundred", "100", "💯"),
  emoji("laugh", "Laughing", "😂", "bounce"),
  emoji("love", "Heart eyes", "😍", "bounce"),
  emoji("eyes", "Eyes", "👀"),
  emoji("point-right", "Point right", "👉", "slideUp"),
  emoji("point-down", "Point down", "👇", "slideUp"),
  emoji("party", "Party", "🎉"),
  emoji("boom", "Boom", "💥"),
  emoji("pin", "Pin", "📍"),
  emoji("check", "Tick", "✅"),
  emoji("music", "Music", "🎵", "wave"),
  emoji("crown", "Crown", "👑"),
  badge("like", "Like", "Like 👍", "#ffffff", "#e11d48"),
  badge("subscribe", "Subscribe", "Subscribe 🔔", "#ffffff", "#dc2626"),
  badge("follow", "Follow for more", "Follow for more", "#111111", "#facc15"),
  badge("new", "New", "New", "#ffffff", "#7c3aed"),
  badge("sale", "Sale", "Sale %", "#ffffff", "#16a34a"),
  badge("link", "Link in bio", "Link in bio 🔗", "#111111", "#ffffff"),
];
