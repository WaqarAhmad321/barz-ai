# Beats: journeys in client call order

Each journey names the test that proves it. HTTP journeys live in `server/test/journeys/beats.test.ts`; the browser journey `E2E-BEAT-01` in `e2e/tests/e2e-beat-01-upload-to-delete.spec.ts`.

## J-BEAT-01 Upload and process

1. `POST /beats` (multipart `file`) → 201, `Location`, beat `processing`, `job`.
2. `GET /jobs/{job_id}` until `succeeded` (ingest).
3. `GET /beats/{beat_id}` → `ready`, file ids set, `analysis_status` `running` then `ready`.
4. `GET /beats/{beat_id}/analysis` → tempo, grid, key, sections.

## J-BEAT-02 Upload rejections

1. `POST /beats` with no file, a disguised file, an oversize body, over quota, a duplicate, past the hourly limit → 400 `upload_missing`, 415 `unsupported_audio_format`, 413 `file_too_large`, 413 `quota_exceeded`, 409 `duplicate_beat` (client opens `existing_beat_id`), 429.

## J-BEAT-03 Failed ingest and retry

1. Upload → job fails → `GET /beats/{id}` shows `failed` and `failure_code`.
2. `POST /beats/{id}/processing` → 202 for `ingest_failed`, 409 `not_retryable` for permanent codes.

## J-BEAT-04 Confirm the BPM and fix the one

1. `GET /beats/{id}/analysis` → candidates.
2. (Client) tap tempo, ×2 or ÷2.
3. `PATCH /beats/{id}` `{ "bpm_confirmed": 140 }` → effective BPM 140, `grid_revision` +1.
4. `GET /beats/{id}/analysis` until the new grid lands.
5. `PATCH /beats/{id}` `{ "downbeat_shift": 2 }` → grid rebuilt; takes on the beat re-time.

## J-BEAT-05 Details and tags

1. `GET /beats/tags` → the artist's custom tags for suggestions.
2. `PATCH /beats/{id}` with title, producer, licence note, moods, genres, custom tags → 200, normalised tags.

## J-BEAT-06 Browse the library

1. `GET /beats?bpm_min=135&bpm_max=145&include_half_double=true&moods=dark&sort=bpm&order=asc` → items and `next_cursor`.
2. `GET /beats?cursor=…` → the next page, no gaps or repeats.

## J-BEAT-07 Find a beat for a song

1. (Studio) open the `BeatPicker` slot.
2. `GET /songs/{song_id}/beat-matches` → ranked beats with component reasons.
3. `POST /songs/{song_id}/beat-matches/ai-rank` → AI order and reasons (or 429, 503 with the rules list kept).
4. `PATCH /songs/{song_id}` `{ "beat_id": … }` (songs).

## J-BEAT-08 Archive and delete

1. `GET /beats/{id}` → `usage`.
2. `DELETE /beats/{id}` → 409 `beat_in_use` when takes or mixes use it.
3. `PATCH /beats/{id}` `{ "archived": true }` → hidden from lists and matching.
4. `DELETE /beats/{id}` on an unused beat → 204; songs using it show no beat.

## J-BEAT-09 Account deletion

1. auth calls `beats.delete_all_for_user` → beats, files and analyses gone.

## J-BEAT-10 Import from WhatsApp (`beats.import.test.ts`)

1. whatsapp calls `enqueueImport` for an attachment, a direct link or a YouTube link → a queued `import_beat` job.
2. The job downloads, stores the file as an upload would and creates a `processing` beat with `import_source`.
3. Ingest and analysis run as in J-BEAT-01; when analysis ends, `beat_imported` goes out once (BPM null if analysis failed).
4. A failure sends `beat_import_failed` with its reason and leaves no beat or file; an ingest failure sends `processing_failed`.

## J-BEAT-11 Import and account deletion

1. A queued import for a user whose account is deleted creates nothing and sends no event.

## E2E-BEAT-01 Browser: upload to delete

Upload a generated 90 BPM click WAV → ready → detail shows about 90 → ×2 → Confirm → grid updates → tag → filter finds it → delete.
