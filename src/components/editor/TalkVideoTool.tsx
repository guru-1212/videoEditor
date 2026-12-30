"use client";
/** Add a video of someone talking with ChatGPT, pick and place the part, clean its sound and cut its silent gaps. */
import { Loader2, Sparkles } from "lucide-react";
import { useEffect } from "react";
import { create } from "zustand";
import { hearTalk } from "@/lib/client/captions";
import { useMediaQuery } from "@/lib/client/media-query";
import { putClean } from "@/lib/client/clean-voice";
import { isCleaned } from "@/lib/engine/clean-voice";
import { useEditor } from "@/lib/editor/store";
import { validCut } from "@/lib/engine/cuts";
import { ACCEPT, FORMATS } from "@/lib/engine/formats";
import { chatLength, chatPieces } from "@/lib/engine/talk";
import { ASPECT_RATIOS, type AskSetup, type Asset, type TalkVideo } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { DropZone } from "@/components/library/DropZone";
import { Progress, Toggle } from "@/components/ui";
import { VideoCutter } from "./VideoCutter";
import { Uploads } from "./WizardParts";

const S = () => useEditor.getState();
type Which = "chat" | "react";
const setTalk = (which: Which, fn: (v: TalkVideo) => void, history = true) =>
  S().update((d) => {
    const v = (d.ask as AskSetup | undefined)?.[which];
    if (v) fn(v);
  }, history ? undefined : { history: false });

/** Videos being worked on, so opening the step again doesn't start a second time. Value: how far the cleaning is. */
const useBusy = create<{ at: Record<string, number> }>()(() => ({ at: {} }));
const progress = (id: string, f: number | null) =>
  useBusy.setState((s) => {
    const at = { ...s.at };
    if (f == null) delete at[id];
    else at[id] = f;
    return { at };
  });
/** Videos whose sound couldn't be cleaned: not tried again until the app restarts. */
const failed = new Set<string>();

/** Clean the sound first (the pauses are easier to hear then), then find where someone talks. */
async function prepare(which: Which, asset: Asset, clean: boolean) {
  if (asset.id in useBusy.getState().at) return;
  progress(asset.id, 0);
  let cur = asset;
  try {
    if (clean && !isCleaned(asset) && !asset.voiceFailed && !failed.has(asset.id)) {
      try {
        const { makeCleanVoice } = await import("@/lib/local/voice");
        cur = await makeCleanVoice(asset, { onProgress: (f) => progress(asset.id, f) });
        putClean(cur);
      } catch (e) {
        failed.add(asset.id);
        S().notify(`Couldn't clean this sound (${(e as Error).message}). The video's own sound is used.`, "info");
      }
    }
    if (S().project?.ask?.[which]?.talk) return;
    let talk: [number, number][] = [];
    try {
      talk = await hearTalk(cur);
    } catch {
      S().notify("Couldn't listen to this video, so its silent gaps stay.", "info");
    }
    if (S().project?.ask?.[which]?.assetId !== asset.id) return;
    setTalk(
      which,
      (v) => {
        v.talk = talk;
        if (!v.cut && talk.length) v.cut = { in: talk[0][0], out: talk[talk.length - 1][1] }; // from the first word to the last
      },
      false,
    );
  } finally {
    progress(asset.id, null);
  }
}

export function TalkVideoTool({ which, title, hint, long: tooLong }: { which: Which; title: string; hint: string; long: { over: number; text: string } }) {
  const project = useEditor((s) => s.project)!;
  const video = project.ask?.[which] ?? null;
  const asset = useEditor((s) => (video ? s.assets[video.assetId] : undefined));
  const busy = useBusy((s) => (asset ? s.at[asset.id] : undefined));
  const narrow = useMediaQuery("(max-width: 639px)");
  const ready = asset?.status === "ready";
  const sound = asset?.hasAudio !== false;
  const clean = !!video?.clean && LOCAL_MODE;
  const todo = ready && sound && (!video?.talk || (clean && !isCleaned(asset) && !asset.voiceFailed && !failed.has(asset.id)));
  useEffect(() => {
    if (todo && asset) void prepare(which, asset, clean);
  }, [todo, which, asset, clean]);

  const pick = async (files: File[]) => {
    const [a] = await S().upload(files.slice(0, 1), { addToProject: false });
    if (!a) return;
    if (a.kind !== "video") return S().notify("The talk with ChatGPT has to be a video.", "error");
    S().update((d) => void (d.ask && ((d.ask as AskSetup)[which] = { assetId: a.id, tight: true, clean: true })));
  };
  const long = video && ready ? chatLength(chatPieces(video, asset)) : 0;
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const drop = (
    <DropZone
      onFiles={(f) => void pick(f)}
      accept={ACCEPT.media}
      multiple={false}
      compact={!!asset}
      title={asset ? "Use a different video" : title}
      hint={asset ? undefined : `${FORMATS.video.label}. ${hint}`}
    />
  );
  return (
    <>
      {!asset && drop}
      <Uploads />
      {asset && !ready && (
        <p className="flex items-center gap-2 text-sm text-muted">
          {asset.status === "error" ? (asset.error ?? "This video couldn’t be read.") : <><Loader2 size={15} className="animate-spin text-accent-2" /> Getting the video ready…</>}
        </p>
      )}
      {video && ready && (
        <>
          <VideoCutter
            key={asset.id}
            asset={asset}
            cut={validCut(video.cut, asset) ?? { in: 0, out: asset.duration ?? 0 }}
            frame={video.frame}
            ratio={w / h}
            width={Math.round((narrow ? 150 : 210) * Math.min(1.3, Math.max(1, w / h)))}
            sound
            voice={clean ? asset.files.voice : undefined}
            onCut={(c) => setTalk(which, (v) => void (v.cut = c))}
            onFrame={(f) => setTalk(which, (v) => void (v.frame = f))}
          />
          <div className="space-y-2.5 rounded-xl border border-line bg-panel-2 p-3 text-sm">
            {!sound ? (
              <p className="text-warn">This video has no sound, so nobody will hear the talk. If it is a screen recording, record it again with sound.</p>
            ) : (
              <>
                {LOCAL_MODE && (
                  <div data-clean-toggle>
                    <Toggle label="Clean the voices" checked={!!video.clean} onChange={(v) => setTalk(which, (x) => void (x.clean = v))} />
                    <p className="mt-1 text-[11px] text-faint">Takes away the noise (a fan, traffic, music in the gym), makes the words clearer, and both voices equally loud. Turn it off and on while it plays to hear the difference.</p>
                  </div>
                )}
                {clean && !isCleaned(asset) && busy !== undefined ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-2 text-muted">
                      <Sparkles size={14} className="text-accent-2" /> Cleaning the voices…
                    </p>
                    <Progress value={busy} />
                  </div>
                ) : video.talk ? (
                  <Toggle label="Cut out the silent gaps" checked={video.tight} onChange={(v) => setTalk(which, (x) => void (x.tight = v))} />
                ) : (
                  <p className="flex items-center gap-2 text-muted">
                    <Loader2 size={15} className="animate-spin text-accent-2" /> Finding where you talk…
                  </p>
                )}
              </>
            )}
            <p className="text-xs text-muted" data-chat-length>
              In the reel: <b className="text-fg">{long.toFixed(1)} s</b>
              {long > tooLong.over && <span className="text-warn"> · {tooLong.text}</span>}
            </p>
          </div>
        </>
      )}
      {asset && drop}
    </>
  );
}
