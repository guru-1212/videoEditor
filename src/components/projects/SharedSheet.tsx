"use client";
/**
 * Shown on the home page when photos/videos were shared to the app from the gallery
 * (?shared=<batch>): make a new reel with them, or add them to a project.
 */
import { FolderPlus, ImageIcon, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createReel } from "@/lib/client/actions";
import { cleanupShared, describeShared, forgetSharedInUrl, sharedIdFromUrl, waitForShared, withShared, type SharedStatus } from "@/lib/client/shared-media";
import type { ProjectSummary } from "@/lib/engine/types";
import { editorHref } from "@/lib/local/mode";
import { Button, Modal, Progress, Spinner } from "@/components/ui";

export function SharedSheet({ projects }: { projects: ProjectSummary[] | null }) {
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [st, setSt] = useState<SharedStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const got = sharedIdFromUrl();
    if (!got) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      setId(got);
      void waitForShared(got, setSt, stop.signal).catch(() => {});
    }, 0);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, []);

  if (!id) return null;
  // Once chosen or cancelled, out of the address: Back or a reload must not offer them again.
  const close = () => {
    forgetSharedInUrl();
    cleanupShared(id);
    setId(null);
  };
  const go = async (key: string, href: () => Promise<string> | string) => {
    setBusy(key);
    try {
      const to = withShared(await href(), id);
      forgetSharedInUrl();
      // The editor imports them (and deletes the copies) once the project is open.
      router.push(to);
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  };
  const ready = st?.status === "done";
  const recent = (projects ?? []).slice(0, 6);
  const shown = st?.files.slice(0, 8) ?? [];

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !busy && close()}
      title={st?.status === "error" ? "Couldn't add these" : "Make a reel with these"}
      description={ready ? `${describeShared(st.files)} from your gallery${st.skipped ? ` (${st.skipped} other file${st.skipped === 1 ? "" : "s"} left out)` : ""}` : undefined}
      className="w-[min(460px,94vw)]"
    >
      <div className="space-y-4 p-4" data-shared-sheet={st?.status ?? "copying"}>
        {!st || st.status === "copying" ? (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm text-muted">
              <Spinner className="h-4 w-4" /> Getting the files from the gallery… {st ? `${st.copied} of ${st.total}` : ""}
            </p>
            <Progress value={st && st.total ? st.copied / st.total : 0} />
          </div>
        ) : st.status === "error" ? (
          <div className="space-y-3">
            <p className="text-sm text-bad">{st.message || "Couldn't get the shared files."}</p>
            <Button className="w-full" onClick={close}>
              Close
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-1.5" data-shared-thumbs>
              {shown.map((f) =>
                f.mime.startsWith("video/") ? (
                  <video key={f.path} src={`${f.path}#t=0.1`} muted playsInline preload="metadata" className="aspect-square w-full rounded-md bg-black object-cover" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={f.path} src={f.path} alt="" className="aspect-square w-full rounded-md bg-black object-cover" />
                ),
              )}
              {st.files.length > shown.length && (
                <div className="grid aspect-square place-items-center rounded-md bg-panel-3 text-sm text-muted">+{st.files.length - shown.length}</div>
              )}
            </div>
            <Button variant="primary" size="lg" className="w-full" disabled={!!busy} onClick={() => go("new", () => createReel())} icon={busy === "new" ? <Spinner /> : <Sparkles size={17} />} data-shared-new>
              Make a new reel
            </Button>
            {recent.length > 0 && (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">
                  <FolderPlus size={12} /> Or add to a project
                </p>
                {recent.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!!busy}
                    onClick={() => go(p.id, () => editorHref(p.id))}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-left text-sm hover:border-accent/60 disabled:opacity-50"
                    data-shared-project={p.id}
                  >
                    {busy === p.id ? <Spinner className="h-4 w-4" /> : <ImageIcon size={15} className="text-muted" />}
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="text-[11px] text-faint">{p.clipCount} clips</span>
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="w-full text-center text-xs text-muted underline" onClick={close} disabled={!!busy}>
              Cancel
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
