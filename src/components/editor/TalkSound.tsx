"use client";
/** An "AI Talk" reel's recordings while it is on the timeline: crop, exchange, match again; and the question what an added sound is. */
import { AudioLines, Crop, FolderOpen, Loader2, Mic2, Music2, Plus, RefreshCw, Users } from "lucide-react";
import { useState } from "react";
import { matchAgain, openWhoTalks, setFollowed, addTalkSound, useTalkSounds, type TalkSoundUse } from "@/lib/client/talk-sound";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { ACCEPT, formatTime } from "@/lib/engine/formats";
import { talkClips, talkIds } from "@/lib/engine/talk-fit";
import type { Clip } from "@/lib/engine/types";
import { DropZone } from "@/components/library/DropZone";
import { Button, Modal, Section, Toggle } from "@/components/ui";
import { SongFromLink } from "./SongTools";
import { SoundCutter } from "./SoundCutter";

const S = () => useEditor.getState();

function Listening() {
  const busy = useTalkSounds((s) => s.busy);
  if (!busy) return null;
  return (
    <p className="flex items-center gap-2 text-xs text-muted" data-talk-listening>
      <Loader2 size={14} className="shrink-0 animate-spin text-accent-2" /> <span className="truncate">Listening to {busy}…</span>
    </p>
  );
}

/** "Match again" and who talks when: in the Music panel and in the ball's own panel. */
export function TalkMatch() {
  const busy = useTalkSounds((s) => !!s.busy);
  return (
    <div className="space-y-2" data-talk-match>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" className="!h-10" disabled={busy} data-talk-again icon={<RefreshCw size={14} />} onClick={() => void matchAgain()}>
          Match again
        </Button>
        <Button size="sm" className="!h-10" icon={<Users size={14} />} onClick={openWhoTalks}>
          Who talks when
        </Button>
      </div>
      <Listening />
      <p className="text-[11px] text-faint">The reel follows your cuts by itself. “Match again” listens to the sound once more, closes silent holes, and makes everything as long as the talk.</p>
    </div>
  );
}

/** The Music panel of an "AI Talk" reel. */
export function TalkSoundPanel({ onLibrary }: { onLibrary: () => void }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const clips = talkClips(project.clips, talkIds(project));
  return (
    <>
      <Section title="The talk" help="ai-talk-sound">
        {clips.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-lg border border-line bg-panel-2 p-2.5" data-talk-clip>
            <AudioLines size={18} className="shrink-0 text-audio" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{assets[c.assetId!]?.name ?? "This file is gone"}</span>
              <span className="text-[11px] text-muted">
                {formatTime(c.sourceIn)} – {formatTime(c.sourceIn + c.duration * c.speed)}
              </span>
            </span>
            <Button
              size="sm"
              className="!h-10"
              data-talk-crop
              icon={<Crop size={14} />}
              onClick={() => {
                S().select([c.id]);
                S().set({ inspectorTab: "clip" });
                cmd.openTool("sound");
              }}
            >
              Crop
            </Button>
          </div>
        ))}
        {!clips.length && <p className="text-xs text-warn">There is no recording on the timeline. Add it here.</p>}
        <TalkMatch />
      </Section>
      <Section title="Add a sound">
        <DropZone onFiles={(f) => void S().upload(f.slice(0, 1), { asMusic: true, addToProject: false })} accept={ACCEPT.music} multiple={false} compact title="New recording, or music" hint="Then say what it is" />
        <SongFromLink compact />
        <Button size="sm" variant="ghost" className="w-full" icon={<FolderOpen size={13} />} onClick={onLibrary}>
          Choose from library
        </Button>
      </Section>
    </>
  );
}

const USES: { use: TalkSoundUse; icon: typeof Mic2; title: string; text: string }[] = [
  { use: "instead", icon: Mic2, title: "The new recording of the talk", text: "Takes the place of the one in the reel. AI 1, AI 2 and the ball follow it." },
  { use: "after", icon: Plus, title: "More of the talk", text: "Plays after the recording that is there." },
  { use: "music", icon: Music2, title: "Music under the talk", text: "Quiet, behind the voices. The ball doesn’t follow it." },
];

