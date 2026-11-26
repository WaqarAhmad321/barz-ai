# Mix: interlinking

Every edge between mix and the rest of the system, one per line.

## Reads (mix calls them)

- songs → `get_song_for_owner(user_id, song_id)`: ownership check, `title` (export file names), current `beat_id` (the mix's beat is always the song's beat); `set_song_milestones(user_id, song_id, { has_mix, has_master })` after a full mix or master is created, deleted or restored.
- profile → `get_profile(user_id)`: artist name for export tags (song title and artist name; left out when not set).
- recordings → `get_take_for_owner(user_id, take_id)`: `song_id`, `role` (main, double, ad-lib), `offset_ms`, working PCM file id, `sample_rate`, `duration_ms`, peaks file id, ingest status.
- recordings → `list_takes_for_song(user_id, song_id, { before, limit })`: default tracks on mix create (the newest take per role).
- beats → `get_beat_for_owner(user_id, beat_id)`: working PCM file id, `sample_rate`, `duration_ms`, confirmed BPM (else detected), peaks file id.
- analysis → `get_latest_analysis(user_id, { kind: "take", id })`: `integrated_lufs`, `active_level_dbfs`, `noise_floor_dbfs`, `snr_db`, `true_peak_dbtp`, `clipped_sample_ratio`, `crest_factor_db`, `f0_median_hz`, `f0_p10_hz`, `hum`, `sibilance.ratio_p95_db`, `sibilance.peak_hz`, `plosives`, `breaths`, `spectrum_third_octave_db`, `analysis_id`, `analyzer_version`.
- analysis → `get_latest_analysis(user_id, { kind: "beat", id })`: `integrated_lufs`, `true_peak_dbtp`.
- ai → `mix_advice(user_id, analysis, chain_settings)`: engineer notes and suggestions for `mix_feedback`; budget and unavailability errors become `ai_notes: "unavailable"`.
- core storage → `put`, `open`, `delete`, `stat` by random key: output keys are allocated by mix and written by the audio service on the shared volume.
- core files → `create_file_record(owner_id, record)` for render files (kind `render`; audio, listen copy and peaks are slots in the render's `files`), owner-scoped reads, delete, the quota check (413 `quota_exceeded`), and `send_file(req, res, owner_id, file_id, { attachment_name })` for `/renders/{id}/download`.
- core jobs → `enqueue` (inside the render's insert transaction) and `get_job_for_owner`; mix registers `render_chain`, `render_mix`, `render_master` (concurrency group `render`, `MIX_RENDER_CONCURRENCY` default 2, 15 min, 3 attempts), `mix_feedback` (2 / 2 min / 2) and `render_sweep` (1 / 10 min / 3, hourly through `jobs.schedule`). Payloads carry no owner: the handler gets `ctx.owner_id`.
- core audio-service client → generic transport to `GET /v1/dsp/version`, `POST /v1/dsp/chain`, `POST /v1/dsp/mix`, `POST /v1/dsp/master`; the request and response Zod shapes live in `server/src/modules/mix/dsp-client.ts` and mirror `audio/app/dsp/models.py`; every call sends `X-Audio-Token`, `X-Request-Id`, `X-Job-Id` and `X-Deadline-Ms`. Problem codes: 400 `invalid_request` / `invalid_storage_key`, 404 `input_not_found`, 415 `unsupported_audio_format`, 422 `audio_unreadable`, 503 `busy`, 504 `deadline_exceeded`.
- core rate limiter → 429 `rate_limited` for render requests (30 per minute per user) and feedback regeneration (6 per hour per song).

## Provides (others call mix)

- songs → `list_renders_for_song(user_id, song_id, { before, limit })`: ready full mixes and masters by `finished_at` for the song's creative history (`before` is `{ at, id }` or null).
- dashboard → `list_recent_renders_for_user(user_id, { limit })`.
- beats → `count_mixes_using_beat(user_id, beat_id)`: mixes with a kept full mix or master rendered on the beat (delete guard).
- recordings → `count_mixes_using_take(user_id, take_id)`: mixes with a track on the take (409 `take_in_mix` guard).
- songs → `delete_all_for_song(user_id, song_id)`: removes the mix, renders and render files; idempotent.
- auth → `delete_all_for_user(user_id)`: removes every mix, render and render file of the user; idempotent.
- recordings → `remove_take_from_mix(user_id, take_id)`: after a take is deleted, removes the take's stem renders and any track that raced in.

## Audio service (`audio/app/dsp/`)

- Reads: the take and beat working PCM files, stem files and mix work files by storage key; never writes them.
- Writes: only to the output keys in the request, through a temporary key and an atomic rename.
- Imports: nothing from `audio/app/analysis/`; shared helpers come only from `audio/app/core/`.

## Data keys

- Renders carry `finished_at`, `beat_id` and `in_history` (true for ready full mixes and masters).
- Cache key: `renders { owner_id, settings_hash }`, unique; `settings_hash` = sha256 of the canonical plan, valid only for the current `dsp_version`.
- A stem render's hash is part of every mix plan that uses it; a full-mix render's hash is part of every master plan.
- `mixes.tracks[].take_id` refers to `takes` (recordings), and the mix's beat is `songs.beat_id`. Neither is copied; both are re-read on every resolve.
- `renders.files.*` refer to `files` (core), and are deleted after the render document.

## Client

- `client/src/features/mix/` imports only `client/src/shared/` (UI, http, wavesurfer wrapper) and `@barz/shared` contracts. It links to the recordings route for "Record a take"; it never imports another feature.
- Playback and waveform files stream from core `/files/{file_id}`.
