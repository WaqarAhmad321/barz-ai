# Recordings: edges to other modules

## Recordings calls

- auth `require_verified_user` → guards `POST /songs/{song_id}/takes`.
- songs `get_song_for_owner(user_id, song_id)` → every `/songs/{song_id}/takes*` route and every take read.
- songs `snapshot_version(user_id, song_id, "take", session)` → inside the take's insert transaction; dedupes by content and pins the version.
- songs `get_draft(user_id, song_id, { version_id })` → validates a re-pinned `lyric_version_id` belongs to the song.
- songs `set_song_milestones(user_id, song_id, { has_main_take })` → after any take create, delete or role change.
- beats `get_beat_for_owner(user_id, beat_id)` → on create and on an uploaded take's beat change.
- core `files.receive_upload(req, "take")`, `files.check_quota`, `files.store_upload` → upload, sniff, quota.
- core `files.delete_file_for_owner` → each take file on delete.
- core rate limiter → 60 take uploads an hour per user.
- analysis `register_audio_subject("take", adapter)` → at startup.
- analysis `enqueue_ingest(user_id, { kind: "take", id })` → after create and on Retry processing.
- analysis `enqueue_take_analysis(user_id, take_id, { stages })` → `delivery` on nudge; `align` + `delivery` on lyric version, scope or role change; all on beat change.
- analysis `get_analysis_summaries(user_id, subjects)` → summary chips in the takes list.
- analysis `delete_all_for_subject(user_id, { kind: "take", id })` → on take delete.
- mix `count_mixes_using_take(user_id, take_id)` → delete guard (409 `take_in_mix`).

## Calls into recordings

- beats → `count_takes_for_beat(user_id, beat_id)` (beat delete guard, usage).
- analysis (through the adapter) → `load` (offset, beat, lyric version, scope, role), `apply_ingest`, `mark_ingest_failed`, `set_analysis_status`, `apply_detected_offset`, `list_take_ids_for_beat`.
- mix → `get_take_for_owner(user_id, take_id)` (with `offset_ms`), `list_takes_for_song(user_id, song_id)`.
- dashboard → `list_takes_for_song` / counts for song cards.
- songs purge job → `delete_all_for_song(user_id, song_id)`.
- auth account deletion → `delete_all_for_user(user_id)`.

## Client

- Routes under the studio layout: `/songs/:songId/record` (takes panel), `/record/new` (recorder), `/record/takes/:takeId` (detail), `/record/ab` (A/B); the analysis routes beside them belong to analysis.
- Reads the studio context (song, beat, draft) for the teleprompter and lyric scope.
- Shared Web Audio transport and waveform from `client/src/shared/` → review, detail, nudge, A/B.
- `localStorage` keys `barz:latency:*` (calibrations), `barz:input-device`, `barz:headphones-ack`; IndexedDB store `barz-recordings` (unsaved chunks).
- File bytes from core `/files/{file_id}` (Range, ETag).
