"use client";
import { ArchiveRestore, Plus, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { createReel } from "@/lib/client/actions";
import { editorHref, LOCAL_MODE } from "@/lib/local/mode";
import { Button, Empty, Progress, Segmented, Spinner, TextInput } from "@/components/ui";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { useProjects } from "@/components/projects/useProjects";

export default function ProjectsPage() {
  const router = useRouter();
  const { projects, error, rename, duplicate, remove, reload } = useProjects();
  const [task, setTask] = useState<{ text: string; progress: number | null; done?: boolean; error?: boolean } | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const working = !!task && !task.done;

  /** Phone build: the project and all its media in one file, saved to Downloads. */
  const backup = async (id: string, name: string) => {
    if (working) return;
    setTask({ text: `Backing up “${name}”…`, progress: null });
    try {
      const { createBackup } = await import("@/lib/local/backup");
      const { saveBlob } = await import("@/lib/local/save");
      const b = await createBackup(id);
      const mb = Math.max(1, Math.round(b.blob.size / 1e6));
      setTask({ text: `Saving the backup (${mb} MB)…`, progress: 0 });
      const msg = await saveBlob(b.blob, b.name, "application/x-tar", (f) => setTask({ text: `Saving the backup (${mb} MB)…`, progress: f }));
      setTask({ text: `${msg}: “${b.name}”. Open it with “Restore backup” to get this reel back.`, progress: null, done: true });
    } catch (e) {
      setTask({ text: `Backup failed: ${(e as Error).message}`, progress: null, done: true, error: true });
    }
  };

  const restore = async (file: File) => {
    setTask({ text: "Restoring the backup…", progress: 0 });
    try {
      const { restoreBackup } = await import("@/lib/local/backup");
      const r = await restoreBackup(file, (f) => setTask({ text: "Restoring the backup…", progress: f }));
      setTask({ text: `Restored “${r.name}”.`, progress: null, done: true });
      void reload();
      router.push(editorHref(r.id));
    } catch (e) {
      setTask({ text: `Restore failed: ${(e as Error).message}`, progress: null, done: true, error: true });
    }
  };
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"updated" | "created" | "name">("updated");
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const f = (projects ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
    return f.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : sort === "created" ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt),
    );
  }, [projects, q, sort]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Projects</h1>
          <p className="text-sm text-muted">{projects ? `${projects.length} project${projects.length === 1 ? "" : "s"}` : "Loading…"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 max-md:w-full">
          <div className="relative w-60 max-md:w-full">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" className="pl-8" />
          </div>
          <Segmented
            value={sort}
            onChange={setSort}
            options={[
              { value: "updated", label: "Recent" },
              { value: "created", label: "Created" },
              { value: "name", label: "Name" },
            ]}
          />
          {LOCAL_MODE && (
            <>
              <Button icon={<ArchiveRestore size={16} />} disabled={working} onClick={() => restoreInput.current?.click()}>
                Restore backup
              </Button>
              <input
                ref={restoreInput}
                type="file"
                className="hidden"
                data-restore
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void restore(f);
                }}
              />
            </>
          )}
          <Button
            variant="primary"
            icon={busy ? <Spinner /> : <Plus size={16} />}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                router.push(await createReel());
              } catch (e) {
                alert((e as Error).message);
                setBusy(false);
              }
            }}
          >
            New reel
          </Button>
        </div>
      </div>
      {error && <p className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}
      {task && (
        <div className={`mb-5 flex items-start gap-3 rounded-lg border p-3 text-sm ${task.error ? "border-bad/40 bg-bad/10 text-bad" : "border-line bg-panel"}`} data-backup-status>
          {!task.done && <Spinner className="mt-0.5 shrink-0" />}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="break-words">{task.text}</p>
            {task.progress !== null && <Progress value={task.progress} />}
          </div>
          {task.done && (
            <button type="button" aria-label="Dismiss" className="shrink-0 text-muted hover:text-fg" onClick={() => setTask(null)}>
              <X size={15} />
            </button>
          )}
        </div>
      )}
      {!projects && !error && (
        <div className="flex h-40 items-center justify-center text-muted">
          <Spinner />
        </div>
      )}
      {projects && list.length === 0 && (
        <div className="rounded-xl border border-dashed border-line-2">
          <Empty title={q ? "No matching projects" : "No projects yet"}>{q ? "Try a different search." : "Click “New reel” to start."}</Empty>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {list.map((p) => (
          <ProjectCard
            key={p.id}
            p={p}
            onRename={(n) => rename(p.id, n)}
            onDuplicate={() => duplicate(p.id)}
            onDelete={() => remove(p.id, p.name)}
            onBackup={LOCAL_MODE ? () => void backup(p.id, p.name) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
