"use client";
/** The recordings of an "AI Talk" reel that is on the timeline already: exchange them, add one, listen again. */
import { create } from "zustand";
import { useEditor } from "@/lib/editor/store";
import { carrySpeakers } from "@/lib/engine/ai-talk";
import { decodedPeaks } from "./captions";
import { followTalk, talkClips, talkIds, tightenTalk } from "@/lib/engine/talk-fit";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { AiTalkSetup, AiTalkVoice, Asset, Clip, Project } from "@/lib/engine/types";
import { fileUrl } from "./api";
import { listenTo, whenReady } from "./talk-media";

const S = () => useEditor.getState();

/** What is being listened to (its name), or null. */
export const useTalkSounds = create<{ busy: string | null }>()(() => ({ busy: null }));

/** Listen to a file, and take over who talks from the recordings the reel had, when it is a piece of them. */
async function hear(asset: Asset, old: AiTalkVoice[]): Promise<{ voice: AiTalkVoice; sure: boolean; carried: boolean }> {
  const { voice, sure } = await listenTo(asset);
  // Heard afresh, whoever talks first is AI 1: in a piece that starts with AI 2 they would change places.
  const known = carrySpeakers(old, voice);
  return known ? { voice: { ...voice, ...known, marked: true }, sure: true, carried: true } : { voice, sure, carried: false };
}

async function busyWith<T>(name: string, run: () => Promise<T>): Promise<T | undefined> {
  if (useTalkSounds.getState().busy) return void S().notify("One moment: another sound is being listened to");
  useTalkSounds.setState({ busy: name });
  try {
    return await run();
  } catch (e) {
    S().notify(`${name}: ${(e as Error).message}`, "error");
  } finally {
    useTalkSounds.setState({ busy: null });
  }
}

/** Open the setup where the user says who talks when. */
export function openWhoTalks() {
  S().update((d) => void (d.wizardStep = 24), { history: false });
  S().set({ wizardOpen: true });
}

/** Change the setup, the ball and the timeline in one undo step. */
function edit(fn: (p: Project) => { clips: Clip[]; voices: AiTalkVoice[]; talk?: Partial<AiTalkSetup> }) {
  S().update((d) => {
    const p = d as Project;
    if (!p.talk) return;
    const { clips, voices, talk } = fn(p);
    Object.assign(p.talk, talk, { voices });
    p.clips = clips.map((c) => (c.fx?.talk ? { ...c, fx: { ...c.fx, talk: { ...c.fx.talk, voices } } } : c));
  });
}

/** What a sound added to an "AI Talk" reel is. */
export type TalkSoundUse = "instead" | "after" | "music";

export async function addTalkSound(picked: Asset, use: TalkSoundUse) {
  const id = S().project?.id;
  await busyWith(picked.name, async () => {
    const asset = await whenReady(picked.id);
    const same = () => S().project?.id === id && !!S().project?.talk;
    if (use === "music") {
      if (same()) layMusic(asset);
      return;
    }
    const { voice, sure, carried } = await hear(asset, S().project?.talk?.voices ?? []);
    if (!same()) return;
    await S().refreshAssets([asset.id]);
    edit((p) => {
      const ids = talkIds(p);
      const talk = p.talk!;
      const there = talkClips(p.clips, ids);
      const add = use === "after";
      const start = add ? Math.max(0, ...there.map((c) => c.start + c.duration)) : 0;
      const clip = makeClip({
        trackId: TRACK_IDS.music,
        type: "audio",
        assetId: asset.id,
        start,
        duration: asset.duration!,
        label: asset.name,
        gen: there[0]?.gen ?? p.clips.find((c) => c.fx?.talk)?.gen,
        ...(talk.clean && { voice: true }),
      });
      const next = [...(add ? p.clips : p.clips.filter((c) => !there.includes(c))), clip];
      const voices = add ? [...talk.voices.filter((v) => v.assetId !== asset.id), voice] : [voice];
      const all = new Set([...ids, asset.id]);
      // With no recording left on the timeline the picture's own length says where the talk ended.
      const clips = there.length ? followTalk(p.clips, next, all, { how: "ends" }) : tightenTalk(next, all);
      return { clips, voices, talk: { together: add && talk.together && there.some((c) => c.trackId === TRACK_IDS.audio2) } };
    });
    if (!sure) {
      S().notify("The two voices sound alike: say who talks when", "info");
      openWhoTalks();
    } else S().notify(carried ? "Matched. Who talks when was taken over from your old recording." : "Matched: AI 1, AI 2 and the ball follow the new recording.", "ok");
  });
}

