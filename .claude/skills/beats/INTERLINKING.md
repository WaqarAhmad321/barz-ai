# Beats: edges to other modules

## Beats calls

- auth `require_verified_user` → guards `POST /beats`.
- core `files.receive_upload(req, "beat")`, `files.check_quota`, `files.store_upload` → upload, sniff, hash, quota.
- core `files.delete_file_for_owner` → each beat file on delete.
- core files → `receive_upload(req, "beat")`: 120 MiB, 415 `unsupported_audio_format`, 413 `file_too_large` and `quota_exceeded`.
- core rate limiter → 30 uploads an hour, 20 AI re-ranks an hour per user (429 `rate_limited`).
- analysis `register_audio_subject("beat", adapter)` → at startup; analysis calls back through the adapter only.
- analysis `enqueue_ingest(user_id, { kind: "beat", id })` → after upload and on Retry processing.
- analysis `enqueue_beat_analysis(user_id, beat_id, { reason })` → on `bpm_confirmed` or `downbeat_shift` change.
- analysis `takes.deliveryProfile(user_id)` → flow fit target band: the artist's median delivered rate ± 1 syllable a second, or the usual 4–6 band below 3 aligned main takes.
- analysis `delete_all_for_subject(user_id, { kind: "beat", id })` → on beat delete and account deletion.
- songs `get_song_for_owner`, `get_draft` → brief (moods, BPM range) and lyrics for matching.
- songs `count_songs_by_beat(user_id, beat_ids)` → freshness and the `usage.songs` count.
- songs `clear_beat_references(user_id, beat_id, session?)` → on beat delete.
- lyric engine `analyzeLyrics(draft)` → written syllables per bar for flow fit.
- profile `get_profile(user_id)` → genres for genre fit.
- recordings `count_takes_for_beat(user_id, beat_id)` → delete guard and `usage.takes`.
- mix `count_mixes_using_beat(user_id, beat_id)` → delete guard and `usage.mixes`.
- core `downloads.safeDownload`, `downloads.fetchMedia` → fetch a link or a WhatsApp attachment for an import.
- core `events.enqueue` → `beat_imported` and `beat_import_failed` events for n8n.
- core `jobs.register("import_beat")` → the import job, deleted on success.
- audio service `POST /v1/import/youtube` through `core.audio.request` → YouTube audio into a storage key.
- ai `rank_beats(user_id, song, beats)` → `POST /songs/{song_id}/beat-matches/ai-rank`, top 20 only.

## Calls into beats

- songs → `get_beat_for_owner(user_id, beat_id)` when a song's `beat_id` is set (FR-SONG-16); an unknown or foreign beat is songs' 404 `beat_not_found`, an archived or not-ready one 409 `beat_unavailable`. songs → `mark_beat_used` on link and `get_beat_summaries` for beat chips.
- whatsapp → `enqueueImport(user_id, { source, url, title?, filename?, notify? })`; throws `YoutubeImportOffError` when YouTube import is off and 429 `rate_limited` over the upload limit.
- recordings → `get_beat_for_owner` when a take is created or its beat changes, and `mark_beat_used` on take create.
- mix → `get_beat_for_owner` for the mix's beat track.
- stems (`stems_to_beat` job) → `imports.importFromStorage(user_id, key, { title, license_note, import_source: "stems" }, ctx)`: copies the mixdown key into a temp file and runs `storeReceived`; the key stays the caller's to delete. stems → `library.findBeat` to answer `already_converted`.
- analysis (through the adapter) → `load`, `apply_ingest`, `mark_ingest_failed`, `set_analysis_status`, `apply_beat_analysis`.
- auth account deletion → `beats.delete_all_for_user(user_id)`.

## Shared vocabulary and contracts

- `SONG_MOODS` from `shared/src/contracts/songs.ts` → beat moods.
- `GENRES` from `shared/src/contracts/profile.ts` → beat genres.
- `UPLOAD_LIMITS.beat` from `shared/src/contracts/common.ts` → client shows the cap.

## Client

- `BeatPicker` studio slot (props `{ value, onChange, onClose }`), wired in `client/src/app/router.tsx` by the client lane.
- Routes `/beats` and `/beats/:beatId`.
- Shared Web Audio transport and waveform from `client/src/shared/` → detail playback with click.
- File bytes from core `/files/{file_id}` (Range, ETag).
