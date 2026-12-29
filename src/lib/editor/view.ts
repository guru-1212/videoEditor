"use client";
import { create } from "zustand";

/** How the preview is shown and heard on this screen: never saved with the reel. */
export const useView = create<{
  /** "Before" is held: the reel without looks, lights and effects. */
  before: boolean;
  muted: boolean;
  volume: number;
}>()(() => ({ before: false, muted: false, volume: 1 }));
