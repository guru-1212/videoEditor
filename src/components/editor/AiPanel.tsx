"use client";
/**
 * AI editor: type what you want ("make it cinematic", "start with my best rep") and Claude edits the
 * reel with the editor's own tools, watching the preview to check its work. The panel floats, so the
 * preview stays in view while it works. One request = one Undo.
 */
import Anthropic from "@anthropic-ai/sdk";
import { Bot, Check, KeyRound, Loader2, RotateCcw, Send, Square, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { actionWords, newSession, runAiEdit, type AiEvent, type AiSession } from "@/lib/ai/agent";
import { aiKey, aiServer, saveAiKey, saveAiServer } from "@/lib/ai/settings";
import { useIsMobile } from "@/lib/client/media-query";
import { useEditor } from "@/lib/editor/store";
import { Button, cn, IconButton } from "@/components/ui";

export const useAiPanel = create<{ open: boolean }>(() => ({ open: false }));

type Line = { kind: "you" | "ai" | "action" | "error"; text: string; ok?: boolean };

const IDEAS = [
  "Make it cinematic",
  "Start with my best moment",
  "Hard hits on the drop, gym filter",
  "Add a short hook text at the start",
  "Clean it up: fewer effects",
];

export function AiButton() {
  return (
    <IconButton label="AI editor: tell Claude what to change" data-ai-open onClick={() => useAiPanel.setState({ open: true })}>
      <Bot size={16} />
    </IconButton>
  );
}

/** A short, plain reason for an error. */
export function aiErrorText(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Stopped. What was done so far stays (Undo takes it back).";
  if (e instanceof Anthropic.APIUserAbortError) return "Stopped. What was done so far stays (Undo takes it back).";
  if (e instanceof Anthropic.AuthenticationError) return "That API key didn't work. Check it under Key.";
  if (e instanceof Anthropic.PermissionDeniedError) return "This key isn't allowed to use Claude. Check your Claude Console account.";
  if (e instanceof Anthropic.RateLimitError) return "Too many requests right now, or your credit ran out. Wait a minute and try again.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Check the internet connection.";
  if (e instanceof Anthropic.APIError) return `Claude returned an error (${e.status ?? "?"}): ${e.message}`;
  return (e as Error)?.message || "Something went wrong.";
}

export function AiPanel() {
  const open = useAiPanel((s) => s.open);
  const mobile = useIsMobile();
  const [key, setKey] = useState(aiKey);
  const [server, setServer] = useState(aiServer);
  const [editKey, setEditKey] = useState(false);
  /** What is saved on the device (the inputs above are drafts until Save). */
  const [saved, setSaved] = useState(() => ({ key: aiKey(), server: aiServer() }));
  const [prompt, setPrompt] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [session, setSession] = useState<AiSession>(newSession);
  const stop = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const projectId = useEditor((s) => s.project?.id);

  // A new project starts a new conversation.
  const [forProject, setForProject] = useState(projectId);
  if (forProject !== projectId) {
    setForProject(projectId);
    setSession(newSession());
    setLines([]);
    setCanUndo(false);
  }
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, status]);

  if (!open) return null;
  const haveKey = !!saved.key || !!saved.server;
  const add = (l: Line) => setLines((ls) => [...ls, l]);

  const send = async (text: string) => {
    const ask = text.trim();
    if (!ask || busy) return;
    setPrompt("");
    add({ kind: "you", text: ask });
    setBusy(true);
    setCanUndo(false);
    const ac = new AbortController();
    stop.current = ac;
    try {
      const { changed } = await runAiEdit(session, ask, {
        apiKey: saved.key || "via-server",
        baseURL: saved.server || undefined,
        signal: ac.signal,
        onEvent: (e: AiEvent) => {
          if (e.type === "status") setStatus(e.text);
          else if (e.type === "action") {
            if (e.name !== "get_timeline" && e.name !== "look_at_reel" && e.name !== "look_at_video") add({ kind: "action", text: e.ok ? actionWords(e.name) : `${actionWords(e.name)}: ${e.text}`, ok: e.ok });
          } else add({ kind: "ai", text: e.text });
        },
      });
      setCanUndo(changed);
    } catch (e) {
      add({ kind: "error", text: aiErrorText(e) });
      setCanUndo(useEditor.getState().past.length > 0);
    } finally {
      setBusy(false);
      setStatus("");
      stop.current = null;
    }
  };

  const keyForm = (
    <div className="space-y-2 p-3 text-sm">
      <p className="text-muted">
        To edit with Claude, paste your <b className="text-fg">Claude API key</b>. Get one at <span className="text-fg">console.anthropic.com</span> › API keys. It stays on this
        device only; you pay Anthropic for what you use (usually a few cents per request).
      </p>
      <input
        type="password"
        autoComplete="off"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="sk-ant-…"
        className="w-full rounded-lg border border-line-2 bg-panel-2 px-3 py-2 outline-none focus:border-accent"
        data-ai-key
      />
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Use a key server instead (advanced)</summary>
        <input
          value={server}
          onChange={(e) => setServer(e.target.value)}
          placeholder="https://your-server.example.com"
          className="mt-2 w-full rounded-lg border border-line-2 bg-panel-2 px-3 py-2 outline-none focus:border-accent"
        />
      </details>
      <div className="flex justify-end gap-2">
        {haveKey && (
          <Button size="sm" variant="ghost" onClick={() => setEditKey(false)}>
            Cancel
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          icon={<Check size={14} />}
          disabled={!key.trim() && !server.trim()}
          onClick={() => {
            saveAiKey(key.trim());
            saveAiServer(server.trim());
            setSaved({ key: aiKey(), server: aiServer() });
            setEditKey(false);
          }}
          data-ai-key-save
        >
          Save
        </Button>
      </div>
    </div>
  );

  return (
    <div
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-line-2 bg-panel shadow-2xl",
        mobile ? "inset-x-2 bottom-2 max-h-[52dvh]" : "bottom-3 right-3 max-h-[min(640px,75vh)] w-[400px]",
      )}
      data-ai-panel
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Bot size={16} className="text-accent" />
        <span className="text-sm font-semibold">AI editor</span>
        <span className="text-xs text-muted">Claude edits your reel</span>
        <div className="ml-auto flex items-center gap-0.5">
          {haveKey && !editKey && (
            <IconButton label="Change the API key" size="sm" onClick={() => setEditKey(true)}>
              <KeyRound size={14} />
            </IconButton>
          )}
          <IconButton
            label="New chat"
            size="sm"
            disabled={busy}
            onClick={() => {
              setSession(newSession());
              setLines([]);
              setCanUndo(false);
            }}
          >
            <RotateCcw size={14} />
          </IconButton>
          <IconButton label="Close" size="sm" onClick={() => useAiPanel.setState({ open: false })}>
            <X size={15} />
          </IconButton>
        </div>
      </div>

      {!haveKey || editKey ? (
        keyForm
      ) : (
        <>
          <div ref={log} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-sm" data-ai-log>
            {!lines.length && (
              <div className="space-y-2">
                <p className="text-muted">Tell me what to change. I look at your videos and the reel, edit it, and check the result.</p>
                <div className="flex flex-wrap gap-1.5">
                  {IDEAS.map((i) => (
                    <button key={i} className="rounded-full border border-line-2 px-2.5 py-1 text-xs hover:border-accent hover:text-fg" onClick={() => void send(i)}>
                      {i}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {lines.map((l, i) =>
              l.kind === "you" ? (
                <div key={i} className="ml-8 rounded-xl bg-accent/15 px-3 py-2">
                  {l.text}
                </div>
              ) : l.kind === "action" ? (
                <div key={i} className={cn("flex items-center gap-1.5 text-xs", l.ok ? "text-muted" : "text-warn")}>
                  {l.ok ? <Check size={12} className="text-ok" /> : <X size={12} />}
                  {l.text}
                </div>
              ) : l.kind === "error" ? (
                <div key={i} className="rounded-xl bg-bad/10 px-3 py-2 text-bad">
                  {l.text}
                </div>
              ) : (
                <div key={i} className="mr-6 whitespace-pre-wrap rounded-xl bg-panel-3 px-3 py-2" data-ai-reply>
                  {l.text}
                </div>
              ),
            )}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 size={13} className="animate-spin" />
                {status || "Working…"}
              </div>
            )}
          </div>
          <div className="border-t border-line p-2">
            {canUndo && !busy && (
              <div className="mb-2 flex justify-end">
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Undo2 size={13} />}
                  onClick={() => {
                    useEditor.getState().undo();
                    setCanUndo(false);
                    add({ kind: "action", text: "Undid the AI edit", ok: true });
                  }}
                  data-ai-undo
                >
                  Undo AI edit
                </Button>
              </div>
            )}
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(prompt);
              }}
            >
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation(); // editor shortcuts stay off while typing
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(prompt);
                  }
                }}
                rows={2}
                placeholder="e.g. make it cinematic, slow-mo on the drop"
                className="min-h-0 flex-1 resize-none rounded-lg border border-line-2 bg-panel-2 px-3 py-2 text-sm outline-none focus:border-accent"
                data-ai-prompt
              />
              {busy ? (
                <Button type="button" variant="danger" icon={<Square size={13} />} onClick={() => stop.current?.abort()}>
                  Stop
                </Button>
              ) : (
                <Button type="submit" variant="primary" icon={<Send size={14} />} disabled={!prompt.trim()} data-ai-send>
                  Send
                </Button>
              )}
            </form>
          </div>
        </>
      )}
    </div>
  );
}
