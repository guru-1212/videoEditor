"use client";
import { rememberWater } from "@/lib/client/water-prefs";
import { staleWater, waterClips, waterPhotos, waterScene } from "@/lib/engine/water";
import { LOCAL_MODE } from "@/lib/local/mode";
import { CleanVoice } from "./CleanVoice";
import { ownSound } from "@/lib/client/clean-voice";
import { ArrowLeft, ArrowRight, AudioLines, Check, ChevronDown, ChevronRight, Crosshair, Download, Film, FolderOpen, ImagePlus, ListOrdered, Loader2, Palette, Mic2, Music4, PartyPopper, RefreshCw, Scissors, Shuffle, SlidersHorizontal, Sparkles, Type, Wand2, X, Zap } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { styleScene } from "@/lib/client/demo";
import { useMediaQuery } from "@/lib/client/media-query";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { newSeed } from "@/lib/engine/random";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { shakeLabel, steadyOn } from "@/lib/engine/stabilize";
import { applyStyleChoice, keepsWhole, styleOf } from "@/lib/engine/styles";
import { ASPECT_RATIOS, type AspectRatio, type Feel, type ReelLength, type StyleSettings } from "@/lib/engine/types";
import { FEEL_IDS, FEELS } from "@/lib/engine/feel";
import { AssetTile } from "@/components/library/AssetTile";
import { DropZone } from "@/components/library/DropZone";
import { ScenePreview } from "@/components/gallery/ScenePreview";
import { Button, cn, Field, Progress, Segmented, Select, Spinner, TextInput, Toggle } from "@/components/ui";
import { LENGTHS, SONG_PARTS, StylePicker } from "./LeftPanel";
import { getTextTemplate, templateValues } from "@/lib/engine/text-templates";
import { TextTemplateFields, TextTemplateGrid } from "./TextTemplatePicker";
import { BeatPlanCard } from "./BeatPlan";
import { askUsesFor, RemoveMediaButton } from "./MediaUses";
import { SongFromLink, SongPlayer } from "./SongTools";
import { MyStylePreview } from "./StylePreview";
import { LyricsPanel, LyricsPlacer, songLyrics } from "./Lyrics";
import { LookGrid } from "./Inspector";
import { FilterPreview } from "./FilterPreview";
import { StepBeatFx } from "./BeatFxStep";
import { StepBackLight } from "./BackLight";
import { rememberBack } from "@/lib/client/back-prefs";
import { StepGlowLook } from "./BeatGlow";
import { LOOKS } from "@/lib/engine/looks";
import { rememberAsk } from "@/lib/client/ask-prefs";
import { challengeVideo } from "@/lib/engine/challenge";
import { StepChallenge, StepCount, StepReaction } from "./ChallengeSteps";
import { StepsSongPart, StepStepsLook, StepStepsWords } from "./BeatSteps";
import { rememberSteps } from "@/lib/client/steps-prefs";
import { staleSteps, stepsClips } from "@/lib/engine/beat-steps";
import { toysOf } from "@/lib/engine/beat-steps-figures";
import { StepTalkLook, StepVoices, StepWhoTalks, useTalkBusy } from "./TalkSteps";
import { rememberTalk } from "@/lib/client/talk-prefs";
import { validCut } from "@/lib/engine/cuts";
import type { Asset, Project } from "@/lib/engine/types";
import { StepChat, StepClips, StepList, StepSongLook } from "./AskSteps";
import { cuttable, StepCut, useCutAt } from "./CutStep";
import { StepWaterLook } from "./Water";
import { Hero } from "./WizardParts";

/** What "Continue video" does (media order). */
const CONTINUE_HINT = "Each video plays from start to end, cut on the beats, then the next one (in the Media order). The reel is as long as your videos.";

const S = () => useEditor.getState();

/** A video this long (seconds) or longer gets "Continue video" picked for it. */
const LONG_VIDEO = 20;
/** Projects that already got "Continue video" by themselves (so changing it sticks). */
const autoPicked = new Set<string>();
/** "Make reel now" in the Beat FX step: after Generate, straight to the timeline (no Done screen). */
let straightToTimeline = false;

/**
 * Steps in order. `id` is what a project saves as `wizardStep`: ids stay fixed so saved projects
 * reopen on the same step ("Text" came later, so it has id 8; "Words", the song's words, id 9;
 * "Order", how the videos play, id 11; "Filter", the colour look, id 12; "Cut", id 14; "Name" was 0
 * and is 22 now, so a new project (0) opens on its first step).
 */
type StepName =
  | "Name" | "Music" | "Beats" | "Media" | "Cut" | "Order" | "Steady" | "Filter" | "Beat FX" | "Style" | "Text" | "Details" | "Words" | "Generate" | "Done"
  | "Chat" | "List" | "Clips" | "Song & look" | "Challenge" | "Count" | "Reaction"
  | "Voices" | "Who talks" | "Look"
  | "Step words" | "Ball look" | "Water"
  | "Light";
