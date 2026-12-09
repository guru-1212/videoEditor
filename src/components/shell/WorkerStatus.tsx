"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { cn, Tip } from "@/components/ui";

/** Shows whether the background worker (uploads, beat analysis, export) is running. */
export function WorkerStatus({ compact }: { compact?: boolean }) {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const check = () =>
      api
        .health()
        .then((h) => alive && setOnline(h.workerOnline))
        .catch(() => alive && setOnline(false));
    check();
    const t = setInterval(check, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const label =
    online === null ? "Checking worker…" : online ? "Worker online — uploads, analysis and exports run in the background" : "Worker offline — start it with `npm run dev` (or `npm run worker`)";
  return (
    <Tip label={label} side="right">
      <div className={cn("flex items-center gap-2 text-xs text-muted", compact && "justify-center")}>
        <span className={cn("h-2 w-2 shrink-0 rounded-full", online === null ? "bg-faint" : online ? "bg-ok shadow-[0_0_8px] shadow-ok/60" : "bg-bad animate-pulse-soft")} />
        {!compact && <span>{online === null ? "Checking…" : online ? "Worker online" : "Worker offline"}</span>}
      </div>
    </Tip>
  );
}
