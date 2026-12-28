"use client";
import { useEditor } from "@/lib/editor/store";
import { cn, Progress } from "@/components/ui";

/** The heading of a guided-setup step. `small`: takes little room on a phone, for steps with a tool that has to fit the screen. */
export function Hero({ icon, title, text, small }: { icon: React.ReactNode; title: string; text: string; small?: boolean }) {
  return (
    <div className={small ? "mb-3 sm:mb-6" : "mb-6"}>
      <div className={cn("mb-3 h-11 w-11 place-items-center rounded-xl bg-accent-soft text-accent-2", small ? "hidden sm:grid" : "grid")}>{icon}</div>
      <h2 className={cn("font-bold tracking-tight", small ? "truncate text-base sm:text-xl" : "text-xl")}>{title}</h2>
      <p className={cn("mt-1 max-w-xl text-muted", small ? "text-xs sm:text-sm" : "text-sm")}>{text}</p>
    </div>
  );
}

/** Files on their way in. */
export function Uploads() {
  const uploads = useEditor((s) => s.uploads);
  if (!uploads.length) return null;
  return (
    <div className="mt-3 space-y-1.5">
      {uploads.map((u) => (
        <div key={u.id} className="flex items-center gap-3 text-xs">
          <span className="w-40 truncate sm:w-48">{u.name}</span>
          {u.error ? <span className="text-bad">{u.error}</span> : <Progress value={u.progress} className="flex-1" />}
        </div>
      ))}
    </div>
  );
}
