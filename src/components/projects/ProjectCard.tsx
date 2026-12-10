"use client";
import { Copy, Film, HardDriveDownload, MoreHorizontal, Music2, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { editorHref } from "@/lib/local/mode";
import { formatTime } from "@/lib/engine/formats";
import { STYLES } from "@/lib/engine/styles";
import type { ProjectSummary, StyleId } from "@/lib/engine/types";
import { Badge, cn, IconButton, Menu, TextInput } from "@/components/ui";

export function timeAgo(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

const ASPECT_CLASS: Record<string, string> = { "9:16": "aspect-[9/16]", "16:9": "aspect-video", "1:1": "aspect-square", "4:5": "aspect-[4/5]" };

export function ProjectCard({
  p,
  onRename,
  onDuplicate,
  onDelete,
  onBackup,
}: {
  p: ProjectSummary;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Phone build: save the project with its media to one backup file. */
  onBackup?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const style = p.styleId && p.styleId in STYLES ? STYLES[p.styleId as StyleId] : null;
  return (
    <div className="group relative overflow-hidden rounded-xl border border-line bg-panel transition-colors hover:border-line-2">
      <Link href={editorHref(p.id)} className="block">
        <div className="relative flex aspect-[4/5] items-center justify-center overflow-hidden bg-panel-2">
          {p.thumb ? (
            <div className={cn("h-full max-w-full overflow-hidden", ASPECT_CLASS[p.aspectRatio] ?? "aspect-[9/16]")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(p.thumb)} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
            </div>
          ) : (
            <Film size={34} className="text-faint" />
          )}
          <div className="absolute left-2 top-2 flex gap-1">
            <Badge className="bg-black/60 text-white/90 backdrop-blur">{p.aspectRatio}</Badge>
            {p.duration > 0 && <Badge className="bg-black/60 text-white/90 backdrop-blur">{formatTime(p.duration)}</Badge>}
          </div>
        </div>
      </Link>
      <div className="flex items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <TextInput
              autoFocus
              defaultValue={p.name}
              onBlur={(e) => {
                setEditing(false);
                if (e.target.value.trim() && e.target.value !== p.name) onRename(e.target.value.trim());
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setEditing(false);
              }}
            />
          ) : (
            <Link href={editorHref(p.id)} className="block truncate text-sm font-medium hover:text-accent-2">
              {p.name}
            </Link>
          )}
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
            <span>{timeAgo(p.updatedAt)}</span>
            {style && (
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.accent }} />
                {style.name}
              </span>
            )}
            {p.bpm && (
              <span className="flex items-center gap-0.5">
                <Music2 size={10} />
                {Math.round(p.bpm)}
              </span>
            )}
          </div>
        </div>
        <Menu
          align="end"
          trigger={
            <IconButton label="More" size="sm">
              <MoreHorizontal size={15} />
            </IconButton>
          }
          items={[
            { label: "Rename", icon: <Pencil size={14} />, onSelect: () => setEditing(true) },
            { label: "Duplicate", icon: <Copy size={14} />, onSelect: onDuplicate },
            ...(onBackup ? [{ label: "Back up to phone", icon: <HardDriveDownload size={14} />, onSelect: onBackup }] : []),
            { separator: true, label: "" },
            { label: "Delete", icon: <Trash2 size={14} />, danger: true, onSelect: onDelete },
          ]}
        />
      </div>
    </div>
  );
}
