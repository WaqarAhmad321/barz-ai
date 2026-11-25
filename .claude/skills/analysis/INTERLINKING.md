# Analysis: edges to other modules

## Analysis calls

- core `jobs.register` → handlers for `ingest_audio`, `analyze_beat`, `analyze_take`.
- core `jobs.enqueue(type, payload, owner_id, { dedupe_key })` → `ingest:{kind}:{id}`, `analyze_beat:{id}`, `analyze_take:{id}`, `delivery_feedback:{analysis_id}`.
- core `JobDeferred(ms)` → waiting for a beat analysis and `503 busy` from the service; `PermanentJobError(code)` → permanent audio codes; `ctx.progress(pct)` → job percent.
- core `audio.request(path, body, schema, options)` → every audio service call, with the Zod mirrors in `server/src/modules/analysis/audio-contracts.ts`.
- core `storage.new_key(kind, ext)`, `files.create_file_record`, `files.delete_file_for_owner` → derived copies and data files.
- core rate limiter → 30 re-runs and 10 feedback requests an hour per user.
- songs `get_song_for_owner`, `get_draft(user_id, song_id, { version_id })` → the take's pinned lyrics.
- lyric engine `analyzeLyrics(draft)` → written syllables per bar; `detectLanguage(tokens)` and `pronounce(word, lang)` → phonemes for alignment.
- beats adapter (registered) → `load`, `apply_ingest`, `mark_ingest_failed`, `set_analysis_status`, `apply_beat_analysis`.
- recordings adapter (registered) → `load`, `apply_ingest`, `mark_ingest_failed`, `set_analysis_status`, `apply_detected_offset`, `list_take_ids_for_beat`.

## Calls into analysis

- beats → `register_audio_subject("beat")`, `enqueue_ingest`, `enqueue_beat_analysis`, `get_delivery_profile`, `delete_all_for_subject`.
- recordings → `register_audio_subject("take")`, `enqueue_ingest`, `enqueue_take_analysis`, `get_analysis_summaries`, `delete_all_for_subject`.
- mix → `get_latest_analysis(user_id, subject)` → loudness, peaks, noise floor, sibilance, plosives, vocal room, key for auto settings.
- ai (`delivery_feedback` handler) → `get_analysis_for_owner`, `build_feedback_digest`, `save_feedback`; analysis enqueues the job, ai runs it with `ai.delivery_feedback(user_id, digest, lyrics)`.
- songs purge → recordings `delete_all_for_song`, which removes take analyses; analysis also offers `delete_all_for_song(user_id, song_id)`.
- auth account deletion → `delete_all_for_user(user_id)`.

## Audio service (internal network)

- Server → `POST /v1/ingest/audio`, `/v1/analyze/beat`, `/v1/analyze/take/signal`, `/v1/analyze/take/align`, `/v1/analyze/take/delivery`, `GET /v1/meta`.
- core health → `GET /v1/health`; compose healthcheck → `GET /v1/health/ready`.
- mix → `/v1/dsp/*` on the same service, same platform rules.

## Client

- Routes `/songs/:songId/record/takes/:takeId/analysis` and `/songs/:songId/record/compare` under the studio layout.
- Beat analysis panels are rendered by the beats feature from `GET /beats/{beat_id}/analysis`.
- Shared Web Audio transport and waveform from `client/src/shared/` → Play bar, Loop bar, compare playback.
- Job progress from core `/jobs/{job_id}`; data files from core `/files/{file_id}`.
