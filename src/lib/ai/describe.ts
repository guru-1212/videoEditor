/**
 * The reel as short text for the AI editor: the song, the clips on the main row, the effects,
 * the text and the videos in the project (with their best moments). Clips get short labels
 * (m1, m2 … for the main row, f1 … effects, t1 … text) that the AI's actions use; `labels`
 * maps them back to clip ids. The description is rebuilt after every change, so the labels
 * always match what the AI was last shown.
 */
import { windowStats, hasHighlights } from "@/lib/engine/highlights";
import { artOf } from "@/lib/engine/beat-steps-art";
import { signStyle } from "@/lib/engine/beat-steps-sign-styles";
import { toysOf } from "@/lib/engine/beat-steps-figures";
import { signOf } from "@/lib/engine/beat-steps-signs";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { goesUp } from "@/lib/engine/beat-steps-path";
import { TRACK_IDS } from "@/lib/engine/project";
import { timelineBeats, timelineEnd } from "@/lib/engine/timeline-ops";
import { ASPECT_RATIOS, type Asset, type Clip, type Project } from "@/lib/engine/types";

export interface ReelText {
  text: string;
  /** Short label → clip id. */
  labels: Map<string, string>;
  /** Short label → asset id ("v1" …) for the videos and photos in the project. */
  media: Map<string, string>;
}

const s1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const s2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** The 3 best 2-second moments of a video (start times), by its highlight score. */
function bestMoments(a: Asset): string {
  if (a.kind !== "video" || !a.highlights || !hasHighlights(a.highlights) || !a.duration) return "";
  const cands: { t: number; v: number }[] = [];
  for (let t = 0; t + 2 <= a.duration; t += 0.5) {
    const st = windowStats(a.highlights, t, t + 2);
    cands.push({ t, v: st.score * 0.6 + st.motion * 0.4 });
  }
  cands.sort((x, y) => y.v - x.v);
  const picked: number[] = [];
  for (const c of cands) {
    if (picked.length >= 3) break;
    if (picked.every((p) => Math.abs(p - c.t) >= 3)) picked.push(c.t);
  }
  return picked.length ? ` · liveliest moments at ${picked.sort((x, y) => x - y).map((t) => `${s1(t)}s`).join(", ")}` : "";
}

