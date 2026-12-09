"use client";
import { useSyncExternalStore } from "react";

/** Phones and small tablets in portrait: the editor switches to its stacked, tabbed layout. */
export const MOBILE_QUERY = "(max-width: 767px)";

const subscribers = new Map<string, (cb: () => void) => () => void>();

function subscribeTo(query: string) {
  let sub = subscribers.get(query);
  if (!sub) {
    sub = (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    };
    subscribers.set(query, sub);
  }
  return sub;
}

/** Live `matchMedia` result; `serverValue` is used during SSR and hydration. */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    subscribeTo(query),
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

export const useIsMobile = () => useMediaQuery(MOBILE_QUERY);
/** Touch-first device (finger instead of mouse): bigger hit targets, no hover-only UI. */
export const useCoarsePointer = () => useMediaQuery("(pointer: coarse)");
