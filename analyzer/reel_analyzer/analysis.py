"""Top-level analysis: audio samples -> JSON-ready dict (see README)."""
from __future__ import annotations

import datetime as _dt
from typing import Callable, Optional

import librosa
import numpy as np
import scipy.ndimage

from . import rhythm, sections as sec
from .audio import to_mono

SCHEMA_VERSION = 1
HOP = 512
N_FFT = 2048
ENERGY_HOP_S = 0.1
MIN_DURATION_S = 2.0
SILENCE_DB = -70.0  # frame RMS below this (dBFS) everywhere = silent file
ACTIVE_RANGE_DB = 45.0  # frames within this range of the loudest = "music present"
TEMPO_CURVE_STEP_S = 2.0
ONSET_LAG_FRAMES = 1

ProgressFn = Callable[[int, str], None]


def _r3(x) -> float:
    return round(float(x), 3)


def _now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def energy_curve(y: np.ndarray, sr: int, hop_s: float = ENERGY_HOP_S) -> np.ndarray:
    """RMS sampled every hop_s seconds (frame centred on i*hop_s), lightly
    smoothed and normalized to 0..1."""
    duration = len(y) / sr if sr else 0.0
    n = int(np.ceil(duration / hop_s - 1e-9)) if duration > 0 else 0
    if n == 0:
        return np.zeros(0)
    hop = int(round(hop_s * sr))
    rms = librosa.feature.rms(y=y, frame_length=2 * hop, hop_length=hop, center=True)[0]
    rms = np.pad(rms, (0, max(0, n - len(rms))), mode="edge")[:n]
    rms = scipy.ndimage.uniform_filter1d(rms, size=3, mode="nearest")
    top = float(np.percentile(rms, 99))
    return np.clip(rms / top, 0.0, 1.0) if top > 1e-9 else np.zeros(n)


def _features(y: np.ndarray, sr: int):
    S = np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=HOP)) ** 2
    mel = librosa.feature.melspectrogram(S=S, sr=sr, n_mels=128, fmax=sr / 2)
    ref = float(mel.max()) if mel.max() > 0 else 1.0
    mel_db = librosa.power_to_db(mel, ref=ref)

    freqs = librosa.mel_frequencies(n_mels=128, fmax=sr / 2)
    n_bass = max(4, int(np.sum(freqs <= 200.0)))
    _, mel_perc = librosa.decompose.hpss(mel, kernel_size=(31, 9))
    perc_db = librosa.power_to_db(mel_perc, ref=ref)

    def flux(spec_db):
        env = librosa.onset.onset_strength(S=spec_db, sr=sr, hop_length=HOP)
        # spectral flux peaks ~1 frame after a sharp attack: re-align to it
        return np.append(env[ONSET_LAG_FRAMES:], np.zeros(ONSET_LAG_FRAMES))

    onset_env, bass_env, perc_env = flux(mel_db), flux(mel_db[:n_bass]), flux(perc_db)
    bass_db = librosa.power_to_db(mel[:n_bass].mean(axis=0), ref=ref)
    chroma = librosa.feature.chroma_stft(S=S, sr=sr, tuning=0.0)

    n = S.shape[1]
    rms = librosa.feature.rms(y=y, frame_length=N_FFT, hop_length=HOP)[0][:n]
    rms_db = librosa.amplitude_to_db(rms + 1e-10, ref=1.0)
    peak_db = float(rms_db.max()) if len(rms_db) else -np.inf
    active = rms_db > max(peak_db - ACTIVE_RANGE_DB, SILENCE_DB)

    feat = rhythm.Features(
        sr=sr,
        hop=HOP,
        onset_env=onset_env[:n],
        bass_env=bass_env[:n],
        bass_db=bass_db[:n],
        perc_env=perc_env[:n],
        rms=rms,
        active=active,
        chroma=chroma[:, :n],
    )
    return feat, mel_db, peak_db


def _result(duration, sr, sensitivity, manual_bpm, energy, **fields) -> dict:
    out = {
        "version": SCHEMA_VERSION,
        "duration": _r3(duration),
        "sampleRate": int(sr),
        "bpm": 0.0,
        "bpmConfidence": 0.0,
        "meter": 4,
        "beats": [],
        "downbeats": [],
        "onsets": [],
        "energy": {"hop": ENERGY_HOP_S, "values": [_r3(v) for v in energy]},
        "tempoCurve": [],
        "tempoChanges": [],
        "sections": [],
        "params": {"sensitivity": _r3(sensitivity), "manualBpm": None if manual_bpm is None else float(manual_bpm)},
        "analyzedAt": _now_iso(),
    }
    out.update(fields)
    return out


def _format_sections(sections: list[dict]) -> list[dict]:
    return [
        {"start": _r3(s["start"]), "end": _r3(s["end"]), "label": s["label"], "energy": _r3(s["energy"])}
        for s in sections
    ]


