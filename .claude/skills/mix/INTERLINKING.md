# Mix: interlinking

Every edge between mix and the rest of the system, one per line.

## Reads (mix calls them)

- songs → `get_song_for_owner(user_id, song_id)`: ownership check, `title` (export file names), current `beat_id` (the mix's beat is always the song's beat); `set_song_milestones(user_id, song_id, { has_mix, has_master })` after a full mix or master is created, deleted or restored.
- profile → `get_profile(user_id)`: artist name for export tags (song title and artist name; left out when not set).
- recordings → `takes.get(user_id, take_id)` (404 for someone else's take): `song_id`, `role` (main, double, ad-lib), `offset_ms`, working PCM file id, `sample_rate`, `duration_ms`, peaks file id, ingest status.
- recordings → `takes.listForSong(user_id, song_id)`: the song's takes, for default tracks on mix create (per role the starred ready take, else the newest ready one), roles and offsets.
- beats → `get_beat_for_owner(user_id, beat_id)`: working PCM file id, `sample_rate`, `duration_ms`, confirmed BPM (else detected), peaks file id.
- analysis → `takes.latestAnalysis(user_id, take_id)`, mapped by `mix/analysis-input.ts` to the auto engineer's input: `integrated_lufs`, `active_level_dbfs`, `noise_floor_dbfs`, `snr_db`, `true_peak_dbtp`, `clipped_sample_ratio`, `crest_factor_db`, `f0_median_hz`, `f0_p10_hz`, `hum`, `sibilance.ratio_p95_db`, `sibilance.peak_hz`, `plosives`, `breaths`, `spectrum_third_octave_db`, `analysis_id`, `analyzer_version`.
- analysis → `get_latest_analysis(user_id, { kind: "beat", id })`: `integrated_lufs`, `true_peak_dbtp`.
- ai → `mixAdvice(user_id, facts)`: plain notes per problem and action code, and up to five control suggestions, for `mix_feedback` (`mix/engineer-feedback.ts`); suggestions are checked by `controlPatch` (`shared/src/contracts/mix-controls.ts`, also what the client applies) and unknown paths or out-of-range values are dropped; any AI failure becomes `ai_notes: "unavailable"` with the measured items kept.
- core storage → `put`, `open`, `delete`, `stat` by random key: output keys are allocated by mix and written by the audio service on the shared volume.
- core files → `create_file_record(owner_id, record)` for render files (kind `render`; audio, listen copy and peaks are slots in the render's `files`), owner-scoped reads, delete, the quota check (413 `quota_exceeded`), and `send_file(req, res, owner_id, file_id, { attachment_name })` for `/renders/{id}/download`.
- core jobs → `enqueue` (inside the render's insert transaction) and `get_job_for_owner`; mix registers `render_chain`, `render_mix`, `render_master` (concurrency group `render`, `MIX_RENDER_CONCURRENCY` default 2, 15 min, 3 attempts), `mix_feedback` (2 / 2 min / 2) and `render_sweep` (1 / 10 min / 3, hourly through `jobs.schedule`). Payloads carry no owner: the handler gets `ctx.owner_id`.
- core audio-service client (with `method: "GET"` for version and presets) → generic transport to `GET /v1/dsp/version`, `GET /v1/dsp/presets`, `POST /v1/dsp/plan`, `POST /v1/dsp/chain`, `POST /v1/dsp/mix`, `POST /v1/dsp/master`; the request and response Zod shapes live in `server/src/modules/mix/dsp-client.ts` and mirror `audio/app/dsp/models.py` and `audio/app/dsp/plan.py`; every call sends `X-Audio-Token`, `X-Request-Id`, `X-Job-Id` and `X-Deadline-Ms`. Problem codes: 400 `invalid_request` / `invalid_storage_key`, 404 `input_not_found`, 415 `unsupported_audio_format`, 422 `audio_unreadable`, `duration_out_of_range`, `invalid_range`, `mix_too_long`, `silent_input`, `plan_hash_mismatch`, 503 `busy`, 504 `deadline_exceeded`.
- core rate limiter → 429 `rate_limited` for render requests (30 per minute per user) and feedback regeneration (6 per hour per song).

## Provides (others call mix)

- songs → history source `render` (`renders.history(user_id, song_id, { before, limit })`): ready full mixes and masters by `finished_at` for the song's creative history (`before` is `{ at, id }` or null).
- dashboard → source `renders` (`renders.recent(user_id, limit)`).
- beats → usage counter `mixes` (`renders.countMixesUsingBeat`): mixes with a kept full mix or master rendered on the beat (delete guard).
- recordings → `registerMixTakeHooks`: `countMixesUsingTake` (409 `take_in_mix` guard) and `removeTakeFromMix` (drops the take's stem renders and any track that raced in).
- songs → song data deleter `mix`: removes the song's renders, their files and the mix; idempotent.
- auth → user data deleter `mix`: removes every render, render file and mix of the user; idempotent.

## Audio service (`audio/app/dsp/`)

- Reads: the take and beat processing FLAC copies, stem FLACs and mix float WAV work files by storage key; never writes them. Any other container (WebM/Opus, MP3, MP4) is 415 `unsupported_audio_format` (`dsp/audio_io.py::sniff_format`).
- Writes: only to the output keys in the request, through `core/storage.py::Storage.atomic_output`; output keys must differ from each other and from every input (`require_distinct_keys`).
- Imports from `audio/app/core/` only: `context` (`ctx.heavy("render")` slot, `ctx.step` deadline checks and timings, `ctx.log`), `storage`, `audio_files` (`read_audio`, `write_flac_output`, `write_json_output`, `peaks_document`, `quantize_24`), `ffmpeg` (`encode_from_float`, `probe`, `decode_to_float` for MP3), `errors` (`ServiceError`, `problem_response`). Nothing from `audio/app/analysis/`.
- Contracts: `dsp/models.py` and `dsp/plan.py` are the source the server's `modules/mix/dsp-client.ts` mirrors. The response goldens `audio/tests/golden/dsp_{version,chain,mix,master}.json` are refreshed by the API tests for the server's Zod parse; `dsp_plans.json` and `dsp_settings_hash.json` are written only by `uv run python -m tests.dsp.golden_plans` and define `/v1/dsp/plan`'s contract.
- The server never resolves plans or hashes them: on every track change (preset, macros, overrides, bypass, role, new analysis or Re-run auto) it calls `POST /v1/dsp/plan` with `kind: "track"` (style, role, preset, macros, overrides, bypass, the stored analysis measurements and the role slot) and stores the chain plan, `plan_hash`, sends, level offset, effective macros, actions and default pan; mix and master plans are hashed with `kind: "mix"` and `kind: "master"`. `GET /mix/presets` and the defaults a new mix stores (style buses, master section) come from `GET /v1/dsp/presets`.
- The cache key's `dsp_version` comes from `GET /v1/dsp/version` (`dsp/version.py`: our code version plus the pedalboard, noisereduce, pyloudnorm, numpy, scipy, soxr, soundfile and libsndfile versions). `dsp/version.py::DSP_VERSION` is the value for `"dsp"` in `app/main.py::SERVICE_VERSIONS` (`/v1/meta`), which the platform owns.

## Data keys

- Renders carry `finished_at`, `beat_id` and `in_history` (true for ready full mixes and masters).
- Cache key: `renders { owner_id, settings_hash }`, unique; `settings_hash` = sha256 of the canonical plan, valid only for the current `dsp_version`.
- A stem render's hash is part of every mix plan that uses it; a full-mix render's hash is part of every master plan.
- `mixes.tracks[].take_id` refers to `takes` (recordings), and the mix's beat is `songs.beat_id`. Neither is copied; both are re-read on every resolve.
- `renders.files.*` refer to `files` (core), and are deleted after the render document.

## Client

- `client/src/features/mix/` imports only `client/src/shared/` (UI, http, the peaks waveform, the shared audio context) and `@barz/shared` contracts, including `controlPatch` to apply a suggestion. It links to the recordings route for "Record a take"; it never imports another feature.
- Live mode (`client/src/features/mix/live/`) streams the beat's and each track's take sync copy (`files.sync_id`) from `/files/{file_id}` and decodes them with `@/shared/audio/decode`, cached under the `mix` key root as `live-audio/<file_id>`; it reads takes' `offset_ms` (`songTakesQuery`), the beat's `bpm` (`mixBeatQuery`, the beats key) and reuses the shared transport clock maths (`@/shared/audio/transport-clock`). Its worklet module is `client/public/live-processors.js`, loaded same-origin for the CSP.
- The effects rack reads its bounds from `CHAIN_BOUNDS` and `MIX_BOUNDS` and checks every edit with the `trackPatch` and `mixPatch` contracts (`lib/rack-state.ts`, `lib/mix-effect-registry.ts`); its family colours are the `fx-*` tokens in `shared/styles/tokens.css`.
- Playback and waveform files stream from core `/files/{file_id}`.
