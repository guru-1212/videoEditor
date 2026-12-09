"""Structural segmentation and section labelling."""
from __future__ import annotations

import librosa
import numpy as np

MIN_SECTION_S = 4.0


def section_k(duration: float) -> int:
    return int(min(8, max(2, round(duration / 20.0))))


def segment_boundaries(
    chroma: np.ndarray,
    mel_db: np.ndarray,
    rms: np.ndarray,
    sr: int,
    hop: int,
    beat_times: np.ndarray,
    duration: float,
) -> list[float]:
    """Candidate boundary times (excluding 0 and duration) from agglomerative
    clustering of beat-synchronous chroma + MFCC + loudness features."""
    n_frames = chroma.shape[1]
    if len(beat_times) >= 8:
        sync_frames = librosa.time_to_frames(beat_times, sr=sr, hop_length=hop)
    else:  # no usable beat grid: fixed 0.5 s grid
        sync_frames = librosa.time_to_frames(np.arange(0.5, duration, 0.5), sr=sr, hop_length=hop)
    sync_frames = np.unique(np.clip(sync_frames, 1, n_frames - 1))
    if len(sync_frames) < 4:
        return []

    mfcc = librosa.feature.mfcc(S=mel_db, n_mfcc=13)
    loud = librosa.amplitude_to_db(rms[np.newaxis, :n_frames] + 1e-6, ref=np.max)

    def zrows(x):
        return (x - x.mean(axis=1, keepdims=True)) / (x.std(axis=1, keepdims=True) + 1e-6)

    feats = np.vstack(
        [
            zrows(chroma),
            zrows(mfcc),
            # weight loudness so it is comparable to a dozen chroma/MFCC rows
            np.repeat(zrows(loud), 6, axis=0),
        ]
    )
    synced = librosa.util.sync(feats, sync_frames, aggregate=np.median, pad=True)
    n_cols = synced.shape[1]
    k = min(section_k(duration), n_cols - 1)
    if k < 2:
        return []
    # column j covers [col_t[j], col_t[j + 1])
    col_t = np.concatenate([[0.0], librosa.frames_to_time(sync_frames, sr=sr, hop_length=hop), [duration]])

    # over-segment, then merge: short pieces first, then the most similar
    # neighbours until k sections remain (robust to tiny lead-in/tail segments)
    starts = list(librosa.segment.agglomerative(synced, min(k + 3, n_cols - 1)))
    segs = [[a, b] for a, b in zip(starts, starts[1:] + [n_cols])]

    def centroid(seg):
        return synced[:, seg[0] : seg[1]].mean(axis=1)

    def dist(i, j):
        return float(np.linalg.norm(centroid(segs[i]) - centroid(segs[j])))

    while len(segs) > 1:
        lens = [col_t[b] - col_t[a] for a, b in segs]
        i = int(np.argmin(lens))
        if lens[i] < MIN_SECTION_S:
            if i == 0:
                j = 1
            elif i == len(segs) - 1:
                j = i - 1
            else:
                j = i - 1 if dist(i, i - 1) <= dist(i, i + 1) else i + 1
        elif len(segs) > k:
            d = [dist(m, m + 1) for m in range(len(segs) - 1)]
            i = int(np.argmin(d))
            j = i + 1
        else:
            break
        a, b = min(i, j), max(i, j)
        segs[a] = [segs[a][0], segs[b][1]]
        del segs[b]
    return [float(col_t[a]) for a, _ in segs[1:]]


def energy_boundaries(
    energy: np.ndarray, hop_s: float, duration: float, window_s: float = 4.0, threshold: float = 0.05
) -> list[float]:
    """Times where loudness changes sharply and stays changed (builds, drops,
    breakdowns). Compares the mean energy of the window_s after each point
    with the window_s before it and keeps well-separated peaks that clear an
    absolute floor and stand well above the track's typical fluctuation
    (mastered music changes level only modestly at a drop)."""
    n = len(energy)
    w = int(round(window_s / hop_s))
    if n < 2 * w + 1 or duration < 2 * MIN_SECTION_S:
        return []
    # perceptual-ish scale so a jump from quiet to medium counts as much as medium to loud
    e = np.sqrt(np.clip(energy, 0.0, 1.0))
    c = np.concatenate([[0.0], np.cumsum(e)])
    idx = np.arange(w, n - w)
    after = (c[idx + w] - c[idx]) / w
    before = (c[idx] - c[idx - w]) / w
    nov = np.abs(after - before)
    threshold = max(threshold, 6.0 * float(np.median(nov)))
    min_gap = int(round(MIN_SECTION_S / hop_s))
    picks: list[int] = []
    for i in np.argsort(-nov):
        if nov[i] < threshold:
            break
        if all(abs(int(i) - p) >= min_gap for p in picks):
            picks.append(int(i))
    return sorted(float((idx[p]) * hop_s) for p in picks)


