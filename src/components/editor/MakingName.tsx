"use client";
/** A small sign over the picture while the first version of a 3D name, or a figure, is being made, or when there is no connection to load it. */
import { Loader2, WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { making, nothingMade, watchMaking } from "@/lib/client/steps-3d/making";

export function MakingName() {
  const { name, toys, missing } = useSyncExternalStore(watchMaking, making, nothingMade);
  if (!name && !missing) return null;
  return (
    <p role="status" data-making-name={missing ? "missing" : ""} className="pointer-events-none absolute inset-x-0 top-[14%] z-10 mx-auto flex w-fit max-w-[calc(100%-0.5rem)] items-center gap-1.5 rounded-2xl bg-black/65 px-2.5 py-1.5 text-[11px] font-medium leading-tight text-white">
      {missing ? <WifiOff size={12} className="shrink-0" /> : <Loader2 size={12} className="shrink-0 animate-spin" />}
      {missing ? "Could not load the figure. Trying again…" : toys ? "Making the figures…" : "Making your name…"}
    </p>
  );
}
