"use client";
import { Bell, CalendarClock, Check, ExternalLink, FileVideo, Pencil, RotateCcw, Send, Share2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fileUrl } from "@/lib/client/api";
import {
  howItPosts,
  PLATFORMS,
  platformLabel,
  postingState,
  postsBridge,
  sendsItself,
  sendVideo,
  toLocalInput,
  videoWarnings,
  type Platform,
  type PostingState,
  type ScheduledPost,
  type TargetState,
} from "@/lib/client/posting";
import { Badge, Button, cn, Empty, Field, Segmented, Spinner, TextInput, Toggle } from "@/components/ui";

type Tab = "new" | "list" | "accounts";

interface Reel {
  key: string;
  name: string;
  date: string;
}

interface Video {
  /** Object or file URL, for the preview and to read the bytes. */
  url: string;
  name: string;
}

const card = "rounded-xl border border-line bg-panel p-4";

/** One place to post a reel: write it once, tick the apps, pick a time. */
export function PostScreen() {
  const [tab, setTab] = useState<Tab>("new");
  const [state, setState] = useState<PostingState | null>(null);
  const [inApp, setInApp] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<ScheduledPost | null>(null);
  const [from, setFrom] = useState<string | null>(null);

  const refresh = useCallback(() => setState(postingState()), []);

  useEffect(() => {
    // The page is pre-built without the app around it: look for the app after the first paint.
    const start = () => {
      const q = new URLSearchParams(window.location.search);
      if (q.get("tab") === "list") setTab("list");
      setFrom(q.get("render"));
      setInApp(!!postsBridge());
      refresh();
    };
    start();
    const timer = setInterval(refresh, 2500);
    return () => clearInterval(timer);
  }, [refresh]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-5 md:px-8 md:py-8">
      <h1 className="text-2xl font-bold tracking-tight">Post</h1>
      <p className="mb-4 text-sm text-muted">Send one reel to your apps, now or at a set time.</p>

      {inApp === false && <p className="rounded-xl border border-line bg-panel p-4 text-sm text-muted">Posting works in the Android app.</p>}
      {inApp && state && (
        <>
          <Segmented<Tab>
            className="mb-4 w-full"
            value={tab}
            onChange={setTab}
            options={[
              { value: "new", label: editing ? "Edit post" : "New post" },
              { value: "list", label: `My posts${state.posts.length ? ` (${state.posts.length})` : ""}` },
              { value: "accounts", label: "Accounts" },
            ]}
          />
          {tab === "new" && (
            <Compose
              key={editing?.id ?? "new"}
              state={state}
              editing={editing}
              from={from}
              onDone={() => {
                setEditing(null);
                refresh();
                setTab("list");
              }}
              onCancel={() => {
                setEditing(null);
                setTab("list");
              }}
              onAccounts={() => setTab("accounts")}
            />
          )}
          {tab === "list" && (
            <Posts
              state={state}
              refresh={refresh}
              onEdit={(p) => {
                setEditing(p);
                setTab("new");
              }}
            />
          )}
          {tab === "accounts" && <Accounts state={state} refresh={refresh} />}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Compose({
  state,
  editing,
  from,
  onDone,
  onCancel,
  onAccounts,
}: {
  state: PostingState;
  editing: ScheduledPost | null;
  from: string | null;
  onDone: () => void;
  onCancel: () => void;
  onAccounts: () => void;
}) {
  const [reels, setReels] = useState<Reel[]>([]);
  const [video, setVideo] = useState<Video | null>(null);
  const [info, setInfo] = useState({ duration: 0, width: 0, height: 0 });
  const [title, setTitle] = useState(editing?.title ?? "");
  const [caption, setCaption] = useState(editing?.caption ?? "");
  const [platforms, setPlatforms] = useState<Platform[]>(editing?.targets.map((t) => t.platform) ?? []);
  const [when, setWhen] = useState<"now" | "later">("later");
  const [time, setTime] = useState(() => toLocalInput(editing && editing.at > Date.now() ? editing.at : Date.now() + 60 * 60_000));
  const [earliest] = useState(() => toLocalInput(Date.now()));
  const [kids, setKids] = useState(editing?.madeForKids ?? false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (editing) return;
    let gone = false;
    void (async () => {
      const [jobs, projects] = await Promise.all([api.jobs({ type: "render" }), api.listProjects().catch(() => [])]);
      const list = jobs
        .filter((j) => j.status === "done" && typeof j.result?.file === "string")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6)
        .map((j) => ({ key: String(j.result!.file), name: projects.find((p) => p.id === j.projectId)?.name ?? "Reel", date: new Date(j.createdAt).toLocaleString() }));
      if (gone) return;
      setReels(list);
      const chosen = list.find((r) => r.key === from);
      if (chosen) setVideo({ url: fileUrl(chosen.key), name: chosen.name });
    })().catch(() => {});
    return () => {
      gone = true;
    };
  }, [editing, from]);

  const warnings = useMemo(() => videoWarnings(platforms, info), [platforms, info]);
  const ready = (editing || video) && platforms.length > 0 && progress === null;

  const toggle = (p: Platform) => setPlatforms((list) => (list.includes(p) ? list.filter((x) => x !== p) : [...list, p]));

  const save = async () => {
    setError("");
    const at = when === "now" ? Date.now() : new Date(time).getTime();
    if (when === "later" && !(at > Date.now())) return setError("Pick a time that is still to come.");
    setProgress(0);
    try {
      postsBridge()!.askNotifications();
      let id: string | undefined;
      if (!editing) id = await sendVideo(await (await fetch(video!.url)).blob(), setProgress);
      const problem = postsBridge()!.create(
        JSON.stringify({ title, caption, at, platforms, madeForKids: kids, ...(editing ? { replaces: editing.id } : { video: id }) }),
      );
      if (problem) setError(problem);
      else onDone();
    } catch (e) {
      setError((e as Error).message || "Could not save the post.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-3">
      {!editing && (
        <div className={card}>
          <p className="mb-2 text-xs font-medium text-muted">1. Video</p>
          {reels.length > 0 && (
            <div className="mb-2 space-y-1">
              {reels.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  data-reel
                  onClick={() => setVideo({ url: fileUrl(r.key), name: r.name })}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs",
                    video?.url === fileUrl(r.key) ? "border-accent bg-accent-soft" : "border-line bg-panel-2 text-muted",
                  )}
                >
                  <FileVideo size={14} className="shrink-0" />
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-faint">{r.date}</span>
                </button>
              ))}
            </div>
          )}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-2 px-3 py-2.5 text-xs text-muted">
            <FileVideo size={14} /> Choose a video from the phone
            <input
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setVideo({ url: URL.createObjectURL(f), name: f.name });
              }}
            />
          </label>
          {!reels.length && <p className="mt-2 text-[11px] text-faint">Reels you export appear here.</p>}
          {video && (
            <video
              key={video.url}
              src={video.url}
              controls
              playsInline
              preload="metadata"
              className="mx-auto mt-3 max-h-64 rounded-lg bg-black"
              onLoadedMetadata={(e) => setInfo({ duration: e.currentTarget.duration, width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })}
            />
          )}
        </div>
      )}

      <div className={cn(card, "space-y-3")}>
        <Field label="Title" hint="YouTube and Facebook">
          <TextInput value={title} maxLength={100} placeholder="Reel title" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Caption and hashtags" hint={`${caption.length}/2200`}>
          <textarea
            value={caption}
            maxLength={2200}
            rows={4}
            placeholder="Write something… #reels"
            onChange={(e) => setCaption(e.target.value)}
            className="w-full rounded-md border border-line bg-panel-2 px-2.5 py-2 text-sm text-fg outline-none placeholder:text-faint focus:border-accent"
          />
        </Field>
      </div>

      <div className={card}>
        <p className="mb-2 text-xs font-medium text-muted">2. Send to</p>
        <div className="space-y-1.5">
          {PLATFORMS.map((p) => {
            const on = platforms.includes(p.id);
            return (
              <label key={p.id} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5", on ? "border-accent bg-accent-soft" : "border-line bg-panel-2")}>
                <input type="checkbox" data-platform={p.id} checked={on} onChange={() => toggle(p.id)} className="h-4 w-4 shrink-0 accent-[#7c5cff]" />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{p.label}</span>
                  <span className="block text-[11px] text-faint">{howItPosts(p.id, state.accounts)}</span>
                </span>
              </label>
            );
          })}
        </div>
        {platforms.some((p) => p !== "whatsapp" && !sendsItself(p, state.accounts)) && (
          <button type="button" onClick={onAccounts} className="mt-2 text-xs font-medium text-accent-2">
            Connect accounts so they post by themselves →
          </button>
        )}
        {platforms.includes("youtube") && state.accounts.youtube && (
          <div className="mt-3">
            <Toggle label="Made for kids (YouTube asks)" checked={kids} onChange={setKids} />
          </div>
        )}
        {warnings.map((w) => (
          <p key={w} className="mt-2 rounded-lg bg-warn/10 p-2.5 text-[11px] text-warn">
            {w}
          </p>
        ))}
      </div>

      <div className={cn(card, "space-y-2")}>
        <p className="text-xs font-medium text-muted">3. When</p>
        <Segmented<"now" | "later">
          className="w-full"
          value={when}
          onChange={setWhen}
          options={[
            { value: "now", label: "Now" },
            { value: "later", label: "At a time" },
          ]}
        />
        {when === "later" && (
          <>
            <TextInput type="datetime-local" aria-label="Date and time" value={time} min={earliest} onChange={(e) => setTime(e.target.value)} />
            <p className="text-[11px] text-faint">Your phone&apos;s time ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
          </>
        )}
        {!state.exactAlarms && (
          <Button size="sm" className="w-full" icon={<Bell size={13} />} onClick={() => postsBridge()?.openAlarmSettings()}>
            Allow exact times in phone settings
          </Button>
        )}
      </div>

      {error && <p className="rounded-lg bg-bad/10 p-2.5 text-xs text-bad">{error}</p>}
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        data-save-post
        disabled={!ready}
        icon={progress !== null ? <Spinner /> : when === "now" ? <Send size={16} /> : <CalendarClock size={16} />}
        onClick={() => void save()}
      >
        {progress !== null ? `Saving… ${Math.round(progress * 100)}%` : editing ? "Save changes" : when === "now" ? "Post now" : "Schedule"}
      </Button>
      {editing && (
        <Button variant="ghost" className="w-full" onClick={onCancel}>
          Keep it as it was
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const STATE: Record<TargetState, { label: string; color: string }> = {
  waiting: { label: "Scheduled", color: "#7c5cff" },
  sending: { label: "Uploading", color: "#38bdf8" },
  scheduled: { label: "Scheduled", color: "#7c5cff" },
  posted: { label: "Posted", color: "#22c55e" },
  remind: { label: "Reminder set", color: "#94a3b8" },
  ready: { label: "Send now", color: "#f59e0b" },
  opened: { label: "Opened", color: "#22c55e" },
  failed: { label: "Failed", color: "#ef4444" },
  missed: { label: "Missed", color: "#ef4444" },
};

function Posts({ state, refresh, onEdit }: { state: PostingState; refresh: () => void; onEdit: (p: ScheduledPost) => void }) {
  const [problem, setProblem] = useState("");
  if (!state.posts.length) {
    return (
      <Empty icon={<CalendarClock size={22} />} title="Nothing scheduled">
        Posts you schedule appear here.
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      {!state.notifications && (
        <Button className="w-full" icon={<Bell size={14} />} onClick={() => postsBridge()?.askNotifications()}>
          Allow notifications, to be told when a post is due
        </Button>
      )}
      {(problem || state.error) && <p className="rounded-lg bg-bad/10 p-2.5 text-xs text-bad">{problem || state.error}</p>}
      {state.posts.map((post) => (
        <div key={post.id} className={card} data-post>
          <div className="mb-2 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{post.title || post.caption.split("\n")[0] || "Reel"}</p>
              <p className="text-[11px] text-faint">{new Date(post.at).toLocaleString()}</p>
            </div>
            <Button size="sm" variant="ghost" aria-label="Edit post" icon={<Pencil size={13} />} onClick={() => onEdit(post)} />
            <Button
              size="sm"
              variant="ghost"
              aria-label="Delete post"
              icon={<Trash2 size={13} />}
              onClick={() => {
                if (!confirm("Delete this post? Anything already posted stays posted.")) return;
                postsBridge()?.remove(post.id);
                refresh();
              }}
            />
          </div>
          <div className="space-y-2">
            {post.targets.map((t) => (
              <div key={t.platform} className="rounded-lg bg-panel-2 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{platformLabel(t.platform)}</span>
                  <Badge color={STATE[t.state].color}>{STATE[t.state].label}</Badge>
                  <span className="ml-auto flex gap-1">
                    {(t.state === "ready" || t.state === "remind" || t.state === "opened" || t.state === "failed" || t.state === "missed") && (
                      <Button
                        size="sm"
                        variant={t.state === "ready" ? "primary" : "ghost"}
                        icon={<Share2 size={12} />}
                        onClick={() => {
                          setProblem(postsBridge()?.share(post.id, t.platform) ?? "");
                          refresh();
                        }}
                      >
                        Share
                      </Button>
                    )}
                    {(t.state === "failed" || t.state === "missed") && (
                      <Button
                        size="sm"
                        icon={<RotateCcw size={12} />}
                        onClick={() => {
                          postsBridge()?.retry(post.id, t.platform);
                          refresh();
                        }}
                      >
                        Retry
                      </Button>
                    )}
                  </span>
                </div>
                {t.message && <p className="mt-1 text-[11px] text-muted">{t.message}</p>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Accounts({ state, refresh }: { state: PostingState; refresh: () => void }) {
  const [yt, setYt] = useState({ id: "", secret: "" });
  const [meta, setMeta] = useState({ id: "", secret: "", token: "" });
  const bridge = postsBridge()!;
  const metaOn = !!state.accounts.facebook;
  const off = (which: "youtube" | "meta") => {
    if (!confirm("Disconnect this account?")) return;
    bridge.disconnect(which);
    refresh();
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Your keys stay on this phone, encrypted. Your passwords are never asked for.</p>
      {state.error && <p className="rounded-lg bg-bad/10 p-2.5 text-xs text-bad">{state.error}</p>}

      <div className={cn(card, "space-y-3")} data-account="youtube">
        <Heading name="YouTube" on={state.accounts.youtube ? "Connected" : ""} />
        {state.accounts.youtube ? (
          <Button size="sm" variant="ghost" onClick={() => off("youtube")}>
            Disconnect
          </Button>
        ) : state.code ? (
          <div className="space-y-2 rounded-lg border border-accent/40 bg-accent-soft p-3 text-center">
            <p className="text-xs text-muted">Open Google&apos;s page, type this code and allow access:</p>
            <p className="select-all text-2xl font-bold tracking-widest">{state.code.code}</p>
            <a href={state.code.url} className="inline-flex items-center gap-1 text-xs font-medium text-accent-2">
              Open {state.code.url.replace(/^https?:\/\//, "")} <ExternalLink size={12} />
            </a>
            <p className="flex items-center justify-center gap-2 text-[11px] text-faint">
              <Spinner /> Waiting for you to allow it
            </p>
          </div>
        ) : (
          <>
            <Steps
              list={[
                "Open console.cloud.google.com and make a new project.",
                "In “APIs & Services › Library”, turn on “YouTube Data API v3”.",
                "In “Google Auth Platform”, set up the consent screen as External, then press “Publish app” (In production).",
                "In “Clients”, create an OAuth client of type “TVs and Limited Input devices”.",
                "Copy its Client ID and Client secret here and tap Connect. Google may warn the app is not verified: it is your own app, so continue.",
              ]}
            />
            <TextInput placeholder="Client ID" value={yt.id} onChange={(e) => setYt({ ...yt, id: e.target.value })} />
            <TextInput type="password" placeholder="Client secret" value={yt.secret} onChange={(e) => setYt({ ...yt, secret: e.target.value })} />
            <Button
              variant="primary"
              className="w-full"
              disabled={!yt.id.trim() || !yt.secret.trim() || state.busy === "youtube"}
              icon={state.busy === "youtube" ? <Spinner /> : undefined}
              onClick={() => {
                bridge.youtubeConnect(yt.id, yt.secret);
                refresh();
              }}
            >
              Connect YouTube
            </Button>
          </>
        )}
      </div>

      <div className={cn(card, "space-y-3")} data-account="meta">
        <Heading name="Facebook and Instagram" on={metaOn ? `${state.accounts.facebook}${state.accounts.instagram ? ` · @${state.accounts.instagram}` : ""}` : ""} />
        {state.pages.length > 1 ? (
          <div className="space-y-1.5">
            <p className="text-xs text-muted">Which Page should posts go to?</p>
            {state.pages.map((p) => (
              <Button
                key={p.id}
                className="w-full"
                onClick={() => {
                  bridge.metaChoose(p.id);
                  refresh();
                }}
              >
                {p.name}
                {p.instagram ? ` · @${p.instagram}` : ""}
              </Button>
            ))}
          </div>
        ) : metaOn ? (
          <>
            {!state.accounts.instagram && (
              <p className="text-[11px] text-warn">No Instagram account is linked to this Page. Link a Business or Creator account to the Page, then disconnect and connect again.</p>
            )}
            <Button size="sm" variant="ghost" onClick={() => off("meta")}>
              Disconnect
            </Button>
          </>
        ) : (
          <>
            <Steps
              list={[
                "Make your Instagram a Business or Creator account and link it to your Facebook Page.",
                "Open developers.facebook.com › My Apps › Create app (Business), and add “Facebook Login for Business”.",
                "In App settings › Basic, copy the App ID and App secret.",
                "In Tools › Graph API Explorer, pick your app and add: pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management. Tap Generate access token.",
                "Paste all three here and tap Connect within an hour.",
              ]}
            />
            <TextInput placeholder="App ID" value={meta.id} onChange={(e) => setMeta({ ...meta, id: e.target.value })} />
            <TextInput type="password" placeholder="App secret" value={meta.secret} onChange={(e) => setMeta({ ...meta, secret: e.target.value })} />
            <TextInput type="password" placeholder="Access token" value={meta.token} onChange={(e) => setMeta({ ...meta, token: e.target.value })} />
            <Button
              variant="primary"
              className="w-full"
              disabled={!meta.id.trim() || !meta.secret.trim() || !meta.token.trim() || state.busy === "meta"}
              icon={state.busy === "meta" ? <Spinner /> : undefined}
              onClick={() => {
                bridge.metaConnect(meta.id, meta.secret, meta.token);
                refresh();
              }}
            >
              Connect Facebook and Instagram
            </Button>
          </>
        )}
      </div>

      <div className={card}>
        <Heading name="WhatsApp Status" on="" />
        <p className="mt-1 text-xs text-muted">Nothing to connect. WhatsApp lets no app post by itself: at the time you get a notification, tap Share and press send.</p>
      </div>
    </div>
  );
}

function Heading({ name, on }: { name: string; on: string }) {
  return (
    <div className="flex items-center gap-2">
      <p className="text-sm font-semibold">{name}</p>
      {on && (
        <span className="ml-auto flex min-w-0 items-center gap-1 text-[11px] font-medium text-ok">
          <Check size={12} className="shrink-0" />
          <span className="truncate">{on}</span>
        </span>
      )}
    </div>
  );
}

function Steps({ list }: { list: string[] }) {
  return (
    <details className="rounded-lg bg-panel-2 px-3 py-2 text-[11px] text-muted">
      <summary className="cursor-pointer font-medium">How to get these (once, free)</summary>
      <ol className="mt-1.5 list-decimal space-y-1 pl-4">
        {list.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </details>
  );
}
