"""Tempo, beat grid, meter/downbeat and onset analysis."""
from __future__ import annotations

from dataclasses import dataclass

import librosa
import numpy as np
import scipy.ndimage

BPM_MIN, BPM_MAX = 70.0, 180.0


@dataclass
class Features:
    """Frame-level features shared by the analysis stages (hop = `hop`)."""

    sr: int
    hop: int
    onset_env: np.ndarray  # full-band spectral flux
    bass_env: np.ndarray  # low-frequency (< ~200 Hz) spectral flux
    bass_db: np.ndarray  # low-frequency band level (dB)
    perc_env: np.ndarray  # flux of the percussive (HPSS) component
    rms: np.ndarray  # linear frame RMS
    active: np.ndarray  # bool: music present in frame
    chroma: np.ndarray  # (12, n) chroma, used for harmonic-change cues

    def frame_times(self, frames) -> np.ndarray:
        return librosa.frames_to_time(np.asarray(frames), sr=self.sr, hop_length=self.hop)

    def time_frames(self, times) -> np.ndarray:
        f = librosa.time_to_frames(np.asarray(times), sr=self.sr, hop_length=self.hop)
        return np.clip(f, 0, len(self.onset_env) - 1)


# --------------------------------------------------------------------------- tempo


def fold_tempo(bpm: float, lo: float = BPM_MIN, hi: float = BPM_MAX) -> float:
    """Double/halve a tempo until it lies in [lo, hi]."""
    if not np.isfinite(bpm) or bpm <= 0:
        return 0.0
    while bpm < lo:
        bpm *= 2.0
    while bpm > hi:
        bpm /= 2.0
    return float(bpm)


def _parabolic_peak(x: np.ndarray, i: int) -> float:
    """Sub-sample location of the peak at integer index i."""
    if i <= 0 or i >= len(x) - 1:
        return float(i)
    a, b, c = x[i - 1], x[i], x[i + 1]
    denom = a - 2 * b + c
    if denom >= 0:  # not a local maximum
        return float(i)
    return float(i + 0.5 * (a - c) / denom)


def _refine_period(ac: np.ndarray, lag: float, multiples=(4, 3, 2, 1)) -> float | None:
    """Refine a beat period (in frames) using the autocorrelation peak at a
    multiple of it (longer lags give sub-frame precision)."""
    for m in multiples:
        centre = lag * m
        lo, hi = int(np.floor(centre - 0.1 * lag)), int(np.ceil(centre + 0.1 * lag))
        if lo < 1 or hi >= len(ac) - 1:
            continue
        i = lo + int(np.argmax(ac[lo : hi + 1]))
        if i in (lo, hi):  # peak on the edge of the window: unreliable
            continue
        return _parabolic_peak(ac, i) / m
    return None


def _autocorr(env: np.ndarray, max_size: int) -> np.ndarray:
    x = env - env.mean()
    ac = librosa.autocorrelate(x, max_size=max_size)
    return ac / ac[0] if ac[0] > 0 else ac


def estimate_tempo(feat: Features, start_bpm: float = 120.0) -> tuple[float, float]:
    """Global tempo (BPM, octave-folded to 70-180, sub-frame refined) and the
    normalized autocorrelation value at that period (periodicity, 0..1)."""
    env = feat.onset_env
    coarse = float(
        librosa.feature.tempo(onset_envelope=env, sr=feat.sr, hop_length=feat.hop, start_bpm=start_bpm)[0]
    )
    coarse = fold_tempo(coarse)
    if coarse <= 0:
        return 0.0, 0.0
    fps = feat.sr / feat.hop
    lag = 60.0 * fps / coarse
    ac = _autocorr(env, max_size=min(len(env), int(lag * 5) + 4))
    period = _refine_period(ac, lag) or lag
    bpm = fold_tempo(60.0 * fps / period)
    li = int(round(period))
    periodicity = float(np.clip(ac[li], 0.0, 1.0)) if li < len(ac) else 0.0
    return bpm, periodicity


