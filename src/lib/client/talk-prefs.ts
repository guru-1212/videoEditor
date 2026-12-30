"use client";
/** What an "AI Talk" reel takes over from the last one: the small line and the colours. The title is new every time. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newTalk } from "@/lib/engine/ai-talk";
import type { AiTalkLook, AiTalkSetup, Project } from "@/lib/engine/types";

interface TalkPrefs {
  line: string | null;
  clean?: boolean;
  colors: Partial<Pick<AiTalkLook, "colorA" | "colorB" | "colorBall">>;
}

const useTalkPrefs = create<TalkPrefs>()(persist((): TalkPrefs => ({ line: null, colors: {} }), { name: "reel-talk", version: 1 }));

export function nextTalk(): AiTalkSetup {
  const { line, colors, clean } = useTalkPrefs.getState();
  const t = newTalk();
  return { ...t, line: line ?? t.line, clean: clean ?? t.clean, look: { ...t.look, ...colors } };
}

/** Called when a reel is made. */
export function rememberTalk(p: Project): void {
  if (!p.talk) return;
  const { colorA, colorB, colorBall } = p.talk.look;
  useTalkPrefs.setState({ line: p.talk.line, ...(p.talk.clean !== undefined && { clean: p.talk.clean }), colors: { colorA, colorB, colorBall } });
}
