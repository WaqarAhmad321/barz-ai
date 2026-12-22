# Stems (STEM)

## 1. Purpose and scope

An artist splits a song into four stems (vocals, drums, bass, other) and uses them in the studio:

- **Split any upload.** Upload any song and keep the four stems as a "split" in the library.
- **Instrumental → beat library.** Sum drums, bass and other into one file and add it to the beat library through the normal beat pipeline (ingest, BPM, key).
- **Clean my take.** Split a take that has beat bleed, keep the vocal stem and save it as a new take on the same song. The original take stays as it was.
- **Acapella → flow study.** Run the existing analysis on the vocal stem and show the tempo, syllables per beat and pocket for that track.

The engine is Demucs `htdemucs`, one split at a time (ADR 0015). It runs on a Modal GPU when one is configured, and otherwise, or when the GPU fails, on the CPU in the audio service (ADR 0016).

The 4-stem player (mute, solo, volume on the shared transport) is the Stems page of Studio v2: `docs/design/app-ui.md` → Studio v2 → Stems page.

## 2. Requirements

**FR-STEM-01 Split an upload.** A verified artist uploads any audio file to split.
- Given a multipart `file` (the beat upload formats and its 120 MiB cap) and an optional `title` (1 to 120 characters; defaults to the file name), when they POST `/stem-splits`, then 201 with `Location`, the split (`status: "queued"`, `source.kind: "upload"`) and its `job`.
- The response carries `rights_note`: "Only split songs you have the rights to use. Stems from other people's music are for private practice." The UI shows it beside the upload button and on every split.
- The uploaded file is stored as the split's `source.file_id` (kind `stem`), so the split can be re-run after a failure.

**FR-STEM-02 Split a take ("clean my take" input).** Given one of the artist's takes that is `ready`, when they POST `/stem-splits/from-take` with `{ "take_id" }`, then 201 with the split (`source.kind: "take"`, `source.take_id`, `source.song_id`) and its job. The take's original file is the input; no copy is made.
- A take that is not `ready` is 409 `take_not_ready`. Someone else's take, or an unknown id, is 404.

**FR-STEM-03 The split job.** `split_stems` asks the audio service for the four stems.
- Each stem is stored as a 48 kHz, 16-bit stereo FLAC file and a peaks JSON (100 peaks a second), both of kind `stem`, owned by the artist, streamed through `/files/{file_id}` (owner only, Range).
- When it succeeds the split is `ready` with `duration_ms` and `stems`: one entry per name (`vocals`, `drums`, `bass`, `other`) with `file_id`, `peaks_file_id` and `duration_ms`.
- When the input is longer than `STEMS_MAX_SECONDS` (default 360) or shorter than one second, the split is `failed` with `failure_code` `too_long` or `duration_out_of_range` and no stems are kept.
- When the input can't be decoded, `failure_code` is `audio_unreadable` or `unsupported_audio_format`. When storing the stems would pass the storage quota, `quota_exceeded`. Anything else is `split_failed`.
- A busy audio service defers the job (no failure); an unreachable one retries up to 3 attempts, then `split_failed`.
- **GPU first, CPU as the fallback.** With `STEMS_REMOTE_URL`, `STEMS_REMOTE_TOKEN_ID` and `STEMS_REMOTE_TOKEN_SECRET` set on the audio service, the model runs on the GPU splitter and the stems have the same names, length, sample rate and format as a CPU split. When the GPU call times out, is refused, fails or answers something unusable, the audio service logs `stems_remote_failed` with the reason and splits on the CPU in the same call; the artist sees only a slower split. With none of the three set, every split runs on the CPU.
- A retry never leaves stem files behind: the job allocates fresh keys each attempt and deletes every written key when an attempt fails.

**FR-STEM-04 Flow study on the vocal stem.** After the stems are stored, the same job runs the analysis the takes use:
- `/v1/analyze/beat` on the drums stem gives the tempo and beat grid; if it can't (the service refuses, or the drums stem is quieter than −50 LUFS: a split with no drums), the vocal stem's own tempo estimate is used and `flow.tempo_source` says `vocals`. A drums tempo outside 60–160 BPM is read as double or half time: above 160 it is halved (every other beat of the grid kept), below 60 it is doubled (a beat added halfway between each pair), until it fits; an isolated drums stem often carries only the off-beat hats or only the backbeat.
- `/v1/analyze/take/signal` on the vocal stem gives the syllable nuclei.
- The split's `flow` is `{ status, tempo_source, bpm, syllable_count, syllables_per_beat, pocket_ms, tightness_ms }`: syllables per beat over the vocal's active span, and the median offset (pocket) and median absolute spread (tightness) of syllable onsets from the nearest sixteenth note.
- A flow study failure never fails the split: `flow.status` is `failed` and the stems stay.

**FR-STEM-05 List, read and delete.** `GET /stem-splits` lists the artist's splits newest first with cursor paging (`limit` 1 to 100, default 20). `GET /stem-splits/{split_id}` returns one. `DELETE /stem-splits/{split_id}` removes the split and its stem, peaks and uploaded source files (204, idempotent: a second delete is 404 like any unknown id). A queued or running split answers 409 `split_in_progress`. Beats and takes made from a split are not touched.

