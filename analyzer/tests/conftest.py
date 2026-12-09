import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

SR = 22050


def make_track(bpm=120.0, duration=20.0, start=0.5, accent_every=4, amp=0.5, sr=SR, seed=0):
    """Decaying 60 Hz sine kick on every beat; every `accent_every`-th beat
    (starting with the first) is louder and adds a noise snare.
    Returns (signal, beat_times, accent_times)."""
    rng = np.random.default_rng(seed)
    y = np.zeros(int(duration * sr), dtype=np.float64)
    period = 60.0 / bpm
    beat_times = np.arange(start, duration - 0.05, period)
    kick_t = np.arange(int(0.25 * sr)) / sr
    kick = np.sin(2 * np.pi * 60.0 * kick_t) * np.exp(-kick_t / 0.06)
    snare_t = np.arange(int(0.12 * sr)) / sr
    accents = []
    for i, t in enumerate(beat_times):
        a = int(round(t * sr))
        accent = i % accent_every == 0
        seg = (1.0 if accent else 0.55) * kick
        if accent:
            accents.append(t)
            snare = rng.standard_normal(len(snare_t)) * np.exp(-snare_t / 0.03) * 0.35
            seg = seg.copy()
            seg[: len(snare)] += snare
        b = min(len(y), a + len(seg))
        y[a:b] += seg[: b - a]
    y = y / np.max(np.abs(y)) * amp
    return y.astype(np.float32), beat_times, np.asarray(accents)


def validate_schema(r, duration=None):
    keys = {
        "version", "duration", "sampleRate", "bpm", "bpmConfidence", "meter", "beats", "downbeats",
        "onsets", "energy", "tempoCurve", "tempoChanges", "sections", "params", "analyzedAt",
    }
    assert set(r) == keys
    assert r["version"] == 1
    assert isinstance(r["duration"], float)
    if duration is not None:
        assert abs(r["duration"] - duration) < 0.01
    assert isinstance(r["sampleRate"], int)
    assert isinstance(r["bpm"], float) and isinstance(r["bpmConfidence"], float)
    assert 0.0 <= r["bpmConfidence"] <= 1.0
    assert r["meter"] in (3, 4)

    times = [b["time"] for b in r["beats"]]
    assert all(b > a for a, b in zip(times, times[1:])), "beats must be strictly increasing"
    for b in r["beats"]:
        assert set(b) == {"time", "strength", "isDownbeat", "bar", "beatInBar", "type"}
        assert 0.0 <= b["strength"] <= 1.0
        assert isinstance(b["isDownbeat"], bool)
        assert b["bar"] >= 1 and 1 <= b["beatInBar"] <= r["meter"]
        assert b["isDownbeat"] == (b["beatInBar"] == 1)
        assert b["type"] in ("strong", "weak")
        assert 0.0 <= b["time"] <= r["duration"]
    assert r["downbeats"] == [b["time"] for b in r["beats"] if b["isDownbeat"]]

    for o in r["onsets"]:
        assert set(o) == {"time", "strength"} and 0.0 <= o["strength"] <= 1.0
    assert r["energy"]["hop"] == 0.1
    vals = r["energy"]["values"]
    assert all(0.0 <= v <= 1.0 for v in vals)
    assert abs(len(vals) - r["duration"] * 10) <= 1.5
    for p in r["tempoCurve"]:
        assert set(p) == {"time", "bpm"}
    for c in r["tempoChanges"]:
        assert set(c) == {"time", "fromBpm", "toBpm"}

    secs = r["sections"]
    if r["duration"] > 0:
        assert secs, "sections must tile the track"
        assert secs[0]["start"] == 0.0 and secs[-1]["end"] == r["duration"]
        for a, b in zip(secs, secs[1:]):
            assert a["end"] == b["start"]
        for s in secs:
            assert s["end"] > s["start"] and isinstance(s["label"], str) and 0.0 <= s["energy"] <= 1.0
    assert set(r["params"]) == {"sensitivity", "manualBpm"}
    assert isinstance(r["analyzedAt"], str) and "T" in r["analyzedAt"]


