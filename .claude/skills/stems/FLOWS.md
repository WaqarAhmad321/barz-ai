# Stems: journeys in client call order

HTTP journeys live in `server/test/journeys/stems.test.ts` (fake audio service from `stems.harness.ts` plus the analysis fakes); the flow maths in `server/src/modules/stems/flow.test.ts`. Browser journeys against the real Demucs image: `e2e/tests/e2e-stem-01-tray.spec.ts` (E2E-STEM-01 upload → progress → four stems with waveforms → mute/solo on the tray and timeline → flow study → instrumental to beat (seen in Beats) → delete; E2E-STEM-02 split a take → clean my take → the cleaned take beside the original).

## J-STEM-01 Split an upload

1. `POST /stem-splits` (multipart `file`, `title`) → 201 with `Location`, `queued`, `rights_note` and the job.
2. Jobs run → `GET /stem-splits/{id}` is `ready` with four stems and the flow study; the job succeeded.
3. Each stem and peaks file streams for the owner (200), is 404 for another artist and 401 anonymous.
4. Errors: 400 title, 400 `upload_missing`, 415 not audio, 405.

## J-STEM-02 Split a take

1. `POST /stem-splits/from-take { take_id }` on a ready take → ready split with `source.take_id` and `source.song_id`.
2. Another artist's or an unknown take 404; a processing take 409 `take_not_ready`; a take over the cap 422 `audio_too_long`.

## J-STEM-03 Instrumental → beat

1. `POST /stem-splits/{id}/beat` → 202 → the job succeeds → a beat with `import_source: "stems"`; the mixdown got drums, bass and other.
2. Again → 409 `already_converted`; after deleting the beat → 202 again. A queued split → 409 `split_not_ready`.

## J-STEM-04 Clean my take

1. Split of a take → `POST /stem-splits/{id}/cleaned-take` → a new take with `cleaned_from`, the same role, beat, lyric version and timing, "(cleaned)" in the name; the original unchanged.
2. Again → 409 `already_converted`; an upload split → 409 `take_missing`. Deleting the split leaves both takes' files.

## J-STEM-05 Limits and failures

1. A second split while one is queued → 409 `split_in_progress` (upload and take); delete while queued → 409.
2. The audio service answering `too_long` → split `failed` with `too_long`, no stem files or keys left; delete removes the uploaded source.
3. An unreachable service retries and finishes. List paging, a forged cursor 400; another artist 404 on read and delete. 10 requests an hour, then 429.
4. `STEMS_ENABLED=false` → 503 `stems_unavailable` on create; the list still answers.

## J-STEM-06 Cascades

1. Delete a split → its files 404, the beat made from it stays.
2. Delete a song → its take splits go, upload splits stay.
3. Delete the account → no splits or files left.
