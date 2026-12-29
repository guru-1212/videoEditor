/**
 * The AI editor's actions. Each one is a thin, checked wrapper around the editor's own commands
 * (the same ones the buttons use), so an AI edit behaves exactly like a hand edit: deletes close
 * the gap on the beats, filters land on the grade layer, and so on. Clips are named by the short
 * labels of the last reel description (m3, f1, t2 …); see describe.ts.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { LOOK_IDS } from "@/lib/engine/looks";
import { MOTIONS } from "@/lib/engine/motion";
import { TRACK_IDS } from "@/lib/engine/project";
import { SPEED_EDIT_IDS, type SpeedEdit } from "@/lib/engine/speed";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { Clip, LookId, MotionPreset, TextAnimation, TransitionType } from "@/lib/engine/types";
import { describeReel, type ReelText } from "./describe";
import { snapshotReel, sourceFrames } from "./snapshot";

const S = () => useEditor.getState();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const FX_KINDS_AI = ["flash", "zoomPunch", "shake", "rgbSplit", "blurPulse", "strobe", "letterbox", "blur"] as const;
const TEXT_ANIMS: TextAnimation[] = ["pop", "fade", "slideUp", "bounce", "typewriter", "wordByWord", "blurIn", "glitch", "smallZoom", "tracking", "none"];
const FONTS = ["Anton", "Bebas Neue", "Montserrat", "Inter", "Playfair Display", "Dancing Script"];
const SIZES = { small: 0.04, medium: 0.06, large: 0.085, huge: 0.11 } as const;
const MAX_PICTURES = 6;

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const strs = { type: "array", items: { type: "string" } } as const;
const nums = { type: "array", items: { type: "number" } } as const;
const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object" as const, properties, required, additionalProperties: false });

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "get_timeline",
    description: "Read the reel as it is now: song (BPM, parts, downbeats), the videos in the project with their liveliest moments, the main-row clips (m1, m2 …), effects (f1 …), text (t1 …) and the filter. Labels change after edits, so use the latest description.",
    input_schema: obj({}, []),
  },
  {
    name: "look_at_reel",
    description: `See the edited reel at moments (reel seconds), exactly as it will export: filters, effects and text included. Up to ${MAX_PICTURES} moments per call. Use it to check your edits.`,
    input_schema: obj({ times: { ...nums, description: "Reel seconds to look at." } }, ["times"]),
  },
  {
    name: "look_at_video",
    description: `See frames of one of the project's videos (v1, v2 … from get_timeline) at moments in that video, to find good footage (a clean rep, the face, the best angle). Up to ${MAX_PICTURES} moments per call.`,
    input_schema: obj({ video: { ...str, description: "Video label such as v1." }, times: { ...nums, description: "Seconds into that video." } }, ["video", "times"]),
  },
  {
    name: "delete_clips",
    description: "Delete clips by label. Main-row clips: the later clips move up onto the beats (no gap); the song and beat effects stay where they are. Also deletes effects (f…) and text (t…).",
    input_schema: obj({ clips: strs }, ["clips"]),
  },
  {
    name: "trim_clip",
    description: "Cut the start or the end of a clip at a reel time inside it. Main-row clips: the later clips follow onto the beats. Effects and text: just shortened.",
    input_schema: obj({ clip: str, edge: { type: "string", enum: ["start", "end"] }, at: { ...num, description: "Reel seconds, inside the clip." } }, ["clip", "edge", "at"]),
  },
  {
    name: "show_part",
    description: "Choose which part of a video a main-row clip shows: it starts at video_time seconds into the video (optionally another project video). The clip keeps its place and length on the beats.",
    input_schema: obj({ clip: str, video_time: num, video: { ...str, description: "Optional: another video label (v2 …) to use instead." } }, ["clip", "video_time"]),
  },
  {
    name: "move_clip",
    description: "Move a main-row clip to another position (1 = first). The clips are laid out on the beats again.",
    input_schema: obj({ clip: str, position: num }, ["clip", "position"]),
  },
  {
    name: "split_clip",
    description: "Split the main-row clip under a reel time into two clips.",
    input_schema: obj({ at: num }, ["at"]),
  },
  {
    name: "set_speed",
    description: "Speed edits on video clips, built on their beats: slowmo, ramp (fast-slow-fast), rampUp, dropSlow (slow from the drop), freeze (freeze frame on a hit), pulse, beatSwap, none (normal). longer: slow motion makes main-row clips longer instead of squeezing them.",
    input_schema: obj({ clips: strs, edit: { type: "string", enum: [...SPEED_EDIT_IDS] }, longer: { type: "boolean" } }, ["clips", "edit"]),
  },
  {
    name: "add_effect",
    description: "Add an effect on the FX row at a reel time (it covers every clip under it): flash, zoomPunch, shake, rgbSplit, blurPulse (blur that clears), strobe, letterbox (cinema bars), blur (steady blur). Put hits on downbeats or the drop.",
    input_schema: obj({ kind: { type: "string", enum: [...FX_KINDS_AI] }, at: num, duration: { ...num, description: "Seconds; default depends on the effect." }, strength: { ...num, description: "0.3 – 1.5, default 1." } }, ["kind", "at"]),
  },
  {
    name: "set_filter",
    description: "Colour look. Without clips: the whole reel. With clips: only those main-row clips. Gym looks (sharper detail): cleanHd, pump, gritty, beastMode, iron, monoMuscle. none removes it.",
    input_schema: obj({ look: { type: "string", enum: [...LOOK_IDS] }, clips: strs }, ["look"]),
  },
  {
    name: "set_transition",
    description: "Transition on the cut before each given main-row clip; without clips, on every cut. cut = a straight cut (none).",
    input_schema: obj({ type: { type: "string", enum: Object.keys(TRANSITIONS) }, clips: strs, duration: { ...num, description: "Seconds; default fits the beat." } }, ["type"]),
  },
  {
    name: "set_motion",
    description: "Camera movement inside main-row clips (zoom in, pan, …); intensity 0.2 – 1.5.",
    input_schema: obj({ preset: { type: "string", enum: Object.keys(MOTIONS) }, clips: strs, intensity: num }, ["preset", "clips"]),
  },
  {
    name: "add_text",
    description: "Add text on the reel. Short and bold works best on reels.",
    input_schema: obj(
      {
        content: str,
        at: num,
        duration: num,
        position: { type: "string", enum: ["top", "middle", "bottom"] },
        size: { type: "string", enum: Object.keys(SIZES) },
        font: { type: "string", enum: FONTS },
        color: { ...str, description: "Hex colour such as #ffffff." },
        animation: { type: "string", enum: TEXT_ANIMS },
        uppercase: { type: "boolean" },
      },
      ["content", "at", "duration"],
    ),
  },
  {
    name: "edit_text",
    description: "Change existing text (t1 …): its words, timing or colour.",
    input_schema: obj({ text: str, content: str, at: num, duration: num, color: str }, ["text"]),
  },
  {
    name: "blur_start",
    description: "Blur the first seconds of the reel (text stays sharp); clear = it clears slowly at the end. seconds 0 removes it.",
    input_schema: obj({ seconds: num, strength: num, clear: { type: "boolean" } }, ["seconds"]),
  },
  {
    name: "new_footage",
    description: "Pick new footage for these main-row clips automatically (the app's own picker; locked clips are kept).",
    input_schema: obj({ clips: strs }, ["clips"]),
  },
];

export type ToolContent = string | Array<Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaImageBlockParam>;
export interface ToolOutcome {
  content: ToolContent;
  error?: boolean;
  /** The reel was changed. */
  changed?: boolean;
}