def local_tempo_curve(feat: Features, ref_bpm: float, duration: float, step: float = 1.0, win: float = 8.0):
    """Local tempo every `step` seconds from windowed autocorrelation of the
    onset envelope, constrained to +/-25 % of the global tempo (avoids octave
    jumps) and refined to sub-frame precision. Returns (times, bpm) with NaN
    where no music is present."""
    fps = feat.sr / feat.hop
    env = feat.onset_env
    times = np.arange(0.0, max(duration, 0.0) + 1e-9, step)
    out = np.full(len(times), np.nan)
    half = int(win * fps / 2)
    window = np.hanning(2 * half + 1)
    lag_ref = 60.0 * fps / ref_bpm
    lag_lo, lag_hi = int(np.floor(lag_ref / 1.25)), int(np.ceil(lag_ref * 1.25))
    for k, t in enumerate(times):
        c = int(round(t * fps))
        a, b = max(0, c - half), min(len(env), c + half + 1)
        if b - a < 3 * lag_hi or feat.active[a:b].mean() < 0.5:
            continue
        seg = env[a:b] * window[a - (c - half) : b - (c - half)]
        ac = _autocorr(seg, max_size=min(len(seg), int(lag_hi * 4.5) + 4))
        if lag_hi + 1 >= len(ac):
            continue
        i = lag_lo + int(np.argmax(ac[lag_lo : lag_hi + 1]))
        if ac[i] <= 0.05:
            continue
        period = _refine_period(ac, float(i), multiples=(3, 2, 1)) or float(i)
        out[k] = 60.0 * fps / period
    return times, out


