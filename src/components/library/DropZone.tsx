"use client";
import { UploadCloud } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ACCEPT } from "@/lib/engine/formats";
import { cn } from "@/components/ui";

/** Click-or-drop file picker. `accept` defaults to every supported format. */
export function DropZone({
  onFiles,
  accept = ACCEPT.all,
  multiple = true,
  title = "Drop files here or click to browse",
  hint,
  className,
  compact,
  children,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  title?: ReactNode;
  hint?: ReactNode;
  className?: string;
  compact?: boolean;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed text-center transition-colors",
        compact ? "px-3 py-4" : "px-6 py-10",
        over ? "border-accent bg-accent-soft" : "border-line-2 hover:border-accent/60 hover:bg-panel-2",
        className,
      )}
    >
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={accept}
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
      {children ?? (
        <>
          <UploadCloud size={compact ? 20 : 30} className={over ? "text-accent-2" : "text-muted"} />
          <p className={cn("font-medium", compact ? "text-xs" : "text-sm")}>{title}</p>
          {hint && <p className="text-[11px] text-faint">{hint}</p>}
        </>
      )}
    </div>
  );
}