/** Quiet music under the talk, as long as the reel. The ball doesn't follow it. */
function layMusic(asset: Asset) {
  S().update((d) => {
    const p = d as Project;
    const long = timelineEnd(p.clips);
    const ids = talkIds(p);
    let row: string = TRACK_IDS.audio2;
    if (p.clips.some((c) => c.trackId === row && c.type === "audio" && ids.has(c.assetId ?? ""))) {
      row = "a3";
      if (!p.tracks.some((t) => t.id === row)) p.tracks.push({ ...p.tracks.find((t) => t.id === TRACK_IDS.audio2)!, id: row, name: "Music under it", muted: false, solo: false, locked: false, hidden: false });
    }
    const duration = Math.min(asset.duration ?? long, long);
    p.clips = [...p.clips.filter((c) => c.trackId !== row), makeClip({ trackId: row, type: "audio", assetId: asset.id, start: 0, duration, volume: 0.15, fadeIn: 0.5, fadeOut: Math.min(1.5, duration / 3), label: asset.name })];
  });
  S().notify("Quiet music under the talk. Tap it on the timeline to change its volume.", "ok");
}

/** The ball follows this sound too, or not any more. */
export async function setFollowed(asset: Asset, on: boolean) {
  const id = S().project?.id;
  if (!on) return edit((p) => ({ clips: p.clips, voices: p.talk!.voices.filter((v) => v.assetId !== asset.id) }));
  await busyWith(asset.name, async () => {
    const { voice, sure } = await hear(asset, S().project?.talk?.voices ?? []);
    if (S().project?.id !== id) return;
    edit((p) => ({ clips: p.clips, voices: [...p.talk!.voices.filter((v) => v.assetId !== asset.id), voice] }));
    S().notify(sure ? "The ball follows this sound now" : "The ball follows this sound. If two AIs talk in it, say who talks when.", "ok");
  });
}

/**
 * "Match again": listen to every recording of the reel once more, close the silent holes, and make
 * the picture, the ball and the words as long as the talk. What the user marked stays.
 */
export async function matchAgain() {
  const project = S().project;
  if (!project?.talk) return;
  const ids = talkIds(project);
  // A reel whose recording was exchanged before the app could do that: its sound on the music row is the talk.
  if (!talkClips(project.clips, ids).length) for (const c of project.clips) if (c.type === "audio" && c.assetId && c.trackId === TRACK_IDS.music) ids.add(c.assetId);
  const files = [...new Set(talkClips(project.clips, ids).map((c) => c.assetId!))].map((x) => S().assets[x]).filter(Boolean);
  if (!files.length) return S().notify("There is no recording on the timeline. Add it in Music.", "error");
  await busyWith("Your recording", async () => {
    const old = project.talk!.voices;
    const now: AiTalkVoice[] = [];
    let alike = false;
    for (const a of files) {
      const known = old.find((v) => v.assetId === a.id);
      if (!known) {
        const h = await hear(a, old);
        alike ||= !h.sure;
        now.push(h.voice);
        continue;
      }
      const { voice, sure } = await listenTo(a);
      const by = known.marked === false && known.who === "both";
      if (by && !sure) alike = true;
      now.push({ ...known, level: voice.level, ...(by && { parts: voice.parts }) });
    }
    if (S().project?.id !== project.id) return;
    edit((p) => ({
      clips: tightenTalk(p.clips, new Set([...ids, ...now.map((v) => v.assetId)])),
      voices: [...p.talk!.voices.map((v) => now.find((n) => n.assetId === v.assetId) ?? v).filter((v) => ids.has(v.assetId)), ...now.filter((n) => !p.talk!.voices.some((v) => v.assetId === n.assetId))],
    }));
    S().notify(alike ? "Matched. The voices sound alike: check “Who talks when”." : "Matched: AI 1, AI 2 and the ball follow the sound again.", "ok");
  });
}

/* ------------------------------------------------------------------ */
/* The picture of a sound                                              */
/* ------------------------------------------------------------------ */

const seen = new Map<string, Promise<number[]>>();

/** How loud a file is along its length, 0..1, about 25 values a second. */
export function loudnessOf(asset: Asset): Promise<number[]> {
  const from = asset.files.waveform ?? asset.files.voice ?? asset.files.original;
  let p = seen.get(from);
  if (!p) {
    p = asset.files.waveform
      ? fetch(fileUrl(from))
          .then((r) => r.json())
          .then((w: { peaks: number[]; peaksPerSecond: number }) => {
            const n = Math.max(1, Math.round(w.peaksPerSecond / 25));
            return Array.from({ length: Math.ceil(w.peaks.length / n) }, (_, i) => Math.max(...w.peaks.slice(i * n, (i + 1) * n)));
          })
      : decodedPeaks(asset, from);
    p.catch(() => seen.delete(from));
    seen.set(from, p);
  }
  return p;
}
