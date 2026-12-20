# Analysis: edges to other modules

## Analysis calls

- core `jobs.register` → handlers for `ingest_audio` (1 / 5 min / 3 attempts), `analyze_beat` (1 / 5 min / 3), `analyze_take` (1 / 10 min / 3). Payloads carry no `user_id`: `ingest_audio { subject }`, `analyze_beat { beat_id, analysis_id }`, `analyze_take { take_id, analysis_id }`; the handler reads the owner from `ctx.owner_id`.
- core `jobs.enqueue(type, payload, owner_id, { dedupe_key })` → `ingest:{kind}:{id}`, `analyze_beat:{analysis_id}`, `analyze_take:{analysis_id}`, `delivery_feedback:{analysis_id}` (keyed by analysis, so a run queued by a finishing run gets its own job; one active run per subject is held by `findActive`); `delivery_feedback` (owned by ai, payload `{ analysis_id }`, 2 / 2 min / 3) is enqueued here when the artist asks (`POST /takes/{take_id}/feedback`).
- core `JobDeferred(ms)` → waiting for a beat analysis and `503 busy` from the service; `PermanentJobError(code)` → permanent audio codes (`audio_unreadable`, `no_audio_stream`, `duration_out_of_range`, `unsupported_audio_format`, `input_not_found`, `invalid_storage_key`, `audio_response_invalid`); `ctx.progress(pct)` → job percent.
- core `audio.request(path, body, schema, options)` → every audio service call (headers `X-Audio-Token`, `X-Request-Id`, `X-Job-Id`, `X-Deadline-Ms`), with the Zod mirrors in `server/src/modules/analysis/audio-contracts.ts`.
- core `storage.new_key(kind, ext)`, `files.create_file_record(owner_id, record)`, `files.delete_file_for_owner` → derived copies (kind `beat` or `take`) and data files (kind `analysis`).
- core rate limiter → 30 re-runs and 10 feedback requests an hour per user (429 `rate_limited`).
- songs `getDraft(user_id, song_id, { version_id })` → the take's pinned lyrics.
- lyric engine `tokenize`, `detectLanguage(tokens)`, `pronounce(word, lang)` and `syllables(text)` → align phone codes and written syllables per bar (`lyric-tokens.ts`).
- beats adapter (registered) → `load`, `apply_ingest`, `mark_ingest_failed`, `set_analysis_status`, `apply_beat_analysis`.
- recordings adapter (registered) → `load`, `applyIngest`, `markIngestFailed`, `setAnalysisStatus`, `loadTake` (role, offset, pinned lyrics, beat, processing copy), `applyMeasuredAnchor`, `listTakeIdsForBeat`.

## Calls into analysis

- beats → `register_audio_subject("beat")`, `enqueue_ingest`, `enqueue_beat_analysis`, `takes.deliveryProfile` (median delivered rate and pocket over the newest 20 lyric-aligned main takes, one result per take; null below 3), `delete_all_for_subject`.
- recordings → `registerAudioSubject("take")`, `enqueueIngest`, `takes.refresh` after every take edit, `takes.summaries` for the takes list, `deleteAllForSubject`.
- mix → `get_latest_analysis(user_id, subject)` → loudness, peaks, noise floor, sibilance, plosives, vocal room, key for auto settings.
- ai (`delivery_feedback` handler) → `get_analysis_for_owner`, `build_feedback_digest(user_id, analysis_id)` (returns `{ analysis, lyrics, analyzer_version, feedback_status }` or null), `save_feedback(user_id, analysis_id, result)`; analysis enqueues the job, ai runs it with `ai.delivery_feedback(user_id, digest, lyrics)`.
- songs purge → recordings `delete_all_for_song`, which removes take analyses; analysis also offers `delete_all_for_song(user_id, song_id)`.
- auth account deletion → `delete_all_for_user(user_id)`.

## Audio service (internal network)

- Server → `POST /v1/ingest/audio`, `/v1/analyze/beat`, `/v1/analyze/take/signal`, `/v1/analyze/take/align`, `/v1/analyze/take/delivery`, `GET /v1/meta`.
- beats → `POST /v1/import/youtube` (`audio/app/importer/`, owned by beats): YouTube audio into a `beat` storage key; problem codes `invalid_request`, `invalid_storage_key`, `too_long`, `not_audio`, `youtube_unavailable`.
- core health → `GET /v1/health`; compose healthcheck → `GET /v1/health/ready`.
- mix → `/v1/dsp/*` on the same service, same platform rules (`ctx.heavy("render")`); problem codes `invalid_request`, `invalid_storage_key`, `unauthorized`, `not_found`, `method_not_allowed`, `input_not_found`, `unsupported_audio_format`, `audio_unreadable`, `no_audio_stream`, `duration_out_of_range`, `busy` (503, `Retry-After: 5` for a busy worker slot, `Retry-After: 15` when the host's heavy-memory lock stays taken), `deadline_exceeded`, `internal_error`. The server keys on `code`, never on the status alone (503 `busy` and 503 `not_ready` differ). A worker without the aligner answers align with 200 `method: "onset_fallback"`, `failure_reason: "model_error"`, so a take never defers forever.
- Request and response shapes are the Pydantic models in `audio/app/analysis/*/schemas.py` and `audio/app/core/health.py`; one real response per endpoint is in `audio/tests/golden/*.json` for the server's Zod mirrors.
- Call chain per take: ingest → `analyze/take/signal` (`beat` input when the take has one; else `take_tempo` estimated from the take, `grid_source: "estimated_from_take"`) → `analyze/take/align` (bars with `pronounce` phone codes; empty pronunciations are wildcards) → `analyze/take/delivery` (signal nuclei, activity, breaths, data file key, alignment, grid, written syllables, bleed, the best main's word beat times for a double).
- Mix reads from the take analysis: `quality.integrated_lufs`, `active_level_dbfs`, `noise_floor_dbfs`, `snr_db`, `true_peak_dbtp`, `clipped_sample_ratio`, `crest_factor_db`, `f0_median_hz`, `f0_p10_hz`, `hum { freq_hz, level_dbfs }`, `sibilance { ratio_p95_db, peak_hz }`, `plosives { count, per_minute, events[{ time_ms, low_band_peak_db }] }` (events within 50 ms merged, at most 200 kept, `count` is the total), `spectrum_third_octave_db` (31 bands, 0 dB at 1 kHz), top-level `breaths[{ start_ms, end_ms }]`; from the beat analysis `loudness.integrated_lufs`, `loudness.true_peak_dbtp`, `vocal_band_density`, `key`.

## Client

- Routes `/songs/:songId/record/takes/:takeId/analysis` and `/songs/:songId/record/compare` under the studio layout.
- Beat analysis panels are rendered by the beats feature from `GET /beats/{beat_id}/analysis`.
- Shared Web Audio transport and waveform from `client/src/shared/` → Play bar, Loop bar, compare playback.
- Job progress from core `/jobs/{job_id}`; data files from core `/files/{file_id}`.
