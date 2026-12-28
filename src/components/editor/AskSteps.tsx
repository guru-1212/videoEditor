"use client";
/** The steps of an "Ask ChatGPT" reel: Chat → List → Clips → Cut → Song & look (then Generate). */
import { ArrowDown, ArrowUp, Check, Dumbbell, FolderOpen, ImagePlus, ListChecks, Loader2, MessageCircle, Music4, Plus, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hearTalk } from "@/lib/client/captions";
import { fileUrl } from "@/lib/client/api";
import { useMediaQuery } from "@/lib/client/media-query";
import { useEditor } from "@/lib/editor/store";
import { LONG_CHAT } from "@/lib/engine/ask";
import { RECIPE_PRESETS } from "@/lib/engine/beat-recipe";
import { validCut } from "@/lib/engine/cuts";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { chatLength, chatPieces } from "@/lib/engine/talk";
import { MAX_EXERCISES, parseWorkout } from "@/lib/engine/workout-text";
import { ASPECT_RATIOS, type AskSetup, type Asset } from "@/lib/engine/types";
import { AssetTile } from "@/components/library/AssetTile";
import { DropZone } from "@/components/library/DropZone";
import { Button, cn, Field, IconButton, NumberInput, Segmented, Select, TextInput, Toggle } from "@/components/ui";
import { FilterPreview } from "./FilterPreview";
import { LookGrid } from "./Inspector";
import { SONG_PARTS } from "./LeftPanel";
import { removeFromReel } from "./MediaUses";
import { SongFromLink, SongPlayer } from "./SongTools";
import { VideoCutter } from "./VideoCutter";
import { Hero, Uploads } from "./WizardParts";

const S = () => useEditor.getState();
const setAsk = (fn: (a: AskSetup) => void) => S().update((d) => void (d.ask && fn(d.ask as AskSetup)));
const useAsk = () => useEditor((s) => s.project!.ask!);

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

/** Videos being listened to, so opening the step again doesn't start a second time. */
const listening = new Set<string>();

async function listen(asset: Asset) {
  if (listening.has(asset.id)) return;
  listening.add(asset.id);
  let talk: [number, number][] = [];
  try {
    talk = await hearTalk(asset);
  } catch {
    S().notify("Couldn't listen to this video, so its silent gaps stay.", "info");
  } finally {
    listening.delete(asset.id);
  }
  const chat = S().project?.ask?.chat;
  if (chat?.assetId !== asset.id) return;
  const first = !chat.cut && talk.length ? { in: talk[0][0], out: talk[talk.length - 1][1] } : undefined;
  S().update(
    (d) => {
      const c = d.ask?.chat;
      if (!c) return;
      c.talk = talk;
      if (first) c.cut = first; // from the first word to the last
    },
    { history: false },
  );
}

