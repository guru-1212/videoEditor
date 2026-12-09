# analyzer: audio analysis for AI Reel Studio

A Python 3.12 CLI built on librosa. It reads a mono WAV and writes one JSON file with the tempo, beat grid (with downbeats, bars, and strong or weak beats), meter, percussive onsets, a loudness curve, local tempo, tempo changes, and labelled sections. It can also write waveform peaks.

## Setup

```bash
python -m uv venv analyzer/.venv --python 3.12
python -m uv pip install --python analyzer/.venv -r analyzer/requirements.txt
```

## Run

```bash
# Windows: analyzer/.venv/Scripts/python.exe   Linux/Docker: analyzer/.venv/bin/python
analyzer/.venv/Scripts/python.exe analyzer/analyze.py --input in.wav --output analysis.json \
    --sensitivity 0.5 [--bpm 128] [--waveform waveform.json]
```

- The input should already be mono 22050 Hz 16-bit WAV (the worker converts it with ffmpeg). Other WAV rates and channel counts also work. Multi-channel input is averaged to mono.
- `--sensitivity` must be between 0 and 1 (default 0.5). A higher value keeps more and weaker onsets and makes the beat tracker less strict.
- `--bpm` sets the tempo manually. The beat grid follows that tempo and the reported `bpm` stays within 3% of it.
- stdout carries progress lines in the form `PROGRESS <0-100> <message>`.
- Exit code 0 means success. On failure the CLI prints `{"error": "..."}` as one line to stderr and exits with 1.

## Tests

```bash
analyzer/.venv/Scripts/python.exe -m pytest analyzer/tests -q
```

The tests generate synthetic audio with numpy: click/kick tracks at 120 and 90 BPM, manual BPM, a quiet-then-loud track for sections, a 3/4 track, a tempo change, silence, and very short clips. They also run the CLI end to end.

## Output contract (`version: 1`)

Times are in seconds, rounded to 3 decimals. Strengths and energies run from 0 to 1, rounded to 3 decimals.

```jsonc
{
  "version": 1,
  "duration": 180.0,
  "sampleRate": 22050,
  "bpm": 124.0,                 // global tempo, 1 decimal (0 when no beat was found)
  "bpmConfidence": 0.92,        // 0.5*autocorrelation periodicity + 0.5*beat regularity
  "meter": 4,                   // 4 or 3
  "beats": [{ "time": 0.302, "strength": 0.81, "isDownbeat": true, "bar": 1, "beatInBar": 1, "type": "strong" }],
  "downbeats": [0.302],
  "onsets": [{ "time": 0.302, "strength": 0.9 }],
  "energy": { "hop": 0.1, "values": [0.0, 0.12] },     // RMS every 0.1 s, 99th-percentile normalized
  "tempoCurve": [{ "time": 0.0, "bpm": 124.0 }],        // every 2 s
  "tempoChanges": [{ "time": 31.0, "fromBpm": 120.0, "toBpm": 127.8 }],
  "sections": [{ "start": 0.0, "end": 19.644, "label": "intro", "energy": 0.06 }],
  "params": { "sensitivity": 0.5, "manualBpm": null },
  "analyzedAt": "2026-12-08T16:35:18Z"
}
```

`--waveform` writes `{ "peaksPerSecond": 100, "peaks": [...] }`. Each peak is the largest absolute sample in a 10 ms bucket, scaled so that the loudest bucket is 1.

## How it works (`reel_analyzer/`)

- **Features** (`analysis.py`): mel spectrogram, then spectral-flux onset envelopes for the full band, the bass band (below 200 Hz), and the percussive part after HPSS. The envelopes are shifted one frame earlier to line up with attacks. The module also computes chroma, RMS, and a mask of frames where music is present (within 45 dB of the peak and above -70 dBFS).
- **Tempo** (`rhythm.py`):
  1. Start from `librosa.feature.tempo` and fold the result into 70–180 BPM.
  2. Refine it below one frame using the autocorrelation peak at 2–4× the beat period.
  3. Run `librosa.beat.beat_track` with that BPM. Tightness is 150 at sensitivity 0 and 50 at sensitivity 1. With `--bpm` it is 400.
  4. Fill gaps, then extend the grid back to the first musical event and forward to the last one. Extended beats step from the edge beat by the local mean period and snap to nearby onsets.
  5. The global BPM is the mean of the inlier inter-beat intervals.
- **Meter and downbeats**: each beat gets an accent score that combines bass level, bass flux, full-band flux, and chord change. For each meter (4 or 3) and each phase, the score is the mean accent on candidate downbeats minus the mean on the other beats. 3/4 wins only when it is clearly better than 4/4. Beats before the first downbeat belong to bar 1 as a pickup.
- **Tempo curve**: windowed autocorrelation (8 s window, every 1 s), limited to ±25% of the global tempo, then smoothed and sampled every 2 s. A tempo change is a shift of more than 4% that lasts at least 4 s.
- **Sections** (`sections.py`):
  1. Build beat-synchronous chroma, MFCC, and loudness features.
  2. Run `librosa.segment.agglomerative` with k+3 clusters, where k = clamp(round(duration/20), 2, 8).
  3. Merge pieces shorter than 4 s, then merge the most similar neighbours until k sections remain.
  4. Snap boundaries to the nearest downbeat, then label each section:
     - **chorus**: energy above the duration-weighted median and within 20% of the loudest section.
     - **drop**: a chorus whose energy rises by more than 0.25 over the previous section.
     - **bridge** or **breakdown**: a quiet section between two loud ones.
     - **intro** or **outro**: a quiet first or last section.
     - **verse**: everything else.
     - **silence**: used only for silent files.

## Edge cases

- Silent files, files shorter than 2 s, and audio with no detectable beat return `bpm` 0, confidence 0, and no beats. The sections still tile `[0, duration]` exactly.
- A file whose RMS never rises above -70 dBFS is treated as silent.
