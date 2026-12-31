import { Download } from "lucide-react";
import { LATEST_APK_URL } from "@/lib/client/app-update";
import { cn } from "@/components/ui";

/** One tap opens Chrome and downloads the newest app. The link is always the same one. */
export function DownloadLatest({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <a
      href={LATEST_APK_URL}
      rel="noopener noreferrer"
      aria-label="Download the latest version"
      title="Download the latest version"
      data-download-latest
      className={cn(
        "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold",
        compact ? "min-w-8 bg-accent-soft px-2 text-accent-2 active:bg-panel-3" : "bg-accent px-3 text-white",
        className,
      )}
    >
      <Download size={15} />
      {compact ? <span className="hidden min-[420px]:inline">Latest</span> : "Download latest version"}
    </a>
  );
}
