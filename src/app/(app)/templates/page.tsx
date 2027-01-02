"use client";
import { AudioLines, Bot, Clapperboard, Droplets, Film, Flame, Gauge, Lightbulb, MessageCircle, Trophy, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, Type, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createAskReel, createBackReel, createGlowReel, createReel, createStepsReel, createTalkReel, createWaterReel } from "@/lib/client/actions";
import { usePrefs } from "@/lib/client/prefs";
import { findLink } from "@/lib/client/link-download";
import { canBeExact, useMyTemplates, useUserTemplates, type UserTemplate } from "@/lib/client/user-templates";
import { styleScene } from "@/lib/client/demo";
import { LOOKS } from "@/lib/engine/looks";
import { patternText } from "@/lib/engine/reference";
import { PLAIN_STYLE_IDS, STYLES, styleOf, TEMPLATE_IDS } from "@/lib/engine/styles";
import { getTextTemplate, TEXT_TEMPLATES } from "@/lib/engine/text-templates";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { LookId, StyleId, TransitionType } from "@/lib/engine/types";
import { Badge, Button, IconButton, Menu, Spinner, TextInput, Toggle } from "@/components/ui";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { CreateFromReel, ExactChoice, recipeLabel } from "@/components/templates/CreateFromReel";

const top = <T extends string>(w: Partial<Record<T, number>>, n: number) =>
  (Object.entries(w) as [T, number][]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

function paceLabel(target: number) {
  return target >= 3 ? "Slow" : target >= 1.8 ? "Medium" : target >= 1 ? "Fast" : "Very fast";
}

export default function TemplatesPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const use = async (styleId: StyleId | "auto", textTemplate?: string) => {
    setBusy(textTemplate ? `tpl:${textTemplate}` : styleId);
    try {
      router.push(await createReel({ styleId, textTemplate }));
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Templates & styles</h1>
          <p className="text-sm text-muted">Each card shows a sample edit made by the generator. Every generation is unique — the seed varies the details.</p>
        </div>
        <Button variant="primary" icon={busy === "auto" ? <Spinner /> : <Wand2 size={16} />} disabled={!!busy} onClick={() => use("auto")}>
          Let AI choose (Auto)
        </Button>
      </div>
      <MyTemplates busy={busy} onUse={(id) => use(id)} />

      <div className="mb-10 space-y-3">
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-simple-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Film size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Simple</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{STYLES.simple.description}</p>
          </div>
          <Button variant="primary" disabled={!!busy} icon={busy === "simple" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />} onClick={() => use("simple")}>
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-water-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Droplets size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Water drops</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">One photo or more, and a song. The photo stays still, without cuts, slides or zooms, and a soft drop of water falls on it on every beat. Choose how strong the drops are, where they fall and how slightly the photo floats.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "water" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={async () => {
              setBusy("water");
              try {
                router.push(await createWaterReel());
              } catch (e) {
                alert((e as Error).message);
                setBusy(null);
              }
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-back-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Flame size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Backlight</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">A photo or a video, and a song. Everything turns black, and a soft warm light behind you comes up on every beat, so you appear out of the dark. It works with a normal phone recording: your room disappears. 11 looks, and you can change the colour, beat, smoke, shadow, edge light and much more, and save your own look.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "back" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={() => {
              setBusy("back");
              createBackReel().then(
                (url) => router.push(url),
                (e) => {
                  alert((e as Error).message);
                  setBusy(null);
                },
              );
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-glow-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Lightbulb size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Beat Glow</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">For gym videos. Your video goes dark like a film, and a neon light behind you hits on every beat: one for the kick, one for the clap. It gets dark just before the song’s big moment, then everything shines. Choose from 8 looks, or set the lights and colours yourself.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "glow" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={() => {
              setBusy("glow");
              createGlowReel().then(
                (url) => router.push(url),
                (e) => {
                  alert((e as Error).message);
                  setBusy(null);
                },
              );
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-steps-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <AudioLines size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Beat Steps</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Only a song is needed. A glowing ball bounces from side to side, lands on a step on every beat (and on the notes between them, if you like), runs down stairs in fast parts and slides along rails in quiet ones, with the song’s words on the steps. It bursts at the biggest moment, and at the end the steps form a heart, a name or your logo. Choose the ball, steps, effects, wall and colours.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "steps" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={async () => {
              setBusy("steps");
              try {
                router.push(await createStepsReel());
              } catch (e) {
                alert((e as Error).message);
                setBusy(null);
              }
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-talk-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Bot size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">AI Talk</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Two AIs debate, and a ball of energy between them sparks with their voices. Add your recording, a title and your colours. The AI who talks lights up, and there is room for captions.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "talk" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={async () => {
              setBusy("talk");
              try {
                router.push(await createTalkReel());
              } catch (e) {
                alert((e as Error).message);
                setBusy(null);
              }
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-ask-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <MessageCircle size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">Ask ChatGPT workout</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">For a daily series: a second of your hardest lift, your talk with ChatGPT (voices only), its workout as a list, then every exercise on the beat with its name. The song starts with the workout.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "ask" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={async () => {
              setBusy("ask");
              try {
                router.push(await createAskReel());
              } catch (e) {
                alert((e as Error).message);
                setBusy(null);
              }
            }}
          >
            Use template
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-accent/60 bg-accent-soft p-4" data-challenge-template>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Trophy size={20} />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">ChatGPT challenge</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">ChatGPT dares you by voice, you do it in the gym. Your hardest moment, the dare with cleaned voices, the challenge on a card, doing it on the beat with a rep counter, the last reps uncut, passed or failed, and ChatGPT’s reaction.</p>
          </div>
          <Button
            variant="primary"
            disabled={!!busy}
            icon={busy === "challenge" ? <Spinner className="h-3 w-3" /> : <Sparkles size={14} />}
            onClick={async () => {
              setBusy("challenge");
              try {
                router.push(await createAskReel("challenge"));
              } catch (e) {
                alert((e as Error).message);
                setBusy(null);
              }
            }}
          >
            Use template
          </Button>
        </div>
      </div>

      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Clapperboard size={18} /> Reel templates
        </h2>
        <p className="text-sm text-muted">Ready-made reel formats: the cuts follow your song’s beats, the big moment lands on the drop, and the text comes with it. Add your song and media, then generate.</p>
      </div>
      <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATE_IDS.map((id) => {
          const s = STYLES[id];
          const text = getTextTemplate(s.textTemplate);
          return (
            <div key={id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
              <ScenePreview id={`reel-tpl-${id}`} build={() => styleScene(id, `reel-tpl-${id}`, 10, "", s.textTemplate ?? "none")} width={126} height={224} still={2.6} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.accent }} />
                  <h3 className="font-semibold">{s.name}</h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
                <div className="mt-3 space-y-1.5 text-[11px] text-muted">
                  {s.recipe && (
                    <div className="flex items-center gap-1.5">
                      <Gauge size={12} className="shrink-0" /> {recipeLabel(s.recipe)}
                    </div>
                  )}
                  {text && (
                    <div className="flex items-center gap-1.5">
                      <Type size={12} className="shrink-0" /> Text: {text.name}
                    </div>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  className="mt-3 self-start"
                  disabled={!!busy}
                  icon={busy === id ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                  onClick={() => use(id)}
                >
                  Use template
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Wand2 size={18} /> Styles
        </h2>
        <p className="text-sm text-muted">The look and feel of the edit: pacing, camera motion, transitions, colour and beat effects.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {PLAIN_STYLE_IDS.map((id) => {
          const s = STYLES[id];
          return (
            <div key={id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
              <ScenePreview id={`style-${id}`} build={() => styleScene(id, `tpl-${id}`, 8, s.name)} width={126} height={224} still={2.1} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.accent }} />
                  <h2 className="font-semibold">{s.name}</h2>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
                <div className="mt-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center gap-1.5 text-muted">
                    <Gauge size={12} /> {paceLabel(s.pace.target)} pace · ~{s.pace.target.toFixed(1)}s shots
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {top(s.transitions as Partial<Record<TransitionType, number>>, 3).map((t) => (
                      <Badge key={t}>{TRANSITIONS[t].label}</Badge>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {top(s.looks as Partial<Record<LookId, number>>, 2).map((l) => (
                      <Badge key={l} color={LOOKS[l].swatch[0]}>
                        {LOOKS[l].label}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-auto self-start"
                  disabled={!!busy}
                  icon={busy === id ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                  onClick={() => use(id)}
                >
                  Use {s.name}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mb-4 mt-10">
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Type size={18} /> Text templates
        </h2>
        <p className="text-sm text-muted">Popular on-screen text formats. The text is timed to the music — it changes on the drop and lands on the beats. You type the words; the style below is only a suggestion.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEXT_TEMPLATES.filter((t) => t.id !== "none").map((t) => (
          <div key={t.id} className="flex gap-4 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-line-2">
            <ScenePreview id={`tpl-text-${t.id}`} build={() => styleScene(t.suggestedStyle, `tpl-text-${t.id}`, 10, "", t.id)} width={126} height={224} still={1.2} />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{t.name}</h3>
                {t.trending && (
                  <Badge className="bg-orange-500/15 text-orange-300">
                    <Flame size={10} className="mr-0.5 inline" />
                    trending
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{t.description}</p>
              <p className="mt-2 text-[11px] text-faint">Suggested style: {styleOf(t.suggestedStyle).name}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-auto self-start"
                disabled={!!busy}
                icon={busy === `tpl:${t.id}` ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
                onClick={() => use(t.suggestedStyle, t.id)}
              >
                Use {t.name}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Templates the user made from a reference reel, kept on this phone and apart from the built-in
 * ones. Opening the page with ?link=… (a link shared to the Android app) starts a new one.
 */
function MyTemplates({ busy, onUse }: { busy: string | null; onUse: (id: StyleId) => void }) {
  const templates = useMyTemplates();
  const autoplay = usePrefs((p) => p.autoplayMyTemplates);
  const setPrefs = usePrefs((p) => p.set);
  const [creating, setCreating] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    const link = findLink(new URLSearchParams(window.location.search).get("link") ?? "");
    if (!link) return;
    window.history.replaceState(null, "", window.location.pathname);
    const t = setTimeout(() => {
      setShared(link);
      setCreating(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="mb-10" data-testid="my-templates">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Sparkles size={18} /> My templates
          </h2>
          <p className="text-sm text-muted">Made from reels you like: paste a YouTube or Instagram link, or pick a saved video. Saved on this phone.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {templates.length > 0 && (
            <div data-testid="autoplay-my-templates">
              <Toggle label="Auto-play" checked={autoplay} onChange={(v) => setPrefs({ autoplayMyTemplates: v })} />
            </div>
          )}
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)} data-testid="create-from-reel">
            Create from a reel
          </Button>
        </div>
      </div>
      {templates.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <MyTemplateCard key={t.preset.id} t={t} busy={busy} highlight={fresh === t.preset.id} autoplay={autoplay} onUse={() => onUse(t.preset.id)} />
          ))}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line-2 bg-panel/50 px-4 py-8 text-center text-sm text-muted transition-colors hover:border-accent hover:text-fg"
        >
          <Plus size={22} />
          <span className="font-medium text-fg">No templates of your own yet</span>
          <span className="max-w-md text-xs">Give a reel whose editing you like. We copy its cut pattern, drop, effects and colour, so your photos and videos are cut the same way on your song.</span>
        </button>
      )}
      <CreateFromReel
        open={creating}
        onOpenChange={(o) => {
          setCreating(o);
          if (!o) setShared(null);
        }}
        initialLink={shared}
        onSaved={(id) => setFresh(id)}
      />
    </div>
  );
}

function MyTemplateCard({ t, busy, highlight, autoplay, onUse }: { t: UserTemplate; busy: string | null; highlight: boolean; autoplay: boolean; onUse: () => void }) {
  const { rename, remove, setExact } = useUserTemplates();
  const [editing, setEditing] = useState(false);
  const s = t.preset;
  return (
    <div className={`flex gap-4 rounded-xl border bg-panel p-3 transition-colors hover:border-line-2 ${highlight ? "border-accent" : "border-line"}`} data-testid="my-template">
      <ScenePreview id={`my-${s.id}`} build={() => styleScene(s.id, `my-${s.id}`, 10, "", "none", {}, s)} width={126} height={224} still={2.6} autoplay={autoplay} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.accent }} />
          <div className="min-w-0 flex-1">
            {editing ? (
              <TextInput
                autoFocus
                defaultValue={s.name}
                maxLength={48}
                onBlur={(e) => {
                  setEditing(false);
                  rename(s.id, e.target.value);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setEditing(false);
                }}
              />
            ) : (
              <h3 className="truncate font-semibold">{s.name}</h3>
            )}
          </div>
          <Menu
            align="end"
            trigger={
              <IconButton label="More" size="sm">
                <MoreHorizontal size={15} />
              </IconButton>
            }
            items={[
              { label: "Rename", icon: <Pencil size={14} />, onSelect: () => setEditing(true) },
              { separator: true, label: "" },
              {
                label: "Delete",
                icon: <Trash2 size={14} />,
                danger: true,
                onSelect: () => {
                  if (confirm(`Delete “${s.name}”? Reels already made with it keep their edit.`)) remove(s.id);
                },
              },
            ]}
          />
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">{s.description}</p>
        <div className="mt-3 space-y-1.5 text-[11px] text-muted">
          {s.recipe && (
            <div className="flex items-center gap-1.5">
              <Gauge size={12} className="shrink-0" />
              {s.exact !== false && t.report.pattern?.length ? `Shot by shot: ${patternText(t.report.pattern, 8)}` : recipeLabel(s.recipe)}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            {t.thumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.thumb} alt="" className="h-6 w-auto rounded-sm border border-line" />
            )}
            <span className="min-w-0 truncate">From {t.source.label}</span>
          </div>
        </div>
        {canBeExact(s) && (
          <div className="mt-2" data-testid="exact-choice">
            <ExactChoice size="sm" value={s.exact !== false} onChange={(v) => setExact(s.id, v)} />
          </div>
        )}
        <Button
          size="sm"
          variant="primary"
          className="mt-3 self-start"
          disabled={!!busy}
          icon={busy === s.id ? <Spinner className="h-3 w-3" /> : <Sparkles size={13} />}
          onClick={onUse}
        >
          Use template
        </Button>
      </div>
    </div>
  );
}
