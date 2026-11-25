# Mix: interlinking

Every edge between mix and the rest of the system, one per line.

## Reads (mix calls them)

- songs → `get_song_for_owner(user_id, song_id)`: ownership check, `title` (export file names), current `beat_id` (the mix's beat is always the song's beat).
- recordings → `get_take_for_owner(user_id, take_id)`: `song_id`, `role` (main, double, ad-lib), `offset_ms`, working PCM file id, `sample_rate`, `duration_ms`, peaks file id, ingest status.
- recordings → `list_takes_for_song(user_id, song_id)`: default tracks on mix create (the newest take per role).
- beats → `get_beat_for_owner(user_id, beat_id)`: working PCM file id, `sample_rate`, `duration_ms`, confirmed BPM (else detected), peaks file id.
- analysis → `get_latest_analysis({ kind: "take", id })`: `integrated_lufs`, `active_level_dbfs`, `noise_floor_dbfs`, `snr_db`, `true_peak_dbtp`, `clipped_sample_ratio`, `crest_factor_db`, `f0_median_hz`, `f0_p10_hz`, `hum`, `sibilance.ratio_p95_db`, `sibilance.peak_hz`, `plosives`, `breaths`, `spectrum_third_octave_db`, `analysis_id`, `analyser_version`.
- analysis → `get_latest_analysis({ kind: "beat", id })`: `integrated_lufs`, `true_peak_dbtp`.
- ai → `mix_advice(user_id, analysis, chain_settings)`: engineer notes and suggestions for `mix_feedback`; budget and unavailability errors become `ai_notes: "unavailable"`.
- core storage → `put`, `open`, `delete`, `stat` by random key: output keys are allocated by mix and written by the audio service on the shared volume.
- core files → create and register render files (kinds `render_audio`, `render_peaks`), owner-scoped reads, delete, the quota check (`storage_quota_exceeded`), and attachment streaming for `/renders/{id}/download`.
- core jobs → `enqueue` (inside the render's insert transaction) and `get_job_for_owner`; mix registers the handlers `render_chain`, `render_mix`, `render_master`, `mix_feedback` and `render_sweep` (hourly).
- core audio-service client → generic transport to `GET /v1/dsp/version`, `POST /v1/dsp/chain`, `POST /v1/dsp/mix`, `POST /v1/dsp/master`; the request and response Zod shapes live in `server/src/modules/mix/dsp-client.ts` and mirror `audio/app/dsp/models.py`.
- core rate limiter → `render_rate_limited` (30 per minute per user), `feedback_rate_limited` (6 per hour per song).

## Provides (others call mix)

- songs → `list_renders_for_song(user_id, song_id, { kinds, cursor, limit })`: masters and exports for the song's creative history.
- songs → `delete_all_for_song(user_id, song_id)`: removes the mix, renders and render files; idempotent.
- auth → `delete_all_for_user(user_id)`: removes every mix, render and render file of the user; idempotent.
- recordings → `remove_take_from_mix(user_id, take_id)`: on take deletion, removes the tracks and stems built from that take.

## Audio service (`audio/app/dsp/`)

- Reads: the take and beat working PCM files, stem files and mix work files by storage key; never writes them.
- Writes: only to the output keys in the request, through a temporary key and an atomic rename.
- Imports: nothing from `audio/app/analysis/`; shared helpers come only from `audio/app/core/`.

## Data keys

- Cache key: `renders { owner_id, settings_hash }`, unique; `settings_hash` = sha256 of the canonical plan, valid only for the current `dsp_version`.
- A stem render's hash is part of every mix plan that uses it; a full-mix render's hash is part of every master plan.
- `mixes.tracks[].take_id` refers to `takes` (recordings), and the mix's beat is `songs.beat_id`. Neither is copied; both are re-read on every resolve.
- `renders.files.*` refer to `files` (core), and are deleted after the render document.

## Client

- `client/src/features/mix/` imports only `client/src/shared/` (UI, http, wavesurfer wrapper) and `@barz/shared` contracts. It links to the recordings route for "Record a take"; it never imports another feature.
- Playback and waveform files stream from core `/files/{file_id}`.
