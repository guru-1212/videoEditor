"use client";
import { ArrowRight, AudioLines, Download, Droplets, Bot, Film, Flame, FolderOpen, ImagePlus, Lightbulb, MessageCircle, Trophy, Music4, Sparkles, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createAskReel, createBackReel, createGlowReel, createReel, createStepsReel, createTalkReel, createWaterReel } from "@/lib/client/actions";
import { PLAIN_STYLE_IDS, STYLES, STYLE_IDS, TEMPLATE_IDS } from "@/lib/engine/styles";
import { Button, Empty, Spinner } from "@/components/ui";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { SharedSheet } from "@/components/projects/SharedSheet";
import { useProjects } from "@/components/projects/useProjects";

const STEPS = [
  { icon: ImagePlus, title: "Add your clips", text: "Every photo and video is scored for sharpness, light and focus: the best land on the drop." },
  { icon: Music4, title: "Add a song", text: "Its tempo, beats, energy and sections are found automatically." },
  { icon: Wand2, title: "Pick a style and make it", text: "Cuts, motion and transitions lock to the beat. Not happy? Make another version in one tap." },
  { icon: Download, title: "Change it and export", text: "Everything stays editable. Export MP4 in 720p–1440p at 30 or 60 fps." },
];

export default function Dashboard() {
  const router = useRouter();
  const { projects, error, rename, duplicate, remove } = useProjects();
  const [busy, setBusy] = useState<string | null>(null);

  const start = async (styleId?: (typeof STYLE_IDS)[number] | "auto" | "ask" | "challenge" | "talk" | "steps" | "water" | "glow" | "back") => {
    setBusy(styleId ?? "new");
    try {
      router.push(styleId === "water" ? await createWaterReel() : styleId === "back" ? await createBackReel() : styleId === "glow" ? await createGlowReel() : styleId === "steps" ? await createStepsReel() : styleId === "talk" ? await createTalkReel() : styleId === "ask" || styleId === "challenge" ? await createAskReel(styleId) : await createReel({ styleId }));
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 md:px-8 md:py-8">
      <SharedSheet projects={projects} />
      <section className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-[#1b1433] via-panel to-[#2a0f22] p-5 md:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-accent/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-40 h-60 w-60 rounded-full bg-[#ff5c9a]/20 blur-3xl" />
        <div className="relative max-w-xl">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs text-accent-2 ring-1 ring-white/10">
            <AudioLines size={13} /> Beat-synced editing on autopilot
          </p>
          <h1 className="text-3xl font-bold leading-tight tracking-tight">Turn a song and a camera roll into a reel — in under a minute.</h1>
          <p className="mt-3 text-sm text-muted">
            Upload music, add your photos and videos, pick a style (or let us pick), and AI Reel Studio cuts everything to the beat. Then fine-tune any clip, transition or keyframe.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" size="lg" onClick={() => start()} disabled={!!busy} icon={busy === "new" ? <Spinner /> : <Sparkles size={17} />}>
              Create a reel
            </Button>
            <Link href="/library">
              <Button variant="outline" size="lg" icon={<FolderOpen size={17} />}>
                Media library
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <section className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <div key={title} className="rounded-xl border border-line bg-panel p-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent-2">
                <Icon size={16} />
              </span>
              <span className="text-xs font-semibold text-faint">STEP {i + 1}</span>
            </div>
            <p className="text-sm font-semibold">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </section>

      <section className="mt-10">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="text-lg font-semibold">Recent projects</h2>
            <p className="text-xs text-muted">Autosaved as you edit</p>
          </div>
          <Link href="/projects" className="flex items-center gap-1 text-sm text-accent-2 hover:underline">
            All projects <ArrowRight size={14} />
          </Link>
        </div>
        {error && <p className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        {!projects && !error && (
          <div className="flex h-40 items-center justify-center text-muted">
            <Spinner />
          </div>
        )}
        {projects?.length === 0 && (
          <div className="rounded-xl border border-dashed border-line-2">
            <Empty title="No projects yet">Create your first reel — it takes about a minute.</Empty>
          </div>
        )}
        {!!projects?.length && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {projects.slice(0, 10).map((p) => (
              <ProjectCard key={p.id} p={p} onRename={(n) => rename(p.id, n)} onDuplicate={() => duplicate(p.id)} onDelete={() => remove(p.id, p.name)} />
            ))}
          </div>
        )}
      </section>

      <section className="mt-10 pb-6">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="text-lg font-semibold">Start from a template or style</h2>
            <p className="text-xs text-muted">Templates set the whole reel format; styles set pacing, motion, transitions and colour</p>
          </div>
          <Link href="/templates" className="flex shrink-0 items-center gap-1 text-sm text-accent-2 hover:underline">
            Preview all <ArrowRight size={14} />
          </Link>
        </div>
        <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-faint">Templates</p>
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            onClick={() => start("simple")}
            disabled={!!busy}
            data-start-simple
            title={STYLES.simple.description}
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "simple" ? <Spinner className="h-3 w-3" /> : <Film size={14} className="text-accent-2" />}
            Simple (no cuts)
          </button>
          <button
            onClick={() => start("water")}
            disabled={!!busy}
            data-start-water
            title="Your photo stays still, and a soft water drop falls on it on every beat"
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "water" ? <Spinner className="h-3 w-3" /> : <Droplets size={14} className="text-accent-2" />}
            Water drops (photo)
          </button>
          <button
            onClick={() => start("back")}
            disabled={!!busy}
            data-start-back
            title="Everything is black, and a warm light behind you comes up on every beat"
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "back" ? <Spinner className="h-3 w-3" /> : <Flame size={14} className="text-accent-2" />}
            Backlight (photo or video)
          </button>
          <button
            onClick={() => start("glow")}
            disabled={!!busy}
            data-start-glow
            title="Your gym video, dark like a film, with a light behind you on every beat"
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "glow" ? <Spinner className="h-3 w-3" /> : <Lightbulb size={14} className="text-accent-2" />}
            Beat Glow (gym)
          </button>
          <button
            onClick={() => start("steps")}
            disabled={!!busy}
            data-start-steps
            title="A glowing ball lands on a step on every beat and note of your song"
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "steps" ? <Spinner className="h-3 w-3" /> : <AudioLines size={14} className="text-accent-2" />}
            Beat Steps (only a song)
          </button>
          <button
            onClick={() => start("talk")}
            disabled={!!busy}
            data-start-talk
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "talk" ? <Spinner className="h-3 w-3" /> : <Bot size={14} className="text-accent-2" />}
            AI Talk
          </button>
          <button
            onClick={() => start("ask")}
            disabled={!!busy}
            data-start-ask
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "ask" ? <Spinner className="h-3 w-3" /> : <MessageCircle size={14} className="text-accent-2" />}
            Ask ChatGPT workout
          </button>
          <button
            onClick={() => start("challenge")}
            disabled={!!busy}
            data-start-challenge
            className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3.5 py-1.5 text-sm text-fg transition-colors hover:bg-accent/30 disabled:opacity-50"
          >
            {busy === "challenge" ? <Spinner className="h-3 w-3" /> : <Trophy size={14} className="text-accent-2" />}
            ChatGPT challenge
          </button>
          {TEMPLATE_IDS.map((id) => (
            <button
              key={id}
              onClick={() => start(id)}
              disabled={!!busy}
              className="flex items-center gap-2 rounded-full border border-line bg-panel px-3.5 py-1.5 text-sm text-fg/90 transition-colors hover:border-line-2 hover:bg-panel-3 disabled:opacity-50"
            >
              {busy === id ? <Spinner className="h-3 w-3" /> : <span className="h-2 w-2 rounded-full" style={{ background: STYLES[id].accent }} />}
              {STYLES[id].name}
            </button>
          ))}
        </div>
        <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-faint">Styles</p>
        <div className="flex flex-wrap gap-2">
          {PLAIN_STYLE_IDS.map((id) => (
            <button
              key={id}
              onClick={() => start(id)}
              disabled={!!busy}
              className="flex items-center gap-2 rounded-full border border-line bg-panel px-3.5 py-1.5 text-sm text-fg/90 transition-colors hover:border-line-2 hover:bg-panel-3 disabled:opacity-50"
            >
              {busy === id ? <Spinner className="h-3 w-3" /> : <span className="h-2 w-2 rounded-full" style={{ background: STYLES[id].accent }} />}
              {STYLES[id].name}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
