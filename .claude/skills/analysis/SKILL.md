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
- ffmpeg runs as an argument list with `-protocol_whitelist file,pipe` and a forced, allowlisted demuxer (wav, aiff, flac, mp3, mov/mp4/m4a, ogg, matroska/webm, aac).
- Storage keys must resolve inside `STORAGE_DIR`; outputs are written to a temp file and renamed; the service never deletes.
- Every non-health route checks `X-Audio-Token` in constant time; `X-Request-Id` is required and logged.
- Word timing uses the vowel onset inside the aligned span; the aligner decides which word, the signal decides when.
- Bars are classed against the take's own pocket; low-confidence words never feed pocket, tightness or classes.
- A bar is judged against the subdivision it fits (straight or triplet).
- Job payloads never carry `user_id`; the owner comes from the job. `delivery_feedback` is owned by ai; analysis enqueues it on request with `{ analysis_id }`.
- Derived data files are core file kind `analysis`; copies of a beat or take keep that subject's kind.
- Every result stores `analyzer_version`, models and inputs; `stale_reasons` and `outdated` are computed from them, never guessed.
- One active job per subject (core `dedupe_key`); a change during a running job sets `rerun_requested` on its analysis.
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
cd audio && uv run ruff check . && uv run pytest -q
cd audio && uv run pytest -m bench        # on the deploy machine
cd audio && uv run python -m eval.delivery # real-take evaluation
pnpm --filter @barz/server test -- test/journeys/analysis.test.ts
pnpm e2e -- analysis.spec.ts
pnpm check
```
