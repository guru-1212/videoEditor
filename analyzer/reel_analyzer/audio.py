"""Audio I/O helpers: loading, mono enforcement and waveform peaks."""
from __future__ import annotations

import numpy as np
import soundfile as sf


def to_mono(y: np.ndarray) -> np.ndarray:
    """Return a finite float32 mono signal.

    Accepts (n,), (n, channels) as returned by soundfile, or (channels, n) as
    returned by librosa. The longer axis is assumed to be time.
    """
    y = np.asarray(y, dtype=np.float32)
    if y.ndim == 2:
        time_axis = 0 if y.shape[0] >= y.shape[1] else 1
        y = y.mean(axis=1 - time_axis)
    elif y.ndim != 1:
        raise ValueError(f"unsupported audio shape {y.shape}")
    return np.nan_to_num(y, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32, copy=False)


def load_audio(path: str) -> tuple[np.ndarray, int]:
    """Load a WAV (any channel count) as mono float32 at its native rate."""
    data, sr = sf.read(path, dtype="float32", always_2d=True)
    return to_mono(data), int(sr)


def compute_waveform(y: np.ndarray, sr: int, peaks_per_second: int = 100) -> dict:
    """Max absolute amplitude per 1/peaks_per_second bucket, normalized to 1."""
    y = np.abs(to_mono(y))
    n = int(np.ceil(len(y) * peaks_per_second / sr)) if len(y) else 0
    if n == 0:
        return {"peaksPerSecond": peaks_per_second, "peaks": []}
    starts = np.round(np.arange(n) * sr / peaks_per_second).astype(np.int64)
    starts = np.minimum(starts, len(y) - 1)
    peaks = np.maximum.reduceat(y, starts)
    top = float(peaks.max())
    if top > 0:
        peaks = peaks / top
    return {
        "peaksPerSecond": peaks_per_second,
        "peaks": [round(float(v), 3) for v in peaks],
    }
