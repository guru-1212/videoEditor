"use client";
/** A small sign over the picture while the first version of a 3D name, or a figure, is being made. */
import { Loader2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { making, nothingMade, watchMaking } from "@/lib/client/steps-3d/making";

export function MakingName() {
  const { name, toys } = useSyncExternalStore(watchMaking, making, nothingMade);
  if (!name) return null;
  return (
    <p role="status" data-making-name className="pointer-events-none absolute inset-x-0 top-[14%] z-10 mx-auto flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-black/65 px-2.5 py-1.5 text-[11px] font-medium leading-none text-white">
      <Loader2 size={12} className="shrink-0 animate-spin" />
      {toys ? "Making the figures…" : "Making your name…"}
    </p>
  );
}