def merge_boundaries(primary: list[float], secondary: list[float], min_dist: float = 2.0) -> list[float]:
    """Union of boundary lists; secondary points closer than min_dist to a
    primary point are dropped."""
    out = list(primary)
    for b in secondary:
        if all(abs(b - p) >= min_dist for p in primary):
            out.append(b)
    return sorted(out)


def snap_to_downbeats(bounds: list[float], downbeats: np.ndarray, max_dist: float) -> list[float]:
    if len(downbeats) == 0:
        return bounds
    out = []
    for b in bounds:
        i = int(np.argmin(np.abs(downbeats - b)))
        out.append(float(downbeats[i]) if abs(downbeats[i] - b) <= max_dist else b)
    return out


def _mean_energy(energy: np.ndarray, hop_s: float, start: float, end: float) -> float:
    a = int(np.floor(start / hop_s))
    b = max(a + 1, int(np.ceil(end / hop_s)))
    seg = energy[a:b]
    return float(seg.mean()) if len(seg) else 0.0


def build_sections(
    bounds: list[float], duration: float, energy: np.ndarray, hop_s: float, min_len: float = MIN_SECTION_S
) -> list[dict]:
    """Tile [0, duration] with sections, merging ones shorter than min_len,
    then label them."""
    if duration <= 0:
        return []
    edges = [0.0] + sorted({round(b, 3) for b in bounds if 0 < b < duration}) + [round(duration, 3)]
    # merge short sections into the neighbour with the closer energy
    while len(edges) > 2:
        lens = np.diff(edges)
        i = int(np.argmin(lens))
        if lens[i] >= min_len:
            break
        n = len(lens)
        if i == 0:
            drop = 1
        elif i == n - 1:
            drop = n - 1
        else:
            e = _mean_energy(energy, hop_s, edges[i], edges[i + 1])
            e_prev = _mean_energy(energy, hop_s, edges[i - 1], edges[i])
            e_next = _mean_energy(energy, hop_s, edges[i + 1], edges[i + 2])
            drop = i if abs(e - e_prev) <= abs(e - e_next) else i + 1
        del edges[drop]

    sections = [
        {"start": edges[i], "end": edges[i + 1], "energy": _mean_energy(energy, hop_s, edges[i], edges[i + 1])}
        for i in range(len(edges) - 1)
    ]
    labels = label_sections([s["energy"] for s in sections], [s["end"] - s["start"] for s in sections])
    for s, label in zip(sections, labels):
        s["label"] = label
    return sections


def _weighted_median(values: np.ndarray, weights: np.ndarray) -> float:
    order = np.argsort(values)
    cum = np.cumsum(weights[order])
    return float(values[order][np.searchsorted(cum, 0.5 * cum[-1])])


def label_sections(energies: list[float], durations: list[float] | None = None) -> list[str]:
    """Label sections from position and relative energy (see README). The
    median is duration-weighted so many short quiet parts do not drag it down."""
    n = len(energies)
    if n == 0:
        return []
    e = np.asarray(energies, dtype=float)
    w = np.ones(n) if durations is None else np.maximum(np.asarray(durations, dtype=float), 1e-6)
    med, top = _weighted_median(e, w), float(e.max())
    if n == 1 or top - e.min() < 0.1:  # flat dynamics: nothing stands out
        return ["verse"] * n
    margin = max(0.03, 0.1 * med)
    # "high" = at/above the median and within 12 % of the loudest section
    high = (e >= med) & (e >= 0.88 * top)
    low = e < med - margin
    labels = ["verse"] * n
    for i in range(n):
        if high[i]:
            jump = i > 0 and not high[i - 1] and (e[i] - e[i - 1] > 0.25 or e[i] >= 1.15 * e[i - 1])
            labels[i] = "drop" if jump else "chorus"
    # runs of low sections enclosed by high ones are bridges/breakdowns
    i = 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and low[j + 1]:
            j += 1
        if i > 0 and j < n - 1 and high[i - 1] and high[j + 1]:
            around = 0.5 * (e[i - 1] + e[j + 1])
            for m in range(i, j + 1):
                labels[m] = "breakdown" if e[m] < 0.5 * around else "bridge"
        i = j + 1
    if low[0]:
        labels[0] = "intro"
    if low[-1]:
        labels[-1] = "outro"
    return labels
