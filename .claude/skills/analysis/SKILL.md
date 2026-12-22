---
name: analysis
description: BARZ AI audio analysis and the internal audio service platform. Ingest (processing, sync, stream and peaks copies), beat analysis (tempo with half/double candidates, grid and downbeats, key, loudness, energy, sections), take analysis (quality, lyric alignment, timing per word and bar, pauses and breaths, syllables, clarity flags, pitch, double sync, bleed), versioning and re-runs, the delivery map, take comparison and the AI feedback hand-off. Use when editing the analysis server module, the analysis client feature, the analysis contract or audio/app/analysis.
paths:
  - "server/src/modules/analysis/**"
  - "client/src/features/analysis/**"
  - "shared/src/contracts/analysis.ts"
  - "audio/app/analysis/**"
---

# Analysis

Turns beats and takes into facts a rapper and an engineer can use, and owns the audio service's platform rules that mix shares. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/analysis.md`.

## Invariants

- Analysis never imports beats or recordings; subjects come through adapters registered with `register_audio_subject(kind, adapter)`.
- Ingest makes the only decode: analysis and mix read the processing FLAC with soundfile, so every computation sees identical samples.
- Durations come from the decoded sample count, never a container header.
- Ingest decodes at most 601 s, pinned to the probed channels and rate, into a buffer capped at 512 MiB; more than 8 channels or above 384 kHz is refused. `-xerror` only for lossless codecs.
- ffmpeg runs as an argument list with `-protocol_whitelist file,pipe` and a forced, allowlisted demuxer (wav, aiff, flac, mp3, mov/mp4/m4a, ogg, matroska/webm, aac).
- Storage keys must resolve inside `STORAGE_DIR`; outputs are written to a temp file and renamed; the service never deletes.
- Every non-health route checks `X-Audio-Token` in constant time; `X-Request-Id` is required, echoed on every response (500s too) and on every log line, from one outermost ASGI middleware (`audio/app/core/request_context.py`).
- Heavy calls go through `ctx.heavy()`: one analysis slot and `MIX_RENDER_CONCURRENCY` render slots per worker; a full group answers 503 `busy` with `Retry-After: 5`.
- Only one worker on a host runs aligner emissions at a time (`EMISSIONS_LOCK`, a polling flock that honours the deadline), and that pass uses every available CPU; OpenMP, BLAS and numba pools are capped by env vars the container entry exports before Python starts.
- Memory admission: before a heavy call, the route adds the call's predicted growth (`app/analysis/memory.py`, from the input's length) to the worker's resident memory; over `CALL_BUDGET_MIB` (1536) the call takes `HEAVY_MEMORY_LOCK`, a host-wide flock, so over-budget calls never overlap. It waits at most 30 s and never past the caller's deadline less 1 s, then answers 503 `busy` with `Retry-After: 15`. Admission comes before the worker slot, so a waiting call never blocks its worker.
- The aligner's ONNX arena stays on through a pass and is handed back after it (`release_arena`), so an idle worker holds only its models.
- Whole-signal computations run block by block (`app/core/blockwise.py`, `app/analysis/spectral.py`) and are tested bit-equal to the one-pass form; a new one does the same, and the memory bench must stay within the growth predictions.
- An align call never answers 503 for a missing model: it returns the onset fallback with `failure_reason: "model_error"`.
- Model files are SHA-256-checked at worker start against `MODEL_DIR/manifest.json` (written by `audio/scripts/fetch_models.py`); a missing manifest leaves `/v1/health/ready` at 503, a bad hash stops the worker.
- The take signal, align and delivery calls are separate; delivery reads only the signal data file (no audio), so a nudge or new grid re-times cheaply.
- Pronunciation flags are given only when the alignment is confident (method `ctc`, mean confidence ≥ 0.5, ≥ 10 placed words); they say a word may be unclear to a listener, never a native-accent score.
- Word timing uses the vowel onset near the aligned start, assigned in time order so no two words share one; the aligner decides which word, the signal decides when.
- Bars are classed against the take's own pocket; low-confidence words never feed pocket, tightness or classes.
- A bar is judged against the subdivision it fits (straight or triplet).
- Job payloads never carry `user_id`; the owner comes from the job. `delivery_feedback` is owned by ai; analysis enqueues it on request with `{ analysis_id }`.
- Derived data files are core file kind `analysis`; copies of a beat or take keep that subject's kind.
- Every result stores `analyzer_version`, models and inputs; `stale_reasons` and `outdated` are computed from them, never guessed.
- One active run per subject (`findActive`); a change during a running run sets `rerun_requested`, and a finishing take run re-queues what its stale reasons name. Job dedupe keys name the analysis, never the subject.
- Every metric shown has catalogue text for "What this measures" and "Limits" (spec FR-ANA-19).
- Lyrics, digests and feedback text are never logged.