export function StepChat() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const ask = useAsk();
  const narrow = useMediaQuery("(max-width: 639px)");
  const chat = ask.chat;
  const asset = chat ? assets[chat.assetId] : undefined;
  const ready = asset?.status === "ready";
  const talk = chat?.talk;
  useEffect(() => {
    if (ready && !talk && asset.hasAudio !== false) void listen(asset);
  }, [ready, talk, asset]);

  const pick = async (files: File[]) => {
    const [a] = await S().upload(files.slice(0, 1), { addToProject: false });
    if (!a) return;
    if (a.kind !== "video") return S().notify("The talk with ChatGPT has to be a video.", "error");
    setAsk((x) => void (x.chat = { assetId: a.id, tight: true }));
  };
  const long = chat && ready ? chatLength(chatPieces(chat, asset)) : 0;
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const drop = (
    <DropZone
      onFiles={(f) => void pick(f)}
      accept={ACCEPT.media}
      multiple={false}
      compact={!!asset}
      title={asset ? "Use a different video" : "Add the ChatGPT video"}
      hint={asset ? undefined : `${FORMATS.video.label}. Ask it to answer in one short line.`}
    />
  );
  return (
    <>
      <Hero
        icon={<MessageCircle size={20} />}
        small={!!asset}
        title="Your talk with ChatGPT"
        text="Add the video where you ask ChatGPT for today’s workout. It opens the reel with your voices only: the song starts later, with the workout."
      />
      <div className="space-y-4" data-ask-chat>
        {!asset && drop}
        <Uploads />
        {asset && !ready && (
          <p className="flex items-center gap-2 text-sm text-muted">
            {asset.status === "error" ? (asset.error ?? "This video couldn’t be read.") : <><Loader2 size={15} className="animate-spin text-accent-2" /> Getting the video ready…</>}
          </p>
        )}
        {chat && ready && (
          <>
            <VideoCutter
              key={asset.id}
              asset={asset}
              cut={validCut(chat.cut, asset) ?? { in: 0, out: asset.duration ?? 0 }}
              frame={chat.frame}
              ratio={w / h}
              width={Math.round((narrow ? 150 : 210) * Math.min(1.3, Math.max(1, w / h)))}
              sound
              onCut={(c) => setAsk((x) => void (x.chat!.cut = c))}
              onFrame={(f) => setAsk((x) => void (x.chat!.frame = f))}
            />
            <div className="space-y-2.5 rounded-xl border border-line bg-panel-2 p-3 text-sm">
              {asset.hasAudio === false ? (
                <p className="text-warn">This video has no sound, so nobody will hear the talk. If it is a screen recording, record it again with sound.</p>
              ) : talk ? (
                <Toggle label="Cut out the silent gaps" checked={chat.tight} onChange={(v) => setAsk((x) => void (x.chat!.tight = v))} />
              ) : (
                <p className="flex items-center gap-2 text-muted">
                  <Loader2 size={15} className="animate-spin text-accent-2" /> Finding where you talk…
                </p>
              )}
              <p className="text-xs text-muted" data-chat-length>
                In the reel: <b className="text-fg">{long.toFixed(1)} s</b>
                {long > LONG_CHAT && <span className="text-warn"> · long for a start: about 8 s keeps people watching</span>}
              </p>
            </div>
          </>
        )}
        {asset && drop}
        <div className="grid max-w-lg gap-3 rounded-xl border border-line bg-panel-2 p-3">
          <Toggle label="Start with 1 second of your hardest lift" checked={ask.hook} onChange={(v) => setAsk((x) => void (x.hook = v))} />
          <div className="flex items-center justify-between gap-3">
            <Toggle label="Show the day" checked={ask.showDay} onChange={(v) => setAsk((x) => void (x.showDay = v))} />
            {ask.showDay && (
              <span className="flex items-center gap-2 text-sm text-muted">
                Day <NumberInput label="Day" className="w-20" decimals={0} value={ask.day} min={1} max={9999} step={1} onChange={(v) => setAsk((x) => void (x.day = Math.max(1, Math.round(v))))} />
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

export function StepList() {
  const ask = useAsk();
  const picture = useEditor((s) => (ask.listImage ? s.assets[ask.listImage] : undefined));
  const file = useRef<HTMLInputElement>(null);
  const setAnswer = (answer: string) =>
    setAsk((x) => {
      x.answer = answer;
      x.exercises = parseWorkout(answer);
    });
  const row = (i: number, fn: (list: AskSetup["exercises"]) => void) => setAsk((x) => void (x.exercises[i] && fn(x.exercises)));
  const pick = async (files: File[]) => {
    const [a] = await S().upload(files.slice(0, 1), { addToProject: false });
    if (!a) return;
    if (a.kind !== "image") return S().notify("Pick a photo or a screenshot of the list.", "error");
    setAsk((x) => void (x.listImage = a.id));
  };
  return (
    <>
      <Hero icon={<ListChecks size={20} />} title="The workout it gave you" text="Paste ChatGPT’s answer. The app makes the list card from it, and puts each name on its clip." />
      <div className="max-w-xl space-y-5" data-ask-list>
        <textarea
          value={ask.answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={5}
          aria-label="ChatGPT’s answer"
          placeholder={"1. Shoulder press 4x10\n2. Lateral raise 3x12\n3. Shrugs 4x15"}
          className="w-full rounded-lg border border-line bg-panel-2 p-3 text-base outline-none placeholder:text-faint focus:border-accent sm:text-sm"
        />
        <div>
          <p className="mb-2 text-xs font-medium text-muted">
            {ask.exercises.length ? `${ask.exercises.length} exercises · fix anything that isn’t right` : "The exercises show here. You can also type them."}
          </p>
          <ol className="space-y-1.5">
            {ask.exercises.map((e, i) => (
              <li key={i} className="flex items-center gap-1.5" data-exercise>
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-faint">{i + 1}</span>
                <TextInput aria-label={`Exercise ${i + 1}`} value={e.name} placeholder="Exercise" className="h-9 min-w-0 flex-1 text-base sm:text-sm" onChange={(ev) => row(i, (l) => void (l[i].name = ev.target.value))} />
                <TextInput aria-label={`Sets and reps ${i + 1}`} value={e.detail} placeholder="4×10" className="h-9 !w-20 shrink-0 text-base sm:text-sm" onChange={(ev) => row(i, (l) => void (l[i].detail = ev.target.value))} />
                <IconButton label={`Remove exercise ${i + 1}`} onClick={() => row(i, (l) => void l.splice(i, 1))}>
                  <X size={15} />
                </IconButton>
              </li>
            ))}
          </ol>
          {ask.exercises.length < MAX_EXERCISES && (
            <Button size="sm" variant="ghost" className="mt-2" icon={<Plus size={13} />} onClick={() => setAsk((x) => void x.exercises.push({ name: "", detail: "" }))}>
              Add exercise
            </Button>
          )}
        </div>
        <Field label="Title on the card">
          <TextInput value={ask.listTitle} className="h-10 text-base sm:text-sm" onChange={(e) => setAsk((x) => void (x.listTitle = e.target.value))} />
        </Field>
        <Field label="Question at the end" hint="empty = none">
          <TextInput value={ask.endText} className="h-10 text-base sm:text-sm" onChange={(e) => setAsk((x) => void (x.endText = e.target.value))} />
        </Field>
        <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-3 text-xs text-muted">
          <input ref={file} type="file" hidden accept="image/*" onChange={(e) => { if (e.target.files?.length) void pick([...e.target.files]); e.target.value = ""; }} />
          {picture ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {picture.files.thumb && <img src={fileUrl(picture.files.thumb)} alt="" className="h-14 w-10 rounded object-cover" />}
              <span className="min-w-0 flex-1">Your own picture is shown instead of the card.</span>
              <Button size="sm" variant="ghost" onClick={() => setAsk((x) => void (x.listImage = null))}>
                Use the card
              </Button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1">Have a picture of the list already? It can be shown instead of the card.</span>
              <Button size="sm" variant="ghost" icon={<ImagePlus size={13} />} onClick={() => file.current?.click()}>
                Use a picture
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Clips                                                               */
/* ------------------------------------------------------------------ */

export function StepClips() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const ask = useAsk();
  const items = project.media.filter((m) => assets[m.assetId]);
  const n = ask.exercises.length;
  const library = Object.values(assets).filter((a) => a.kind === "video" && a.status === "ready" && a.id !== ask.chat?.assetId && !project.media.some((m) => m.assetId === a.id));
  const [showLib, setShowLib] = useState(false);
  const move = (id: string, by: number) =>
    S().update((d) => {
      const i = d.media.findIndex((m) => m.assetId === id);
      const to = i + by;
      if (i < 0 || to < 0 || to >= d.media.length) return;
      const [x] = d.media.splice(i, 1);
      d.media.splice(to, 0, x);
    });
  const star = (id: string) =>
    S().update((d) => {
      for (const m of d.media) m.star = m.assetId === id && !m.star ? true : undefined;
    });
  return (
    <>
      <Hero icon={<Dumbbell size={20} />} title="Your gym clips" text="Add one video per exercise. Put them in the same order as the list, so each clip gets the right name." />
      <div data-ask-clips>
        <DropZone onFiles={(f) => void S().upload(f)} accept={ACCEPT.media} compact={items.length > 0} title={items.length ? "Add more clips" : "Add your exercise videos"} hint={items.length ? undefined : "You can pick them all at once"} />
        <Uploads />
        {library.length > 0 && (
          <Button variant="ghost" size="sm" className="mt-3" icon={<FolderOpen size={14} />} onClick={() => setShowLib(!showLib)}>
            {showLib ? "Hide library" : `Add from library (${library.length})`}
          </Button>
        )}
        {showLib && (
          <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 rounded-xl border border-line p-2">
            {library.map((a) => (
              <AssetTile key={a.id} asset={a} onClick={() => S().addMedia([a.id])} />
            ))}
          </div>
        )}
        {items.length > 0 && n > 0 && items.length !== n && (
          <p className="mt-4 rounded-lg bg-panel-2 p-2.5 text-xs text-warn" data-count-hint>
            The list has {n} {n === 1 ? "exercise" : "exercises"} and you added {items.length} {items.length === 1 ? "clip" : "clips"}. {items.length < n ? "Exercises without a clip stay on the list card only." : "Clips past the list get no name."}
          </p>
        )}
        <ol className="mt-4 space-y-2">
          {items.map((m, i) => {
            const a = assets[m.assetId];
            const e = ask.exercises[i];
            return (
              <li key={m.assetId} className="flex items-center gap-2 rounded-xl border border-line bg-panel-2 p-2" data-ask-clip>
                <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-md bg-black/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {a.files.thumb && <img src={fileUrl(a.files.thumb)} alt="" className="h-full w-full object-cover" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {i + 1}. {e?.name || "No name"}
                  </span>
                  <span className={cn("block truncate text-[11px]", a.status === "error" ? "text-bad" : "text-muted")}>
                    {a.status === "processing" ? "Getting it ready…" : a.status === "error" ? (a.error ?? "Couldn’t be read") : `${a.name}${a.duration ? ` · ${formatTime(a.duration)}` : ""}`}
                  </span>
                </span>
                {ask.hook && a.kind === "video" && (
                  <IconButton label="Open the reel with this lift" active={!!m.star} onClick={() => star(m.assetId)}>
                    <Star size={15} fill={m.star ? "currentColor" : "none"} />
                  </IconButton>
                )}
                <IconButton label="Move up" disabled={i === 0} onClick={() => move(m.assetId, -1)}>
                  <ArrowUp size={15} />
                </IconButton>
                <IconButton label="Move down" disabled={i === items.length - 1} onClick={() => move(m.assetId, 1)}>
                  <ArrowDown size={15} />
                </IconButton>
                <IconButton label={`Remove ${a.name}`} onClick={() => removeFromReel(m.assetId)}>
                  <X size={15} />
                </IconButton>
              </li>
            );
          })}
        </ol>
        {ask.hook && items.length > 1 && <p className="mt-2 text-xs text-faint">Tap ☆ on the hardest lift to open the reel with it. Without a star the app picks a moment.</p>}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Song and look                                                       */
/* ------------------------------------------------------------------ */

export function StepSongLook() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const [showLib, setShowLib] = useState(false);
  const st = project.style;
  const song = project.audioAssetId ? assets[project.audioAssetId] : undefined;
  const songs = Object.values(assets).filter((a) => a.kind === "audio" && a.status !== "error");
  const first = project.media.map((m) => assets[m.assetId]).find((a) => a?.status === "ready" && a.kind !== "audio");
  const look = st.look ?? "auto";
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const pw = 140;
  const fx = st.beatRecipe ? (st.beatRecipe.preset ?? "own") : "auto";
  const fxOptions = [{ value: "auto", label: "Auto" }, ...RECIPE_PRESETS.map((p) => ({ value: p.id, label: p.label })), ...(RECIPE_PRESETS.some((p) => p.id === fx) || fx === "auto" ? [] : [{ value: fx, label: "Your own" }])];
  return (
    <>
      <Hero icon={<Music4 size={20} />} title="Song and look" text="The song starts when the workout starts. Your choices here are kept for tomorrow’s reel." />
      <div className="max-w-2xl space-y-6" data-ask-song>
        <div className="space-y-3">
          {song && (
            <div className="space-y-2 rounded-xl border border-audio/40 bg-audio/10 p-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Music4 size={16} className="shrink-0 text-audio" /> <span className="min-w-0 flex-1 truncate">{song.name}</span>
                {project.analysisStatus === "pending" ? <span className="text-xs text-muted">Finding the beats…</span> : project.analysisStatus === "done" ? <Check size={16} className="text-ok" /> : null}
              </p>
              {project.analysisStatus === "error" && (
                <p className="text-xs text-bad">
                  {project.analysisError}{" "}
                  <button type="button" className="underline" onClick={() => void S().analyze()}>
                    Try again
                  </button>
                </p>
              )}
              <SongPlayer asset={song} />
            </div>
          )}
          <DropZone onFiles={(f) => void S().upload(f.slice(0, 1), { asMusic: true, addToProject: false })} accept={ACCEPT.music} multiple={false} compact title={song ? "Use a different song" : "Add your song"} hint={song ? undefined : `${FORMATS.audio.label}, or a video: its sound is used`} />
          <Uploads />
          <SongFromLink compact />
          {songs.length > 0 && (
            <Button variant="ghost" size="sm" icon={<FolderOpen size={14} />} onClick={() => setShowLib(!showLib)}>
              {showLib ? "Hide library" : `Pick from library (${songs.length})`}
            </Button>
          )}
          {showLib && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-2">
              {songs.map((a) => (
                <AssetTile key={a.id} asset={a} selected={a.id === project.audioAssetId} onClick={() => a.id !== project.audioAssetId && S().setMusic(a)} />
              ))}
            </div>
          )}
          <Field label="Song part">
            <Segmented className="w-full" value={st.songPart ?? "start"} onChange={(v) => S().update((d) => void ((d.style.songPart = v), (d.style.songStart = null)))} options={SONG_PARTS} />
          </Field>
        </div>
        <Field label="Beat effects" hint={RECIPE_PRESETS.find((p) => p.id === fx)?.hint}>
          <Select<string>
            aria-label="Beat effects"
            value={fx}
            options={fxOptions}
            onChange={(v) => {
              const preset = RECIPE_PRESETS.find((p) => p.id === v);
              if (preset || v === "auto") S().update((d) => void (d.style.beatRecipe = preset ? preset.make() : null));
            }}
          />
        </Field>
        <div>
          <p className="mb-2 text-xs font-medium text-muted">Filter</p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            {first && (
              <div className="shrink-0 self-center sm:self-start">
                <FilterPreview key={first.id} asset={first} look={look === "auto" ? "none" : look} width={pw} height={Math.round((pw * h) / w)} />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <button
                type="button"
                onClick={() => S().update((d) => void (d.style.look = "auto"))}
                className={cn("w-full rounded-md border px-3 py-2 text-left text-xs", look === "auto" ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel hover:border-line-2")}
              >
                <span className="font-semibold">Auto</span> <span className="text-muted">· the app picks</span>
              </button>
              <LookGrid value={look} onPick={(l) => S().update((d) => void (d.style.look = l))} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