type Step = { id: number; name: StepName; label?: string };
/** The normal way: four steps. "Done" is the end of "Make" (it has no number of its own). */
const STEPS: Step[] = [
  { id: 3, name: "Media", label: "Clips" },
  { id: 1, name: "Music", label: "Song" },
  { id: 4, name: "Style" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
/** The "Simple" template: the videos stay whole, so there is no style to pick, only the words. */
const SIMPLE_STEPS: Step[] = [
  { id: 3, name: "Media", label: "Video" },
  { id: 1, name: "Music", label: "Song" },
  { id: 8, name: "Text" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
/** A "Beat Glow" reel: "Simple", with the light behind the person instead of words. */
const GLOW_STEPS: Step[] = [
  { id: 3, name: "Media", label: "Video" },
  { id: 1, name: "Music", label: "Song" },
  { id: 40, name: "Light" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
/** A "Backlight" reel: photos or videos. */
const BACK_STEPS: Step[] = GLOW_STEPS.map((s) => (s.id === 3 ? { ...s, label: "Media" } : s));
/** An "AI Talk" reel. "Who talks" only for a recording with both voices in it. */
const TALK_STEPS: Step[] = [
  { id: 23, name: "Voices" },
  { id: 24, name: "Who talks" },
  { id: 25, name: "Look" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
/** A "Beat Steps" reel: only a song is needed. */
const BALL_STEPS: Step[] = [
  { id: 1, name: "Music", label: "Song" },
  { id: 26, name: "Step words", label: "Words" },
  { id: 27, name: "Ball look", label: "Look" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
/** A "Water drops" reel: photos and a song. */
const WATER_STEPS: Step[] = [
  { id: 3, name: "Media", label: "Photos" },
  { id: 1, name: "Music", label: "Song" },
  { id: 28, name: "Water" },
  { id: 6, name: "Generate", label: "Make" },
  { id: 7, name: "Done" },
];
const TALK_STEPS_KNOWN = TALK_STEPS.filter((s) => s.name !== "Who talks");
type Flow = Pick<Project, "ask" | "talk" | "steps" | "water" | "style">;
/** Clean voice for the whole "Simple" reel: also for the one that is on the timeline already. */
const cleanOwnSound = (on: boolean) =>
  useEditor.getState().update((d) => {
    d.cleanVoice = on;
    for (const c of d.clips) if (c.type === "media" && c.assetId) c.voice = on;
  });

const isSimple = (p: Flow) => !p.ask && !p.talk && !p.steps && !p.water && keepsWhole(p.style);

/** Everything else is optional: a page opened from "More options" in the step it belongs to. */
type Extra = Step & { of: "Media" | "Music" | "Style"; label: string; icon: React.ReactNode };
const EXTRAS: Extra[] = [
  { id: 14, name: "Cut", of: "Media", label: "Cut your videos", icon: <Scissors size={16} /> },
  { id: 11, name: "Order", of: "Media", label: "How videos play", icon: <ListOrdered size={16} /> },
  { id: 10, name: "Steady", of: "Media", label: "Steady shaky videos", icon: <Crosshair size={16} /> },
  { id: 22, name: "Name", of: "Media", label: "Name and shape", icon: <Film size={16} /> },
  { id: 2, name: "Beats", of: "Music", label: "Beats found", icon: <AudioLines size={16} /> },
  { id: 9, name: "Words", of: "Music", label: "Song words", icon: <Mic2 size={16} /> },
  { id: 12, name: "Filter", of: "Style", label: "Filter", icon: <Palette size={16} /> },
  { id: 13, name: "Beat FX", of: "Style", label: "Beat effects", icon: <Zap size={16} /> },
  { id: 8, name: "Text", of: "Style", label: "Text on the reel", icon: <Type size={16} /> },
  { id: 5, name: "Details", of: "Style", label: "Length and feel", icon: <SlidersHorizontal size={16} /> },
];
const extraOf = (p: Flow & Pick<Project, "wizardStep">) => {
  if (p.ask || p.talk || flowOf(p).some((s) => s.id === p.wizardStep)) return undefined;
  const e = EXTRAS.find((x) => x.id === p.wizardStep);
  // A falling ball and water drops have only the page with the beats that were found.
  return (p.steps || p.water) && e?.name !== "Beats" ? undefined : e;
};
/** The step whose "More options" has the pages of `of`: "Simple" has Text where the others have Style. */
const homeOf = (p: Flow, of: Extra["of"]): StepName => (of === "Style" && isSimple(p) ? (p.style.glow ? "Light" : "Text") : of);
/** "More options" stays open while going in and out of its pages. */
const useMoreOpen = create<{ open: boolean }>()(() => ({ open: false }));
/** An "Ask ChatGPT" reel has its own, shorter way. */
const ASK_STEPS: Step[] = [
  { id: 15, name: "Chat" },
  { id: 16, name: "List" },
  { id: 17, name: "Clips" },
  { id: 14, name: "Cut" },
  { id: 18, name: "Song & look" },
  { id: 6, name: "Generate" },
  { id: 7, name: "Done" },
];
/** A "Challenge" reel: the same way with its own words, the counting and the reaction. */
const CHALLENGE_STEPS: Step[] = [
  { id: 15, name: "Chat" },
  { id: 19, name: "Challenge" },
  { id: 17, name: "Clips" },
  { id: 14, name: "Cut" },
  { id: 20, name: "Count" },
  { id: 21, name: "Reaction" },
  { id: 18, name: "Song & look" },
  { id: 6, name: "Generate" },
  { id: 7, name: "Done" },
];
/** Steps of the normal way opened from elsewhere (Ask › "Beat effects"): the same choices are in "Song & look". */
const SONG_LOOK_IDS = [1, 2, 12, 13];

const flowOf = (p: Flow) => (p.steps ? BALL_STEPS : p.water ? WATER_STEPS : p.talk ? (p.talk.voices.length && p.talk.voices.every((v) => v.who !== "both") ? TALK_STEPS_KNOWN : TALK_STEPS) : p.ask?.challenge ? CHALLENGE_STEPS : p.ask ? ASK_STEPS : isSimple(p) ? (p.style.glow?.back ? BACK_STEPS : p.style.glow ? GLOW_STEPS : SIMPLE_STEPS) : STEPS);
function stepOf(p: Project): number {
  const flow = flowOf(p);
  const extra = extraOf(p);
  if (extra) return flow.findIndex((s) => s.name === homeOf(p, extra.of));
  const i = flow.findIndex((s) => s.id === p.wizardStep);
  if (i < 0 && p.ask && SONG_LOOK_IDS.includes(p.wizardStep)) return flow.findIndex((s) => s.name === "Song & look");
  return Math.max(0, i);
}
const indexIn = (p: Flow) => (name: StepName) => flowOf(p).findIndex((s) => s.name === name);

export function Wizard() {
  const open = useEditor((s) => s.wizardOpen);
  const project = useEditor((s) => s.project)!;
  const flow = flowOf(project);
  const at = indexIn(project);
  const step = stepOf(project);
  const extra = extraOf(project);
  const cur = extra?.name ?? flow[step].name;
  const go = (to: Step) => {
    if (to.name === "Cut" && cur !== "Cut") useCutAt.setState({ at: 0 });
    S().update((d) => void (d.wizardStep = to.id), { history: false });
  };
  const setStep = (n: number) => go(flow[Math.max(0, Math.min(flow.length - 1, n))]);
  const numbered = project.ask ? flow : flow.filter((s) => s.name !== "Done");
  const simple = isSimple(project);
  useLongVideoPlaysOn(open && !simple && !project.talk && !project.steps && !project.water && step < at("Generate"));
  const close = () => {
    S().set({ wizardOpen: false });
    // Another song was picked for a falling ball (or water drops) that is on the timeline already.
    const p = S().project;
    if (p?.analysis && (staleSteps(p) || staleWater(p))) S().generate({ mode: "full", seed: newSeed() });
  };

  return (
    <D.Root open={open} onOpenChange={(o) => !o && close()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md" />
        <D.Content
          onKeyDown={(e) => e.stopPropagation()}
          className="fixed left-1/2 top-1/2 z-50 flex h-[94dvh] w-[min(880px,95vw)] sm:h-[min(720px,92dvh)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line-2 bg-panel shadow-2xl outline-none"
        >
          <D.Title className="sr-only">Guided setup</D.Title>
          <D.Description className="sr-only">Create your reel step by step</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-5 py-3">
            <Sparkles size={16} className="hidden shrink-0 text-accent-2 sm:block" />
            <span className="hidden shrink-0 whitespace-nowrap text-sm font-semibold sm:inline">Create your reel</span>
            {/* Wraps onto more lines instead of hiding the last steps off the edge. */}
            <ol className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-[3px] gap-y-1.5 sm:gap-x-1" data-wizard-steps>
              {numbered.map(({ name: s, label }, i) => (
                <li key={s} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => i <= step && setStep(i)}
                    className={cn(
                      "flex items-center gap-1 whitespace-nowrap rounded-full font-medium transition-colors",
                      project.ask ? "h-6 text-[10px]" : "h-9 text-xs sm:h-7",
                      i === step || !project.ask ? "px-2.5 sm:px-2" : "px-1.5 sm:px-2",
                      i === step ? "bg-accent text-white" : i < step ? "bg-accent-soft text-accent-2 hover:bg-accent/30" : "bg-panel-3 text-faint",
                    )}
                  >
                    {i < step ? <Check size={10} strokeWidth={3} /> : <span>{i + 1}</span>}
                    {/* The longer ways: on a phone only the current step shows its name (the others are numbers). */}
                    <span className={i === step || !project.ask ? "inline" : "hidden md:inline"}>{label ?? s}</span>
                  </button>
                  {i < numbered.length - 1 && <span className={cn("hidden h-px w-2 sm:block", i < step ? "bg-accent/60" : "bg-line-2")} />}
                </li>
              ))}
            </ol>
            <D.Close className="shrink-0 rounded-md p-1 text-muted hover:bg-panel-3 hover:text-fg" aria-label="Close guided setup">
              <X size={17} />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 md:px-8 md:py-6">
            {cur === "Name" && <StepName />}
            {cur === "Music" && <StepMusic onSkip={() => setStep(step + 1)} />}
            {cur === "Beats" && <StepBeats />}
            {cur === "Media" && <StepMedia />}
            {cur === "Chat" && <StepChat />}
            {cur === "List" && <StepList />}
            {cur === "Challenge" && <StepChallenge />}
            {cur === "Count" && <StepCount />}
            {cur === "Reaction" && <StepReaction />}
            {cur === "Clips" && <StepClips />}
            {cur === "Voices" && <StepVoices />}
            {cur === "Who talks" && <StepWhoTalks />}
            {cur === "Look" && <StepTalkLook />}
            {cur === "Step words" && <StepStepsWords />}
            {cur === "Ball look" && <StepStepsLook />}
            {cur === "Water" && <StepWaterLook />}
            {cur === "Light" && (
              <>
                {project.style.glow?.back ? <StepBackLight /> : <StepGlowLook />}
                <MoreOptions of="Style" onOpen={go} />
              </>
            )}
            {cur === "Song & look" && <StepSongLook />}
            {cur === "Cut" && <StepCut />}
            {cur === "Order" && <StepOrder />}
            {cur === "Steady" && <StepSteady />}
            {cur === "Filter" && <StepFilter />}
            {cur === "Beat FX" && <StepBeatFx />}
            {cur === "Style" && <StepStyle more={<MoreOptions of="Style" onOpen={go} />} />}
            {cur === "Text" && <StepText more={simple ? <MoreOptions of="Style" onOpen={go} /> : null} />}
            {cur === "Details" && <StepDetails />}
            {cur === "Words" && <StepWords />}
            {cur === "Generate" && (
              <StepGenerate
                onDone={() => {
                  if (S().project?.ask) rememberAsk(S().project!);
                  rememberTalk(S().project!);
                  rememberSteps(S().project!);
                  rememberWater(S().project!);
                  if (S().project!.style.glow?.back) rememberBack(S().project!.style.glow!, S().project!.style.reelLength);
                  setStep(at("Done"));
                  if (straightToTimeline) {
                    straightToTimeline = false;
                    close();
                  }
                }}
              />
            )}
            {cur === "Done" && <StepDone onClose={close} onRedo={() => setStep(at("Generate"))} />}
            {(cur === "Media" || cur === "Music") && <MoreOptions of={cur} onOpen={go} />}
          </div>
          <Footer step={step} setStep={setStep} close={close} />
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Footer({ step, setStep, close }: { step: number; setStep: (n: number) => void; close: () => void }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const readyMedia = project.water ? waterPhotos(project, assets).length : project.media.filter((m) => assets[m.assetId]?.status === "ready").length;
  const processing = project.media.some((m) => assets[m.assetId]?.status === "processing");
  const uploading = useEditor((s) => s.uploads.some((u) => !u.error));
  const talkBusy = useTalkBusy();
  const at = indexIn(project);
  const extra = extraOf(project);
  const cur = extra?.name ?? flowOf(project)[step].name;
  const videos = cuttable(project, assets).length;
  const cutAt = Math.min(useCutAt((s) => s.at), Math.max(0, videos - 1));
  let canNext = true;
  let hint = "";
  if (cur === "Music" && !project.audioAssetId) hint = isSimple(project) ? "No song? Your video keeps its own sound" : "No song? The cuts then follow a steady beat";
  if ((project.steps && (cur === "Music" || cur === "Ball look")) || (project.water && (cur === "Music" || cur === "Water"))) {
    const song = project.audioAssetId ? assets[project.audioAssetId] : undefined;
    const why = !song ? "Add your song first" : project.analysisStatus === "error" ? "The beats weren’t found: try again" : !project.analysis ? "Finding the beats…" : "";
    canNext = !why;
    hint = why;
    if (cur === "Ball look" && !why && project.steps?.look.ball === "photo" && !(project.steps.look.photo && assets[project.steps.look.photo])) hint = "No photo yet: a plain coin is used";
    if (cur === "Ball look" && !why && project.steps?.look.hidden?.on && !project.steps.look.hidden.photo) hint = "Choose the photo to hide, or take it off";
    if (cur === "Ball look" && !why && project.steps?.look.place?.on && !(project.steps.look.place.photo && assets[project.steps.look.place.photo])) hint = "Choose a photo of your place, or take it off";
    if (cur === "Ball look" && !why && project.steps?.look.wall === "video" && (processing || uploading)) {
      canNext = false;
      hint = "Getting your video ready…";
    }
  }
  if (cur === "Step words") hint = project.steps && toysOf(project.steps.look) ? "The figures show no words: just go on" : songLyrics(project)?.lines.length ? "" : "No words? Just go on";
  if ((cur === "Media" || cur === "Clips") && readyMedia === 0) {
    canNext = false;
    hint = processing ? "Processing your files…" : cur === "Clips" ? "Add at least one clip" : project.water ? "Add at least one photo" : "Add at least one photo or video";
  }
  if (cur === "Media" && project.water && readyMedia > 0 && (processing || uploading)) {
    canNext = false;
    hint = "Getting your photos ready…";
  }
  if (cur === "Clips" && readyMedia > 0 && processing) {
    // Cut comes next: every clip has to be there for it.
    canNext = false;
    hint = "Getting your clips ready…";
  }
  const chat = project.ask?.chat ? assets[project.ask.chat.assetId] : undefined;
  if (cur === "Chat" && !project.ask?.chat) hint = `No video? The reel then starts with the ${project.ask?.challenge ? "challenge" : "list"}`;
  const react = project.ask?.react ? assets[project.ask.react.assetId] : undefined;
  if ((cur === "Chat" && chat?.status === "processing") || (cur === "Reaction" && react?.status === "processing")) {
    canNext = false;
    hint = "Getting the video ready…";
  }
  if (cur === "Clips" && project.ask?.challenge && readyMedia > 0 && !processing && !challengeVideo(project.media, assets)) {
    canNext = false;
    hint = "Add the video of the challenge";
  }
  if (cur === "Challenge" && !project.ask?.challenge?.title.trim()) hint = "No challenge text: the reel has no card";
  if (cur === "Count") hint = project.ask?.challenge?.result === "fail" ? "Result: failed" : "Result: passed";
  if (cur === "Cut" && videos > 1) hint = `Video ${cutAt + 1} of ${videos}`;
  if (cur === "Song & look" && !project.audioAssetId) hint = "No song: the clips change on a steady beat";
  const voicesReady = !!project.talk?.voices.length && !talkBusy.listening.length;
  if (cur === "Voices" && !voicesReady) {
    canNext = false;
    hint = talkBusy.listening.length ? "Listening…" : "Add the recording first";
  }
  if (cur === "Look" && (!voicesReady || talkBusy.picture || !project.talk?.picture || !assets[project.talk.picture] || project.talk.shape !== project.settings.aspectRatio)) {
    canNext = false;
    hint = voicesReady ? "Making the picture…" : "Add the recording first";
  }
  if (step >= at("Generate")) return null;
  // A page of "More options" goes back to the step it was opened from.
  const next = () => {
    if (cur === "Cut" && cutAt < videos - 1) return useCutAt.setState({ at: cutAt + 1 });
    setStep(extra ? step : step + 1);
  };
  return (
    <div className="flex items-center gap-1 border-t border-line px-3 py-3 sm:gap-3 sm:px-6">
      {step > 0 || extra ? (
        <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={() => {
            if (cur === "Cut" && cutAt > 0) return useCutAt.setState({ at: cutAt - 1 });
            setStep(extra ? step : step - 1);
          }}>
          Back
        </Button>
      ) : (
        <Button variant="ghost" onClick={close}>
          Skip — I’ll edit manually
        </Button>
      )}
      {/* Cut: a phone has no room for it beside three buttons, and the numbered pictures above say the same. */}
      <span className="ml-auto min-w-0 text-xs text-muted">{cur === "Cut" ? <span className="hidden sm:inline">{hint}</span> : hint}</span>
      {cur === "Cut" && cutAt < videos - 1 && (
        <Button variant="ghost" onClick={() => setStep(extra ? step : step + 1)} data-wizard-skip-cut>
          Skip the rest
        </Button>
      )}
      {cur === "Beat FX" && (
        // Skip the remaining steps: generate with what is chosen so far and open the timeline.
        <Button
          variant="ghost"
          icon={<Wand2 size={14} />}
          data-wizard-straight
          title="Make the reel now with these beat effects and open the timeline "
          onClick={() => {
            straightToTimeline = true;
            setStep(at("Generate"));
          }}
        >
          Make reel now
        </Button>
      )}
      <Button variant="primary" disabled={!canNext} onClick={next} data-wizard-next>
        {cur === "Cut" && cutAt < videos - 1 ? "Next video" : extra ? "Done" : cur === "Song & look" || cur === "Style" || cur === "Text" || cur === "Look" || cur === "Ball look" || cur === "Water" ? "Make reel" : "Next"} {extra && !(cur === "Cut" && cutAt < videos - 1) ? <Check size={15} /> : <ArrowRight size={15} />}
      </Button>
    </div>
  );
}

/** What each page of "More options" is set to now, in a few words; null = nothing there for this reel. */
function useExtraValues(): Partial<Record<StepName, string | null>> {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const job = useEditor((s) => s.steadyJob);
  const st = project.style;
  const videos = cuttable(project, assets);
  const cuts = videos.filter(({ m }) => m.cut).length;
  const checked = videos.filter(({ asset }) => asset.stab).length;
  const song = !!project.audioAssetId;
  return {
    Name: `${project.name} · ${project.settings.aspectRatio}`,
    Cut: videos.length ? (cuts ? `${cuts} of ${videos.length} cut` : videos.length === 1 ? "The whole video" : "The whole videos") : null,
    Order: ORDERS.find((o) => o.value === st.orderMode)?.label ?? "",
    Steady: videos.length ? (job ? "Checking…" : checked ? `${checked} of ${videos.length} checked` : "Not checked") : null,
    Beats: !song ? null : project.analysisStatus === "done" && project.analysis ? `${Math.round(project.analysis.bpm)} BPM · ${project.beats.length} beats` : project.analysisStatus === "error" ? "Didn’t work" : project.analysisStatus === "pending" ? "Listening…" : "Not yet",
    Words: !song ? null : st.lyrics?.on && songLyrics(project)?.lines.length ? "On" : "Off",
    Filter: !st.look || st.look === "auto" ? (isSimple(project) ? "None" : "The style picks") : LOOKS[st.look].label,
    "Beat FX": st.beatRecipe ? "Your own" : !st.beatFx ? "Off" : isSimple(project) ? "Zoom and shake on the big beats" : "The style picks",
    Text: getTextTemplate(st.textTemplate ?? "none")?.name ?? (st.title.trim() || "None"),
    Details: isSimple(project) || st.orderMode === "continue" ? "As long as your videos" : st.reelLength === "full" ? "The full song" : `${st.reelLength} seconds`,
  };
}

/** The optional pages of a step, each with what it is set to now. */
function MoreOptions({ of, onOpen }: { of: Extra["of"]; onOpen: (e: Extra) => void }) {
  const open = useMoreOpen((s) => s.open);
  const values = useExtraValues();
  const project = useEditor((s) => s.project)!;
  const simple = isSimple(project);
  const rows = EXTRAS.filter((e) => e.of === of && values[e.name] !== null && !(simple && (e.name === "Order" || (e.name === "Text" && !project.style.glow))) && !((project.steps || project.water) && e.name !== "Beats"));
  if (!rows.length) return null;
  return (
    <div className={cn("border-line", of === "Style" ? "mb-4 border-b pb-3" : "mt-6 border-t pt-3")} data-more-options>
      <button type="button" aria-expanded={open} onClick={() => useMoreOpen.setState({ open: !open })} className="flex h-11 w-full items-center gap-2 text-sm font-medium text-muted hover:text-fg" data-more-options-open>
        <SlidersHorizontal size={16} /> More options
        <ChevronDown size={16} className={cn("ml-auto transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="mt-1 grid gap-2 sm:grid-cols-2">
          {rows.map((e) => (
            <li key={e.name}>
              <button type="button" onClick={() => onOpen(e)} data-option={e.name} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2 text-left hover:border-line-2">
                <span className="shrink-0 text-muted">{e.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{e.label}</span>
                  <span className="block truncate text-xs text-muted">{values[e.name]}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-faint" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Seconds of each video that is ready: as long as the part picked for it. */
function videoLengths(project: Project, assets: Record<string, Asset>): number[] {
  return project.media.flatMap((m) => {
    const a = assets[m.assetId];
    if (a?.kind !== "video" || a.status !== "ready") return [];
    const cut = validCut(m.cut, a);
    return [cut ? cut.out - cut.in : (a.duration ?? 0)];
  });
}

/** A long video plays on from start to end unless the user picks another way ("How videos play"). Once per reel. */
function useLongVideoPlaysOn(active: boolean) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const long = videoLengths(project, assets).some((s) => s >= LONG_VIDEO);
  const fresh = !project.ask && !project.generation;
  useEffect(() => {
    if (!active || !long || !fresh || autoPicked.has(project.id)) return;
    autoPicked.add(project.id);
    if (S().project?.style.orderMode === "smart") S().update((d) => void (d.style.orderMode = "continue"));
  }, [active, long, fresh, project.id]);
}

function StepName() {
  const project = useEditor((s) => s.project)!;
  return (
    <>
      <Hero icon={<Film size={20} />} title="Name and shape" text="Give the reel a name and pick where it’s going." />
      <div className="max-w-md space-y-5">
        <Field label="Project name">
          <TextInput value={project.name} onChange={(e) => S().update((d) => void (d.name = e.target.value), { history: false })} className="h-10 text-base" />
        </Field>
        <Field group label="Format">
          <div className="grid grid-cols-4 gap-2">
            {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => {
              const { w, h } = ASPECT_RATIOS[a];
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() =>
                    S().update((d) => {
                      d.settings.aspectRatio = a;
                      d.exportSettings.aspectRatio = a;
                    })
                  }
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-xl border p-3 transition-colors",
                    project.settings.aspectRatio === a ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2",
                  )}
                >
                  <span className="rounded-sm border-2 border-current text-muted" style={{ width: (w / Math.max(w, h)) * 34, height: (h / Math.max(w, h)) * 34 }} />
                  <span className="text-xs font-semibold">{a}</span>
                  <span className="text-[10px] text-faint">{a === "9:16" ? "Reels / TikTok" : a === "4:5" ? "Feed" : a === "1:1" ? "Square" : "YouTube"}</span>
                </button>
              );
            })}
          </div>
        </Field>
      </div>
    </>
  );
}

function StepMusic({ onSkip }: { onSkip: () => void }) {
  const touch = useMediaQuery("(max-width: 639px)");
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const music = project.audioAssetId ? assets[project.audioAssetId] : undefined;
  const library = Object.values(assets).filter((a) => a.kind === "audio" && a.status !== "error");
  const [showLib, setShowLib] = useState(false);
  return (
    <>
      <Hero icon={<Music4 size={20} />} title={project.steps || project.water ? "Add your song" : "Add your music"} text={project.steps ? "The ball lands on a step on every beat. The app finds the beats by itself." : project.water ? "A drop falls on your photo on every beat. The app finds the beats by itself." : isSimple(project) ? "Your video is not cut. The effects hit on the song’s big beats, and the beats are marked on the timeline." : "The edit is built around the song: cuts land on beats, energy drives the pace, and the drop gets your best shots."} />
      {music && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-audio/40 bg-audio/10 p-3">
          <AudioLines size={20} className="text-audio" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{music.name}</p>
            <p className="text-xs text-muted">{music.duration ? formatTime(music.duration) : "Processing…"}</p>
          </div>
          <Check size={18} className="text-ok" />
        </div>
      )}
      {music && (
        <div className="-mt-2 mb-4">
          <SongPlayer asset={music} />
        </div>
      )}
      <DropZone onFiles={(f) => void S().upload(f.slice(0, 1), { asMusic: true, addToProject: false })} accept={ACCEPT.music} multiple={false} title={music ? "Use a different song" : touch ? "Tap to add a song" : "Drop a song here or click to browse"} hint={`${FORMATS.audio.label}, or a video: its sound is used`} />
      <div className="mt-3">
        <SongFromLink compact={!!music} />
      </div>
      {LOCAL_MODE && isSimple(project) && !music && ownSound(project, assets).length > 0 && (
        <div className="mt-4 rounded-xl border border-line bg-panel-2 p-3">
          <CleanVoice ids={ownSound(project, assets)} checked={!!project.cleanVoice} onChange={cleanOwnSound} hint="Without a song your video keeps its own sound. This takes the noise away and makes the words clearer." />
        </div>
      )}
      <div className="mt-3 flex items-center gap-3">
        {library.length > 0 && (
          <Button variant="ghost" size="sm" icon={<FolderOpen size={14} />} onClick={() => setShowLib(!showLib)}>
            {showLib ? "Hide library" : `Pick from library (${library.length})`}
          </Button>
        )}
        {!project.steps && !project.water && <button type="button" onClick={onSkip} className="ml-auto text-xs text-muted hover:text-fg hover:underline">
          {isSimple(project) ? "No song: keep the video’s own sound" : "No music — use a steady 120 BPM grid"}
        </button>}
      </div>
      {showLib && (
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
          {library.map((a) => (
            <AssetTile key={a.id} asset={a} selected={a.id === project.audioAssetId} onClick={() => a.id !== project.audioAssetId && S().setMusic(a)} />
          ))}
        </div>
      )}
      {music && project.analysisStatus !== "done" && (
        <div className="mt-4 rounded-xl border border-line bg-panel-2 p-3" data-song-beats>
          <BeatsStatus />
        </div>
      )}
      {music && project.analysisStatus === "done" && (project.steps || project.water ? <div className="mt-4"><StepsSongPart /></div> : <BeatPlanCard className="mt-4" />)}
    </>
  );
}

const ORDERS: { value: StyleSettings["orderMode"]; label: string; text: string; icon: React.ReactNode }[] = [
  { value: "continue", label: "Continue video", text: CONTINUE_HINT, icon: <Film size={18} /> },
  { value: "smart", label: "Best moments", text: "The best parts of your videos and photos, with the sharpest, brightest shots on the drop.", icon: <Sparkles size={18} /> },
  { value: "library", label: "As I ordered them", text: "Your photos and videos in the order you added them, best parts of each video.", icon: <ListOrdered size={18} /> },
  { value: "shuffle", label: "Shuffle", text: "A different mix each time you generate.", icon: <Shuffle size={18} /> },
];

/**
 * How the videos play: "Continue video" (each video start to end, cut on the beats) or picked
 * moments. A long video gets "Continue video" picked for it, once; the user can change it.
 */
function StepOrder() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const mode = project.style.orderMode;
  const lengths = videoLengths(project, assets);
  const longest = Math.max(0, ...lengths);
  const total = lengths.reduce((s, d) => s + d, 0);
  const long = longest >= LONG_VIDEO;
  return (
    <>
      <Hero
        icon={<Film size={20} />}
        title="How should your videos play?"
        text={long ? "You added a long video, so it plays on from start to end: every cut is on a beat and each clip starts where the one before stopped. Pick another way if you prefer." : "Play each video on from start to end, or let the app pick the best moments."}
      />
      <div className="grid max-w-2xl gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Media order" data-wizard-order>
        {ORDERS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            data-order-choice={o.value}
            onClick={() => S().update((d) => void (d.style.orderMode = o.value))}
            className={cn("flex items-start gap-3 rounded-xl border p-3 text-left transition-colors", mode === o.value ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2")}
          >
            <span className={cn("mt-0.5 shrink-0", mode === o.value ? "text-accent-2" : "text-muted")}>{o.icon}</span>
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-sm font-semibold">
                {o.label}
                {o.value === "continue" && long && <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-medium text-white">Recommended</span>}
              </span>
              <span className="mt-0.5 block text-xs text-muted">{o.text}</span>
            </span>
          </button>
        ))}
      </div>
      {mode === "continue" && (
        <div className="mt-4 max-w-2xl space-y-1.5 rounded-xl border border-line bg-panel-2 p-3 text-xs text-muted" data-continue-hint>
          {total > 0 && <p>Your videos run {formatTime(total)}: the reel will be about that long, so the Length in “Length and feel” isn’t used.</p>}
          <p>Later, trim a clip on the timeline and the next clip plays on from the new cut, so no part of the video is skipped.</p>
        </div>
      )}
    </>
  );
}

/**
 * Optional: videos are checked for camera shake only when the user asks (it takes about as long
 * as the videos play), and shaky ones are steadied (the edges are cropped a little). Skippable.
 */
function StepSteady() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const job = useEditor((s) => s.steadyJob);
  const on = project.style.stabilize !== false;
  const videos = project.media.map((m) => assets[m.assetId]).filter((a) => a?.kind === "video" && a.status === "ready");
  const skipped = useEditor((s) => s.steadySkipped);
  const unchecked = videos.filter((a) => !a!.stab);
  const playTime = unchecked.reduce((s, a) => s + (a!.duration ?? 0), 0);
  const start = () => {
    if (!on) cmd.setSteady(true);
    void cmd.steadyVideos(unchecked.map((a) => a!.id));
  };
  return (
    <>
      <Hero
        icon={<Crosshair size={20} />}
        title="Steady shaky videos (optional)"
        text="Tap “Steady my videos” to check them for camera shake: the shaky ones are steadied (the picture is moved against the shake and a little of the edges is cropped), steady ones are left alone. It takes about as long as the videos play."
      />
      <div className="max-w-lg space-y-4" data-wizard-steady>
        {!videos.length && <p className="rounded-xl border border-line bg-panel-2 p-3 text-sm text-muted">There are no videos in this reel. Photos don’t need steadying.</p>}
        {videos.length > 0 && !job && unchecked.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel-2 p-3">
            <Button variant="primary" icon={<Crosshair size={15} />} onClick={start} data-steady-start>
              Steady my {unchecked.length === 1 ? "video" : `${unchecked.length} videos`}
            </Button>
            <span className="text-xs text-muted">{playTime > 0 ? `Takes about ${formatTime(playTime)}.` : ""}</span>
          </div>
        )}
        {videos.length > 0 && (
          <ul className="space-y-2">
            {videos.map((a) => {
              const running = job && job.name === a.name;
              return (
                <li key={a.id} className="rounded-xl border border-line bg-panel-2 p-3" data-steady-row>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    {a.stab ? (
                      <span className={on && steadyOn("auto", a.stab) ? "text-accent-2" : "text-muted"}>
                        {shakeLabel(a.stab.shake)} · {on && steadyOn("auto", a.stab) ? "will be steadied" : "left as it is"}
                      </span>
                    ) : running ? (
                      <span className="text-muted">Checking… {Math.round(job.progress * 100)}%</span>
                    ) : (
                      <span className="text-faint">{skipped[a.id] === "failed" ? "Couldn’t be checked" : skipped[a.id] === "stopped" ? "Stopped" : job ? "Waiting" : "Not checked"}</span>
                    )}
                  </div>
                  {running && <Progress value={job.progress} className="mt-2" />}
                </li>
              );
            })}
          </ul>
        )}
        {on && job && (
          <div className="flex items-center gap-3 text-xs text-muted">
            <Loader2 size={14} className="animate-spin text-accent-2" /> Video {job.done + 1} of {job.total}. It takes about as long as the videos play. Tap Done and it carries on.
            <Button size="sm" variant="ghost" onClick={() => cmd.stopSteady()}>
              Stop
            </Button>
          </div>
        )}
        <p className="text-xs text-faint">Checked on your phone, nothing is uploaded. For one video: tap it on the timeline, then Motion › Steady.</p>
      </div>
    </>
  );
}

/**
 * The filter (colour look) for the whole reel, picked while the user's own video plays with it on.
 * "Auto" leaves it to the style, as before.
 */
function StepFilter() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const items = project.media.map((m) => assets[m.assetId]).filter((a) => a && a.kind !== "audio" && a.status === "ready");
  // A video shows a filter best; photos when there are no videos.
  const choices = [...items.filter((a) => a!.kind === "video"), ...items.filter((a) => a!.kind !== "video")];
  const [pick, setPick] = useState(0);
  const shown = choices[Math.min(pick, choices.length - 1)];
  const value = project.style.look ?? "auto";
  const look = value === "auto" ? "none" : value;
  const narrow = useMediaQuery("(max-width: 639px)");
  const pw = narrow ? 150 : 200;
  const ar = ASPECT_RATIOS[project.settings.aspectRatio] ?? ASPECT_RATIOS["9:16"];
  const ph = Math.round((pw * ar.h) / ar.w);
  const set = (v: typeof value) => S().update((d) => void (d.style.look = v));
  return (
    <>
      <Hero icon={<Palette size={20} />} title="Pick a filter" text="Tap a filter: your video plays with it on, exactly as it will look in the reel. Hold the video to see it without. Auto lets the style choose." />
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start" data-wizard-filter>
        <div className="sticky -top-5 z-10 -mx-4 flex shrink-0 flex-col items-center gap-2 border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
          {shown ? <FilterPreview key={shown.id} asset={shown} look={look} width={pw} height={ph} /> : <div className="grid place-items-center rounded-xl bg-panel-2 text-xs text-muted" style={{ width: pw, height: ph }}>Add a photo or video to see it here</div>}
          <p className="max-w-[220px] text-center text-[11px] text-muted" data-filter-name>
            {value === "auto" ? "Auto: the style picks a filter when you generate" : `${LOOKS[look].label}: ${LOOKS[look].description}`}
          </p>
          {choices.length > 1 && (
            <Select<string> aria-label="Video shown" value={String(Math.min(pick, choices.length - 1))} onChange={(v) => setPick(Number(v))} options={choices.map((a, i) => ({ value: String(i), label: a!.name }))} />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <button
            type="button"
            data-look="auto"
            onClick={() => set("auto")}
            className={cn("w-full rounded-md border px-3 py-2 text-left text-xs transition-colors", value === "auto" ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel-2 hover:border-line-2")}
          >
            <span className="font-semibold">Auto</span> <span className="text-muted">· the style picks</span>
          </button>
          <LookGrid value={value} onPick={(l) => set(l)} />
        </div>
      </div>
    </>
  );
}

/** Finding the song's beats: how far it is, or what to do when it didn't work. */
function BeatsStatus() {
  const project = useEditor((s) => s.project)!;
  const job = useEditor((s) => (project.analysisJobId ? s.jobs[project.analysisJobId] : undefined));
  const status = project.analysisStatus;
  return (
    <>
      {status === "pending" && (
        <div className="max-w-lg space-y-3">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 size={16} className="animate-spin text-accent-2" /> {job?.message || "Starting the analyzer…"}
          </div>
          <Progress value={job?.progress ?? 0.03} />
          <p className="text-xs text-faint">The first analysis after starting the app can take ~20 s while the analyzer warms up.</p>
        </div>
      )}
      {status === "error" && (
        <div className="max-w-lg space-y-3 rounded-xl bg-bad/10 p-4 text-sm text-bad">
          <p>{project.analysisError}</p>
          <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => void S().analyze()}>
            Try again
          </Button>
        </div>
      )}
      {status === "none" && project.audioAssetId && (
        <Button icon={<RefreshCw size={14} />} onClick={() => void S().analyze()}>
          Analyse beats
        </Button>
      )}
    </>
  );
}

function StepBeats() {
  const project = useEditor((s) => s.project)!;
  const a = project.analysis;
  const status = project.analysisStatus;
  const COLORS: Record<string, string> = { intro: "#3b82f6", verse: "#64748b", chorus: "#a855f7", drop: "#f97316", bridge: "#14b8a6", breakdown: "#0ea5e9", outro: "#6366f1", silence: "#334155" };
  return (
    <>
      <Hero icon={<AudioLines size={20} />} title="Listening to your song" text="Detecting tempo, every beat and downbeat, the energy curve and song sections — locally on your machine." />
      <BeatsStatus />
      {status === "done" && a && (
        <div className="space-y-5">
          <div className="grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Tempo", `${Math.round(a.bpm)} BPM`],
              ["Beats", String(project.beats.length)],
              ["Downbeats", String(a.downbeats.length)],
              ["Sections", String(a.sections.length)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-line bg-panel-2 p-3">
                <p className="text-xl font-bold">{v}</p>
                <p className="text-xs text-muted">{k}</p>
              </div>
            ))}
          </div>
          <div className="max-w-2xl">
            <div className="relative h-20 overflow-hidden rounded-xl border border-line bg-[#0e0e13]">
              <svg viewBox={`0 0 ${a.energy.values.length} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                <path d={`M0,100 ${a.energy.values.map((v, i) => `L${i},${100 - v * 90}`).join(" ")} L${a.energy.values.length},100 Z`} fill="#f5c54222" stroke="#f5c542" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
              </svg>
              {project.beats.filter((b) => b.downbeat).map((b) => (
                <span key={b.id} className="absolute bottom-0 h-3 w-px bg-beat/60" style={{ left: `${(b.time / a.duration) * 100}%` }} />
              ))}
            </div>
            <div className="mt-1.5 flex h-6 overflow-hidden rounded-md">
              {a.sections.map((s, i) => (
                <div key={i} className="flex items-center justify-center border-r border-bg text-[9px] font-semibold uppercase text-white/85" style={{ width: `${((s.end - s.start) / a.duration) * 100}%`, background: COLORS[s.label] ?? "#555" }}>
                  {(s.end - s.start) / a.duration > 0.07 ? s.label : ""}
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted">Looks off? Adjust sensitivity or set the BPM in the Music panel later — the edit regenerates in a click.</p>
        </div>
      )}
    </>
  );
}

function StepMedia() {
  const touch = useMediaQuery("(max-width: 639px)");
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const uploads = useEditor((s) => s.uploads);
  const items = project.media.map((m) => assets[m.assetId]).filter(Boolean);
  /** Only photos can lie under water. */
  const water = !!project.water;
  const library = Object.values(assets).filter((a) => (water ? a.kind === "image" : a.kind !== "audio") && a.status === "ready" && !project.media.some((m) => m.assetId === a.id));
  const [showLib, setShowLib] = useState(false);
  return (
    <>
      <Hero icon={<ImagePlus size={20} />} title={water ? "Add your photo" : isSimple(project) ? "Add your video" : "Add photos & videos"} text={water ? "It stays still for the whole reel: no cuts, slides or zooms. Add more and each next photo opens softly inside a ring, on a strong beat." : isSimple(project) ? "It plays whole, from start to end. Add more than one and they play one after the other, in this order." : "Add as many as you like — each one is scored for sharpness, light and focus. Sharp, bright, colourful shots get the drop."} />
      <DropZone onFiles={(f) => void S().upload(f).then(askUsesFor)} accept={water ? ACCEPT.image : ACCEPT.media} title={water ? (touch ? "Tap to add photos" : "Drop photos here or click to browse") : touch ? "Tap to add photos and videos" : "Drop photos and videos here or click to browse"} hint={water ? FORMATS.image.label : `${FORMATS.image.label} · ${FORMATS.video.label}`} />
      {project.audioAssetId && !isSimple(project) && !water && <BeatPlanCard className="mt-3" />}
      {uploads.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {uploads.map((u) => (
            <div key={u.id} className="flex items-center gap-3 text-xs">
              <span className="w-48 truncate">{u.name}</span>
              {u.error ? <span className="text-bad">{u.error}</span> : <Progress value={u.progress} className="flex-1" />}
            </div>
          ))}
        </div>
      )}
      {library.length > 0 && (
        <Button variant="ghost" size="sm" className="mt-3" icon={<FolderOpen size={14} />} onClick={() => setShowLib(!showLib)}>
          {showLib ? "Hide library" : `Add from library (${library.length})`}
        </Button>
      )}
      {showLib && (
        <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 rounded-xl border border-line p-2">
          {library.map((a) => (
            <AssetTile key={a.id} asset={a} onClick={() => S().addMedia([a.id])} />
          ))}
        </div>
      )}
      {items.length > 0 && (
        <>
          <p className="mb-2 mt-5 text-xs font-medium text-muted">In this reel · {items.length} · tap ✕ to remove one</p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
            {items.map((a) => (
              <div key={a!.id} className="relative" data-reel-media>
                <AssetTile asset={a!} />
                <RemoveMediaButton id={a!.id} name={a!.name} />
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** `more`: the step's other pages, above the long list of styles so they are found. */
function StepStyle({ more }: { more: React.ReactNode }) {
  const project = useEditor((s) => s.project)!;
  const id = project.style.presetId;
  const preview = id === "auto" ? "dynamic" : id;
  // Phones: a small preview with its text beside it, above a full-width list. Wider screens:
  // the list with the preview beside it. Either way the preview's column is exactly as wide as
  // the preview, so a long description wraps under it instead of squeezing the list.
  const narrow = useMediaQuery("(max-width: 639px)");
  const pw = narrow ? 112 : 150;
  const ar = ASPECT_RATIOS[project.settings.aspectRatio] ?? ASPECT_RATIOS["9:16"];
  const ph = Math.round((pw * ar.h) / ar.w);
  const name = id === "auto" ? "Auto" : styleOf(preview, project.style.custom).name;
  const about = id === "auto" ? "Picks a style from the song’s tempo and energy" : styleOf(preview, project.style.custom).description;
  const demo = (
    <ScenePreview key={`${preview}:${project.style.textTemplate}:${pw}`} id={`wiz-${preview}-${project.style.textTemplate}`} build={() => styleScene(preview, `wiz-${preview}`, 8, id === "auto" ? "" : name, project.style.textTemplate ?? "none", {}, project.style.custom)} width={pw} height={Math.round((pw * 16) / 9)} autoplay />
  );
  return (
    <>
      <Hero icon={<Wand2 size={20} />} title="Pick a style" text="Styles set the pacing, camera motion, transitions, colour and beat effects. Auto chooses from the song’s tempo and energy." />
      {more}
      <div className="flex flex-col gap-4 sm:flex-row-reverse sm:items-start sm:gap-6">
        <div className="flex items-center gap-3 rounded-xl bg-panel-2 p-2 sm:shrink-0 sm:flex-col sm:items-stretch sm:bg-transparent sm:p-0 sm:text-center" style={{ width: narrow ? undefined : pw }} data-style-preview>
          <div className="shrink-0 overflow-hidden rounded-lg" style={{ width: pw }}>
            <MyStylePreview styleId={id} width={pw} height={ph} fallback={demo} />
          </div>
          <div className="min-w-0 flex-1 sm:flex-none">
            <p className="text-sm font-semibold sm:hidden">{name}</p>
            <p className="break-words text-[11px] leading-snug text-muted sm:mt-1">{about}</p>
          </div>
        </div>
        <div className="min-w-0 flex-1" data-style-list>
          <StylePicker value={id} onChange={(v) => S().update((d) => applyStyleChoice(d.style, v))} />
        </div>
      </div>
    </>
  );
}

/** Waits `ms` after the last change before passing a value on (for previews while typing). */
function useSettled<T>(value: T, ms = 450): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function StepText({ more: options }: { more?: React.ReactNode }) {
  const project = useEditor((s) => s.project)!;
  const st = project.style;
  const tplId = st.textTemplate ?? "none";
  const tpl = getTextTemplate(tplId);
  const [more, setMore] = useState(!tpl);
  const preview = st.presetId === "auto" ? "dynamic" : st.presetId;
  const words = useSettled(JSON.stringify([tplId, tpl ? templateValues(st.templateText, tpl.id) : st.title]));
  const onText = (k: string, v: string) => S().update((d) => void (d.style.templateText = { ...(d.style.templateText ?? {}), [k]: v }));
  // "Simple" is mostly your words: the box for them comes first, before the preview and the text styles.
  const simple = isSimple(project);
  const title = (
    <Field label={simple ? "Your words (stay on the whole video)" : "Title (optional)"}>
      <TextInput value={st.title} placeholder="e.g. Summer ’26" className="h-11 text-base" onChange={(e) => S().update((d) => void (d.style.title = e.target.value))} />
    </Field>
  );
  return (
    <>
      <Hero
        icon={<Type size={20} />}
        title={tpl || simple ? "Add your words" : "Text on your reel"}
        text={tpl ? "These words go on your reel, timed to the music. Change them to your own." : simple ? "Type them here, or pick a text style that changes with the beats. No words? Leave it empty." : "Pick a text style for your reel, or just add a title."}
      />
      {simple && !tpl && <div className="mb-2">{title}</div>}
      {options}
      <div className="flex flex-col gap-5 sm:flex-row-reverse sm:items-start">
        <div className="shrink-0 self-center text-center sm:self-start">
          <ScenePreview
            key={words}
            id={`wiz-text-${preview}-${words}`}
            build={() => styleScene(preview, "wiz-text", 8, tpl ? "" : st.title, tplId, st.templateText ?? {}, st.custom)}
            width={132}
            height={234}
            autoplay
          />
          <p className="mt-1.5 text-[11px] text-muted">Preview with your words</p>
        </div>
        <div className="min-w-0 flex-1 space-y-5">
          {tpl ? (
            <TextTemplateFields big template={tplId} values={st.templateText ?? {}} onText={onText} />
          ) : (
            !simple && title
          )}
          <div>
            {tpl && (
              <button type="button" onClick={() => setMore(!more)} className="flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
                Use a different text style <ChevronDown size={13} className={cn("transition-transform", more && "rotate-180")} />
              </button>
            )}
            {more && (
              <div className="mt-2">
                <TextTemplateGrid value={tplId} onChange={(id) => S().update((d) => void (d.style.textTemplate = id))} />
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** The song's words on the reel: found when the user asks (or pasted), placed and animated on the preview. Skippable. */
function StepWords() {
  const project = useEditor((s) => s.project)!;
  const ly = songLyrics(project);
  const on = !!project.style.lyrics?.on && !!ly?.lines.length;
  const narrow = useMediaQuery("(max-width: 639px)");
  const pw = narrow ? 118 : 180;
  const ar = ASPECT_RATIOS[project.settings.aspectRatio] ?? ASPECT_RATIOS["9:16"];
  const ph = Math.round((pw * ar.h) / ar.w);
  return (
    <>
      <Hero
        icon={<Mic2 size={20} />}
        title="Song words on your reel"
        text="Search the song by name, or paste its words and let the app time them to the song. They show on your reel as they are sung."
      />
      <div className="flex flex-col gap-5 sm:flex-row-reverse sm:items-start" data-wizard-words>
        {on && (
          // Phones: the preview stays at the top while the choices scroll under it, so every
          // change can be seen (and the words dragged) without scrolling back up.
          <div className="sticky -top-5 z-10 -mx-4 shrink-0 self-stretch border-b border-line bg-panel/95 px-4 pb-2 pt-1 backdrop-blur sm:static sm:mx-0 sm:self-start sm:border-0 sm:bg-transparent sm:p-0" data-words-preview>
            <div className="mx-auto" style={{ width: pw }}>
              <LyricsPlacer width={pw} height={ph} />
            </div>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <LyricsPanel big={!narrow} />
        </div>
      </div>
    </>
  );
}

function StepDetails() {
  const project = useEditor((s) => s.project)!;
  const st = project.style;
  const a = project.analysis;
  const simple = isSimple(project);
  const cont = simple || st.orderMode === "continue";
  return (
    <>
      <Hero icon={<Sparkles size={20} />} title="Length and feel" text={cont ? "The reel is as long as your videos (Continue video). The song plays from its start, as is, unless you pick its best part." : "How long should it be? The song plays from its start, as is, unless you pick its best part."} />
      <div className="max-w-lg space-y-5">
        {cont ? (
          <p className="rounded-xl border border-line bg-panel-2 p-3 text-xs text-muted" data-continue-length>
            {simple ? "Length: as long as your video. Trim it on the timeline to make it shorter." : "Length: as long as your videos. To change it, open Clips › More options › How videos play."}
          </p>
        ) : (
          <Field label="Length" hint={a ? `song is ${formatTime(a.duration)}` : undefined}>
            <Segmented className="w-full" value={String(st.reelLength)} onChange={(v) => S().update((d) => void (d.style.reelLength = (v === "full" ? "full" : Number(v)) as ReelLength))} options={LENGTHS} />
          </Field>
        )}
        {(cont || st.reelLength !== "full") && (
          <Field label="Song part">
            <Segmented className="w-full" value={st.songPart ?? "start"} onChange={(v) => S().update((d) => void ((d.style.songPart = v), (d.style.songStart = null)))} options={SONG_PARTS} />
          </Field>
        )}
        <Field label="Feel" hint={FEELS[st.feel ?? "auto"].description}>
          <Select<Feel> aria-label="Feel" value={st.feel ?? "auto"} options={FEEL_IDS.map((f) => ({ value: f, label: FEELS[f].label }))} onChange={(v) => S().update((d) => void (d.style.feel = v))} />
        </Field>
        {st.beatRecipe ? (
          <p className="flex items-center justify-between gap-3 text-sm text-muted" data-own-beat-fx>
            Beat effects: your own
            <Button size="sm" variant="ghost" onClick={() => S().update((d) => void (d.style.beatRecipe = null))}>
              Let the style choose
            </Button>
          </p>
        ) : (
          <Toggle label="Beat effects — flashes, zoom punches and shakes on big hits" checked={st.beatFx} onChange={(v) => S().update((d) => void (d.style.beatFx = v))} />
        )}
        {!simple && <Toggle label="Best moments — use the most interesting part of each video" checked={st.smartMoments !== false} onChange={(v) => S().update((d) => void (d.style.smartMoments = v))} />}
        <Toggle label="Match colour — even out brightness and colour between clips" checked={st.autoColor !== false} onChange={(v) => S().update((d) => void (d.style.autoColor = v))} />
      </div>
    </>
  );
}

function StepGenerate({ onDone }: { onDone: () => void }) {
  const project = useEditor((s) => s.project)!;
  const [phase, setPhase] = useState(0);
  const [failed, setFailed] = useState(false);
  const phases = project.steps ? ["Reading the song’s beats", "Placing a step on every beat", "Lighting the wall", "Preparing the ending"] : project.water ? ["Reading the song’s beats", "Laying your photo under water", "Placing a drop on every beat"] : project.talk ? ["Placing your recording", "Placing the picture", "Teaching the ball to listen", "Adding your title"] : isSimple(project) ? ["Laying out your video", "Reading the song’s beats", "Adding beat effects", "Adding your text"] : ["Picking the best part of the song", "Scoring your shots", "Placing cuts on the beat", "Choreographing motion & transitions", "Grading colour"];
  useEffect(() => {
    if (project.analysisStatus === "pending") return;
    let i = 0;
    const t = setInterval(() => {
      i++;
      setPhase(i);
      if (i >= phases.length) {
        clearInterval(t);
        if (project.clips.some((c) => c.gen)) S().saveVersion(`Before guided generate · ${new Date().toLocaleTimeString()}`);
        if (S().generate({ mode: "full", fresh: true, seed: project.clips.length ? newSeed() : project.style.seed })) onDone();
        else setFailed(true);
      }
    }, 420);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.analysisStatus]);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 py-10 text-center">
      {failed ? (
        <>
          <p className="text-sm text-bad">Generation failed — see the message in the corner. Check that media finished processing.</p>
          <Button onClick={() => S().update((d) => void (d.wizardStep = d.steps ? 1 : d.talk ? 23 : d.ask ? 17 : 3), { history: false })}>Back to media</Button>
        </>
      ) : project.analysisStatus === "pending" ? (
        <>
          <Spinner className="h-8 w-8 text-accent-2" />
          <p className="text-sm text-muted">Waiting for beat analysis to finish…</p>
        </>
      ) : (
        <>
          <div className="relative grid h-20 w-20 place-items-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-accent/25" />
            <span className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-accent to-[#ff5c9a] text-white shadow-xl shadow-accent/30">
              <Wand2 size={26} />
            </span>
          </div>
          <div className="space-y-2">
            {phases.map((p, i) => (
              <p key={p} className={cn("flex items-center justify-center gap-2 text-sm transition-colors", i < phase ? "text-fg" : i === phase ? "text-accent-2" : "text-faint")}>
                {i < phase ? <Check size={14} className="text-ok" /> : i === phase ? <Loader2 size={14} className="animate-spin" /> : <span className="w-3.5" />}
                {p}
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const dropCount = (p: Project) => {
  const layer = waterClips(p.clips)[0];
  return layer ? waterScene(layer, p.clips).drops.length : 0;
};

function StepDone({ onClose, onRedo }: { onClose: () => void; onRedo: () => void }) {
  const project = useEditor((s) => s.project)!;
  const gen = project.generation;
  const shots = project.clips.filter((c) => c.type === "media" && (!project.ask || !c.ask)).length;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 py-6 text-center">
      <PartyPopper size={40} className="text-beat" />
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Your reel is ready</h2>
        <p className="mt-1 text-sm text-muted">
          {project.water ? `${dropCount(project)} drops on the beat · ${formatTime(timelineEnd(project.clips))}` : project.steps ? `${stepsClips(project.clips)[0]?.fx?.steps?.song.hits.filter((h) => gen && h.t >= gen.songStart && h.t < gen.songEnd).length ?? 0} landings on the beat · ${formatTime(timelineEnd(project.clips))}` : project.ask?.challenge ? `Day ${project.ask.day} · challenge ${project.ask.challenge.result === "pass" ? "passed" : "failed"} · ${formatTime(timelineEnd(project.clips))}` : project.ask ? `Day ${project.ask.day} · ${shots} exercises · ${formatTime(timelineEnd(project.clips))}` : project.talk || isSimple(project) ? `Nothing was cut · ${formatTime(timelineEnd(project.clips))}` : `${shots} shots · `}{!project.ask && !project.talk && !project.steps && !project.water && !isSimple(project) && gen ? `${styleOf(gen.styleId, project.style.custom).name} style · seed ${gen.seed}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button
          variant="primary"
          size="lg"
          icon={<Film size={17} />}
          onClick={() => {
            onClose();
            S().setTime(0);
            S().setPlaying(true);
          }}
        >
          Watch it
        </Button>
        <Button size="lg" icon={<RefreshCw size={16} />} onClick={onRedo}>
          Try another version
        </Button>
        <Button
          size="lg"
          variant="outline"
          icon={<Download size={16} />}
          onClick={() => {
            onClose();
            S().set({ exportOpen: true });
          }}
        >
          Export
        </Button>
      </div>
      <ul className="mt-2 max-w-md space-y-1.5 text-left text-xs text-muted">
        {project.talk && <li>• Captions: Text › add your words, or put your captions in with another app after the export. The lower part is kept free for them.</li>}
        {project.talk && <li>• Colours and ball: tap “Talking ball” on the timeline.</li>}
        {isSimple(project) && <li>• To cut: stop the white line where you want it, tap the video, then Split.</li>}
        {project.steps && <li>• Ball, steps, wall and colours: tap “Beat steps” on the timeline.</li>}
        {project.steps && <li>• A landing in the wrong place? Move, add or delete that beat on the Beats row: the ball follows.</li>}
        {project.water && <li>• Strength, float and where the drops fall: tap “Water drops” on the timeline.</li>}
        {project.water && <li>• A drop at the wrong moment? Move, add or delete that beat on the Beats row.</li>}
        {(project.steps || project.water) && <li>• Instagram may mute well-known songs. Its own music library is the safe choice.</li>}
        <li>• Everything is editable: drag clips, trim, swap shots, change any transition or keyframe.</li>
        {!project.talk && !project.steps && !project.water && <li>• Like a few shots? Lock them (L) and regenerate the rest.</li>}
        <li>• Every previous edit is kept in Versions.</li>
      </ul>
    </div>
  );
}
