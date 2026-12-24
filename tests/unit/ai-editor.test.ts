import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake Claude: each create() returns the next scripted reply and records what it was sent.
const script: { reply: unknown }[] = [];
const sent: { messages: unknown[]; tools: { name: string }[]; fallbacks?: unknown; betas?: string[] }[] = [];
vi.mock("@anthropic-ai/sdk", () => {
  class Fake {
    beta = {
      messages: {
        create: async (body: { messages: unknown[]; tools: { name: string }[] }) => {
          sent.push(JSON.parse(JSON.stringify(body)));
          const next = script.shift();
          if (!next) throw new Error("no scripted reply");
          if (next.reply instanceof Error) throw next.reply;
          return next.reply;
        },
      },
    };
  }
  return { default: Fake };
});

import { newSession, runAiEdit } from "@/lib/ai/agent";
import { describeReel } from "@/lib/ai/describe";
import { AiContext, runTool, TOOLS } from "@/lib/ai/tools";
import { useEditor } from "@/lib/editor/store";
import { TRACK_IDS } from "@/lib/engine/project";
import { fakeProject } from "../fixtures";

const S = () => useEditor.getState();
const main = () => S().project!.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").sort((a, b) => a.start - b.start);

function setup() {
  const { project, assets } = fakeProject();
  useEditor.setState({ project, assets, selection: [], past: [], future: [], txBase: null, time: 0 });
  expect(S().generate({ mode: "full" })).toBe(true);
  expect(main().length).toBeGreaterThan(3);
  useEditor.setState({ past: [], future: [] });
}

const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const reply = (content: unknown[], stop_reason: string) => ({ content, stop_reason, usage: {} });

describe("AI editor: the reel as text", () => {
  beforeEach(setup);

  it("labels the main-row clips in order and lists the song and videos", () => {
    const r = describeReel(S().project!, S().assets);
    const m = main();
    expect(r.labels.get("m1")).toBe(m[0].id);
    expect(r.labels.get(`m${m.length}`)).toBe(m[m.length - 1].id);
    expect(r.text).toContain("BPM");
    expect(r.text).toMatch(/v1: (video|image)/);
    expect(r.media.size).toBeGreaterThan(0);
  });
});

describe("AI editor: actions use the editor's own commands", () => {
  beforeEach(setup);

  it("deleting a main clip closes the gap on the beats", async () => {
    const ctx = new AiContext();
    ctx.refresh();
    const before = main();
    const out = await runTool(ctx, "delete_clips", { clips: ["m2"] });
    expect(out.error).toBeFalsy();
    expect(out.changed).toBe(true);
    const after = main();
    expect(after.length).toBe(before.length - 1);
    expect(after.find((c) => c.id === before[1].id)).toBeUndefined();
    expect(after[1].start).toBeCloseTo(before[1].start, 3); // the next clip moved up
  });

  it("whole-reel filter, effect with strength, and text at the top", async () => {
    const ctx = new AiContext();
    ctx.refresh();
    expect((await runTool(ctx, "set_filter", { look: "pump" })).changed).toBe(true);
    expect(S().project!.clips.find((c) => c.trackId === TRACK_IDS.grade)?.fx?.look).toBe("pump");

    const had = new Set(S().project!.clips.map((c) => c.id));
    expect((await runTool(ctx, "add_effect", { kind: "shake", at: 2, strength: 1.4, duration: 0.5 })).changed).toBe(true);
    const fx = S().project!.clips.find((c) => !had.has(c.id))!;
    expect(fx.fx?.kind).toBe("shake");
    expect(fx.start).toBeCloseTo(2, 3);
    expect(fx.fx!.intensity).toBe(1.4);
    expect(fx.duration).toBe(0.5);

    expect((await runTool(ctx, "add_text", { content: "NO DAYS OFF", at: 1, duration: 2, position: "top", size: "large" })).changed).toBe(true);
    const t = S().project!.clips.find((c) => c.type === "text" && c.text?.content === "NO DAYS OFF")!;
    expect(t.text!.content).toBe("NO DAYS OFF");
    expect(t.transform.y).toBe(-0.3);
  });

  it("show_part picks which footage a clip shows, kept inside the video", async () => {
    const ctx = new AiContext();
    ctx.refresh();
    const c = main().find((x) => S().assets[x.assetId!]?.kind === "video");
    if (!c) return;
    const label = [...ctx.reel.labels].find(([, id]) => id === c.id)![0];
    await runTool(ctx, "show_part", { clip: label, video_time: 9999 });
    const now = S().project!.clips.find((x) => x.id === c.id)!;
    const dur = S().assets[c.assetId!].duration!;
    expect(now.sourceIn + now.duration * now.speed).toBeLessThanOrEqual(dur + 1e-3);
  });

  it("explains mistakes instead of failing", async () => {
    const ctx = new AiContext();
    ctx.refresh();
    expect((await runTool(ctx, "delete_clips", { clips: ["m99"] })).error).toBe(true);
    expect((await runTool(ctx, "trim_clip", { clip: "m1", edge: "end", at: 9999 })).error).toBe(true);
    expect((await runTool(ctx, "set_filter", { look: "not-a-look" })).error).toBe(true);
    const look = await runTool(ctx, "look_at_reel", { times: [1] });
    expect(look.error).toBe(true);
    expect(String(look.content)).toContain("preview");
  });

  it("every action has a strict-ready schema", () => {
    for (const t of TOOLS) {
      expect(t.input_schema.type).toBe("object");
      expect((t.input_schema as { additionalProperties?: boolean }).additionalProperties).toBe(false);
    }
  });
});

