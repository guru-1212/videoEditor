"use client";
import { Download, Folder, FolderInput, FolderPlus, Inbox, Layers, Music2, Pencil, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fileUrl, uploadFile } from "@/lib/client/api";
import { extractAudio } from "@/lib/client/extract-audio";
import { LOCAL_MODE } from "@/lib/local/mode";
import { ACCEPT, FORMATS, formatBytes } from "@/lib/engine/formats";
import type { Asset, AssetKind } from "@/lib/engine/types";
import { Button, cn, Empty, IconButton, Menu, Progress, Segmented, Spinner, TextInput } from "@/components/ui";
import { AssetTile } from "@/components/library/AssetTile";
import { DropZone } from "@/components/library/DropZone";
import { LinkDownloadDialog } from "@/components/library/LinkDownloadDialog";

type FolderFilter = { kind: "all" } | { kind: "unfiled" } | { kind: "folder"; name: string };
type Up = { id: string; name: string; progress: number; error?: string };

export default function LibraryPage() {
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [filter, setFilter] = useState<FolderFilter>({ kind: "all" });
  const [kind, setKind] = useState<AssetKind | "all">("all");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [uploads, setUploads] = useState<Up[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const dragId = useRef<string | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<Asset | null>(null);

  const reload = useCallback(async () => {
    try {
      const [a, f] = await Promise.all([api.listAssets(), api.folders()]);
      setAssets(a);
      setFolders(f);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);

  // Poll while anything is processing.
  useEffect(() => {
    if (!assets?.some((a) => a.status === "processing")) return;
    const t = setTimeout(() => void reload(), 1200);
    return () => clearTimeout(t);
  }, [assets, reload]);

  const visible = useMemo(() => {
    let list = assets ?? [];
    if (filter.kind === "unfiled") list = list.filter((a) => !a.folder);
    if (filter.kind === "folder") list = list.filter((a) => a.folder === filter.name);
    if (kind !== "all") list = list.filter((a) => a.kind === kind);
    if (q) list = list.filter((a) => a.name.toLowerCase().includes(q.toLowerCase()));
    return list;
  }, [assets, filter, kind, q]);

  const totalSize = useMemo(() => (assets ?? []).reduce((s, a) => s + a.size, 0), [assets]);

  const upload = (files: File[], replace?: Asset) => {
    const folder = filter.kind === "folder" ? filter.name : null;
    for (const f of files) {
      const id = Math.random().toString(36).slice(2);
      setUploads((u) => [...u, { id, name: f.name, progress: 0 }]);
      uploadFile(f, { folder, replaceId: replace?.id, onProgress: (p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: p } : x))) })
        .promise.then(() => {
          setUploads((u) => u.filter((x) => x.id !== id));
          void reload();
        })
        .catch((e) => {
          setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: (e as Error).message } : x)));
          setTimeout(() => setUploads((u) => u.filter((x) => x.id !== id)), 8000);
        });
    }
  };

  /** A library video's sound, added as a song. */
  const soundOf = async (a: Asset) => {
    const id = Math.random().toString(36).slice(2);
    setUploads((u) => [...u, { id, name: `Sound of ${a.name}`, progress: 0.1 }]);
    try {
      const res = await fetch(fileUrl(a.files.original));
      if (!res.ok) throw new Error("Couldn't open the video");
      const sound = await extractAudio(await res.blob(), a.name);
      setUploads((u) => u.filter((x) => x.id !== id));
      upload([sound]);
    } catch (e) {
      setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: (e as Error).message } : x)));
      setTimeout(() => setUploads((u) => u.filter((x) => x.id !== id)), 8000);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      alert((e as Error).message);
    }
    void reload();
  };

  const removeAssets = (ids: string[]) => {
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} file${ids.length > 1 ? "s" : ""}? Projects using them will show a missing-media warning.`)) return;
    void act(async () => {
      for (const id of ids) await api.deleteAsset(id);
      setSelected([]);
    });
  };

  const moveTo = (ids: string[], folder: string | null) => act(async () => {
    for (const id of ids) await api.updateAsset(id, { folder });
  });

  /** Reorder within the current view, keeping everything else in place. */
  const reorder = (fromId: string, toId: string) => {
    if (!assets || fromId === toId) return;
    const view = visible.map((a) => a.id);
    const from = view.indexOf(fromId);
    const to = view.indexOf(toId);
    if (from < 0 || to < 0) return;
    view.splice(to, 0, view.splice(from, 1)[0]);
    const inView = new Set(view);
    let k = 0;
    const all = assets.map((a) => (inView.has(a.id) ? view[k++] : a.id));
    const byId = new Map(assets.map((a) => [a.id, a]));
    setAssets(all.map((id) => byId.get(id)!));
    void api.reorderAssets(all).catch((e) => alert((e as Error).message));
  };

  const folderBtn = (f: FolderFilter, label: string, icon: React.ReactNode, count: number) => {
    const active = JSON.stringify(f) === JSON.stringify(filter);
    return (
      <button
        key={label}
        onClick={() => setFilter(f)}
        onDragOver={(e) => f.kind !== "all" && dragId.current && e.preventDefault()}
        onDrop={() => {
          if (!dragId.current || f.kind === "all") return;
          const ids = selected.includes(dragId.current) ? selected : [dragId.current];
          void moveTo(ids, f.kind === "folder" ? f.name : null);
        }}
        className={cn(
          "flex w-auto shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors md:w-full",
          active ? "bg-accent-soft text-fg" : "text-muted hover:bg-panel-3 hover:text-fg",
        )}
      >
        {icon}
        <span className="flex-1 truncate text-left">{label}</span>
        <span className="text-[11px] text-faint">{count}</span>
      </button>
    );
  };

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line p-2 md:block md:w-56 md:space-y-1 md:overflow-visible md:border-b-0 md:border-r md:p-3">
        <p className="hidden px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-faint md:block">Library</p>
        {folderBtn({ kind: "all" }, "All media", <Layers size={15} />, assets?.length ?? 0)}
        {folderBtn({ kind: "unfiled" }, "Unfiled", <Inbox size={15} />, assets?.filter((a) => !a.folder).length ?? 0)}
        <div className="flex shrink-0 items-center justify-between md:px-3 md:pb-1 md:pt-4">
          <p className="hidden text-[11px] md:block font-semibold uppercase tracking-wider text-faint">Folders</p>
          <IconButton
            label="New folder"
            size="sm"
            onClick={() => {
              const name = prompt("Folder name");
              if (name?.trim()) void api.addFolder(name.trim()).then(setFolders).catch((e) => alert(e.message));
            }}
          >
            <FolderPlus size={14} />
          </IconButton>
        </div>
        {folders.length === 0 && <p className="hidden px-3 text-xs text-faint md:block">Create folders to organise shoots. Drag files onto a folder to move them.</p>}
        {folders.map((f) => (
          <div key={f} className="group relative">
            {folderBtn({ kind: "folder", name: f }, f, <Folder size={15} />, assets?.filter((a) => a.folder === f).length ?? 0)}
            <button
              aria-label={`Delete folder ${f}`}
              onClick={() => {
                if (!confirm(`Delete folder "${f}"? Files inside move to Unfiled.`)) return;
                void api.deleteFolder(f).then((list) => {
                  setFolders(list);
                  if (filter.kind === "folder" && filter.name === f) setFilter({ kind: "all" });
                  void reload();
                });
              }}
              className="absolute right-8 top-1/2 hidden -translate-y-1/2 rounded p-0.5 text-faint hover:text-bad group-hover:block"
            >
              <X size={13} />
            </button>
          </div>
        ))}
        <p className="hidden px-3 pt-6 text-[11px] text-faint md:block">{formatBytes(totalSize)} stored locally</p>
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur md:px-6 md:py-4">
          <h1 className="mr-auto text-xl font-bold tracking-tight">
            {filter.kind === "all" ? "All media" : filter.kind === "unfiled" ? "Unfiled" : filter.name}
          </h1>
          <div className="relative w-full sm:w-52">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-8" />
          </div>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All" },
              { value: "image", label: "Photos" },
              { value: "video", label: "Videos" },
              { value: "audio", label: "Music" },
            ]}
          />
        </div>

        <div className="space-y-5 p-4 md:p-6">
          {error && <p className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}
          {LOCAL_MODE && (
            <Button className="w-full sm:w-auto" icon={<Download size={16} />} onClick={() => setLinkOpen(true)} data-testid="open-link-download">
              Download a reel from a link
            </Button>
          )}
          <DropZone
            onFiles={(f) => upload(f)}
            title="Drop photos, videos or music — or click to browse"
            hint={`${FORMATS.image.label} · ${FORMATS.video.label} · ${FORMATS.audio.label}`}
            compact
          />
          {uploads.length > 0 && (
            <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
              {uploads.map((u) => (
                <div key={u.id} className="flex items-center gap-3 text-xs">
                  <span className="w-48 truncate">{u.name}</span>
                  {u.error ? <span className="text-bad">{u.error}</span> : <Progress value={u.progress} className="flex-1" />}
                  {!u.error && <span className="w-10 text-right tabular-nums text-muted">{Math.round(u.progress * 100)}%</span>}
                </div>
              ))}
            </div>
          )}

          {selected.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2 text-sm">
              <span className="mr-auto font-medium">{selected.length} selected</span>
              <Menu
                trigger={
                  <Button size="sm" icon={<FolderInput size={14} />}>
                    Move to…
                  </Button>
                }
                items={[{ label: "Unfiled", onSelect: () => void moveTo(selected, null) }, ...folders.map((f) => ({ label: f, onSelect: () => void moveTo(selected, f) }))]}
              />
              <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => removeAssets(selected)}>
                Delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                Clear
              </Button>
            </div>
          )}

          {!assets && !error && (
            <div className="flex h-40 items-center justify-center text-muted">
              <Spinner />
            </div>
          )}
          {assets && visible.length === 0 && <Empty title="Nothing here yet">Upload files above, or drag them anywhere on this area.</Empty>}

          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            {visible.map((a) => (
              <div
                key={a.id}
                onDragOver={(e) => dragId.current && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId.current) reorder(dragId.current, a.id);
                  dragId.current = null;
                }}
              >
                {renaming === a.id ? (
                  <div className="rounded-lg border border-accent bg-panel-2 p-2">
                    <TextInput
                      autoFocus
                      defaultValue={a.name}
                      onBlur={(e) => {
                        setRenaming(null);
                        const v = e.target.value.trim();
                        if (v && v !== a.name) void act(() => api.updateAsset(a.id, { name: v }));
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") setRenaming(null);
                      }}
                    />
                  </div>
                ) : (
                  <AssetTile
                    asset={a}
                    draggable
                    onDragStart={(e) => {
                      dragId.current = a.id;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", a.id);
                    }}
                    selected={selected.includes(a.id)}
                    onSelectToggle={() => setSelected((s) => (s.includes(a.id) ? s.filter((x) => x !== a.id) : [...s, a.id]))}
                    actions={
                      <Menu
                        align="end"
                        trigger={
                          <button className="rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white hover:bg-black" onClick={(e) => e.stopPropagation()}>
                            •••
                          </button>
                        }
                        items={[
                          { label: "Rename", icon: <Pencil size={14} />, onSelect: () => setRenaming(a.id) },
                          {
                            label: "Replace file…",
                            icon: <RefreshCw size={14} />,
                            hint: "Keeps its place in every project",
                            onSelect: () => {
                              replaceTarget.current = a;
                              if (replaceInput.current) {
                                replaceInput.current.accept = a.kind === "audio" ? ACCEPT.audio : FORMATS[a.kind].exts.map((x) => `.${x}`).join(",");
                                replaceInput.current.click();
                              }
                            },
                          },
                          ...(a.kind === "video" && a.status === "ready"
                            ? [{ label: "Use its sound as a song", icon: <Music2 size={14} />, hint: "Adds the sound to Music", onSelect: () => void soundOf(a) }]
                            : []),
                          { label: "Move to Unfiled", icon: <FolderInput size={14} />, onSelect: () => void moveTo([a.id], null), disabled: !a.folder },
                          ...folders.filter((f) => f !== a.folder).map((f) => ({ label: `Move to ${f}`, icon: <Folder size={14} />, onSelect: () => void moveTo([a.id], f) })),
                          { separator: true, label: "" },
                          { label: "Delete", icon: <Trash2 size={14} />, danger: true, onSelect: () => removeAssets([a.id]) },
                        ]}
                      />
                    }
                  />
                )}
              </div>
            ))}
          </div>
          {visible.length > 1 && <p className="text-center text-[11px] text-faint">Tip: drag tiles to reorder — “Library order” in the generator follows this order.</p>}
        </div>
      </div>
      <LinkDownloadDialog open={linkOpen} onOpenChange={setLinkOpen} onAdded={() => void reload()} />
      <input
        ref={replaceInput}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replaceTarget.current) upload([f], replaceTarget.current);
          e.target.value = "";
        }}
      />
    </div>
  );
}
