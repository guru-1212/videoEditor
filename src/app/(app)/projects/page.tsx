"use client";
import { Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createReel } from "@/lib/client/actions";
import { Button, Empty, Segmented, Spinner, TextInput } from "@/components/ui";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { useProjects } from "@/components/projects/useProjects";

export default function ProjectsPage() {
  const router = useRouter();
  const { projects, error, rename, duplicate, remove } = useProjects();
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
        <div className="flex items-center gap-3">
          <div className="relative w-60">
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
          <ProjectCard key={p.id} p={p} onRename={(n) => rename(p.id, n)} onDuplicate={() => duplicate(p.id)} onDelete={() => remove(p.id, p.name)} />
        ))}
      </div>
    </div>
  );
}
