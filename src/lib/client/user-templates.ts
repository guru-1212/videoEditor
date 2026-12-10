"use client";
/**
 * "My templates": templates the user made from a reference reel. Kept in this browser / phone
 * (localStorage), apart from the built-in templates, and registered with the style lookup
 * (setUserStyles) so pickers and previews find them by id. Each project that uses one keeps its
 * own copy too (StyleSettings.custom), so deleting a template never breaks a reel.
 */
import { nanoid } from "nanoid";
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ReferenceReport } from "@/lib/engine/reference";
import { setUserStyles, type StylePreset } from "@/lib/engine/styles";
import type { UserStyleId } from "@/lib/engine/types";

export interface UserTemplate {
  preset: StylePreset & { id: UserStyleId };
  createdAt: string;
  /** Where it was made from: the link, or the video file's name. */
  source: { kind: "link" | "video"; label: string };
  /** A small frame of the reference (JPEG data URL). */
  thumb: string | null;
  report: ReferenceReport;
}

interface UserTemplatesState {
  templates: UserTemplate[];
  add: (t: UserTemplate) => void;
  rename: (id: string, name: string) => void;
  /** Follow the reference cut for cut, or only its feel. */
  setExact: (id: string, exact: boolean) => void;
  remove: (id: string) => void;
}

/** Can this template copy its reference exactly (made since exact copies came in)? */
export const canBeExact = (p: StylePreset) => !!(p.cues || p.recipe?.pattern);

export const newUserStyleId = (): UserStyleId => `my-${nanoid(10)}`;

export const useUserTemplates = create<UserTemplatesState>()(
  persist(
    (set) => ({
      templates: [],
      add: (t) => set((s) => ({ templates: [t, ...s.templates.filter((x) => x.preset.id !== t.preset.id)] })),
      rename: (id, name) =>
        set((s) => ({ templates: s.templates.map((t) => (t.preset.id === id ? { ...t, preset: { ...t.preset, name: name.trim() || t.preset.name } } : t)) })),
      setExact: (id, exact) => set((s) => ({ templates: s.templates.map((t) => (t.preset.id === id ? { ...t, preset: { ...t.preset, exact } } : t)) })),
      remove: (id) => set((s) => ({ templates: s.templates.filter((t) => t.preset.id !== id) })),
    }),
    { name: "reel-my-templates", version: 1 },
  ),
);

const NONE: UserTemplate[] = [];
/** The saved templates; none while the page is pre-rendered (they live in this browser). */
export function useMyTemplates(): UserTemplate[] {
  return useSyncExternalStore(useUserTemplates.subscribe, () => useUserTemplates.getState().templates, () => NONE);
}

// Keep the style lookup in step with what's saved.
const sync = (list: UserTemplate[]) => setUserStyles(list.map((t) => t.preset));
sync(useUserTemplates.getState().templates);
useUserTemplates.subscribe((s) => sync(s.templates));