## Settled decisions

| Decision | Reason |
|---|---|
| Aligner: `facebook/wav2vec2-xlsr-53-espeak-cv-ft` (Apache-2.0) via ONNX Runtime, int8 if within 10 ms of fp32 | Licence-clean multilingual phonemes; no torch at runtime |
| Phonemes from the lyric engine's `pronounce` | One pronunciation source for rhymes and alignment |
| Own numpy Viterbi with bar skip, section repeat, wildcard and optional words | Handles dropped bars, repeated hooks and ad-libs; torchaudio's aligner can't express them |
| MMS aligner not used by default | CC-BY-NC-4.0 weights; owner decides (spec Open questions) |
| Beat grid: librosa tracker, then a constant-tempo line fit and our downbeat phase scorer | DAW beats are constant tempo; licence-clean (madmom models are non-commercial, Essentia is AGPL) |
| librosa `>=1.0,<1.1` | librosa main requires Python 3.13 |
| Syllable nuclei: our own De Jong & Wempe style detector | parselmouth is GPL |
| Loudness: pyloudnorm integrated; our true peak and LRA, checked against ffmpeg `ebur128` | pyloudnorm has no true peak |
| Pipeline split into signal, align, delivery calls | Progress, bounded timeouts, cheap re-time on nudge or grid change |
| Tempo salience = autocorrelation × Fourier magnitude; among strong octave relatives the label prefers the reading the hi-hat grid subdivides (2 to 4 pulses a beat), then 75–160 BPM; a label still outside 60–160 folds to its half or double when that reads at least 15% as strong. This replaces spec rule 2's bare 75–160 preference (kept at review) | Labels half-time trap 140 and lo-fi 70 by their common names; the bare 75–160 rule calls lo-fi 140 |
| Key chroma from log-compressed CQT, bass ×1.5 after compression | Linear chroma lets a loud 808 root swamp the chord thirds and reads minor as major |
| Bandwidth = highest frequency within 50 dB of the spectrum's peak density. This replaces FR-ANA-07's "99% of energy" (kept at review) | The spec's "99% of energy" reads most full-band vocals as 5–8 kHz |
| Bleed lag from the whole take, strength from its pauses | A looping beat aliases the lag when only pauses are correlated |
| Latency check also on bar starts against the beat, used only when the bars start late, agree with the pocket on the grid, and assuming the latency puts more words on the beat than the pocket does | The subdivision grid aliases an 80 ms shift to a few ms, so the grid alone can't tell latency from bars that open a 16th off the downbeat; latency never makes a take early, and only latency also moves every word the artist put on a beat. A take with both latency and pickups is not nudged (a missed hint beats a wrong one) |
| Aligner windows skipped only when the VAD hears no speech and the window is under −50 dBFS RMS | Silero misses some vocal styles; skipping their windows would leave words unplaced |
| A bar can be left after any word, at max(2, 20 / words) per unsung word | A take that stops mid-bar or drops a bar's last words keeps its aligned words; leaving after one forced word never undercuts a bar skip (20) |
| Both pronunciations of a word are parallel phone chains | A word sung the second way aligns at full confidence; phones are reported for the chain the path took |
| Acceptance margin 0 nats/frame (beat the all-wildcard path), coverage 60% at 0.35 | On LibriSpeech, matched lyrics score 0.14 to 0.76 and mismatched −2.5 to −4.0; 0.25 rejected 3 of 5 clean utterances |
| Word start = first emitting frame − 30 ms (`CTC_ONSET_LEAD_S`, wav2vec2 only) | CTC spikes lag the sound; raw starts were a median 40 ms after MFA's |
| Each engine code of an espeak compound token accepts it (ɚ, ɜː, ɔːɹ, ɑːɹ, ɛɹ, ɪɹ, ʊɹ, əl, ɾ) | espeak writes "er", "or", flaps and syllabic l as one token; without them those words scored near zero |
| Aligner windows of 20 s with 0.5 s context | Same LibriSpeech results as 1 s, less audio per window |
| Activity floor = min(10th percentile, quietest 0.5 s + 1 dB) | A dense take has under 10% silence, so the percentile landed on quiet syllables and hid them from activity |
| Digital silence (frames at or below −90 dBFS) is left out of the activity floor and the noise floor, and stands in for them only when nothing else is there | A take that opens with a muted second read its floor at −119 dB, so the room noise counted as voice and the noise floor came back unknown; a tone on pure silence has no other floor |
| Clipping, plosive and sibilance events merge within 50 ms, keep the 200 strongest, report `count` | A hard-clipped stretch made one event per half-cycle |
| Over-budget calls are serialised host-wide by a memory admission lock, not cut down to fit 1.5 GB each | 2 workers stay on 4 vCPU / 8 GB; align needs its arena (about 0.9 GB) for speed, so it can't fit the budget with models loaded |
| Each worker runs the beat, take-signal and align pipelines once on synthetic audio at startup (`warm_up_pipelines`, production loader only) | librosa's numba kernels compile on first use: the first real beat took 36 s instead of 5 s on a 2-CPU server |
| ONNX arena on during a pass, handed back after it | Arena off cost 73 to 95 s on a 10-minute take; kept after the pass it pinned 0.8 GB per worker |