**FR-STEM-06 Instrumental → beat.** Given a `ready` split, when the artist POSTs `/stem-splits/{split_id}/beat` (optional `{ "title" }`), then 202 with the `stems_to_beat` job.
- The job asks the audio service to sum drums, bass and other (peak kept under −1 dBFS), then creates a beat through beats' own store path (`importFromStorage`, which shares `storeReceived` with the upload form) with `import_source: "stems"`, `license_note: "Made from stems; only use music you have the rights to."` and the title (default "<split title> (instrumental)"). The beat goes through ingest and analysis like any upload.
- The split's `beat_id` is set when the job succeeds. Asking again while `beat_id` points at a beat that still exists is 409 `already_converted`; a duplicate of an existing beat ends the job with `duplicate_beat`. Once that beat is deleted the split reads `beat_id: null` and the instrumental can be made again.
- A split that isn't `ready` is 409 `split_not_ready`.

**FR-STEM-07 Clean my take.** Given a `ready` split whose source is a take that still exists, when the artist POSTs `/stem-splits/{split_id}/cleaned-take`, then 202 with the `clean_take` job.
- The job copies the vocal stem into a new take on the same song: same role, beat, lyric version and timing as the original, name "<original name> (cleaned)", `cleaned_from: <original take id>`, `source` as the original. It queues ingest and analysis for the new take. The original take is unchanged.
- The split's `cleaned_take_id` is set when the job succeeds. Asking again while that take still exists is 409 `already_converted`; once it is deleted the split reads `cleaned_take_id: null` and the take can be cleaned again.
- A split from an upload, or whose take was deleted, is 409 `take_missing`. The take limit (300 a song) applies (409 `take_limit`).

**FR-STEM-08 Limits.**
- One split job per artist at a time: a second split while one is queued or running is 409 `split_in_progress`.
- At most 50 splits per artist (409 `split_limit_reached`).
- 10 split requests an hour per artist (429 `rate_limited`), counted under policy `stem_split`.
- A take longer than `STEMS_MAX_SECONDS` is refused before queueing: 422 `audio_too_long`. An upload's length is only known once decoded, so an over-long upload fails in the job (FR-STEM-03).
- Every stored file counts toward the artist's storage quota (413 `quota_exceeded` on the upload).
- With `STEMS_ENABLED=false`, every create, beat and cleaned-take request answers 503 `stems_unavailable`; list, read, delete and streaming still work.

**FR-STEM-09 Cascades.** Account deletion removes the artist's splits (core then removes their files). Song deletion removes the splits made from that song's takes and their files.

## 3. Screens and interactions

The Stems step of the studio (`docs/design/app-ui.md` → Studio v2 → Stems page): upload or pick a take, progress by stage with elapsed time, the four stems on the shell transport and timeline, the three actions, the list of splits. Browser journeys: `e2e/tests/e2e-stem-01-tray.spec.ts` (E2E-STEM-01 split, play, mute/solo, beat, flow, delete; E2E-STEM-02 clean my take).

## 4. API

All under `/api/v1`, verified session, Origin check on writes. Shapes are the Zod contracts in `shared/src/contracts/stems.ts`.

| Method and path | Does | Success |
|---|---|---|
| `POST /stem-splits` (multipart `file`, `title`) | Split an upload | 201 `StemSplitCreated` |
| `POST /stem-splits/from-take` `{ take_id }` | Split a take | 201 `StemSplitCreated` |
| `GET /stem-splits?limit&cursor` | List | 200 `StemSplitPage` |
| `GET /stem-splits/{split_id}` | Read | 200 `StemSplit` |
| `DELETE /stem-splits/{split_id}` | Delete with files | 204 |
| `POST /stem-splits/{split_id}/beat` `{ title? }` | Instrumental → beat | 202 `{ job }` |
| `POST /stem-splits/{split_id}/cleaned-take` | Clean my take | 202 `{ job }` |

`StemSplit`: `id`, `title`, `status` (`queued`, `running`, `ready`, `failed`), `failure_code`, `source` (`kind`, `file_id`, `take_id`, `song_id`), `duration_ms`, `stems` (`vocals`, `drums`, `bass`, `other`, each `{ file_id, peaks_file_id, duration_ms }`, or null until ready), `flow` (FR-STEM-04, or null until ready), `beat_id`, `cleaned_take_id`, `rights_note`, `created_at`, `updated_at`.

Job progress is polled at `/jobs/{job_id}` or through the split's `status`.

## 5. Data

`stem_splits` (owner: stems): `owner_id`, `title`, `status`, `failure_code`, `source { kind, file_id, take_id, song_id }`, `duration_ms`, `stems` (null or the four entries), `flow` (null or the summary), `beat_id`, `cleaned_take_id`, `job_id` (the `split_stems` job, written in the same transaction), `created_at`, `updated_at`. Indexes: `{ owner_id, created_at: -1, _id: -1 }` (list), `{ owner_id, status }` (in-progress check), `{ owner_id, "source.song_id" }` (song purge).

