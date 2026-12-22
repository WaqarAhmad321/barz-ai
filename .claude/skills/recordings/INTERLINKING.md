# Recordings: edges to other modules

## Recordings calls

- auth `require_verified_user` → guards `POST /songs/{song_id}/takes`.
- songs `get_song_for_owner(user_id, song_id)` → every `/songs/{song_id}/takes*` route and every take read.
- songs `snapshot_version(user_id, song_id, "take", session)` → inside the take's insert transaction; dedupes by content and pins the version.
- songs `get_draft(user_id, song_id, { version_id })` → validates a re-pinned `lyric_version_id` belongs to the song; `pin_version` → when `lyric_version_id` is re-pinned.
- songs `set_song_milestones(user_id, song_id, { has_main_take })` → after any take create, delete or role change.
- beats `get_beat_for_owner(user_id, beat_id)` → on create and on an uploaded take's beat change; `beats.mark_beat_used(user_id, beat_id)` → on take create.
- core `files.receive_upload(req, "take")`, `files.check_quota`, `files.store_upload` → upload, sniff, quota (415 `unsupported_audio_format`, 413 `file_too_large` and `quota_exceeded`).
- core `files.delete_file_for_owner` → each take file on delete.
- core rate limiter → 60 take uploads an hour per user (429 `rate_limited`).
- analysis `register_audio_subject("take", adapter)` → at startup.
- analysis `enqueue_ingest(user_id, { kind: "take", id })` → after create and on Retry processing.
- analysis `takes.refresh(user_id, take_id)` → after every PATCH; analysis queues `delivery` for a nudge, `align` + `delivery` for a lyric version, scope or role change, and all stages for a beat change.
- analysis `takes.summaries(user_id, take_ids)` → pocket, tightness and quality warnings in the takes list.
- analysis `delete_all_for_subject(user_id, { kind: "take", id })` → on take delete.
- mix `count_mixes_using_take(user_id, take_id)` → delete guard (409 `take_in_mix`); then `mix.remove_take_from_mix(user_id, take_id)` after the delete (drops the take's stem renders and any track that raced in).

## Calls into recordings

- beats → `count_takes_for_beat(user_id, beat_id)` (beat delete guard, usage).
- analysis (through the adapter) → `load`, `applyIngest`, `markIngestFailed`, `setAnalysisStatus`, `loadTake` (offset, beat, lyric version, scope, role, codec), `applyMeasuredAnchor` (kept at confidence ≥ 0.8), `listTakeIdsForBeat`.
- mix → `get_take_for_owner(user_id, take_id)` (with `offset_ms`), `list_takes_for_song(user_id, song_id, { before, limit })`.
- songs history → `list_takes_for_song(user_id, song_id, { before, limit })` (takes by `created_at`, `before` is `{ at, id }` or null).
- dashboard → `count_takes_for_user(user_id)`, `list_recent_takes_for_user(user_id, { limit })`.
- songs purge job → `delete_all_for_song(user_id, song_id)`.
- stems → `requireTake`, `repo.find`, `repo.countForSong` (from-take and cleaned-take checks); `createCleanedTake(user_id, { original_take_id, stem_file_id, idempotency_key })` (the `clean_take` job): copies the stem into a new `take` file and inserts a take with the original's role, beat, lyric version, scope, source and timing, `cleaned_from` set, then queues ingest. A repeat with the same key returns the take it made.
- auth account deletion → `delete_all_for_user(user_id)`.

## Client

- Routes under the studio layout: `/songs/:songId/record` (the booth and the takes panel), `/record/new` (redirects to the booth), `/record/takes/:takeId` (detail), `/record/takes/:takeId/edit` (`features/take-editor`), `/record/ab` (A/B); `/record/takes/:takeId/analysis` and `/record/compare` belong to analysis.
- Reads the studio context (song, beat, draft) for the teleprompter and lyric scope.
- Shared Web Audio transport and waveform from `client/src/shared/` → detail, nudge, A/B (each with its own transport).
- The booth plays on the studio shell's transport through `shared/studio/studio-session.ts` (`useStudioSession`: `prepare()` loads the beat and the lanes' takes, `setRecording` hands the transport bar's stop to the take, `setLiveTake` draws the take on its lane) and `Transport.playAt` (the beat starts at the context time the count-in ends). The shell side (`StudioSession` in `features/studio/shell/session-provider.tsx`) belongs to songs.
- The take editor reads the take's analysis (bars, tolerance) and the beat's downbeats through their public endpoints under the analysis and beats query-key roots, and has its own player (`editor-player.ts`), not the shell's transport.
- `localStorage` keys `barz:latency:*` (calibrations), `barz:input-device`, `barz:headphones-ack`; IndexedDB store `barz-recordings` (unsaved chunks).
- File bytes from core `/files/{file_id}` (Range, ETag).