describe("AI editor: the loop", () => {
  beforeEach(() => {
    setup();
    script.length = 0;
    sent.length = 0;
  });

  it("runs the actions, hands back the new reel, and the whole request is one undo", async () => {
    const before = S().project;
    const n = main().length;
    script.push(
      { reply: reply([{ type: "text", text: "On it." }, toolUse("a", "delete_clips", { clips: ["m1"] }), toolUse("b", "set_filter", { look: "beastMode" })], "tool_use") },
      { reply: reply([{ type: "text", text: "Removed the first clip and added Beast mode." }], "end_turn") },
    );
    const events: string[] = [];
    const session = newSession();
    const res = await runAiEdit(session, "make it darker and drop the first shot", { apiKey: "k", onEvent: (e) => events.push(e.type === "reply" ? `reply:${e.text}` : e.type) });

    expect(res.changed).toBe(true);
    expect(main().length).toBe(n - 1);
    expect(S().past.length).toBe(1); // one undo step for the whole request
    expect(S().past[0]).toBe(before);
    expect(events).toContain("reply:Removed the first clip and added Beast mode.");

    // Request settings: fallbacks on, the actions offered, the reel sent with the prompt.
    expect(sent[0].betas).toContain("server-side-fallback-2026-07-01");
    expect(sent[0].fallbacks).toBe("default");
    expect(sent[0].tools.map((t) => t.name)).toContain("delete_clips");
    expect(JSON.stringify(sent[0].messages[0])).toContain("<reel_now>");
    // Both results go back in one message, with the reel as it is after the edits.
    const results = sent[1].messages[2] as { role: string; content: { type: string; tool_use_id: string; content: unknown }[] };
    expect(results.role).toBe("user");
    expect(results.content.map((b) => b.tool_use_id)).toEqual(["a", "b"]);
    expect(JSON.stringify(results.content[1].content)).toContain("<reel_now>");

    S().undo();
    expect(S().project!.clips).toEqual(before!.clips);
  });

  it("a refusal stops politely and changes nothing", async () => {
    const before = S().project;
    script.push({ reply: reply([], "refusal") });
    const events: string[] = [];
    const res = await runAiEdit(newSession(), "something", { apiKey: "k", onEvent: (e) => e.type === "reply" && events.push(e.text) });
    expect(res.changed).toBe(false);
    expect(S().project).toBe(before);
    expect(S().past.length).toBe(0);
    expect(events[0]).toMatch(/declined/);
  });

  it("an error mid-way keeps the edits as one undo and leaves a valid conversation", async () => {
    const n = main().length;
    script.push({ reply: reply([toolUse("a", "delete_clips", { clips: ["m1"] })], "tool_use") }, { reply: new Error("network down") });
    const session = newSession();
    await expect(runAiEdit(session, "drop the first shot", { apiKey: "k", onEvent: () => {} })).rejects.toThrow("network down");
    expect(main().length).toBe(n - 1);
    expect(S().past.length).toBe(1);
    expect(S().txBase).toBeNull();
    // Ends on the tool results (answered actions), never on unanswered actions.
    const last = session.messages[session.messages.length - 1];
    expect(last.role).toBe("user");
    expect(Array.isArray(last.content)).toBe(true);
  });
});
