import json

import numpy as np
import pytest

from conftest import SR, make_track, validate_schema
from reel_analyzer import analyze


def _hits(detected, reference, tol=0.05):
    detected = np.asarray(detected)
    if len(detected) == 0:
        return 0.0
    return float(np.mean([np.min(np.abs(detected - t)) <= tol for t in reference]))


@pytest.fixture(scope="module")
def result120(track120):
    y, _, _ = track120
    return analyze(y, SR, sensitivity=0.5)


def test_120_bpm_tempo_and_beats(result120, track120):
    _, beat_times, _ = track120
    r = result120
    validate_schema(r, 20.0)
    json.dumps(r, allow_nan=False)
    assert abs(r["bpm"] - 120) <= 2, r["bpm"]
    times = np.array([b["time"] for b in r["beats"]])
    assert abs(np.median(np.diff(times)) - 0.5) <= 0.02
    assert _hits(times, beat_times) >= 0.9
    assert times[0] < 0.6, "grid should start at the first kick"
    assert times[-1] > 19.0, "grid should cover the whole track"
    assert r["bpmConfidence"] > 0.5


def test_120_bpm_meter_and_downbeats(result120, track120):
    _, _, accents = track120
    r = result120
    assert r["meter"] == 4
    downbeats = np.asarray(r["downbeats"])
    assert len(downbeats) >= 8
    on_accent = [np.min(np.abs(accents - d)) <= 0.05 for d in downbeats]
    assert np.mean(on_accent) >= 0.8
    strong = [b for b in r["beats"] if b["type"] == "strong"]
    assert all(b["type"] == "strong" for b in r["beats"] if b["isDownbeat"])
    assert 0 < len(strong) < len(r["beats"])


def test_120_bpm_onsets_and_tempo_curve(result120, track120):
    _, beat_times, _ = track120
    r = result120
    onsets = [o["time"] for o in r["onsets"]]
    assert _hits(onsets, beat_times) >= 0.8
    assert r["tempoCurve"]
    assert all(abs(p["bpm"] - 120) <= 3 for p in r["tempoCurve"])
    assert r["tempoChanges"] == []


def test_90_bpm():
    y, beat_times, _ = make_track(bpm=90.0, duration=20.0)
    r = analyze(y, SR)
    validate_schema(r, 20.0)
    assert abs(r["bpm"] - 90) <= 2, r["bpm"]
    times = np.array([b["time"] for b in r["beats"]])
    assert _hits(times, beat_times) >= 0.9


def test_manual_bpm(track120):
    y, beat_times, _ = track120
    r = analyze(y, SR, manual_bpm=120)
    validate_schema(r, 20.0)
    assert abs(r["bpm"] - 120) <= 1, r["bpm"]
    assert r["params"]["manualBpm"] == 120
    times = np.array([b["time"] for b in r["beats"]])
    assert _hits(times, beat_times) >= 0.9


def test_sensitivity_scales_onsets():
    rng = np.random.default_rng(1)
    y, _, _ = make_track(bpm=120.0, duration=12.0)
    # add quieter off-beat ghost hits that only a sensitive setting should keep
    t = np.arange(int(0.05 * SR)) / SR
    ghost = rng.standard_normal(len(t)) * np.exp(-t / 0.01) * 0.04
    for g in np.arange(0.75, 11.5, 0.5):
        a = int(g * SR)
        y[a : a + len(ghost)] += ghost
    lo = analyze(y, SR, sensitivity=0.0)
    hi = analyze(y, SR, sensitivity=1.0)
    assert len(hi["onsets"]) > len(lo["onsets"])


def test_energy_and_sections():
    y, _, _ = make_track(bpm=120.0, duration=30.0, amp=0.2)
    y[int(15 * SR) :] *= 4.0
    r = analyze(y, SR)
    validate_schema(r, 30.0)
    vals = np.asarray(r["energy"]["values"])
    first, second = vals[: len(vals) // 2], vals[len(vals) // 2 :]
    assert second.mean() > 2.0 * first.mean()
    secs = r["sections"]
    assert len(secs) >= 2
    bounds = [s["start"] for s in secs[1:]]
    assert min(abs(b - 15.0) for b in bounds) <= 3.0
    assert secs[-1]["energy"] > secs[0]["energy"]
    assert secs[0]["label"] == "intro"


@pytest.mark.parametrize("seconds", [1.0, 10.0])
def test_silence(seconds):
    y = np.zeros(int(seconds * SR), dtype=np.float32)
    r = analyze(y, SR)
    validate_schema(r, seconds)
    assert r["bpm"] == 0.0 and r["bpmConfidence"] == 0.0
    assert r["beats"] == [] and r["onsets"] == []


def test_short_audio_with_content():
    y, _, _ = make_track(bpm=120.0, duration=1.5)
    r = analyze(y, SR)
    validate_schema(r, 1.5)
    assert r["beats"] == []


def test_empty_and_stereo_input():
    validate_schema(analyze(np.zeros(0, dtype=np.float32), SR), 0.0)
    y, _, _ = make_track(bpm=120.0, duration=8.0)
    r = analyze(np.stack([y, y], axis=1), SR)
    validate_schema(r, 8.0)
    assert abs(r["bpm"] - 120) <= 2


def test_three_four_meter():
    from conftest import make_song

    y, beats, downs = make_song(lambda t: 150.0, 30.0, meter=3)
    r = analyze(y, SR)
    validate_schema(r, 30.0)
    assert r["meter"] == 3
    assert abs(r["bpm"] - 150) <= 2
    assert np.mean([np.min(np.abs(downs - d)) <= 0.05 for d in r["downbeats"]]) >= 0.8


def test_tempo_change_detected():
    from conftest import make_song

    y, beats, _ = make_song(lambda t: 120.0 if t < 30 else 128.0, 60.0)
    r = analyze(y, SR)
    validate_schema(r, 60.0)
    assert _hits([b["time"] for b in r["beats"]], beats) >= 0.9
    assert len(r["tempoChanges"]) == 1
    c = r["tempoChanges"][0]
    assert abs(c["time"] - 30) <= 4 and abs(c["fromBpm"] - 120) <= 2 and abs(c["toBpm"] - 128) <= 2
    curve = {p["time"]: p["bpm"] for p in r["tempoCurve"]}
    assert abs(curve[10.0] - 120) <= 2 and abs(curve[50.0] - 128) <= 2


def test_energy_boundaries_find_drop():
    import numpy as np
    from reel_analyzer import sections as sec

    hop = 0.1
    e = np.concatenate([np.full(160, 0.2), np.full(160, 0.9), np.full(100, 0.25)])
    b = sec.energy_boundaries(e, hop, len(e) * hop)
    assert len(b) == 2
    assert abs(b[0] - 16.0) <= 0.3 and abs(b[1] - 32.0) <= 0.3
    assert sec.energy_boundaries(np.full(400, 0.5), hop, 40.0) == []
    assert sec.merge_boundaries([16.0], [15.0, 25.0]) == [16.0, 25.0]
