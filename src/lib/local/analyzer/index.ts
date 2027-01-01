/**
 * In-browser port of the Python librosa analyzer (analyzer/reel_analyzer/analysis.py).
 *
 * `analyzeSamples` takes decoded mono PCM at any rate, resamples it to 22.05 kHz (the rate the
 * server pipeline converts every upload to before running Python) and returns the same
 * `BeatAnalysis` JSON the worker's analyze job produces. Pure TypeScript, no DOM: it runs in
 * Node (Vitest) and in a Web Worker.
 */
import type { AnalysisBeat, AnalysisSection, BeatAnalysis } from "../../engine/types";
import { percentile, npRound, pyRound, r3, resample } from "./dsp";
import { computeFeatures, energyCurve, ENERGY_HOP_S, HOP, N_FFT, N_MELS, SILENCE_DB, type Features } from "./features";
import {
  beatRegularity,
  beatStrengths,
  bpmFromBeats,
  completeGrid,
  fixPhase,
  detectOnsets,
  fineHits,
  detectTempoChanges,
  estimateMeter,
  estimateTempo,
  frameTime,
  localTempoCurve,
  smoothCurve,
  trackBeats,
} from "./rhythm";
import { findRolls } from "../../engine/buildups";
import { detectBassHits, markBassBeats } from "./bass";
import { beatSounds } from "./instruments";
import { findNotes } from "./notes";
import { addBands } from "./pitch";
import { buildSections, energyBoundaries, mergeBoundaries, MIN_SECTION_S, segmentBoundaries, snapToDownbeats, type Section } from "./sections";

export const SCHEMA_VERSION = 1;
/** Analysis rate: the server converts uploads to mono 22.05 kHz before running the analyzer. */
export const ANALYSIS_SR = 22050;
const MIN_DURATION_S = 2.0;
const TEMPO_CURVE_STEP_S = 2.0;

export interface AnalyzeOptions {
  sensitivity: number;
  manualBpm: number | null;
  onProgress?: (fraction: number, message: string) => void;
}

function formatSections(sections: Section[]): AnalysisSection[] {
  return sections.map((s) => ({ start: r3(s.start), end: r3(s.end), label: s.label, energy: r3(s.energy) }));
}

