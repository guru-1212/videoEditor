/**
 * Text templates: the on-screen text formats people use on reels (POV captions, "wait for it",
 * beat-synced words, "how it started / how it's going", year recaps…).
 *
 * A template is a set of rules, not fixed times: it places its text using the music (the drop,
 * the beats) and the edit (the cuts), so it fits any song and any reel length. The user only
 * types the words.
 */
import type { StyleId, TextSpec } from "./types";

export interface TemplateField {
  key: string;
  label: string;
  default: string;
}

export interface TemplateInput {
  /** Reel length in seconds. */
  duration: number;
  /** Beat times (reel time) with downbeat flags. */
  beats: { t: number; downbeat: boolean }[];
  /** Start of the first big moment (drop or chorus), or null when the song has none. */
  drop: number | null;
  /** Start times of the main-track clips, ascending. */
  cuts: number[];
  /** Vertical (or square) frame: text sizes are tuned per shape. */
  portrait: boolean;
  /** Today, for date and year fields. */
  now: Date;
}

export interface TextLayer {
  start: number;
  end: number;
  spec: Partial<TextSpec>;
  /** Vertical position: offset from the centre as a fraction of the frame height. */
  y: number;
}

export interface TextTemplate {
  id: string;
  name: string;
  description: string;
  trending?: boolean;
  /** Style that suits the template; only a suggestion. */
  suggestedStyle: StyleId;
  fields: TemplateField[];
  /** Places the text; `text(key)` is the user's value for a field, or its default. */
  build(input: TemplateInput, text: (key: string) => string): TextLayer[];
}

/** Every text clip starts from this; templates override what they need. */
export const BASE_TEXT: TextSpec = {
  content: "",
  font: "Inter",
  size: 0.05,
  color: "#ffffff",
  weight: 800,
  align: "center",
  animation: "pop",
  background: null,
  shadow: true,
  uppercase: false,
  letterSpacing: 0,
};

// Positions: keep clear of the app buttons at the top and the caption/controls at the bottom.
const TOP = -0.27;
const UPPER = -0.17;
const CENTER = 0;
const LOWER = 0.2;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Classic white caption box with dark text. */
const captionBox = (content: string): Partial<TextSpec> => ({ content, font: "Inter", weight: 800, size: 0.034, color: "#111111", background: "#ffffff", shadow: false, animation: "pop" });
const big = (content: string, size = 0.1): Partial<TextSpec> => ({ content, font: "Anton", weight: 400, size, uppercase: true, letterSpacing: 0.02, animation: "pop" });

/** The main moment: the drop, or a bit before the middle. */
function moment(i: TemplateInput, lo = 1.5): number {
  const m = i.drop ?? i.duration * 0.45;
  return clamp(m, Math.min(lo, i.duration * 0.4), Math.max(lo, i.duration - 1.5));
}

