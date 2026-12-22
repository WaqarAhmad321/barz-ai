# Analysis: how it works

## What it is and who uses it

Analysis listens to the artist's beats and takes and reports what it hears: for a beat, its tempo (with the half and double readings), grid, key, loudness, energy and sections; for a take, how clean the recording is, where every lyric word landed against the beat, which bars rushed or dragged, where the artist paused and breathed, how many syllables they delivered against what they wrote, which words were hard to hear, the notes of sung parts and how tight the doubles are. The artist sees a delivery map and metric cards, compares takes bar by bar, and can ask the AI to turn the numbers into plain advice. Mix reads the same results to set its automatic settings. Every metric states what it measures and where it fails; none of them judges the art.

## The picture

```mermaid
flowchart LR
  BE[beats / recordings] -->|enqueue_ingest, enqueue_*_analysis| AN[analysis module, server]
  AN -->|jobs: ingest_audio, analyze_beat, analyze_take| Q[(core jobs)]
  Q --> AN
  AN -->|POST /v1/ingest, /v1/analyze/*  X-Audio-Token| AS[audio service, FastAPI]
  AS <-->|keys only| ST[(shared storage volume)]
  AN -->|adapter callbacks| BE
  AN -->|enqueue delivery_feedback, digest| AI[ai: delivery_feedback handler]
  AN --> DB[(analyses)]
  MX[mix] -->|get_latest_analysis| AN
  UI[client: delivery map, cards, compare] -->|/takes/:id/analysis| AN
```

## Walk-through

1. **Ingest.** After an upload, a job asks the audio service to decode the file once: a lossless processing copy for all analysis and mixing, a lossless sync copy for timed playback in the browser, a small AAC copy for previews, and waveform peaks. The service reads and writes only the storage keys the server gives it.
2. **Beat analysis.** The service finds the tempo and its octave rivals, tracks beats, fits a straight-line grid when the beat is at constant tempo (as DAW beats are), picks the downbeat, matches the harmony to key profiles, measures loudness and energy, and segments the beat into repeating sections. The artist's corrections (tempo, "the one") feed back as hints.
3. **Take analysis, signal stage.** Loudness and peaks, clipping, noise floor, hum, plosives, sibilance, room decay, bandwidth, beat bleed; vocal activity; onsets and syllable nuclei with their vowel onsets; breaths; pitch of sustained sung parts.
4. **Alignment stage.** The pinned lyrics become phonemes through the lyric engine. A multilingual phoneme model turns the vocal into per-frame probabilities, and our own Viterbi search finds the best path through the lyrics, allowing skipped bars, bars left after any word, repeated sections, ad-libs, optional words and a word's second pronunciation. Only one worker runs the model at a time, on every core. Each word gets a span and a confidence. If too little aligns, analysis falls back to timing from the sound alone.
5. **Delivery stage.** Pure maths on the earlier results and the beat grid: each word's vowel onset is compared with the nearest straight or triplet grid line; the take's pocket and tightness, each bar's class, pauses, breath plan, syllable counts, clarity flags and double sync follow. Changing the nudge or the grid re-runs only this stage, from the stored signal and alignment; new lyrics, scope or role re-align on the stored signal; a new beat re-runs all three.
6. **Showing it.** The delivery map gives each performed bar a row on its stretch of the beat grid, a tick per word where it was sung, coloured early, on or late against the artist's own pocket and hollow when unclear, with breaths as circles; cards carry the catalogue's "what this measures" and "limits" text. Comparison lines up two takes bar by bar.
7. **Feedback.** On request, a compact digest of the numbers goes to the AI, which writes guidance linked to bars; analysis enqueues a `delivery_feedback` job (owned by ai, payload `{ analysis_id }`), and the result is stored with the analysis it describes.

## Data

`analyses`: one document per run of a beat or take, with status and stage, analyser version, models, inputs, results and feedback; large arrays (contours, curves) in a JSON data file (core file kind `analysis`). The 3 newest ready runs per subject are kept. Fields: `SCHEMA.md` and `docs/specs/analysis.md` §5.

## Connections

[INTERLINKING.md](INTERLINKING.md) lists every edge. Beats and recordings are subjects through adapters; songs gives the pinned lyrics; the lyric engine gives written syllables and phonemes; core runs jobs and stores files; ai writes feedback; mix reads results.

## Key decisions