/** A sound was added to an "AI Talk" reel: what is it? */
export function NewSoundDialog() {
  const asset = useEditor((s) => s.newSound);
  const close = () => S().set({ newSound: null });
  return (
    <Modal open={!!asset} onOpenChange={(o) => !o && close()} title="What is this sound?" description={asset?.name}>
      <div className="space-y-2 p-4" data-new-sound>
        {USES.map(({ use, icon: Icon, title, text }) => (
          <button
            key={use}
            type="button"
            data-sound-use={use}
            onClick={() => {
              close();
              S().set({ mobilePanel: "timeline" });
              void addTalkSound(asset!, use);
            }}
            className="flex w-full items-center gap-3 rounded-xl border border-line bg-panel-2 p-3 text-left hover:border-line-2 active:bg-panel-3"
          >
            <Icon size={20} className="shrink-0 text-accent-2" />
            <span>
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-xs text-muted">{text}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** In an "AI Talk" reel: whether the ball follows this clip's sound. */
export function FollowToggle({ clips }: { clips: Clip[] }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const busy = useTalkSounds((s) => !!s.busy);
  const ids = talkIds(project);
  const files = [...new Set(clips.map((c) => c.assetId!))];
  if (!project.talk || files.length !== 1 || !assets[files[0]]) return null;
  return (
    <div className="space-y-1.5" data-follow-sound={ids.has(files[0]) ? "on" : "off"}>
      <Toggle label="The ball and the two AIs follow this sound" checked={ids.has(files[0])} onChange={(v) => !busy && void setFollowed(assets[files[0]], v)} />
      <Listening />
    </div>
  );
}

/** Which part of a sound clip's file plays: one picture of the sound per selected clip. */
export function CropSoundSection({ clips }: { clips: Clip[] }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const [redo, setRedo] = useState<string | null>(null);
  const ids = talkIds(project);
  const list = clips.filter((c) => c.type === "audio" && c.assetId && assets[c.assetId]?.duration);
  if (!list.length) return <p className="text-xs text-faint">This sound can’t be cropped: its file is gone or still being read.</p>;
  return (
    <div className="space-y-5" data-crop-sound>
      {list.map((c) => {
        const asset = assets[c.assetId!];
        const voice = project.talk?.voices.find((v) => v.assetId === c.assetId);
        const song = c.assetId === project.audioAssetId && !!project.analysis && !project.talk;
        return (
          <div key={c.id} className="space-y-2">
            {list.length > 1 && <p className="truncate text-xs font-medium">{asset.name}</p>}
            {c.locked ? (
              <p className="text-xs text-faint">This clip is locked. Unlock it first (More › Unlock).</p>
            ) : (
              <SoundCutter
                asset={asset}
                from={c.sourceIn}
                to={Math.min(asset.duration!, c.sourceIn + c.duration * c.speed)}
                clean={c.voice}
                talk={voice && project.talk ? { voice, look: project.talk.look } : undefined}
                hint={ids.has(c.assetId!) ? "The picture, the ball and the words are cut along with it." : undefined}
                onChange={(a, b) => {
                  cmd.cropSound(c.id, a, b);
                  if (song) setRedo(c.id);
                }}
              />
            )}
            {song && redo === c.id && (
              <div className="space-y-2 rounded-lg bg-warn/10 p-2.5 text-xs" data-song-moved>
                <p>The song now plays from another place, and your cuts are still on the old beats.</p>
                <Button
                  size="sm"
                  onClick={() => {
                    const now = S().project?.clips.find((x) => x.id === c.id);
                    if (!now) return;
                    S().update((d) => void (d.style.songStart = now.sourceIn));
                    S().generate({ mode: "full" });
                  }}
                >
                  Make the reel again on the new beats
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