function sizeFor(i: TemplateInput, spec: Partial<TextSpec>): Partial<TextSpec> {
  // Landscape frames are short: the same fraction of the height reads much smaller.
  return i.portrait ? spec : { ...spec, size: (spec.size ?? BASE_TEXT.size) * 1.45 };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export const TEXT_TEMPLATES: TextTemplate[] = [
  {
    id: "none",
    name: "No template",
    description: "Only the optional title.",
    suggestedStyle: "trending",
    fields: [],
    build: () => [],
  },
  {
    id: "pov",
    name: "POV",
    description: "A white “POV:” caption box at the top for the first moments.",
    trending: true,
    suggestedStyle: "trending",
    fields: [{ key: "text", label: "POV:", default: "you finally booked the trip" }],
    build: (i, t) => [{ start: 0, end: clamp(i.drop ?? 3.5, 2.5, Math.min(6, i.duration)), spec: { ...captionBox(`POV: ${t("text")}`), animationOut: "slideUp" }, y: TOP }],
  },
  {
    id: "letMeGuess",
    name: "Let me guess",
    description: "Yellow “Let me guess…” until the drop, then the punchline.",
    trending: true,
    suggestedStyle: "trending",
    fields: [
      { key: "hook", label: "Hook", default: "Let me guess…" },
      { key: "reveal", label: "Punchline (on the drop)", default: "you need this too" },
    ],
    build: (i, t) => {
      const m = moment(i);
      return [
        { start: 0, end: m, spec: { content: t("hook"), font: "Inter", weight: 900, size: 0.042, color: "#ffe14d", animation: "fade" }, y: TOP },
        { start: m, end: m + 3, spec: { content: t("reveal"), font: "Inter", weight: 900, size: 0.05, animation: "bounce" }, y: UPPER },
      ];
    },
  },
  {
    id: "waitForIt",
    name: "Wait for it",
    description: "A quiet hint before the drop, then a big reveal on it.",
    suggestedStyle: "dynamic",
    fields: [
      { key: "hook", label: "Before the drop", default: "wait for it…" },
      { key: "reveal", label: "On the drop", default: "worth it" },
    ],
    build: (i, t) => {
      const m = moment(i);
      return [
        { start: 0, end: m, spec: { content: t("hook"), font: "Inter", weight: 600, size: 0.034, animation: "fade" }, y: LOWER },
        { start: m, end: m + 2.5, spec: { ...big(t("reveal"), 0.11), animation: "zoomOut", animationOut: "zoomIn" }, y: CENTER },
      ];
    },
  },
  {
    id: "smallTextZoom",
    name: "Small text zoom",
    description: "Tiny text in the middle that slowly grows — a late-2026 trend.",
    trending: true,
    suggestedStyle: "minimal",
    fields: [{ key: "text", label: "Text", default: "the little things" }],
    build: (i, t) => [{ start: 0, end: clamp(moment(i), 3, 7), spec: { content: t("text"), font: "Inter", weight: 800, size: 0.06, animation: "smallZoom" }, y: CENTER }],
  },
  {
    id: "beatWords",
    name: "Words on the beat",
    description: "Your phrase, one big word per beat.",
    trending: true,
    suggestedStyle: "dynamic",
    fields: [{ key: "phrase", label: "Phrase", default: "this is your sign to go" }],
    build: (i, t) => {
      const words = t("phrase").split(/\s+/).filter(Boolean).slice(0, 24);
      if (!words.length) return [];
      // One word per beat, but never faster than ~0.4 s per word.
      let beats = i.beats.map((b) => b.t).filter((x) => x < i.duration - 0.3);
      if (beats.length > 2) {
        const period = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
        const step = Math.max(1, Math.ceil(0.4 / Math.max(0.05, period)));
        beats = beats.filter((_, k) => k % step === 0);
      }
      if (!beats.length || beats[0] > 0.6) beats.unshift(0);
      const out: TextLayer[] = [];
      words.forEach((w, k) => {
        const s = beats[k];
        if (s == null) return;
        const e = beats[k + 1] ?? s + 0.6;
        // Hard cuts between words feel like they hit the beat; only the last word fades.
        const last = k === words.length - 1;
        out.push({ start: s, end: last ? s + Math.max(0.9, e - s) : e, spec: { ...big(w, 0.1), animationOut: last ? "fade" : "none" }, y: CENTER });
      });
      return out;
    },
  },
  {
    id: "photoDump",
    name: "Photo dump",
    description: "A handwritten title, then a counter on every shot.",
    trending: true,
    suggestedStyle: "trending",
    fields: [{ key: "title", label: "Title", default: "photo dump" }],
    build: (i, t) => {
      const titleEnd = clamp(i.cuts.find((c) => c >= 1.5) ?? 2, 1.5, 3.5);
      const out: TextLayer[] = [{ start: 0, end: titleEnd, spec: { content: t("title"), font: "Dancing Script", weight: 700, size: 0.075, animation: "blurIn" }, y: CENTER }];
      const cuts = i.cuts.filter((c) => c >= titleEnd - 0.01);
      cuts.forEach((c, k) => {
        const end = cuts[k + 1] ?? i.duration;
        if (end - c < 0.5) return;
        out.push({ start: c, end, spec: { content: pad2(k + 2), font: "Montserrat", weight: 700, size: 0.028, animation: "fade", animationOut: "none", letterSpacing: 0.15 }, y: 0.3 });
      });
      return out.slice(0, 40);
    },
  },
  {
    id: "startedGoing",
    name: "How it started / going",
    description: "Two captions: the “before” until the drop, the “after” from it.",
    suggestedStyle: "travel",
    fields: [
      { key: "a", label: "First part", default: "how it started" },
      { key: "b", label: "Second part", default: "how it’s going" },
    ],
    build: (i, t) => {
      const m = moment(i);
      return [
        { start: 0, end: m, spec: captionBox(t("a")), y: TOP },
        { start: m, end: i.duration, spec: captionBox(t("b")), y: TOP },
      ];
    },
  },
  {
    id: "expectationReality",
    name: "Expectation vs reality",
    description: "Bold headline that flips on the drop.",
    suggestedStyle: "dynamic",
    fields: [
      { key: "a", label: "First part", default: "expectation" },
      { key: "b", label: "Second part", default: "reality" },
    ],
    build: (i, t) => {
      const m = moment(i);
      const head = (c: string): Partial<TextSpec> => ({ content: c, font: "Bebas Neue", weight: 400, size: 0.075, uppercase: true, letterSpacing: 0.06, animation: "slideUp" });
      return [
        { start: 0, end: m, spec: head(t("a")), y: UPPER },
        { start: m, end: Math.min(i.duration, m + 4), spec: head(t("b")), y: UPPER },
      ];
    },
  },
  {
    id: "countdown",
    name: "3, 2, 1 drop",
    description: "Counts down on the last beats before the drop, then a shout on it.",
    suggestedStyle: "fitness",
    fields: [{ key: "text", label: "On the drop", default: "let’s go" }],
    build: (i, t) => {
      const m = moment(i, 2);
      const before = i.beats.map((b) => b.t).filter((x) => x < m - 0.05);
      const last3 = before.slice(-3);
      const out: TextLayer[] = [];
      if (last3.length === 3 && m - last3[0] <= 4) {
        last3.forEach((s, k) => out.push({ start: s, end: last3[k + 1] ?? m, spec: { ...big(String(3 - k), 0.16), animation: "zoomOut", animationOut: "none" }, y: CENTER }));
      }
      out.push({ start: m, end: m + 2.2, spec: big(t("text"), 0.11), y: CENTER });
      return out;
    },
  },
  {
    id: "travelDiary",
    name: "Travel diary",
    description: "Place and date typed out at the start, a sign-off at the end.",
    suggestedStyle: "travel",
    fields: [
      { key: "place", label: "Place", default: "somewhere new" },
      { key: "date", label: "Date", default: "" },
      { key: "end", label: "Sign-off", default: "until next time" },
    ],
    build: (i, t) => {
      const d = t("date") || `${pad2(i.now.getDate())} · ${pad2(i.now.getMonth() + 1)} · ${i.now.getFullYear()}`;
      const out: TextLayer[] = [
        { start: 0, end: clamp(moment(i), 3, 6), spec: { content: `${t("place")}\n${d}`, font: "Montserrat", weight: 700, size: 0.036, uppercase: true, letterSpacing: 0.18, animation: "typewriter" }, y: LOWER },
      ];
      if (i.duration >= 9) out.push({ start: i.duration - 2.5, end: i.duration, spec: { content: t("end"), font: "Dancing Script", weight: 700, size: 0.065, animation: "blurIn" }, y: CENTER });
      return out;
    },
  },
  {
    id: "yearRecap",
    name: "Year recap",
    description: "The year growing on screen, “recap”, and a see-you-next-year ending.",
    trending: true,
    suggestedStyle: "cinematic",
    fields: [
      { key: "year", label: "Year", default: "" },
      { key: "end", label: "Ending", default: "" },
    ],
    build: (i, t) => {
      const year = t("year") || String(i.now.getFullYear());
      const next = Number.parseInt(year, 10);
      const end = t("end") || (Number.isFinite(next) ? `see you in ${next + 1}` : "see you next year");
      const a = clamp(moment(i) * 0.6, 1.5, 3.5);
      const out: TextLayer[] = [
        { start: 0, end: a, spec: big(year, 0.16), y: CENTER },
        { start: a, end: a + 2, spec: { content: "recap", font: "Bebas Neue", weight: 400, size: 0.07, uppercase: true, letterSpacing: 0.4, animation: "tracking" }, y: CENTER },
      ];
      out[0].spec.animation = "smallZoom";
      if (i.duration >= 10) out.push({ start: i.duration - 2.5, end: i.duration, spec: { content: end, font: "Dancing Script", weight: 700, size: 0.065, animation: "blurIn" }, y: CENTER });
      return out;
    },
  },
  {
    id: "rateThis",
    name: "Hook + rate it",
    description: "A caption hook at the start and “rate it 1–10” at the end.",
    suggestedStyle: "fashion",
    fields: [
      { key: "hook", label: "Hook", default: "my favourite days lately" },
      { key: "cta", label: "Ending", default: "rate it 1–10" },
    ],
    build: (i, t) => {
      const out: TextLayer[] = [{ start: 0, end: Math.min(3, i.duration * 0.4), spec: captionBox(t("hook")), y: TOP }];
      if (i.duration >= 7) out.push({ start: i.duration - 2.5, end: i.duration, spec: { ...captionBox(t("cta")), animation: "bounce" }, y: TOP });
      return out;
    },
  },
  {
    id: "walkIn",
    name: "Walk-in",
    description: "A big line lands on the drop, and a closing line over the last shot (gym entrance reels).",
    suggestedStyle: "slowWalk",
    fields: [
      { key: "drop", label: "On the drop", default: "no days off" },
      { key: "end", label: "At the end", default: "built, not born" },
    ],
    build: (i, t) => {
      const m = moment(i);
      const out: TextLayer[] = [{ start: m, end: Math.min(i.duration, m + 2.2), spec: { ...big(t("drop"), 0.1), animation: "tracking", letterSpacing: 0.08 }, y: CENTER }];
      // The closing line only when there is room after the drop's line.
      const endAt = Math.max(m + 2.4, i.duration - 2.4);
      if (i.duration - endAt >= 1.2) out.push({ start: endAt, end: i.duration, spec: { ...big(t("end"), 0.06), font: "Montserrat", weight: 800, animation: "fade", letterSpacing: 0.12 }, y: LOWER });
      return out;
    },
  },
  {
    id: "travelPlace",
    name: "Place name",
    description: "The place's name lands on the drop in wide letters, with a soft line over the last shot (travel and trip reels).",
    suggestedStyle: "travelSlow",
    fields: [
      { key: "place", label: "Place", default: "Ramoji Film City" },
      { key: "end", label: "At the end", default: "a day to remember" },
    ],
    build: (i, t) => {
      const m = moment(i);
      const out: TextLayer[] = [
        { start: m, end: Math.min(i.duration, m + 2.6), spec: { content: t("place"), font: "Playfair Display", weight: 600, size: 0.062, uppercase: true, letterSpacing: 0.2, animation: "tracking" }, y: CENTER },
      ];
      const endAt = Math.max(m + 2.8, i.duration - 2.4);
      if (i.duration - endAt >= 1.2) out.push({ start: endAt, end: i.duration, spec: { content: t("end"), font: "Dancing Script", weight: 700, size: 0.07, animation: "blurIn" }, y: LOWER });
      return out;
    },
  },
];

export const TEXT_TEMPLATE_IDS = TEXT_TEMPLATES.map((t) => t.id);

/** Where a template's field is stored in `style.templateText`: each template keeps its own words. */
export const templateKey = (tplId: string, key: string) => `${tplId}.${key}`;

/**
 * The user's words for one template, by field key. Older projects stored plain keys shared by
 * every template; those still apply until the user types this template's own words.
 */
export function templateValues(all: Record<string, string> | undefined, tplId: string): Record<string, string> {
  const out: Record<string, string> = {};
  const prefix = `${tplId}.`;
  for (const [k, v] of Object.entries(all ?? {})) if (!k.includes(".")) out[k] = v;
  for (const [k, v] of Object.entries(all ?? {})) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  return out;
}

export function getTextTemplate(id: string | undefined): TextTemplate | null {
  if (!id || id === "none") return null;
  return TEXT_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** The template's layers for this reel: in range, at least 0.3 s long, never overlapping. */
export function buildTemplateLayers(tpl: TextTemplate, input: TemplateInput, values: Record<string, string>): TextLayer[] {
  const text = (key: string) => {
    const v = values[key]?.trim();
    if (v) return v;
    return tpl.fields.find((f) => f.key === key)?.default ?? "";
  };
  const layers = tpl
    .build(input, text)
    .map((l) => ({ ...l, start: Math.max(0, l.start), end: Math.min(input.duration, l.end), spec: sizeFor(input, l.spec) }))
    .filter((l) => l.end - l.start >= 0.3 && (l.spec.content ?? "").trim())
    .sort((a, b) => a.start - b.start);
  for (let k = 0; k < layers.length - 1; k++) {
    if (layers[k].end > layers[k + 1].start) layers[k].end = layers[k + 1].start;
  }
  return layers.filter((l) => l.end - l.start >= 0.3).map((l) => ({ ...l, start: round(l.start), end: round(l.end) }));
}

const round = (n: number) => Math.round(n * 1000) / 1000;
