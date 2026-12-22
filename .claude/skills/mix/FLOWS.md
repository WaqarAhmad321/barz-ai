# Mix: flows

Journeys in the order the client calls the API. Every journey also runs as anonymous (401) and as another user (404).

## Open the mixer for the first time (J-MIX-01, J-MIX-02)

1. `GET /api/v1/songs/{song_id}/mix` → 404 (no mix yet): the screen shows "Mix this song" and the studio's Next button "Create the mix" (row 5a; it waits while a take is processed or analysed).
2. `GET /api/v1/mix/presets` → 200: styles, track presets, macros, targets and bounds (cached for the session).
3. `POST /api/v1/songs/{song_id}/mix` (optional `take_ids`) → 201 with `Location`; full stem renders are queued for every track.
4. `GET /api/v1/songs/{song_id}/mix` → 200: tracks with resolved plans, auto actions, and "Auto (after first mix)" faders.

## Enhance a vocal (J-MIX-03, J-MIX-06, J-MIX-07)

1. The artist picks a track, a preset or macros: `PATCH /api/v1/songs/{song_id}/mix/tracks/{track_id}` with `If-Match` → 200 and a new revision (409 `revision_conflict`: refetch and reapply).
2. Auto-preview after 700 ms idle: `POST /api/v1/songs/{song_id}/mix/renders` `{ kind: "mix", range, solo: [track_id], variant: "processed" }` and the same with `variant: "bypass"` → 202 (or 200 on a cache hit).
3. `GET /api/v1/renders/{render_id}` (poll) until `ready` → stream both listen copies from `/files/{file_id}`; the compare player matches loudness from `measurements.integrated_lufs`.
4. Optional, from the track menu: `POST .../renders { kind: "stem", track_id }` → poll → `GET /api/v1/renders/{render_id}/download` (FLAC 24-bit stem).

## Re-run the auto engineer (J-MIX-05)

1. `POST /api/v1/songs/{song_id}/mix/tracks/{track_id}/auto` with `If-Match` → 200 with new settings and actions (409 `analysis_not_ready` while analysis runs).
2. The same preview steps as above.

## Balance the mix (J-MIX-03, J-MIX-04, J-MIX-07, J-MIX-11)

1. Fader, pan, mute, nudge and trim: `PATCH .../mix/tracks/{track_id}`. Beat duck, buses and style: `PATCH /api/v1/songs/{song_id}/mix`.
2. Swap a strip's take: `PATCH .../mix/tracks/{track_id} { take_id }` → 200 (same role only; settings stay, nudge and clip start over). Add or remove a take: `POST .../mix/tracks { take_id }` → 201; `DELETE .../mix/tracks/{track_id}` → 204.
3. A preview of the whole mix: `POST .../renders { kind: "mix", range }` plus its bypass pair; a newer preview supersedes a queued older one.

## Full mix and feedback (J-MIX-08, J-MIX-14)

1. `POST .../renders { kind: "mix", range: null }` → 202; polling shows `stage` stems ("2 of 5"), then mix, with `progress`.
2. On ready, a `mix_feedback` job (owned by mix, handler calls `ai.mix_advice`) is queued; `GET .../mix` shows `feedback.status` generating, then ready.
3. Apply a suggestion: the PATCH it names, then a preview.
4. Refresh the notes: `POST /api/v1/songs/{song_id}/mix/feedback` → 202.

## Master and export (J-MIX-08)

1. `PATCH .../mix { master: { target, ceiling_dbtp, ... } }` → 200.
2. `POST .../renders { kind: "master", format: "wav24" }` → 202 → poll (stage master) → ready with `master_result`.
3. Compare: the full mix render (A) against the master (B), loudness-matched.
4. Export dialog: `POST .../renders { kind: "master", format: "mp3_320" }` when MP3 is chosen → poll (stage encode).
5. `GET /api/v1/renders/{render_id}/download` → 200, or 206 with Range (409 `render_not_ready` before ready).

## Release page (the studio's Release step)

