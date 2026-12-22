# Recordings: journeys in client call order

HTTP journeys live in `server/test/journeys/recordings.test.ts`; browser journeys `E2E-REC-01` to `E2E-REC-09` in `e2e/tests/e2e-rec-<nn>-<slug>.spec.ts`.

## J-REC-01 Record and save a take

1. (Client) record screen: permission, device, meter, headphone reminder, latency status.
2. (Client) Record → count-in → capture in the worklet → Stop → review over the beat.
3. `POST /songs/{song_id}/takes` (WAV, `metadata`, `Idempotency-Key`) → 201, take `processing`, `job`.
4. `GET /jobs/{job_id}` until ingest succeeds.
5. `GET /takes/{take_id}` → `ready`, file ids, `offset_ms`.
6. `GET /takes/{take_id}/analysis` → progress, then results (analysis).

## J-REC-02 Retry after a lost response

1. `POST /songs/{song_id}/takes` with key K → network drops.
2. Same request with K → 201 with the same take; no duplicate.

## J-REC-03 Upload rejections

1. `POST /songs/{song_id}/takes` with no file, bad metadata, a disguised file, oversize, over quota, the 301st take, past the hourly limit → 400 `upload_missing`, 400, 415 `unsupported_audio_format`, 413 `file_too_large`, 413 `quota_exceeded`, 409 `take_limit`, 429 `rate_limited`.

## J-REC-04 Upload an existing take

1. `POST /songs/{song_id}/takes` with `source: "uploaded"` and a `timing_hint` → 201.
2. Ingest and the signal stage run; for `contains_beat`, the measured offset becomes `beat_anchor_ms` when confident.

## J-REC-05 Browse a song's takes

1. `GET /songs/{song_id}/takes?role=main&sort=created_at&order=desc` → items with analysis summaries, `next_cursor`.

## J-REC-06 Edit, mark best, nudge

1. `PATCH /takes/{take_id}` `{ name, role, notes }` → 200.
2. `PATCH /takes/{take_id}` `{ "is_best": true }` → the previous best of that role is unset.
3. (Client) nudge by ear during playback.
4. `PATCH /takes/{take_id}` `{ "nudge_ms": -38 }` → `offset_ms` moves; delivery re-time queued.

## J-REC-07 Lyrics changed during recording

1. `POST /songs/{song_id}/takes` with an old `draft_revision` → 201 with `lyrics_changed_during_recording: true`.

## J-REC-08 Delete a take

1. `DELETE /takes/{take_id}` → 409 `take_in_mix` when `mix.count_mixes_using_take` is above 0; else 204, then `mix.remove_take_from_mix(user_id, take_id)` and the milestone recomputed.

## J-REC-09 Retry processing

1. `POST /takes/{take_id}/processing` → 202 for `ingest_failed`; 409 `not_retryable` otherwise.

## J-REC-10 Song and account deletion

1. songs purge → `recordings.delete_all_for_song`; auth → `recordings.delete_all_for_user`; takes, files and analyses gone.

## J-REC-11 Service functions for songs, dashboard and beats

1. songs history → `list_takes_for_song(user_id, song_id, { before, limit })`; dashboard → `count_takes_for_user`, `list_recent_takes_for_user`; beats → `count_takes_for_beat`. Pages end with no gaps or duplicates, and only the owner's takes count.

## E2E-REC-01 Browser: record → analyse

Sign in → song with a ready 90 BPM beat → Record tab → fake mic → count-in → 8 measures → Keep → take ready → analysis map shows bars within 15 ms of the planted positions.

## E2E-REC-02 Browser: calibration

Loopback fake with a known delay → result equals it ± 1 ms → Save → next take has `latency_source: "calibrated"`.

## E2E-REC-03 Browser: crash recovery

Record → reload mid-take → recovery banner → Save → one take uploaded.

## E2E-REC-04 Browser: sync copies

Each engine decodes a 16-bit FLAC sync copy and plays take and beat with at most one render quantum of offset error.

## E2E-REC-05 Browser: the booth on the shell transport

Sign in → song with a ready 90 BPM beat and 8 bars → Record → heading "Verse record karo." and the teleprompter → open the timeline → fake mic → one measure of count-in → the take grows in `rec` on the Main lane → stop from the transport bar → New take on the lane → Keep → the take's clip joins the Main lane as its playing take → heading "Ab doubles record karo." → Play on the transport → Mute Main and Solo Main change which lanes sound → Loop marks its section on the timeline.

## E2E-REC-06 Browser: one key records, and the take's row

Sign in → song with an analysed take → co-writer open on Write → Record: the panel stays closed and the row shows the analysis in ms → lane Double → `R` opens the mic, loads the beat and records → `R` stops → Keep → Take 2 under Double → star it → its menu moves it to Ad-lib → its menu deletes it.

## E2E-REC-09 Browser: the take editor

Sign in → song with an analysed take → its menu → Edit → `GET /takes/{id}`, the beat, its analysis and the files → split, move, nudge, delete, undo, redo, play → leaving is stopped → Save as new take → `POST /songs/{id}/takes` → Use this take → `PATCH /takes/{id}` `is_best` → the stored file is compared with the original.