@pytest.fixture(scope="session")
def track120():
    return make_track(bpm=120.0, duration=20.0)


def make_song(bpm_fn, duration, meter=4, sr=SR, seed=0):
    """Kick on downbeats (and beat 3 in 4/4), noise snare on the other beats,
    hi-hat on every beat, chord pad changing every 2 bars. `bpm_fn(t)` gives
    the tempo at time t. Returns (signal, beat_times, downbeat_times)."""
    rng = np.random.default_rng(seed)
    y = np.zeros(int(duration * sr))
    kt = np.arange(int(0.25 * sr)) / sr
    kick = np.sin(2 * np.pi * (50 + 80 * np.exp(-kt / 0.02)) * kt) * np.exp(-kt / 0.08)
    st = np.arange(int(0.15 * sr)) / sr
    ht = np.arange(int(0.04 * sr)) / sr
    beats, downs = [], []
    t, i = 0.3, 0
    while t < duration - 0.3:
        beats.append(t)
        a = int(t * sr)

        def add(sig, amp):
            e = min(len(y), a + len(sig))
            y[a:e] += amp * sig[: e - a]

        pos = i % meter
        if pos == 0:
            downs.append(t)
        if pos == 0 or (meter == 4 and pos == 2):
            add(kick, 0.8)
        else:
            add(rng.standard_normal(len(st)) * np.exp(-st / 0.04), 0.3)
        add(rng.standard_normal(len(ht)) * np.exp(-ht / 0.008), 0.08)
        period = 60.0 / bpm_fn(t)
        root = [220.0, 174.6, 261.6, 196.0][(i // (meter * 2)) % 4]
        pt = np.arange(int(period * sr)) / sr
        add(sum(np.sin(2 * np.pi * root * r * pt) for r in (1, 1.26, 1.5)) * np.exp(-pt / 0.6), 0.05)
        t += period
        i += 1
    y = y / np.max(np.abs(y)) * 0.8
    return y.astype(np.float32), np.asarray(beats), np.asarray(downs)


def make_drop_track(seconds=30.0, bpm=124.0, sr=SR):
    """numpy port of scripts/make-samples.ts synthMusic: quiet 8-bar intro
    (kick at 0.45 gain + loud pad), then a loud part from beat 32 (full kick,
    snare on 2/4, louder hats, quieter pad). Returns (signal, drop_time, beat)."""
    n = int(round(seconds * sr))
    t = np.arange(n) / sr
    beat = 60.0 / bpm
    drop_at = beat * 32
    rng = np.random.default_rng(12345)
    noise = rng.uniform(-1, 1, n)
    loud = t >= drop_at
    bi = np.floor(t / beat).astype(int)
    tb = t - bi * beat
    kick_amp = np.where(bi % 4 == 0, 1.0, 0.75) * np.where(loud, 1.0, 0.45)
    kf = 50 + 90 * np.exp(-tb * 30)
    s = kick_amp * np.sin(2 * np.pi * kf * tb) * np.exp(-tb * 9)
    s += np.where(loud & (bi % 2 == 1), 0.35 * noise * np.exp(-tb * 22), 0.0)
    th = t - (bi + 0.5) * beat
    s += np.where((th >= 0) & (th < 0.08), np.where(loud, 0.12, 0.05) * noise * np.exp(-th * 60), 0.0)
    f = np.array([220, 174.6, 261.6, 196])[(bi // 4) % 4]
    s += np.where(loud, 0.12, 0.18) * (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 1.5 * t))
    y = s * 0.5
    fade = int(sr * 0.05)
    ramp = np.arange(fade) / fade
    y[:fade] *= ramp
    y[n - fade :] *= ramp[::-1]
    return y.astype(np.float32), drop_at, beat
