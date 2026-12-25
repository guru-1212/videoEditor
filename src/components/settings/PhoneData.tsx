"use client";
import { ArchiveRestore, DatabaseBackup, Download, Gauge, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReadyCopyStatus } from "@/lib/local/ready-copy";
import { checkForUpdate, RELEASES_URL, type AppUpdate } from "@/lib/client/app-update";
import { APP_VERSION } from "@/components/shell/Sidebar";
import { Button, Progress, Section } from "@/components/ui";

type Task = { text: string; progress: number | null; done?: boolean; error?: boolean };

/** Settings in the phone app: check for a new version, and back up / restore everything. */
export function PhoneData() {
  return (
    <>
      <UpdatesSection />
      <ReadyCopiesSection />
      <DataSection />
    </>
  );
}

function UpdatesSection() {
  const [state, setState] = useState<{ checking: boolean; update?: AppUpdate | null; error?: string }>({ checking: false });
  const check = async () => {
    setState({ checking: true });
    try {
      setState({ checking: false, update: await checkForUpdate(APP_VERSION, true) });
    } catch (e) {
      setState({ checking: false, error: (e as Error).message });
    }
  };

  return (
    <Section title="App updates">
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          You have <b className="text-fg">v{APP_VERSION}</b>. A new version installs over this one and keeps your reels, library and templates: just tap
          “Update” when Android asks.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon={<RefreshCw size={14} className={state.checking ? "animate-spin" : ""} />} disabled={state.checking} onClick={() => void check()} data-testid="check-update">
            Check for updates
          </Button>
          {state.update && (
            <a href={state.update.url} className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-xs font-semibold text-white" data-testid="get-update">
              <Download size={14} /> Get v{state.update.version}
            </a>
          )}
        </div>
        {state.update === null && <p className="text-xs text-ok">You have the newest version.</p>}
        {state.error && (
          <p className="text-xs text-bad">
            Couldn’t check ({state.error}). Are you online? The versions are also on{" "}
            <a href={RELEASES_URL} className="underline">
              the Releases page
            </a>
            .
          </p>
        )}
      </div>
    </Section>
  );
}

/** Ready copies: 1440p copies of 4K videos in the phone's memory, so exports read less. */
function ReadyCopiesSection() {
  const [on, setOn] = useState(true);
  const [totals, setTotals] = useState<{ count: number; bytes: number } | null>(null);
  const [status, setStatus] = useState<ReadyCopyStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    let off = () => {};
    void (async () => {
      const { startLocal } = await import("@/lib/local/backend");
      await startLocal();
      const rc = await import("@/lib/local/ready-copy");
      if (!alive) return;
      const refresh = async () => {
        const t = await rc.readyCopyTotals();
        if (!alive) return;
        setTotals(t);
        setStatus(rc.readyCopyStatus());
        setOn(rc.readyCopiesOn());
      };
      off = rc.onReadyCopyChange(() => void refresh());
      await refresh();
    })();
    return () => {
      alive = false;
      off();
    };
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      const rc = await import("@/lib/local/ready-copy");
      await rc.setReadyCopies(!on);
      setOn(rc.readyCopiesOn());
      setTotals(await rc.readyCopyTotals());
      setStatus(rc.readyCopyStatus());
    } finally {
      setBusy(false);
    }
  };

  const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
  return (
    <Section title="Fast export (ready copies)">
      <div className="space-y-3 text-sm" data-ready-copies>
        <p className="text-muted">
          A 4K video gets a smaller 1440p copy in the phone’s memory, made in the background after you add it. The export reads the copy instead
          of the big file, which is much quicker, and it still looks sharp in a 1080p reel. The copies use about 100 MB per minute of video. Your
          original videos are never changed.
        </p>
        {status?.making && (
          <div className="space-y-1">
            <p className="text-xs text-muted">
              Making a ready copy of “{status.making.name}”… {Math.round(status.making.progress * 100)}%{status.waiting ? ` · ${status.waiting} more waiting` : ""}
            </p>
            <Progress value={status.making.progress} />
          </div>
        )}
        <p className="text-xs text-muted" data-ready-totals>
          {!on ? "Off: exports read your original videos." : totals ? (totals.count ? `${totals.count} ready cop${totals.count === 1 ? "y" : "ies"} · ${mb(totals.bytes)}` : "No ready copies yet (only 4K videos get one).") : "…"}
        </p>
        <Button size="sm" icon={<Gauge size={14} />} disabled={busy} onClick={() => void toggle()} data-ready-toggle>
          {on ? "Turn off and delete the copies" : "Turn on"}
        </Button>
      </div>
    </Section>
  );
}

function DataSection() {
  const [task, setTask] = useState<Task | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const working = !!task && !task.done;

  const backup = async () => {
    if (working) return;
    setTask({ text: "Collecting your reels, library and templates…", progress: null });
    try {
      const { createFullBackup } = await import("@/lib/local/full-backup");
      const { saveBlob } = await import("@/lib/local/save");
      const b = await createFullBackup(APP_VERSION);
      const mb = Math.max(1, Math.round(b.blob.size / 1e6));
      const saving = `Saving ${b.files} files (${mb} MB)…`;
      setTask({ text: saving, progress: 0 });
      const msg = await saveBlob(b.blob, b.name, "application/x-tar", (f) => setTask({ text: saving, progress: f }));
      setTask({ text: `${msg}: “${b.name}”. Keep it until you've restored it.`, progress: null, done: true });
    } catch (e) {
      setTask({ text: `Backup failed: ${(e as Error).message}`, progress: null, done: true, error: true });
    }
  };

  const restore = async (file: File) => {
    setTask({ text: "Restoring…", progress: 0 });
    try {
      const { restoreFullBackup } = await import("@/lib/local/full-backup");
      const r = await restoreFullBackup(file, (f) => setTask({ text: "Restoring…", progress: f }));
      setTask({
        text: `Restored ${r.projects} reel${r.projects === 1 ? "" : "s"} and ${r.written} files${r.skipped ? ` (${r.skipped} were already here)` : ""}. Reloading…`,
        progress: null,
        done: true,
      });
      // Templates and settings are read once at start: reload to show them.
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      setTask({ text: `Restore failed: ${(e as Error).message}`, progress: null, done: true, error: true });
    }
  };

  return (
    <Section title="Your data">
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Uninstalling the app deletes everything in it. Before you uninstall (or move to a new phone), save one file with all your reels, library
          photos, videos and songs, templates and settings. Exported videos are already in your gallery and aren’t included.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={<DatabaseBackup size={14} />} disabled={working} onClick={() => void backup()} data-testid="backup-all">
            Back up everything
          </Button>
          <Button size="sm" icon={<ArchiveRestore size={14} />} disabled={working} onClick={() => input.current?.click()} data-testid="restore-all">
            Restore everything
          </Button>
          <input
            ref={input}
            type="file"
            className="hidden"
            data-testid="restore-all-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restore(f);
            }}
          />
        </div>
        {task && (
          <div className="space-y-1.5" data-testid="data-task">
            <p className={task.error ? "text-xs text-bad" : "text-xs text-muted"}>{task.text}</p>
            {!task.done && <Progress value={task.progress ?? 0.3} indeterminate={task.progress === null} />}
          </div>
        )}
      </div>
    </Section>
  );
}
