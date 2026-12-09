import json
import os
import subprocess
import sys

import soundfile as sf

from conftest import SR, make_track, validate_schema

ANALYZER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ANALYZER_DIR, "analyze.py")


def _run(*args):
    return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, timeout=300)


def test_cli_end_to_end(tmp_path):
    y, _, _ = make_track(bpm=120.0, duration=12.0)
    wav = tmp_path / "in.wav"
    sf.write(wav, y, SR, subtype="PCM_16")
    out, wave = tmp_path / "analysis.json", tmp_path / "waveform.json"
    p = _run("--input", str(wav), "--output", str(out), "--sensitivity", "0.6", "--waveform", str(wave))
    assert p.returncode == 0, p.stderr
    progress = [line for line in p.stdout.splitlines() if line.startswith("PROGRESS ")]
    assert len(progress) >= 5
    pcts = [int(line.split()[1]) for line in progress]
    assert pcts == sorted(pcts) and pcts[-1] == 100

    r = json.loads(out.read_text(encoding="utf-8"))
    validate_schema(r, 12.0)
    assert r["sampleRate"] == SR
    assert r["params"] == {"sensitivity": 0.6, "manualBpm": None}
    assert abs(r["bpm"] - 120) <= 2

    w = json.loads(wave.read_text(encoding="utf-8"))
    assert w["peaksPerSecond"] == 100
    assert abs(len(w["peaks"]) - 12.0 * 100) <= 2
    assert max(w["peaks"]) == 1.0 and min(w["peaks"]) >= 0.0


def test_cli_manual_bpm(tmp_path):
    y, _, _ = make_track(bpm=120.0, duration=8.0)
    wav = tmp_path / "in.wav"
    sf.write(wav, y, SR, subtype="PCM_16")
    out = tmp_path / "a.json"
    p = _run("--input", str(wav), "--output", str(out), "--bpm", "120")
    assert p.returncode == 0, p.stderr
    r = json.loads(out.read_text(encoding="utf-8"))
    assert r["params"]["manualBpm"] == 120.0 and abs(r["bpm"] - 120) <= 1


def test_cli_errors(tmp_path):
    p = _run("--input", str(tmp_path / "missing.wav"), "--output", str(tmp_path / "a.json"))
    assert p.returncode == 1
    assert "error" in json.loads(p.stderr.strip().splitlines()[-1])

    p = _run("--output", str(tmp_path / "a.json"))
    assert p.returncode == 1
    assert "error" in json.loads(p.stderr.strip().splitlines()[-1])

    bad = tmp_path / "bad.wav"
    bad.write_bytes(b"not a wav file")
    p = _run("--input", str(bad), "--output", str(tmp_path / "a.json"))
    assert p.returncode == 1
    assert "error" in json.loads(p.stderr.strip().splitlines()[-1])


def test_serve_mode(tmp_path):
    y, _, _ = make_track(bpm=120.0, duration=10.0)
    wav = tmp_path / "in.wav"
    sf.write(wav, y, SR, subtype="PCM_16")
    out = tmp_path / "a.json"
    reqs = [
        {"id": "one", "input": str(wav), "output": str(out), "sensitivity": 0.5},
        {"id": "two", "input": str(tmp_path / "missing.wav"), "output": str(tmp_path / "b.json")},
        {"id": "three", "input": str(wav), "output": str(tmp_path / "c.json"), "bpm": 120},
    ]
    stdin = "\n".join(json.dumps(r) for r in reqs) + "\n"
    p = subprocess.run([sys.executable, SCRIPT, "--serve"], input=stdin, capture_output=True, text=True, timeout=300)
    assert p.returncode == 0, p.stderr
    lines = p.stdout.splitlines()
    assert lines[0] == "READY"
    done = [l for l in lines if l.startswith(("DONE ", "ERROR "))]
    assert done[0] == "DONE one"
    assert done[1].startswith("ERROR two ")
    assert "not found" in json.loads(done[1].split(" ", 2)[2])["error"]
    assert done[2] == "DONE three"
    validate_schema(json.loads(out.read_text(encoding="utf-8")), 10.0)
    assert json.loads((tmp_path / "c.json").read_text(encoding="utf-8"))["params"]["manualBpm"] == 120