1. `GET .../mix`; a 404 shows "Mix the song first" and nothing else is asked (the render lists answer 404 without a mix). With a mix: `GET /api/v1/mix/presets`, `GET .../mix/renders?kind=master` (polled while one renders) and `GET .../mix/renders?kind=mix&limit=50` (the newest full processed mix is the compare's "before"). The rail's own masters query waits for the song's `has_mix` milestone for the same reason.
2. Target: `PATCH .../mix { master: { target } }` with `If-Match` → 200; the masters refetch, so `settings_changed` shows on the old master.
3. "Master the song" (or the Next button, row 6b): `POST .../renders { kind: "master", format: "wav24" }` → 202 → the masters list shows `queued`, then `running` with `stage` and `progress`, then `ready` with `master_result`; the song's detail refetches (milestones).
4. Export: the WAV row downloads that master; "Make the MP3" posts `format: "mp3_320"` and downloads when ready (`GET /renders/{id}/download`).
5. "Mark as finished": `PATCH /api/v1/songs/{song_id} { status: "finished" }` → 200 with `finished_version_id`.

## History and restore (J-MIX-12, J-MIX-16)

1. `GET /api/v1/songs/{song_id}/mix/renders?kind=master` → newest first, with a cursor. Songs' history reads `list_renders_for_song(user_id, song_id, { before, limit })` (ready full mixes and masters by `finished_at`); the dashboard reads `list_recent_renders_for_user`; beats and recordings guard deletes with `count_mixes_using_beat` and `count_mixes_using_take`.
2. Keep: `PATCH /api/v1/renders/{render_id} { keep: true }`. Delete: `DELETE /api/v1/renders/{render_id}` → 204.
3. Restore: `POST /api/v1/songs/{song_id}/mix/restore { render_id }` with `If-Match` → 200, revision + 1.

## Failure, limits and cleanup (J-MIX-09, J-MIX-10, J-MIX-13, J-MIX-15)

1. Audio service down: the render job retries (15 min timeout, 3 attempts with core's backoff, group `render`), then polling shows `failed` with `render_failed` and a plain detail; Retry repeats the same `POST .../renders` and re-queues the same render.
2. Too many requests: 429 `rate_limited` with rate-limit headers (renders 30 a minute per user, feedback 6 an hour per song); the client backs off until the reset.
3. Take deleted elsewhere: `GET .../mix` shows the track as "Take deleted"; render requests answer 409 `take_missing` until it's removed.
4. Quota full: 413 `quota_exceeded` after eviction, and the screen links to the master history to free space.

## Browser journeys

Files: `e2e/tests/e2e-mix-<nn>-<slug>.spec.ts`.

- **E2E-MIX-01**: open, auto values, Trap style, preview, A/B with the level-match readout, full mix, Streaming master, export WAV and MP3, downloads checked. The same flow is repeated keyboard-only.
- **E2E-MIX-02**: FLAC, WAV 24-bit and MP3 renders play in Chromium, Firefox and WebKit. Not written yet: the browser tests only have Chromium installed.
- **E2E-MIX-03**: the effects rack: 18 chain cards in order, De-esser switched off (`bypass.de_ess`), Compressor threshold raised (`overrides.compressor.peak_threshold_db`, "Override"), both persist over a reload, and Reset clears the override.
- **E2E-MIX-06** (`e2e-mix-06-release.spec.ts`): a mixed song's Release step: the rail opens `/release` ("Ready to master"), the Next button masters it, the loudness reads in words, the rail says Mastered, the master plays and switches to the mix and back at matched loudness, WAV and MP3 download under the song's name, the share card shows the facts, Mark as finished saves the Finished version and the rail says Finished.
- **E2E-MIX-04** (`e2e-mix-04-vocal-tools.spec.ts`): rider on (`bypass.rider`), Compressor moved earlier (`stage_order`), both persist; a saved preset applied with `If-Match` brings the order back and is deleted; live sound loads, plays and pauses.

## Audio service calls (`X-Audio-Token`, `X-Request-Id`, `X-Deadline-Ms`)

1. `GET /v1/dsp/version` at server start and every 5 minutes → `dsp_version` for the cache key. `GET /v1/dsp/presets` → the preset catalogue behind `GET /mix/presets` and the defaults a new mix stores.
2. Plan (mix module, on every track change and before a render): `POST /v1/dsp/plan { kind: "track", style, role, preset, macros, overrides, bypass, analysis, slot: { index, count } }` → 200 `{ preset, plan, plan_hash, sends, level_offset_lu, macros, actions, default_pan }`; `{ kind: "mix", plan }` and `{ kind: "master", settings }` → `{ plan, plan_hash }`. 400 `invalid_request` for an unknown stage or parameter, an out-of-range value or a custom target without levels.
3. `render_chain`: `POST /v1/dsp/chain { take_key, variant, range, plan, plan_hash, output: { audio_key, peaks_key } }` → 200 with measurements before and after, `input_gain_db`, `stage_report`, `actions` (`denoise_fallback`) and the written files with sizes and sha256. 422 `invalid_range` when the range runs past the take.
4. `render_mix`: after every stem exists, `POST /v1/dsp/mix { plan: { variant, range, solo, beat, tracks[stem_key, offset, gains, pan, sends, level_offset_lu], buses, staging }, plan_hash, output: { audio_key, listen_key | null, peaks_key } }` → 200 with `track_gains` (auto and effective), `beat_gain_db`, `playback_gain_db` for the listen copy, the delay time used, `staging` and the stage report. A full mix writes the float WAV and a FLAC listen copy; a range writes only its FLAC. A preview sends the `staging` of the last mix it stored (a full plan never carries staging: 400); the audio service compares its `basis` with the preview's own inputs (stems, offsets, nudges, clips, trims, auto-level, level offsets, pans, mutes, solo, beat file, trim and auto-level) and answers 422 `staging_stale` on a mismatch, and the server then renders the preview with `staging: null` and stores the staging that response returns. 422 `invalid_range`, `mix_too_long`, `staging_stale`.
5. `render_master`: `POST /v1/dsp/master { mix_key, plan, plan_hash, tags: { title, artist }, output: { wav_key, mp3_key | null, peaks_key } }` → 200 with `master_result` and, with an MP3, its decoded true peak and any re-encode trim. 422 `silent_input` for a silent mix ("The mix is silent…"), which the job turns into `render_failed`.
6. Every render: every output key must be a well-formed key of kind `render`, checked before any work (else 400 `invalid_storage_key`), and `plan_hash` must be the hash of `plan` (else 422 `plan_hash_mismatch`, checked before the render takes a slot, so never 503 `busy`); the response echoes `plan_hash`. Every call: 400 `invalid_request` (body) or `invalid_storage_key`, 401 `unauthorized`, 404 `input_not_found`, 415 `unsupported_audio_format`, 422 `audio_unreadable` or `duration_out_of_range`, 503 `busy` (retry after `Retry-After`, no attempt spent), 504 `deadline_exceeded`.