def smooth_curve(values: np.ndarray, size: int = 5) -> np.ndarray:
    """Fill NaN by nearest valid value, then median + mean smoothing."""
    v = np.asarray(values, dtype=float)
    valid = np.isfinite(v)
    if not valid.any():
        return v
    idx = np.arange(len(v))
    v = np.interp(idx, idx[valid], v[valid])
    v = scipy.ndimage.median_filter(v, size=size, mode="nearest")
    return scipy.ndimage.uniform_filter1d(v, size=max(1, size // 2 + 1), mode="nearest")


def detect_tempo_changes(times, bpms, threshold: float = 0.04, sustain: int = 3) -> list[dict]:
    """Sustained (>= `sustain` consecutive samples) relative changes > threshold."""
    times, bpms = np.asarray(times), np.asarray(bpms, dtype=float)
    valid = np.isfinite(bpms)
    times, bpms = times[valid], bpms[valid]
    if len(bpms) < sustain + 1:
        return []
    changes = []
    ref = float(np.median(bpms[: sustain]))
    j = sustain
    while j <= len(bpms) - sustain:
        run = bpms[j : j + sustain]
        rel = (run - ref) / ref
        new = float(np.median(run))
        if (np.all(rel > threshold) or np.all(rel < -threshold)) and np.all(np.abs(run - new) / new < threshold):
            changes.append({"time": float(times[j]), "fromBpm": ref, "toBpm": new})
            ref = new
            j += sustain
        else:
            j += 1
    return changes


# --------------------------------------------------------------------------- beats


def track_beats(feat: Features, bpm: float, tightness: float) -> np.ndarray:
    _, frames = librosa.beat.beat_track(
        onset_envelope=feat.onset_env,
        sr=feat.sr,
        hop_length=feat.hop,
        bpm=bpm,
        start_bpm=bpm,
        tightness=tightness,
        trim=True,
        units="frames",
    )
    return feat.frame_times(frames)


def _snap(feat: Features, t: float, period: float, radius_s: float = 0.06) -> float:
    """Move an extrapolated beat to a nearby onset peak if it stands out
    against its local (+/- one beat) context."""
    env = feat.onset_env
    fps = feat.sr / feat.hop
    f = int(feat.time_frames(t))
    r = max(1, int(round(radius_s * fps)))
    a, b = max(0, f - r), min(len(env), f + r + 1)
    i = a + int(np.argmax(env[a:b]))
    w = max(r + 1, int(round(period * fps)))
    ctx = env[max(0, f - w) : f + w + 1]
    if env[i] > 0 and env[i] >= np.percentile(ctx, 80) and env[i] > 1.5 * np.median(ctx):
        return float(feat.frame_times(i))
    return float(t)


def _mean_period(beats) -> float:
    ibi = np.diff(beats)
    med = np.median(ibi)
    inl = ibi[np.abs(ibi - med) <= 0.2 * med]
    return float(np.mean(inl if len(inl) else ibi))


def complete_grid(
    feat: Features, beats: np.ndarray, music_start: float, music_end: float, duration: float
) -> np.ndarray:
    """Fill internal gaps and extend the grid to the first/last musical event
    using the local beat period. Returns strictly increasing beat times."""
    beats = np.unique(np.asarray(beats, dtype=float))
    if len(beats) < 2:
        return beats
    period = float(np.median(np.diff(beats)))
    out = [beats[0]]
    for t in beats[1:]:
        gap = t - out[-1]
        n = int(round(gap / period))
        if n >= 2:
            base, step = out[-1], gap / n
            out.extend(base + step * np.arange(1, n))
        out.append(t)

    # extrapolate from the edge beat with a sub-frame accurate local period;
    # positions are anchored (anchor -/+ k * period) so snapping cannot drift
    tol = 0.1 * period
    p0, anchor, head = _mean_period(out[:17]), out[0], []
    k = 1
    while anchor - k * p0 >= max(0.0, music_start - tol):
        head.append(_snap(feat, anchor - k * p0, p0))
        k += 1
    p1, anchor, tail = _mean_period(out[-17:]), out[-1], []
    k = 1
    while anchor + k * p1 <= min(duration - 0.01, music_end + tol):
        tail.append(_snap(feat, anchor + k * p1, p1))
        k += 1
    out = head[::-1] + list(out) + tail

    # enforce strictly increasing with a sane minimum spacing
    res = [out[0]]
    for t in out[1:]:
        if t - res[-1] >= 0.5 * period:
            res.append(t)
    return np.asarray(res)


def fix_phase(feat: Features, beats: np.ndarray, duration: float, window: int = 8, margin: float = 1.4) -> np.ndarray:
    """Undo off-beat locking. In quiet passages the tracker can lock onto off-beat hi-hats
    (half a beat early or late). The kick and bass sit on the beat, so in every window of
    `window` beats compare bass flux on the beats with bass flux halfway between them, and
    shift windows where the halfway points are clearly stronger by half a beat."""
    beats = np.asarray(beats, dtype=float)
    if len(beats) < 2 * window:
        return beats
    period = float(np.median(np.diff(beats)))
    on = _peak_around(feat.bass_env, feat.time_frames(beats))
    off = _peak_around(feat.bass_env, feat.time_frames(beats + period / 2))
    floor = 0.25 * float(np.median(on))
    shifted = beats.copy()
    changed = False
    for i in range(0, len(beats), window):
        n = len(beats[i : i + window])
        s_on, s_off = float(on[i : i + window].sum()), float(off[i : i + window].sum())
        if n >= window // 2 and s_off > margin * s_on and s_off > floor * n:
            shifted[i : i + window] += period / 2
            changed = True
    if not changed:
        return beats
    # re-grid where shifted and unshifted windows meet: no doubled or missing beats
    out = [float(shifted[0])]
    for t in shifted[1:]:
        gap = float(t) - out[-1]
        if gap < 0.55 * period:
            continue
        k = int(round(gap / period))
        if k >= 2:
            out.extend(out[-1] + (gap / k) * np.arange(1, k))
        out.append(float(t))
    res = np.asarray(out)
    return res[(res >= 0) & (res < duration)]


def bpm_from_beats(beats: np.ndarray) -> float:
    """Global tempo from inlier inter-beat intervals (sub-frame accurate on average)."""
    if len(beats) < 2:
        return 0.0
    return 60.0 / _mean_period(beats)


def beat_regularity(beats: np.ndarray) -> float:
    if len(beats) < 3:
        return 0.0
    ibi = np.diff(beats)
    cv = float(np.std(ibi) / max(np.mean(ibi), 1e-9))
    return float(np.clip(1.0 - 4.0 * cv, 0.0, 1.0))


def _peak_around(env: np.ndarray, frames: np.ndarray, radius: int = 2) -> np.ndarray:
    return np.array([env[max(0, f - radius) : f + radius + 1].max() for f in frames])


def _unit(x: np.ndarray) -> np.ndarray:
    m = float(np.max(x)) if len(x) else 0.0
    return x / m if m > 0 else np.zeros_like(x)


def beat_strengths(feat: Features, beats: np.ndarray) -> np.ndarray:
    frames = feat.time_frames(beats)
    onset = _unit(_peak_around(feat.onset_env, frames))
    rms = _unit(_peak_around(feat.rms, frames))
    return np.clip(_unit(0.7 * onset + 0.3 * rms), 0.0, 1.0)


def _zscore(x: np.ndarray) -> np.ndarray:
    return (x - x.mean()) / (x.std() + 1e-9)


def beat_accents(feat: Features, beats: np.ndarray) -> np.ndarray:
    """Per-beat downbeat evidence (z-scored): bass level + bass/full-band onset
    flux + harmonic (chroma) change at the beat."""
    frames = feat.time_frames(beats)
    look = max(1, int(round(0.1 * feat.sr / feat.hop)))  # first ~100 ms of the beat
    bass_level = np.array([feat.bass_db[f : f + look + 1].max() for f in frames])
    bass_flux = _peak_around(feat.bass_env, frames)
    full_flux = _peak_around(feat.onset_env, frames)
    # beat-synchronous chroma; change between the previous and current beat
    seg = np.concatenate([frames, [feat.chroma.shape[1]]])
    chroma = np.stack([feat.chroma[:, a : max(a + 1, b)].mean(axis=1) for a, b in zip(seg[:-1], seg[1:])], axis=1)
    chroma = chroma / (np.linalg.norm(chroma, axis=0, keepdims=True) + 1e-9)
    change = np.zeros(len(frames))
    change[1:] = 1.0 - np.sum(chroma[:, 1:] * chroma[:, :-1], axis=0)
    change[0] = change[1:].max() if len(change) > 1 else 0.0
    return (
        0.40 * _zscore(bass_level)
        + 0.20 * _zscore(bass_flux)
        + 0.15 * _zscore(full_flux)
        + 0.25 * _zscore(change)
    )


def estimate_meter(feat: Features, beats: np.ndarray) -> tuple[int, int, dict]:
    """Return (meter, phase, scores). Downbeats are beats i with
    (i - phase) % meter == 0. Score = mean accent on candidate downbeats minus
    mean accent elsewhere; 4/4 wins unless 3/4 is clearly better."""
    n = len(beats)
    if n < 6:
        return 4, 0, {}
    accent = beat_accents(feat, beats)
    idx = np.arange(n)
    best: dict[int, tuple[float, int]] = {}
    for meter in (4, 3):
        if n < 2 * meter:
            continue
        scores = []
        for phase in range(meter):
            on = (idx - phase) % meter == 0
            scores.append(float(accent[on].mean() - accent[~on].mean()))
        p = int(np.argmax(scores))
        best[meter] = (scores[p], p)
    if not best:
        return 4, 0, {}
    s4 = best.get(4, (-np.inf, 0))[0]
    s3 = best.get(3, (-np.inf, 0))[0]
    meter = 3 if s3 > max(1.3 * s4, s4 + 0.25) else 4
    return meter, best[meter][1], {m: round(v[0], 3) for m, v in best.items()}


# --------------------------------------------------------------------------- onsets


def detect_onsets(feat: Features, sensitivity: float) -> tuple[np.ndarray, np.ndarray]:
    """Percussive onsets; higher sensitivity -> lower threshold, shorter wait."""
    env = feat.perc_env
    if not np.any(env > 0):
        return np.array([]), np.array([])
    fps = feat.sr / feat.hop
    delta = 0.02 + 0.28 * (1.0 - sensitivity) ** 1.5
    wait = max(1, int(round((0.10 - 0.06 * sensitivity) * fps)))
    frames = librosa.onset.onset_detect(
        onset_envelope=env, sr=feat.sr, hop_length=feat.hop, delta=delta, wait=wait, units="frames"
    )
    # absolute floor (mean dB flux across mel bands) so steady tones or
    # numerical noise never yield onsets after onset_detect's normalization
    min_flux = 0.5 + 1.5 * (1.0 - sensitivity)
    frames = np.asarray([f for f in frames if feat.active[f] and env[f] >= min_flux], dtype=int)
    if len(frames) == 0:
        return np.array([]), np.array([])
    ref = float(np.percentile(env[feat.active], 99.5)) if feat.active.any() else float(env.max())
    strength = np.clip(_peak_around(env, frames, 1) / max(ref, 1e-9), 0.0, 1.0)
    floor = 0.12 * (1.0 - sensitivity)
    keep = strength >= floor
    return feat.frame_times(frames[keep]), strength[keep]