/** What the AI's labels point at; refreshed after every change. */
export class AiContext {
  reel: ReelText = { text: "", labels: new Map(), media: new Map() };
  refresh(): string {
    const { project, assets } = S();
    if (!project) throw new Error("No project is open");
    this.reel = describeReel(project, assets);
    return this.reel.text;
  }
  clip(label: string): Clip {
    const p = S().project!;
    const id = this.reel.labels.get(label.trim()) ?? label.trim();
    const c = p.clips.find((x) => x.id === id);
    if (!c) throw new Error(`No clip "${label}". Use the labels from the latest get_timeline.`);
    return c;
  }
  mainClip(label: string): Clip {
    const c = this.clip(label);
    if (c.trackId !== TRACK_IDS.main || c.type !== "media") throw new Error(`${label} is not on the main row`);
    return c;
  }
  video(label: string) {
    const id = this.reel.media.get(label.trim()) ?? label.trim();
    const a = S().assets[id];
    if (!a) throw new Error(`No video "${label}". Use v1, v2 … from get_timeline.`);
    return a;
  }
}

type Input = Record<string, unknown>;
const asNum = (v: unknown, name: string): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${name} must be a number`);
  return v;
};
const asStrs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const times = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : []);

/** Run a command and collect what it told the user (its errors explain why nothing happened). */
function withNotices(fn: () => void): string[] {
  const said: string[] = [];
  const orig = S().notify;
  useEditor.setState({ notify: (text, kind) => (said.push(text), orig(text, kind)) });
  try {
    fn();
  } finally {
    useEditor.setState({ notify: orig });
  }
  return said;
}

/** Changed or not, by comparing the project before and after. */
function edit(fn: () => void, done: string): ToolOutcome {
  const before = S().project;
  const said = withNotices(fn);
  const changed = S().project !== before;
  if (!changed) return { content: said.length ? `Nothing changed: ${said.join(" ")}` : "Nothing changed.", error: true };
  return { content: `${done}${said.length ? ` (${said.join(" ")})` : ""}`, changed: true };
}

export async function runTool(ctx: AiContext, name: string, input: Input): Promise<ToolOutcome> {
  const p = S().project;
  if (!p) return { content: "No project is open.", error: true };
  try {
    switch (name) {
      case "get_timeline":
        return { content: ctx.refresh() };

      case "look_at_reel": {
        const end = timelineEnd(p.clips);
        const ts = times(input.times).slice(0, MAX_PICTURES).map((t) => clamp(t, 0, Math.max(0, end - 0.05)));
        if (!ts.length) return { content: "Give at least one time.", error: true };
        const out: Exclude<ToolContent, string> = [];
        for (const t of ts) {
          const jpeg = await snapshotReel(t);
          if (!jpeg) return { content: "The preview isn't on screen, so the reel can't be looked at right now.", error: true };
          out.push({ type: "text", text: `Reel at ${t.toFixed(2)} s:` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg } });
        }
        return { content: out };
      }

      case "look_at_video": {
        const a = ctx.video(String(input.video ?? ""));
        const ts = times(input.times).slice(0, MAX_PICTURES).map((t) => clamp(t, 0, Math.max(0, (a.duration ?? 0) - 0.05)));
        if (!ts.length) return { content: "Give at least one time.", error: true };
        const frames = await sourceFrames(a, ts);
        const out: Exclude<ToolContent, string> = [];
        for (const f of frames) out.push({ type: "text", text: `${input.video} at ${f.t.toFixed(2)} s:` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.jpeg } });
        return { content: out };
      }

      case "delete_clips": {
        const cs = asStrs(input.clips).map((l) => ctx.clip(l));
        if (!cs.length) return { content: "Name the clips to delete.", error: true };
        return edit(() => {
          S().select(cs.map((c) => c.id));
          cmd.deleteSelected();
        }, `Deleted ${cs.length} clip(s).`);
      }

      case "trim_clip": {
        const c = ctx.clip(String(input.clip ?? ""));
        const at = asNum(input.at, "at");
        const edge = input.edge === "start" ? "start" : "end";
        if (at <= c.start + 0.1 || at >= c.start + c.duration - 0.1) return { content: `at must be inside the clip (${c.start.toFixed(2)}–${(c.start + c.duration).toFixed(2)} s).`, error: true };
        if (c.trackId === TRACK_IDS.main && c.type === "media") return edit(() => cmd.trimTo(S().project!.clips, [c.id], edge, at - (edge === "start" ? c.start : c.start + c.duration)), "Trimmed; the next clips moved up onto the beats.");
        return edit(
          () =>
            S().update((d) => {
              const x = d.clips.find((y) => y.id === c.id)!;
              const end = x.start + x.duration;
              if (edge === "start") {
                x.start = r3(at);
                x.duration = r3(end - at);
              } else x.duration = r3(at - x.start);
            }),
          "Trimmed.",
        );
      }

      case "show_part": {
        const c = ctx.mainClip(String(input.clip ?? ""));
        const a = typeof input.video === "string" && input.video ? ctx.video(input.video) : c.assetId ? S().assets[c.assetId] : undefined;
        if (!a || a.kind !== "video") return { content: "That clip doesn't show a video.", error: true };
        const need = c.duration * c.speed;
        const from = clamp(asNum(input.video_time, "video_time"), 0, Math.max(0, (a.duration ?? need) - need));
        return edit(() => {
          if (a.id !== c.assetId) cmd.replaceMediaOf(c.id, a);
          S().update((d) => {
            const x = d.clips.find((y) => y.id === c.id)!;
            x.sourceIn = r3(from);
          });
        }, `Now shows ${from.toFixed(2)}–${(from + need).toFixed(2)} s of the video.`);
      }

      case "move_clip": {
        const c = ctx.mainClip(String(input.clip ?? ""));
        const n = p.clips.filter((x) => x.trackId === TRACK_IDS.main && x.type === "media").length;
        const pos = clamp(Math.round(asNum(input.position, "position")), 1, n);
        return edit(() => cmd.reorderMain([c.id], pos - 1), `Moved to position ${pos}.`);
      }

      case "split_clip": {
        const at = asNum(input.at, "at");
        const c = p.clips.find((x) => x.trackId === TRACK_IDS.main && x.type === "media" && at > x.start + 0.1 && at < x.start + x.duration - 0.1);
        if (!c) return { content: "No main-row clip under that time (keep away from its edges).", error: true };
        return edit(() => {
          S().select([c.id]);
          S().setTime(at);
          cmd.splitAtPlayhead();
        }, "Split.");
      }

      case "set_speed": {
        const cs = asStrs(input.clips).map((l) => ctx.clip(l));
        const e = String(input.edit) as SpeedEdit;
        if (!SPEED_EDIT_IDS.includes(e)) return { content: "Unknown speed edit.", error: true };
        return edit(() => {
          S().select(cs.map((c) => c.id));
          cmd.applySpeedEdit(e, input.longer === true && e === "slowmo" ? "longer" : "keep");
        }, `Speed edit "${e}" applied.`);
      }

      case "add_effect": {
        const kind = String(input.kind) as (typeof FX_KINDS_AI)[number];
        if (!FX_KINDS_AI.includes(kind)) return { content: "Unknown effect.", error: true };
        const at = clamp(asNum(input.at, "at"), 0, Math.max(0, timelineEnd(p.clips) - 0.1));
        return edit(() => {
          S().setTime(at);
          cmd.addBeatFx(kind);
          const id = S().selection[0];
          S().update(
            (d) => {
              const x = d.clips.find((y) => y.id === id);
              if (!x?.fx) return;
              if (typeof input.duration === "number") x.duration = r3(clamp(input.duration, 0.1, 30));
              if (typeof input.strength === "number") x.fx.intensity = clamp(input.strength, 0.2, 1.5);
            },
            { history: false },
          );
        }, `Added ${kind} at ${at.toFixed(2)} s.`);
      }

      case "set_filter": {
        const look = String(input.look) as LookId;
        if (!LOOK_IDS.includes(look)) return { content: "Unknown filter.", error: true };
        const cs = asStrs(input.clips).map((l) => ctx.mainClip(l));
        return edit(() => (cs.length ? cmd.applyLook(look, cs.map((c) => c.id)) : cmd.applyGlobalLook(look)), cs.length ? `Filter ${look} on ${cs.length} clip(s).` : `Filter ${look} on the whole reel.`);
      }

      case "set_transition": {
        const type = String(input.type) as TransitionType;
        if (!(type in TRANSITIONS)) return { content: "Unknown transition.", error: true };
        const cs = asStrs(input.clips).map((l) => ctx.mainClip(l));
        const dur = typeof input.duration === "number" ? clamp(input.duration, 0.05, 2) : undefined;
        return edit(() => (cs.length ? cmd.setTransition(type, cs.map((c) => c.id), dur) : cmd.transitionAll(type)), `Transition ${type} set.`);
      }

      case "set_motion": {
        const preset = String(input.preset) as MotionPreset;
        if (!(preset in MOTIONS)) return { content: "Unknown motion.", error: true };
        const cs = asStrs(input.clips).map((l) => ctx.mainClip(l));
        if (!cs.length) return { content: "Name the clips.", error: true };
        const k = typeof input.intensity === "number" ? clamp(input.intensity, 0.2, 1.5) : 1;
        return edit(() => cmd.applyMotion(preset, k, cs.map((c) => c.id)), `Motion ${preset} set.`);
      }

      case "add_text": {
        const content = String(input.content ?? "").trim();
        if (!content) return { content: "Text is empty.", error: true };
        const at = clamp(asNum(input.at, "at"), 0, Math.max(0, timelineEnd(p.clips) - 0.2));
        const dur = clamp(asNum(input.duration, "duration"), 0.3, 30);
        const size = SIZES[(input.size as keyof typeof SIZES) ?? "medium"] ?? SIZES.medium;
        const anim = TEXT_ANIMS.includes(input.animation as TextAnimation) ? (input.animation as TextAnimation) : "pop";
        const font = FONTS.includes(String(input.font)) ? String(input.font) : "Anton";
        const color = typeof input.color === "string" && /^#[0-9a-f]{3,8}$/i.test(input.color) ? input.color : "#ffffff";
        const y = input.position === "top" ? -0.3 : input.position === "bottom" ? 0.3 : 0;
        return edit(() => {
          S().setTime(at);
          cmd.addText({ content, size, font, color, animation: anim, uppercase: input.uppercase === true, weight: 800 }, dur);
          const id = S().selection[0];
          S().update((d) => void (d.clips.find((x) => x.id === id)!.transform.y = y), { history: false });
        }, `Added text "${content}".`);
      }

      case "edit_text": {
        const c = ctx.clip(String(input.text ?? ""));
        if (c.type !== "text") return { content: `${input.text} is not text.`, error: true };
        return edit(
          () =>
            S().update((d) => {
              const x = d.clips.find((y) => y.id === c.id)!;
              if (typeof input.content === "string" && input.content.trim()) x.text!.content = input.content.trim();
              if (typeof input.at === "number") x.start = r3(Math.max(0, input.at));
              if (typeof input.duration === "number") x.duration = r3(clamp(input.duration, 0.3, 30));
              if (typeof input.color === "string" && /^#[0-9a-f]{3,8}$/i.test(input.color)) x.text!.color = input.color;
            }),
          "Text changed.",
        );
      }

      case "blur_start": {
        const sec = asNum(input.seconds, "seconds");
        if (sec <= 0) return edit(() => cmd.removeStartBlur(), "Start blur removed.");
        const k = typeof input.strength === "number" ? clamp(input.strength, 0.3, 1.5) : 1;
        return edit(() => cmd.blurStart(sec, k, input.clear !== false), `The first ${sec} s are blurred.`);
      }

      case "new_footage": {
        const cs = asStrs(input.clips).map((l) => ctx.mainClip(l));
        if (!cs.length) return { content: "Name the clips.", error: true };
        return edit(() => {
          S().select(cs.map((c) => c.id));
          cmd.regenerateSelected();
        }, `New footage picked for ${cs.length} clip(s).`);
      }
    }
    return { content: `Unknown action ${name}.`, error: true };
  } catch (e) {
    return { content: (e as Error).message, error: true };
  }
}
