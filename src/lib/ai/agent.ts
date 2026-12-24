/**
 * The AI editor's loop: send the request and the reel to Claude, run the actions it asks for on the
 * editor (looking at the reel to check its own work), and repeat until it is done. A whole request
 * is one undo step. The conversation is kept, so a follow-up ("a bit slower") knows what came before.
 *
 * Calls go straight from the app to the Claude API with the user's own key (stored on this device
 * only). `baseURL` can point at a key server later, with no other change.
 */
import Anthropic from "@anthropic-ai/sdk";
import { useEditor } from "@/lib/editor/store";
import { AiContext, runTool, TOOLS } from "./tools";

export const AI_MODEL = "claude-opus-5-5";
/** Safety net: at most this many rounds of actions per request. */
const MAX_ROUNDS = 24;

const SYSTEM = `You are a professional short-form video editor working inside Reel Studio, a beat-synced reel editor. The user makes reels (often gym and fitness reels) and asks you for edits in plain words, sometimes in Indian English or mixed with Hindi/Telugu words.

How to work:
- You get the reel as text (song, beats, clips m1…, effects f1…, text t1…, videos v1…). Use look_at_video to find good footage and look_at_reel to see the result, as an editor would watch the playback.
- Make the edits with the actions. Prefer cuts and hits on downbeats and on the drop; keep it clean (a few strong effects beat many weak ones).
- After editing, look at the reel at 2–4 key moments to check it, and fix what looks wrong.
- Labels change after deletes and moves: use the latest timeline you were given.
- If the request is unclear or would ruin the reel, do the safest reasonable version and say what you assumed.
- Finish with 1–3 short sentences for the user saying what you changed. Plain words, no jargon, no markdown headings.`;

export type AiEvent =
  | { type: "status"; text: string }
  | { type: "action"; name: string; ok: boolean; text: string }
  | { type: "reply"; text: string };

export interface AiSession {
  messages: Anthropic.Beta.BetaMessageParam[];
}

export const newSession = (): AiSession => ({ messages: [] });

const S = () => useEditor.getState();

const ACTION_WORDS: Record<string, string> = {
  get_timeline: "Reading the timeline",
  look_at_reel: "Watching the reel",
  look_at_video: "Looking at your video",
  delete_clips: "Deleting clips",
  trim_clip: "Trimming",
  show_part: "Choosing footage",
  move_clip: "Moving a clip",
  split_clip: "Splitting",
  set_speed: "Speed edit",
  add_effect: "Adding an effect",
  set_filter: "Setting the filter",
  set_transition: "Transitions",
  set_motion: "Camera motion",
  add_text: "Adding text",
  edit_text: "Editing text",
  blur_start: "Blur",
  new_footage: "Picking new footage",
};
export const actionWords = (name: string) => ACTION_WORDS[name] ?? name;

export async function runAiEdit(
  session: AiSession,
  prompt: string,
  o: { apiKey: string; baseURL?: string; signal?: AbortSignal; onEvent: (e: AiEvent) => void },
): Promise<{ changed: boolean }> {
  if (!S().project) throw new Error("Open a project first.");
  const client = new Anthropic({ apiKey: o.apiKey, baseURL: o.baseURL || undefined, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const ctx = new AiContext();
  const reel = ctx.refresh();
  session.messages.push({ role: "user", content: `${prompt.trim()}\n\n<reel_now>\n${reel}\n</reel_now>` });

  let changed = false;
  S().begin();
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      o.onEvent({ type: "status", text: round === 0 ? "Thinking about your reel…" : "Checking and editing…" });
      const res = await client.beta.messages.create(
        {
          model: AI_MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          cache_control: { type: "ephemeral" },
          system: SYSTEM,
          tools: TOOLS,
          messages: session.messages,
        },
        { signal: o.signal },
      );
      session.messages.push({ role: "assistant", content: res.content });

      if (res.stop_reason === "refusal") {
        o.onEvent({ type: "reply", text: "Claude declined this request. Try asking in a different way." });
        break;
      }
      const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (!uses.length || res.stop_reason !== "tool_use") {
        const text = res.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        o.onEvent({ type: "reply", text: res.stop_reason === "max_tokens" ? `${text}\n(The answer was cut short.)`.trim() : text || "Done." });
        break;
      }

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      let edited = false;
      for (const u of uses) {
        if (o.signal?.aborted) throw new DOMException("Stopped", "AbortError");
        o.onEvent({ type: "status", text: `${actionWords(u.name)}…` });
        const out = await runTool(ctx, u.name, (u.input ?? {}) as Record<string, unknown>);
        if (out.changed) edited = changed = true;
        o.onEvent({ type: "action", name: u.name, ok: !out.error, text: typeof out.content === "string" ? out.content : actionWords(u.name) });
        results.push({ type: "tool_result", tool_use_id: u.id, content: out.content, ...(out.error ? { is_error: true } : {}) });
      }
      // After edits the labels change: hand back the reel as it is now, once per round.
      if (edited) {
        const last = results[results.length - 1];
        const now = `\n\n<reel_now>\n${ctx.refresh()}\n</reel_now>`;
        last.content = typeof last.content === "string" || !last.content ? `${last.content ?? ""}${now}` : [...last.content, { type: "text", text: now.trim() }];
      }
      session.messages.push({ role: "user", content: results });
      if (round === MAX_ROUNDS - 1) o.onEvent({ type: "reply", text: "I stopped after many steps. Ask again to continue." });
    }
  } catch (e) {
    // Keep what was done (one undo step) and keep the conversation valid for the next request.
    dropDanglingToolUse(session);
    throw e;
  } finally {
    S().commit();
  }
  return { changed };
}

/**
 * After an error or Stop: drop the last actions that got no results, and a prompt that got no
 * answer, so the conversation stays valid (it only ever grows at the end) for the next request.
 */
export function dropDanglingToolUse(session: AiSession) {
  const m = session.messages;
  const last = m[m.length - 1];
  if (last?.role === "assistant" && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_use")) m.pop();
  const prev = m[m.length - 1];
  if (prev?.role === "user" && typeof prev.content === "string") m.pop();
}