def analyze(
    y: np.ndarray,
    sr: int,
    sensitivity: float = 0.5,
    manual_bpm: Optional[float] = None,
    progress: Optional[ProgressFn] = None,
) -> dict:
    """Analyze a mono signal and return the JSON-ready analysis dict."""
    report = progress or (lambda pct, msg: None)
    y = to_mono(y)
    sr = int(sr)
    sensitivity = float(np.clip(sensitivity, 0.0, 1.0))
    if manual_bpm is not None and not (manual_bpm > 0):
        raise ValueError("manual bpm must be positive")
    duration = len(y) / sr if sr > 0 else 0.0

    report(10, "Computing energy")
    energy = energy_curve(y, sr)

    def no_rhythm(label: str, onsets=None, feat=None, mel_db=None) -> dict:
        """Result without a beat grid; sections still tile [0, duration]."""
        if duration <= 0:
            secs = []
        elif feat is not None and duration >= 2 * sec.MIN_SECTION_S:  # e.g. beatless ambient audio
            bounds = sec.segment_boundaries(feat.chroma, mel_db, feat.rms, sr, HOP, np.array([]), duration)
            secs = _format_sections(sec.build_sections(bounds, duration, energy, ENERGY_HOP_S))
        else:
            mean_e = energy.mean() if len(energy) else 0.0
            secs = [{"start": 0.0, "end": _r3(duration), "label": label, "energy": _r3(mean_e)}]
        return _result(duration, sr, sensitivity, manual_bpm, energy, sections=secs, onsets=onsets or [])

    if len(y) < N_FFT:
        return no_rhythm("silence" if not np.any(np.abs(y) > 1e-4) else "verse")

    report(20, "Computing spectral features")
    feat, mel_db, peak_db = _features(y, sr)
    if peak_db < SILENCE_DB or not feat.active.any():
        return no_rhythm("silence")

    report(35, "Detecting onsets")
    on_t, on_s = rhythm.detect_onsets(feat, sensitivity)
    onsets = [{"time": _r3(t), "strength": _r3(s)} for t, s in zip(on_t, on_s)]

    if duration < MIN_DURATION_S:
        return no_rhythm("verse", onsets, feat, mel_db)

    report(45, "Estimating tempo")
    if manual_bpm is not None:
        target_bpm, tightness = float(manual_bpm), 400.0
        _, periodicity = rhythm.estimate_tempo(feat, start_bpm=target_bpm)
    else:
        target_bpm, periodicity = rhythm.estimate_tempo(feat)
        tightness = 100.0 * (1.5 - sensitivity)  # 150 (strict) .. 50 (loose)
    if target_bpm <= 0:
        return no_rhythm("verse", onsets, feat, mel_db)

    report(55, "Tracking beats")
    frame_t = feat.frame_times(np.flatnonzero(feat.active))
    music_start, music_end = float(frame_t[0]), float(frame_t[-1])
    beats = rhythm.track_beats(feat, target_bpm, tightness)
    beats = rhythm.complete_grid(feat, beats, music_start, music_end, duration)
    beats = rhythm.fix_phase(feat, beats, duration)
    beats = beats[(beats >= 0) & (beats < duration)]
    # rounding must not create duplicates
    beats = np.unique(np.round(beats, 3))
    if len(beats) < 2:
        return no_rhythm("verse", onsets, feat, mel_db)

    bpm = rhythm.bpm_from_beats(beats)
    if manual_bpm is not None and abs(bpm - manual_bpm) / manual_bpm > 0.03:
        bpm = float(manual_bpm)
    confidence = float(np.clip(0.5 * periodicity + 0.5 * rhythm.beat_regularity(beats), 0.0, 1.0))

    report(65, "Estimating meter and downbeats")
    strengths = rhythm.beat_strengths(feat, beats)
    meter, phase, _ = rhythm.estimate_meter(feat, beats)
    strong_thr = float(np.percentile(strengths, 60))
    offset = (meter - phase) % meter
    beat_list = []
    for i, (t, s) in enumerate(zip(beats, strengths)):
        k = i + offset
        is_down = k % meter == 0
        beat_list.append(
            {
                "time": _r3(t),
                "strength": _r3(s),
                "isDownbeat": bool(is_down),
                "bar": int(k // meter + 1),
                "beatInBar": int(k % meter + 1),
                "type": "strong" if (s >= strong_thr or is_down) else "weak",
            }
        )
    downbeats = np.array([b["time"] for b in beat_list if b["isDownbeat"]])

    report(75, "Computing tempo curve")
    lt_times, lt_bpm = rhythm.local_tempo_curve(feat, bpm, duration, step=1.0)
    lt_smooth = rhythm.smooth_curve(lt_bpm, size=5)
    tempo_curve, tempo_changes = [], []
    if np.isfinite(lt_smooth).any():
        changes = rhythm.detect_tempo_changes(lt_times, lt_smooth, threshold=0.04, sustain=4)
        tempo_changes = [
            {"time": _r3(c["time"]), "fromBpm": round(c["fromBpm"], 1), "toBpm": round(c["toBpm"], 1)}
            for c in changes
        ]
        stride = max(1, int(round(TEMPO_CURVE_STEP_S / 1.0)))
        tempo_curve = [
            {"time": _r3(t), "bpm": round(float(b), 1)} for t, b in zip(lt_times[::stride], lt_smooth[::stride])
        ]

    report(85, "Segmenting sections")
    bounds = sec.segment_boundaries(feat.chroma, mel_db, feat.rms, sr, HOP, beats, duration)
    # energy jumps (drops, breakdowns) win over timbre-cluster boundaries nearby
    bounds = sec.merge_boundaries(sec.energy_boundaries(energy, ENERGY_HOP_S, duration), bounds)
    bar_len = meter * 60.0 / bpm
    bounds = sec.snap_to_downbeats(bounds, downbeats, max_dist=0.75 * bar_len)
    sections = sec.build_sections(bounds, duration, energy, ENERGY_HOP_S)

    return _result(
        duration,
        sr,
        sensitivity,
        manual_bpm,
        energy,
        bpm=round(bpm, 1),
        bpmConfidence=_r3(confidence),
        meter=int(meter),
        beats=beat_list,
        downbeats=[float(t) for t in downbeats],
        onsets=onsets,
        tempoCurve=tempo_curve,
        tempoChanges=tempo_changes,
        sections=_format_sections(sections),
    )