## Memory budgets

Per-call budget 1536 MiB of worker RSS (`CALL_BUDGET_MIB`). A worker with models loaded holds about 0.9 GB idle. Growth is measured by `tests/bench/test_memory.py` on 48 kHz input (stereo beats and uploads, mono takes), each call in a fresh worker; the prediction is what admission adds to the worker's resident memory.

| Call | Growth predicted (MiB) | Measured growth / peak, 3 min | Measured growth / peak, 10 min | Takes the heavy-memory lock |
|---|---|---|---|---|
| ingest (take or beat) | 60 + 2.2 × longest-decode MiB (544 at 48 kHz stereo) | take 182 / 1087, beat 134 / 1017 | take 490 / 1362, beat 365 / 1258 | no at 48 kHz stereo; yes at 96 kHz stereo |
| beat | 200 + 80 per minute | 381 / 1278 | 885 / 1790 | from about 5.5 minutes |
| take signal | 120 + 71 per minute | 301 / 1191 | 749 / 1638 | from about 7 minutes |
| take align | 920 + 14 per minute (920 is the aligner's arena) | 872 / 1750 | 955 / 1839 | always |
| take delivery | not admitted (reads the signal data file) | | | no |

At most one over-budget call runs on the host, so 2 workers stay under about 3.5 GB: one 1.9 GB call plus one under 1.5 GB (mix renders, which share the workers, are not admitted yet). Measured pinned to 4 CPUs; speed on the same run: 3-minute take total 40.9 s (signal 11.3, align 29.6), beat 12.8 s.

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements, metric catalogue, audio service platform | `docs/specs/analysis.md` |
| Job contract (`JobDeferred`, `PermanentJobError`, `ctx.progress`) | `docs/specs/core.md` §6.3 |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
cd audio && uv run ruff check . && uv run ruff format --check . && uv run pytest -q
cd audio && uv run --script scripts/fetch_models.py --out models --keep-source  # once, ~1.6 GB
cd audio && uv run --script scripts/fetch_librispeech.py         # once, LibriSpeech test data (~15 MB read)
cd audio && uv run pytest -m models       # real ONNX aligner and VAD, LibriSpeech alignment, int8 vs fp32
cd audio && uv run pytest -m bench -s     # speed and per-call memory on the deploy machine
cd audio && uv run python -m eval.delivery --data DIR   # real-take evaluation (--smoke: generated)
pnpm --filter @barz/server test -- test/journeys/analysis.test.ts
pnpm e2e -- analysis.spec.ts
pnpm check
```
