"use client";
import { AlertTriangle, Check, Film, Image as ImageIcon, Music2, Star } from "lucide-react";
import { useState, type ReactNode } from "react";
import { fileUrl } from "@/lib/client/api";
import { formatTime } from "@/lib/engine/formats";
import type { Asset } from "@/lib/engine/types";
import { cn, Spinner, Tip } from "@/components/ui";

export const KIND_ICON = { image: ImageIcon, video: Film, audio: Music2 } as const;
export const KIND_COLOR = { image: "var(--color-image)", video: "var(--color-video)", audio: "var(--color-audio)" } as const;

/** Thumbnail tile. Hovering a video scrubs through its filmstrip. */
export function AssetTile({
  asset,
  selected,
  onSelectToggle,
  actions,
  badge,
  className,
  draggable,
  onDragStart,
  onClick,
  dim,
  extra,
}: {
  asset: Asset;
  selected?: boolean;
  onSelectToggle?: () => void;
  actions?: ReactNode;
  badge?: ReactNode;
  className?: string;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  dim?: boolean;
  /** Shown at the right of the name row (e.g. the 1×/2×/3× counter). */
  extra?: ReactNode;
}) {
  const [scrub, setScrub] = useState<number | null>(null);
  const Icon = KIND_ICON[asset.kind];
  const frames = asset.filmstripFrames ?? 10;
  const score = asset.score?.overall;
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden rounded-lg border bg-panel-2 transition-colors",
        selected ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-2",
        dim && "opacity-40",
        className,
      )}
    >
      <div
        className="relative aspect-square overflow-hidden bg-black/40"
        onPointerMove={(e) => {
          if (asset.kind !== "video" || !asset.files.filmstrip) return;
          const r = e.currentTarget.getBoundingClientRect();
          setScrub(Math.min(frames - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * frames))));
        }}
        onPointerLeave={() => setScrub(null)}
      >
        {asset.kind === "audio" ? (
          <div className="flex h-full items-center justify-center bg-gradient-to-br from-[#0d2a22] to-panel-2">
            <Music2 size={30} className="text-audio" />
          </div>
        ) : scrub !== null && asset.files.filmstrip ? (
          <div
            className="h-full w-full bg-cover"
            style={{
              backgroundImage: `url(${fileUrl(asset.files.filmstrip)})`,
              backgroundSize: `${frames * 100}% 100%`,
              backgroundPosition: `${(scrub / Math.max(1, frames - 1)) * 100}% 0`,
            }}
          />
        ) : asset.files.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl(asset.files.thumb)} alt="" draggable={false} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center text-faint">
            <Icon size={26} />
          </div>
        )}
        {asset.status === "processing" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-xs text-white/80">
            <Spinner />
            Processing…
          </div>
        )}
        {asset.status === "error" && (
          <Tip label={asset.error || "Could not process this file"}>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-bad/25 p-2 text-center text-[11px] text-white">
              <AlertTriangle size={18} />
              Unsupported or corrupt
            </div>
          </Tip>
        )}
        <div className="absolute left-1.5 top-1.5 flex gap-1">
          <span className="grid h-5 w-5 place-items-center rounded bg-black/60 backdrop-blur" style={{ color: KIND_COLOR[asset.kind] }}>
            <Icon size={12} />
          </span>
          {badge}
        </div>
        {asset.duration ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1 text-[10px] tabular-nums text-white">{formatTime(asset.duration)}</span> : null}
        {score !== undefined && score >= 0.7 && asset.kind !== "audio" && (
          <Tip label="High quality shot — likely used on drops">
            <span className="absolute bottom-1.5 left-1.5 grid h-5 w-5 place-items-center rounded bg-black/60 text-beat">
              <Star size={11} fill="currentColor" />
            </span>
          </Tip>
        )}
        {onSelectToggle && (
          <button
            type="button"
            aria-label={selected ? "Deselect" : "Select"}
            onClick={(e) => {
              e.stopPropagation();
              onSelectToggle();
            }}
            className={cn(
              "absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded border transition-opacity",
              selected ? "border-accent bg-accent text-white" : "border-white/60 bg-black/40 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100",
            )}
          >
            {selected && <Check size={12} strokeWidth={3} />}
          </button>
        )}
        {actions && <div className="absolute bottom-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:bottom-auto pointer-coarse:top-8 pointer-coarse:opacity-100">{actions}</div>}
      </div>
      {extra ? (
        <div className="flex items-center gap-1 py-1 pl-2 pr-1">
          <span className="min-w-0 flex-1 truncate text-[11px] text-fg/85" title={asset.name}>
            {asset.name}
          </span>
          {extra}
        </div>
      ) : (
        <div className="truncate px-2 py-1.5 text-[11px] text-fg/85" title={asset.name}>
          {asset.name}
        </div>
      )}
    </div>
  );
}