- A licence-clean aligner (Apache-2.0 phoneme model) by default; the non-commercial MMS model is the owner's call.
- Our own path search instead of a stock forced aligner, because rappers drop bars, repeat hooks and ad-lib.
- Word timing from vowel onsets, not aligner boundaries, because listeners hear rhythm at the vowel and CTC boundaries are imprecise.
- Bars judged against the artist's pocket and the subdivision they fit, so a laid-back or triplet flow is not called late.
- The delivery map is one row per bar on its own stretch of grid (the app-ui design), not one zoomable timeline: every bar is readable at once, so the map needs no zoom.
- The audio service is stateless and token-guarded, with one analysis call and a few mix renders per worker and models loaded once. Decoding is bounded in time and memory, so a tiny file that expands to hours of audio is refused instead of exhausting the worker.
- Memory is admitted host-wide: before a heavy call, the worker adds the call's predicted growth (from its input length) to what it holds now; if that passes the 1.5 GB per-call budget, the call waits for a lock shared by every worker, so two such calls never run at once, and answers `busy` if it can't get it in time. Whole-signal features are computed a block at a time with the same results, so most calls stay under the budget.
- Tempo labels follow the beat's common name: among octave readings the one its hi-hat grid subdivides wins, so a half-time trap beat reads 140 and a lo-fi beat 70, each with the other as a candidate. A label left outside 60–160 BPM folds to its half or double when the audio repeats there too, before the grid is tracked, so beats and bars follow it.
- Pronunciation feedback only when the aligner is confident, from phone-level evidence (the expected sound scored low and a different one heard) and muffled consonant energy; it flags words that may be unclear to a listener and never scores an accent. Its platform rules are in `docs/specs/analysis.md` §6, "Audio service platform".

## Rules and limits

Inputs up to 10 minutes; 30 re-runs and 10 feedback requests an hour (429 `rate_limited`); one active job per subject; job payloads carry no user id (the owner comes from the job); per-call timeouts and a deadline header; 1.5 GB of worker memory per call, with calls predicted past it run one at a time on the host (budgets per call in [SKILL.md](SKILL.md), Memory budgets). Thresholds and edge cases: `docs/specs/analysis.md` §7.

## Tests

Audio service pytest on generated audio with known answers (click tracks, half-time patterns, chord progressions, calibrated loudness, synthetic vocals with planted offsets, tones), real-model alignment on LibriSpeech speech against reference word timings, a bench suite for speed and memory, a real-take evaluation set; HTTP journeys J-ANA-01 to J-ANA-10; browser journeys E2E-ANA-01 and E2E-ANA-02. Journeys in order: [FLOWS.md](FLOWS.md).

## Where the code lives

- Server: `server/src/modules/analysis/` (`analysis.routes.ts`, `analysis.service.ts` with the `ingest_audio` and `analyze_beat` jobs, `take-analysis.ts` with the `analyze_take` job, stale reasons and the take state, `lyric-tokens.ts` pinned lyrics to align phone codes, `files.ts`, `analysis.repository.ts`, `analysis.model.ts`, `subjects.ts` adapters that beats and recordings register, `audio-contracts.ts` Zod mirrors, `index.ts`). `comparison.ts` lines two takes up by lyric bar, else by measure on the same beat, else by their summaries. `feedback.ts` builds the feedback digest (take facts, catalogue lines, up to 120 bars with issues first, at most 24 KB), drops AI items on unknown bars and holds the gate ai registers; feedback is stored on the analysis it describes.
- Client: `client/src/features/analysis/` (`routes/take-analysis-page.tsx` header, states and bar playback on the shared transport; `components/` delivery map, bar drawer, list view, metric cards; `lib/delivery.ts` bar notes, tick colours and row spans; `components/feedback-panel.tsx` Get feedback, items that select their bar, Regenerate; the what-it-measures and limits text is `METRIC_CATALOGUE` in `shared/src/contracts/metric-catalogue.ts`, also sent in the feedback digest). `routes/take-compare-page.tsx` the comparison, with bar playback from either take through `api/use-bar-playback.ts`.
- Audio service: `audio/app/main.py` (app factory, lifespan loads models), `audio/app/core/` (settings, auth, request context and access log, errors, deadline, heavy-call limiter, host locks, memory admission, block-wise sums, storage keys and atomic outputs, ffmpeg runner, audio files and peaks, BS.1770 loudness, thread pinning, model manifest, health/ready/meta), `audio/app/analysis/` (`ingest/`, `beat/` tempo, grid, key, energy, sections; `take/` frames, syllables, breaths, quality, pitch, bleed; `align/` tokens, emissions, vad, trellis; `delivery/` timing and the delivery pipeline; `spectral.py` block-wise STFT features; `memory.py` growth predictions; `routes.py`, `runtime.py` model loading, `version.py`); tests `audio/tests/` (generated audio in `fixtures/synth.py`, a planted-emission aligner in `fakes/`, golden responses in `golden/`, `bench/`); evaluation `audio/eval/`; model fetch and ONNX export `audio/scripts/fetch_models.py`.
- Contract: `shared/src/contracts/analysis.ts`.
- Decisions: `docs/decisions/0001-mern-in-typescript-with-a-python-audio-service.md`, `0006-local-disk-storage-on-a-shared-volume.md`, `0007-mongodb-backed-job-queue.md`, `0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md`.