export function analyzeSamples(samples: Float32Array, sampleRate: number, opts: AnalyzeOptions): BeatAnalysis {
  const report = (pct: number, msg: string) => opts.onProgress?.(pct / 100, msg);
  if (!(sampleRate > 0)) throw new Error("sample rate must be positive");
  const sensitivity = Math.min(1, Math.max(0, Number.isFinite(opts.sensitivity) ? opts.sensitivity : 0.5));
  const manualBpm = opts.manualBpm || null; // the worker treats 0 as "auto" too
  if (manualBpm !== null && !(manualBpm > 0)) throw new Error("manual bpm must be positive");

  report(5, "Reading audio");
  let y = sampleRate === ANALYSIS_SR ? samples : resample(samples, sampleRate, ANALYSIS_SR);
  // to_mono: finite values only
  let finite = true;
  for (let i = 0; i < y.length; i++) {
    if (!Number.isFinite(y[i])) {
      finite = false;
      break;
    }
  }
  if (!finite) {
    y = Float32Array.from(y, (v) => (Number.isFinite(v) ? v : 0));
  }
  const sr = ANALYSIS_SR;
  const duration = y.length / sr;

  report(10, "Computing energy");
  const energy = energyCurve(y, sr);

  const result = (fields: Partial<BeatAnalysis>): BeatAnalysis => ({
    version: SCHEMA_VERSION,
    duration: r3(duration),
    sampleRate: sr,
    bpm: 0,
    bpmConfidence: 0,
    meter: 4,
    beats: [],
    downbeats: [],
    onsets: [],
    energy: { hop: ENERGY_HOP_S, values: Array.from(energy, r3) },
    tempoCurve: [],
    tempoChanges: [],
    sections: [],
    params: { sensitivity: r3(sensitivity), manualBpm },
    analyzedAt: new Date().toISOString(),
    ...fields,
  });

  const noRhythm = (
    label: string,
    onsets: BeatAnalysis["onsets"] = [],
    feat?: Features,
    melDb?: Float64Array,
  ): BeatAnalysis => {
    let secs: AnalysisSection[];
    if (duration <= 0) secs = [];
    else if (feat && melDb && duration >= 2 * MIN_SECTION_S) {
      const bounds = segmentBoundaries(feat.chroma, melDb, feat.rms, feat.n, N_MELS, sr, HOP, [], duration);
      secs = formatSections(buildSections(bounds, duration, energy, ENERGY_HOP_S));
    } else {
      let m = 0;
      for (let i = 0; i < energy.length; i++) m += energy[i];
      const meanE = energy.length ? m / energy.length : 0;
      secs = [{ start: 0, end: r3(duration), label, energy: r3(meanE) }];
    }
    report(100, "Done");
    return result({ sections: secs, onsets, notes });
  };

  report(12, "Listening for every note");
  const notes = addBands(y, sr, findNotes(y, sr));

  if (y.length < N_FFT) {
    let loud = false;
    for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > 1e-4) loud = true;
    return noRhythm(loud ? "verse" : "silence");
  }

  report(20, "Computing spectral features");
  const { feat, melDb, peakDb } = computeFeatures(y, sr);
  let anyActive = false;
  for (let i = 0; i < feat.n; i++) if (feat.active[i]) anyActive = true;
  if (peakDb < SILENCE_DB || !anyActive) return noRhythm("silence");

  report(35, "Detecting onsets");
  const on = detectOnsets(feat, sensitivity);
  const onsets = on.times.map((t, i) => ({ time: r3(t), strength: r3(on.strengths[i]) }));

  if (duration < MIN_DURATION_S) return noRhythm("verse", onsets, feat, melDb);

  report(45, "Estimating tempo");
  let targetBpm: number;
  let periodicity: number;
  let tightness: number;
  if (manualBpm !== null) {
    targetBpm = manualBpm;
    tightness = 400.0;
    periodicity = estimateTempo(feat, targetBpm)[1];
  } else {
    [targetBpm, periodicity] = estimateTempo(feat);
    tightness = 100.0 * (1.5 - sensitivity);
  }
  if (targetBpm <= 0) return noRhythm("verse", onsets, feat, melDb);

  report(55, "Tracking beats");
  let first = -1;
  let last = -1;
  for (let i = 0; i < feat.n; i++) {
    if (feat.active[i]) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const musicStart = frameTime(feat, first);
  const musicEnd = frameTime(feat, last);
  let beats = trackBeats(feat, targetBpm, tightness);
  beats = completeGrid(feat, beats, musicStart, musicEnd, duration);
  beats = fixPhase(feat, beats, duration);
  beats = beats.filter((t) => t >= 0 && t < duration);
  beats = Array.from(new Set(beats.map((t) => npRound(t, 3)))).sort((a, b) => a - b);
  if (beats.length < 2) return noRhythm("verse", onsets, feat, melDb);

  let bpm = bpmFromBeats(beats);
  if (manualBpm !== null && Math.abs(bpm - manualBpm) / manualBpm > 0.03) bpm = manualBpm;
  const confidence = Math.min(1, Math.max(0, 0.5 * periodicity + 0.5 * beatRegularity(beats)));

  report(65, "Estimating meter and downbeats");
  const strengths = beatStrengths(feat, beats);
  const { meter, phase } = estimateMeter(feat, beats);
  const strongThr = percentile(strengths, 60);
  const offset = (((meter - phase) % meter) + meter) % meter;
  const beatList: AnalysisBeat[] = beats.map((t, i) => {
    const k = i + offset;
    const isDown = k % meter === 0;
    const s = strengths[i];
    return {
      time: r3(t),
      strength: r3(s),
      isDownbeat: isDown,
      bar: Math.floor(k / meter) + 1,
      beatInBar: (k % meter) + 1,
      type: s >= strongThr || isDown ? "strong" : "weak",
    };
  });
  const bass = detectBassHits(feat, sensitivity);
  const marked = markBassBeats(beatList, bass);
  // Which instrument hits on each beat, and how loud it is.
  const sounds = beatSounds(feat, melDb, marked);
  const beatsWithBass = marked.map((b, i) => ({ ...b, ...sounds[i] }));
  const downbeats = beatList.filter((b) => b.isDownbeat).map((b) => b.time);

  report(75, "Computing tempo curve");
  const lt = localTempoCurve(feat, bpm, duration, 1.0);
  const ltSmooth = smoothCurve(lt.bpms, 5);
  let tempoCurve: BeatAnalysis["tempoCurve"] = [];
  let tempoChanges: BeatAnalysis["tempoChanges"] = [];
  if (ltSmooth.some((v) => Number.isFinite(v))) {
    tempoChanges = detectTempoChanges(lt.times, ltSmooth, 0.04, 4).map((c) => ({
      time: r3(c.time),
      fromBpm: pyRound(c.fromBpm, 1),
      toBpm: pyRound(c.toBpm, 1),
    }));
    const stride = Math.max(1, Math.round(TEMPO_CURVE_STEP_S / 1.0));
    tempoCurve = [];
    for (let i = 0; i < lt.times.length; i += stride) tempoCurve.push({ time: r3(lt.times[i]), bpm: pyRound(ltSmooth[i], 1) });
  }

  report(85, "Segmenting sections");
  let bounds = segmentBoundaries(feat.chroma, melDb, feat.rms, feat.n, N_MELS, sr, HOP, beats, duration);
  bounds = mergeBoundaries(energyBoundaries(energy, ENERGY_HOP_S, duration), bounds);
  const barLen = (meter * 60.0) / bpm;
  bounds = snapToDownbeats(bounds, downbeats, 0.75 * barLen);
  const sections = buildSections(bounds, duration, energy, ENERGY_HOP_S);

  const rolls = findRolls({ onsets: fineHits(feat).map((t) => ({ time: t, strength: 1 })), bpm, duration }).map((r) => ({ start: r.start, end: r.end, strength: r.strength }));

  report(100, "Done");
  return result({
    notes,
    rolls,
    bass,
    bpm: pyRound(bpm, 1),
    bpmConfidence: r3(confidence),
    meter,
    beats: beatsWithBass,
    downbeats,
    onsets,
    tempoCurve,
    tempoChanges,
    sections: formatSections(sections),
  });
}
