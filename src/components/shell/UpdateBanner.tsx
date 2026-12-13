"use client";
import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { checkForUpdate, isSkipped, skipUpdate, type AppUpdate } from "@/lib/client/app-update";
import { APP_VERSION } from "@/components/shell/Sidebar";

/** A slim bar when a newer APK is on the Releases page. Silent offline and in dev builds. */
export function UpdateBanner() {
  const [update, setUpdate] = useState<AppUpdate | null>(null);

  useEffect(() => {
    let alive = true;
    checkForUpdate(APP_VERSION)
      .then((u) => alive && setUpdate(u && !isSkipped(u) ? u : null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!update) return null;
  return (
    <div data-testid="update-banner" className="flex items-center gap-3 border-b border-line bg-accent/10 px-4 py-2 text-sm">
      <Download size={16} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1">
        <b>Version {update.version}</b> is ready. Install it over this one: your reels stay.
      </span>
      <a
        href={update.url}
        rel="noopener noreferrer"
        className="inline-flex h-8 shrink-0 items-center rounded-lg bg-accent px-3 text-xs font-semibold text-white"
      >
        Update
      </a>
      <button
        type="button"
        aria-label="Later"
        title="Later"
        onClick={() => {
          skipUpdate(update);
          setUpdate(null);
        }}
        className="shrink-0 rounded p-1 text-muted hover:text-fg"
      >
        <X size={16} />
      </button>
    </div>
  );
}
