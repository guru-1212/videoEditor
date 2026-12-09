"""CLI: analyze a (mono 22.05 kHz) WAV and write the analysis JSON.

    python analyze.py --input in.wav --output analysis.json --sensitivity 0.5 \
        [--bpm 128] [--waveform waveform.json]

stdout: "PROGRESS <0-100> <message>" lines. On failure: one-line JSON
{"error": "..."} on stderr and exit code 1.

    python analyze.py --serve

Persistent mode (librosa is imported once). Prints "READY", then reads one
JSON request per stdin line:
    {"id": "...", "input": "...", "output": "...", "sensitivity": 0.5,
     "bpm": null, "waveform": null}
and answers with "PROGRESS <pct> <message>" lines followed by
"DONE <id>" or "ERROR <id> <json {"error": ...}>". EOF on stdin exits.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import warnings

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


class _ArgError(Exception):
    pass


class _Parser(argparse.ArgumentParser):
    def error(self, message):  # report usage errors through the JSON channel
        raise _ArgError(message)


def progress(pct: int, message: str) -> None:
    print(f"PROGRESS {int(pct)} {message}", flush=True)


def _write_json(path: str, data) -> None:
    directory = os.path.dirname(os.path.abspath(path))
    os.makedirs(directory, exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, separators=(",", ":"), allow_nan=False)
    os.replace(tmp, path)


def _validate(sensitivity: float, bpm, input_path: str) -> None:
    if not 0.0 <= sensitivity <= 1.0:
        raise ValueError("--sensitivity must be between 0 and 1")
    if bpm is not None and not 20.0 <= bpm <= 400.0:
        raise ValueError("--bpm must be between 20 and 400")
    if not os.path.isfile(input_path):
        raise FileNotFoundError(f"input not found: {input_path}")


def _run(input_path: str, output: str, sensitivity: float, bpm, waveform) -> None:
    from reel_analyzer import analyze, compute_waveform, load_audio

    progress(5, "Reading audio")
    y, sr = load_audio(input_path)
    result = analyze(y, sr, sensitivity=sensitivity, manual_bpm=bpm, progress=progress)
    if waveform:
        progress(92, "Computing waveform")
        _write_json(waveform, compute_waveform(y, sr))
    progress(96, "Writing analysis")
    _write_json(output, result)
    progress(100, "Done")


def _error_message(exc: Exception) -> str:
    msg = str(exc) or type(exc).__name__
    if not isinstance(exc, (_ArgError, ValueError, FileNotFoundError)):
        msg = f"{type(exc).__name__}: {msg}"
    return " ".join(msg.splitlines())


def serve(stdin=None) -> int:
    stdin = stdin or sys.stdin
    warnings.filterwarnings("ignore")
    import reel_analyzer  # noqa: F401 - warm the imports once

    print("READY", flush=True)
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        req_id = "?"
        try:
            req = json.loads(line)
            req_id = str(req.get("id", "?"))
            sensitivity = float(req.get("sensitivity", 0.5))
            bpm = req.get("bpm")
            bpm = None if bpm is None else float(bpm)
            input_path, output = req["input"], req["output"]
            _validate(sensitivity, bpm, input_path)
            _run(input_path, output, sensitivity, bpm, req.get("waveform"))
            print(f"DONE {req_id}", flush=True)
        except Exception as exc:  # noqa: BLE001 - request boundary
            print(f"ERROR {req_id} {json.dumps({'error': _error_message(exc)})}", flush=True)
    return 0


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if "--serve" in argv:
        return serve()
    parser = _Parser(description=__doc__)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--sensitivity", type=float, default=0.5)
    parser.add_argument("--bpm", type=float, default=None)
    parser.add_argument("--waveform", default=None)
    try:
        args = parser.parse_args(argv)
        if not 0.0 <= args.sensitivity <= 1.0:
            raise ValueError("--sensitivity must be between 0 and 1")
        if args.bpm is not None and not 20.0 <= args.bpm <= 400.0:
            raise ValueError("--bpm must be between 20 and 400")
        if not os.path.isfile(args.input):
            raise FileNotFoundError(f"input not found: {args.input}")

        warnings.filterwarnings("ignore")
        progress(1, "Loading analyzer")
        from reel_analyzer import analyze, compute_waveform, load_audio

        progress(5, "Reading audio")
        y, sr = load_audio(args.input)

        result = analyze(y, sr, sensitivity=args.sensitivity, manual_bpm=args.bpm, progress=progress)

        if args.waveform:
            progress(92, "Computing waveform")
            _write_json(args.waveform, compute_waveform(y, sr))
        progress(96, "Writing analysis")
        _write_json(args.output, result)
        progress(100, "Done")
        return 0
    except Exception as exc:  # noqa: BLE001 - CLI boundary
        msg = str(exc) or type(exc).__name__
        if not isinstance(exc, (_ArgError, ValueError, FileNotFoundError)):
            msg = f"{type(exc).__name__}: {msg}"
        print(json.dumps({"error": msg.replace("\n", " ")}), file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main())