`takes` gains `cleaned_from` (take id or null). `beats.import_source` gains `stems`. `files.kind` gains `stem`.

## 6. Jobs and integrations

| Job | Concurrency | Timeout | Attempts | Does |
|---|---|---|---|---|
| `split_stems` | 1 | 20 min | 3 | `/v1/stems/split`, store files, flow study |
| `stems_to_beat` | 1 | 5 min | 3 | `/v1/stems/mixdown`, beats store |
| `clean_take` | 1 | 5 min | 3 | copy the vocal stem into a new take |

Audio service (internal, `X-Audio-Token`):
- `POST /v1/stems/split` `{ input_key, max_duration_s, outputs: { <stem>: { audio, peaks } } }` → `{ model, duration_ms, sample_rate, stems: { <stem>: { audio, peaks } } }`. Outputs must be `stem` keys. 422 `too_long` or `duration_out_of_range` before the model runs; 503 `busy` while the worker's analysis slot is taken or, for a split on the CPU, another large call holds the host memory lock.
- The GPU splitter (`audio/modal_app/stems.py`, external, a Modal proxy token in `Modal-Key` and `Modal-Secret`): `POST /separate` takes a 44.1 kHz stereo FLAC and its `X-Audio-Scale`, and answers one 8-channel FLAC with `X-Audio-Scale` and `X-Stems` (the stem names in channel order). `GET /health` answers `{ model, device }`. The GPU call gets at most 240 s, less when the caller's deadline would leave no room for a CPU split, and at least 60 s.
- `POST /v1/stems/mixdown` `{ input_keys (1 to 4), output_key }` → `{ output, duration_ms, gain_db }`. Inputs must share a sample rate and channel count.

## 7. Rules and edge cases

- Stems never overwrite the source (L-GLOBAL-23): every output is a new key.
- A split from a take keeps the take's time origin: Demucs returns the same length as its input, so the cleaned take copies the original's timing and lines up with the beat without a new calibration.
- Deleting the source take later leaves the split and its stems; only "clean my take" needs the take and answers 409 `take_missing`.
- A split still `queued` or `running` whose job has failed or been cancelled (a timeout on its last attempt) is marked `failed` with `split_failed` the next time it is read or a new split is asked for, so it never blocks the artist.
- The cleaned take gets its own copy of the vocal stem (a `take` file), so deleting the split leaves it playable.

## 8. Security and limits

Owner scoping on every query (`{ _id, owner_id }`); someone else's split, take or file is 404. Uploads are sniffed by magic bytes and capped. The rights note is part of every split response. Demucs weights are baked into the audio image and the GPU image; nothing is downloaded at run time. With the GPU splitter on, the song is sent to Modal over HTTPS for the split; the splitter stores nothing and Modal refuses calls without the proxy token.

## 9. Verification

Server journeys (`server/test/journeys/stems.test.ts`) on the fake audio service:

- **J-STEM-01 Split an upload.** Upload → 201, `queued`, rights note → run jobs → `ready`, four stems and flow → each stem and peaks file streams for the owner (200), is 404 for another artist and 401 anonymous.
- **J-STEM-02 Split a take.** Ready take → from-take → ready split with `source.take_id`; another artist's take 404; a processing take 409 `take_not_ready`; a take over the cap 422 `audio_too_long`.
- **J-STEM-03 Instrumental → beat.** Ready split → `/beat` 202 → job succeeds → a beat with `import_source: "stems"` exists, the mixdown got drums, bass and other; again → 409 `already_converted`; a queued split → 409 `split_not_ready`.
- **J-STEM-04 Clean my take.** Split of a take → `/cleaned-take` → a new take with `cleaned_from`, same role, the original unchanged; an upload split → 409 `take_missing`.
- **J-STEM-05 Limits and failures.** Second split while one is queued → 409 `split_in_progress`; the audio service answering `too_long` → split `failed` with `too_long` and no stem files left; `STEMS_ENABLED=false` → 503 `stems_unavailable`; list paging; another artist's split 404 on read, delete, beat and cleaned-take.
- **J-STEM-06 Cascades.** Delete split → files gone (404 on stream), beat kept; song purge removes its take splits; account deletion removes all splits.

Audio tests (`audio/tests/stems/`) use a stub separator: four stems at 48 kHz with peaks, mono input doubled, the cap refused before the model, only `stem` output keys, busy, token, mixdown sum and ceiling, mismatched inputs. `test_remote.py` runs the GPU splitter's own HTTP service on a local port (never Modal): the same stems as a CPU split, the redirect after 150 s, a fallback on a refused token, an HTTP error, a wrong answer, an unreachable host and a timeout, and the memory lock taken only for a CPU split.

## 10. Open questions

- The 1 GB production VM can't run Demucs; production sets `STEMS_ENABLED=false` until the VM grows: the GPU splitter needs the CPU path as its fallback (ADR 0016).
- The GPU splitter hasn't run on Modal yet: its speed, its cold start and the answer Modal gives when the budget is used up are unmeasured.
