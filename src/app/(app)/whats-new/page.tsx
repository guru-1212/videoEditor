"use client";
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createReel } from "@/lib/client/actions";
import { api } from "@/lib/client/api";
import { editorHref } from "@/lib/local/mode";
import { allItems, EARLIER, RELEASES, TRY_KEY, type ReleaseItem } from "@/lib/releases";
import { APP_VERSION, markWhatsNewSeen } from "@/components/shell/Sidebar";
import { DownloadLatest } from "@/components/shell/DownloadLatest";
import { Badge, Button, cn, Segmented, Spinner } from "@/components/ui";

type Mark = "ok" | "bad";
const MARKS_KEY = "rs-whatsnew-marks";

function readMarks(): Record<string, Mark> {
  try {
    return JSON.parse(localStorage.getItem(MARKS_KEY) || "{}") as Record<string, Mark>;
  } catch {
    return {};
  }
}

type Filter = "all" | "todo" | "bad";

export default function WhatsNewPage() {
  const router = useRouter();
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [opening, setOpening] = useState<string | null>(null);

  // Marks live in localStorage, which the pre-rendered page can't see: read them after the first paint.
  useEffect(() => {
    const load = () => setMarks(readMarks());
    load();
    markWhatsNewSeen();
  }, []);

  const mark = (id: string, m: Mark) =>
    setMarks((cur) => {
      const next = { ...cur };
      if (next[id] === m) delete next[id];
      else next[id] = m;
      localStorage.setItem(MARKS_KEY, JSON.stringify(next));
      return next;
    });

  const reset = () => {
    if (!confirm("Clear all your ✓ and ✗ marks?")) return;
    localStorage.removeItem(MARKS_KEY);
    setMarks({});
  };

  /** Open the reel you worked on last (one with clips if possible) and point at the feature. */
  const showMe = async (item: ReleaseItem) => {
    if (!item.help) return;
    setOpening(item.id);
    try {
      sessionStorage.setItem(TRY_KEY, item.help);
      const list = await api.listProjects().catch(() => []);
      const recent = [...list].sort((a, b) => (b.clipCount > 0 ? 1 : 0) - (a.clipCount > 0 ? 1 : 0) || b.updatedAt.localeCompare(a.updatedAt))[0];
      router.push(recent ? editorHref(recent.id) : await createReel());
    } catch {
      setOpening(null);
    }
  };

  const items = allItems();
  const done = items.filter((i) => marks[i.id] === "ok").length;
  const bad = items.filter((i) => marks[i.id] === "bad").length;
  const visible = (i: ReleaseItem) => filter === "all" || (filter === "todo" ? !marks[i.id] : marks[i.id] === "bad");

  return (
    <div data-whats-new className="mx-auto max-w-3xl px-4 py-5 md:px-8 md:py-8">
      <h1 className="text-2xl font-bold tracking-tight">What&apos;s new</h1>
      <p className="text-sm text-muted">
        Each update and how to test it. You have <b className="text-fg" data-installed>v{APP_VERSION}</b>. Mark each item ✓ works or ✗ problem; marks stay on this phone.
      </p>
      <DownloadLatest className="mt-3" />

      <div className="sticky top-0 z-10 -mx-4 mt-4 space-y-2 border-b border-line bg-bg/95 px-4 py-2.5 backdrop-blur md:-mx-8 md:px-8">
        <div className="flex items-center gap-2 text-xs">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-3">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
          </div>
          <span data-progress className="shrink-0 text-muted">
            {done}/{items.length} tested{bad ? ` · ${bad} problem${bad > 1 ? "s" : ""}` : ""}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            size="sm"
            className="flex-1"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "todo", label: `Not tested (${items.length - done - bad})` },
              { value: "bad", label: `Problems (${bad})` },
            ]}
          />
          <button type="button" aria-label="Clear marks" title="Clear marks" onClick={reset} className="rounded-md p-1.5 text-faint hover:bg-panel-3 hover:text-fg">
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-5">
        {RELEASES.map((r) => {
          const shown = r.items.filter(visible);
          if (!shown.length) return null;
          const installed = r.version === APP_VERSION;
          return (
            <section key={r.version} data-release={r.version} className="overflow-hidden rounded-xl border border-line bg-panel">
              <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <span className="text-base font-bold">v{r.version}</span>
                {installed && <Badge className="bg-emerald-500/15 text-emerald-400">installed</Badge>}
                <span className="w-full text-xs text-muted">{r.title}</span>
              </header>
              <ul className="divide-y divide-line">
                {shown.map((it) => {
                  const m = marks[it.id];
                  return (
                    <li key={it.id} data-item={it.id} data-mark={m ?? ""} className={cn("px-4 py-3", m === "bad" && "bg-red-500/5")}>
                      <p className="flex items-start gap-2 text-sm font-semibold">
                        {m === "ok" && <Check size={16} className="mt-0.5 shrink-0 text-emerald-400" />}
                        {m === "bad" && <X size={16} className="mt-0.5 shrink-0 text-red-400" />}
                        {it.title}
                      </p>
                      <p className="mt-1 text-xs text-muted">{it.what}</p>
                      <p className="mt-2 text-[11px] font-medium uppercase tracking-wide text-faint">How to test</p>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-fg/90">
                        {it.test.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant={m === "ok" ? "primary" : "outline"}
                          data-mark-ok
                          icon={<Check size={13} />}
                          onClick={() => mark(it.id, "ok")}
                          className={m === "ok" ? "bg-emerald-600 hover:bg-emerald-600" : undefined}
                        >
                          Works
                        </Button>
                        <Button
                          size="sm"
                          variant={m === "bad" ? "primary" : "outline"}
                          data-mark-bad
                          icon={<X size={13} />}
                          onClick={() => mark(it.id, "bad")}
                          className={m === "bad" ? "bg-red-600 hover:bg-red-600" : undefined}
                        >
                          Problem
                        </Button>
                        {it.help && (
                          <Button
                            size="sm"
                            variant="secondary"
                            data-show-me={it.help}
                            disabled={!!opening}
                            icon={opening === it.id ? <Spinner /> : <ArrowRight size={13} />}
                            onClick={() => void showMe(it)}
                            className="ml-auto"
                          >
                            Show me
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

        {filter === "all" && (
          <section className="rounded-xl border border-line bg-panel px-4 py-3">
            <p className="text-sm font-semibold">Earlier</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
              {EARLIER.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </section>
        )}
        {filter !== "all" && RELEASES.every((r) => !r.items.some(visible)) && (
          <p className="py-8 text-center text-sm text-muted">{filter === "bad" ? "No problems marked." : "Everything is tested. 🎉"}</p>
        )}
      </div>
    </div>
  );
}