export function describeReel(project: Project, assets: Record<string, Asset>): ReelText {
  const labels = new Map<string, string>();
  const media = new Map<string, string>();
  const lines: string[] = [];
  const byStart = (a: Clip, b: Clip) => a.start - b.start;
  const end = timelineEnd(project.clips);

  // Media in the project.
  const pool = project.media.map((m) => assets[m.assetId]).filter((a): a is Asset => !!a && a.kind !== "audio");
  const mediaLabel = new Map<string, string>();
  pool.forEach((a, i) => {
    const l = `v${i + 1}`;
    media.set(l, a.id);
    mediaLabel.set(a.id, l);
  });
  lines.push(`Reel: ${s1(end)} s long, ${project.settings.aspectRatio}. Media order: ${project.style.orderMode ?? "smart"}.`);

  const song = project.audioAssetId ? assets[project.audioAssetId] : undefined;
  if (song && project.analysis) {
    const a = project.analysis;
    const beats = timelineBeats(project);
    const music = project.clips.find((c) => c.type === "audio" && c.assetId === project.audioAssetId);
    const offset = music ? music.start - music.sourceIn : -(project.generation?.songStart ?? 0);
    const sections = a.sections
      .map((x) => ({ ...x, t: x.start + offset }))
      .filter((x) => x.t > 0 && x.t < end)
      .map((x) => `${x.label}${x.energy >= 0.65 ? " (loud)" : ""} at ${s1(x.t)}s`);
    const strong = beats.filter((b) => b.downbeat).map((b) => s2(b.t));
    lines.push(`Song: "${song.name}", ${Math.round(a.bpm)} BPM, ${beats.length} beats on the reel.${sections.length ? ` Parts: ${sections.join(", ")}.` : ""}`);
    lines.push(`Downbeats (strong beats, good places for cuts and hits), reel seconds: ${strong.slice(0, 120).join(" ")}${strong.length > 120 ? " …" : ""}`);
  } else lines.push("No song.");

  lines.push("");
  lines.push("Videos and photos in the project:");
  for (const a of pool) {
    const l = mediaLabel.get(a.id)!;
    lines.push(`  ${l}: ${a.kind} "${a.name}"${a.kind === "video" && a.duration ? `, ${s1(a.duration)} s` : ""}${bestMoments(a)}`);
  }

  if (project.steps) {
    const { look } = project.steps;
    const art = artOf(look);
    const sign = signOf(look);
    const toys = toysOf(look);
    const ball = project.clips.find((c) => c.fx?.kind === "beatSteps" && c.fx.steps);
    const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
    // (When it is really there, as the reel is now. Null: its figures are still being placed, so nobody knows yet.)
    const scene = sign && ball ? stepsScene(ball, project.clips, w / h, true) : null;
    const hangs = sign && (ball && !scene ? null : (scene?.layout.signs ?? []));
    const end = ball ? ball.start + ball.duration : 0;
    lines.push("", `This is a "Beat Steps" reel in ${look.style === "3d" ? "real 3D" : "a flat glowing style"}: a ball (${look.ball}) ${toys ? `is hit by little ${toys.figure.kinds ? "toy figures" : `figures (${toys.figure.name.toLowerCase()})`} with cricket bats` : `falls on steps (${look.step === "toy" ? "wood" : look.step})`}, ${project.steps.on === "heavy" ? `one ${toys ? "hit" : "landing"} on every sound that is loud enough in the pitch the user chose, and between them it rolls on rails` : `one ${toys ? "hit" : "landing"} on every beat`}, in front of a wall (${look.wall}); at the end the ${toys ? "figures go and wooden blocks" : "steps"} form: ${look.ending}. The picture is the "beatSteps" effect layer over the whole reel. Never delete or cut that layer. It needs no photos or videos.${look.hidden?.on && look.hidden.photo ? " The landings uncover the user's photo piece by piece; the whole of it is shown at the end." : ""}${look.floor?.on ? ` It is ${look.floor.word} ${look.floor.n} of a series: the ball leaves through the ground into the next reel.` : ""}${look.pair?.on ? " There are two balls: they fall on their own sides, meet at the big moment, and the steps become a heart around both." : ""}${look.place?.on && look.place.photo ? " The ball bounces on things in the user's own photo instead of steps." : ""}${look.almost ? " Before the big moment the ball nearly falls off a step." : ""}${look.step === "tube" && look.style === "3d" ? " The steps are long tubes standing out of the wall: each lights up on its beat and stays on." : ""}${look.step === "plate" && look.style === "3d" ? " The steps are long curved plates standing out of the wall: each takes its colour on its beat and keeps it." : ""}${sign ? ` The user's own name ("${sign.text.trim()}") hangs on the wall in large 3D letters (${signStyle(sign.style).name})${!hangs ? "" : hangs.length ? ` ${hangs.map((s) => `${s1(Math.max(0, s.from))}–${s1(Math.min(s.to, end))} s`).join(" and ")}: don't put other text over it then` : " but there is no room for it in this reel"}.` : ""}${goesUp(look) && !toys ? " The steps face every way: the ball also flies up and strikes steps above it, always on a beat." : ""}${art && (art.set !== "mine" || art.photos.length) ? (art.set === "objects" ? " Real 3D things (headphones, a crown, a rocket…) hang on the wall." : " Little pictures hang on the wall.") : ""}`);
  }
  if (project.water) lines.push("", `This is a "Water drops" reel: the photos stay still (no cuts, zooms or slides; the user does not want them) and a drop of water falls on them on every beat, at ${Math.round(project.water.look.strength * 100)}% strength. The water is the "water" effect layer over the whole reel. Never delete or cut that layer.`);
  const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").sort(byStart);
  lines.push("");
  lines.push(`Main row (${main.length} clips; start–end on the reel, then which part of the video they show):`);
  main.forEach((c, i) => {
    const l = `m${i + 1}`;
    labels.set(l, c.id);
    const a = c.assetId ? assets[c.assetId] : undefined;
    const from = a?.kind === "video" ? ` shows ${a ? mediaLabel.get(a.id) ?? a.name : "?"} ${s2(c.sourceIn)}–${s2(c.sourceIn + c.duration * c.speed)}s` : ` photo ${a ? (mediaLabel.get(a.id) ?? a.name) : "?"}`;
    const extras = [
      c.speed !== 1 ? `speed ${c.speed}×` : "",
      c.speedEdit && c.speedEdit !== "none" ? `speed edit ${c.speedEdit}` : "",
      c.look && c.look !== "none" ? `filter ${c.look}` : "",
      c.transitionIn ? `transition in ${c.transitionIn.type}` : "",
      c.motion ? `motion ${c.motion.preset}` : "",
      c.transform.blur > 0 ? `blur ${c.transform.blur}` : "",
      c.locked ? "locked" : "",
    ].filter(Boolean);
    lines.push(`  ${l}: ${s2(c.start)}–${s2(c.start + c.duration)}s${from}${extras.length ? ` · ${extras.join(", ")}` : ""}`);
  });

  const fx = project.clips.filter((c) => c.type === "fx" && c.trackId !== TRACK_IDS.grade).sort(byStart);
  const grade = project.clips.find((c) => c.trackId === TRACK_IDS.grade && c.fx?.kind === "adjust");
  lines.push("");
  lines.push(`Whole-reel filter: ${grade?.fx?.look ?? "none"}.`);
  lines.push(`Effects (${fx.length}):${fx.length ? "" : " none"}`);
  fx.forEach((c, i) => {
    const l = `f${i + 1}`;
    labels.set(l, c.id);
    lines.push(`  ${l}: ${c.fx?.kind} at ${s2(c.start)}s for ${s2(c.duration)}s, strength ${c.fx?.intensity ?? 1}`);
  });

  const text = project.clips.filter((c) => c.type === "text").sort(byStart);
  lines.push(`Text (${text.length}):${text.length ? "" : " none"}`);
  text.forEach((c, i) => {
    const l = `t${i + 1}`;
    labels.set(l, c.id);
    lines.push(`  ${l}: "${(c.text?.content ?? "").slice(0, 60)}" ${s2(c.start)}–${s2(c.start + c.duration)}s`);
  });

  return { text: lines.join("\n"), labels, media };
}
