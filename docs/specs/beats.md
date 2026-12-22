# Beats

## 1. Purpose and scope

The artist's private beat library: upload instrumentals, see their detected BPM, key, grid, energy and sections, correct what the detector got wrong, tag and filter them, and find the beats that fit a song. A song points at one beat; takes are recorded over it. Covers PRD §4.6 (beat library, categories, discovery, BPM) and the beat half of §4.5 A (BPM estimation, waveforms).

Out of scope: how BPM, key, grid and sections are computed (analysis, [analysis.md](analysis.md) FR-ANA-02 to FR-ANA-06), setting a song's beat (songs owns the song's `beat_id`; beats only validates the beat), beat generation, marketplaces and sharing (PRD §9).

## 2. Requirements

Words: a **measure** is a musical bar of the beat (four beats in 4/4); a **bar** is one line of lyrics. The **effective BPM** is the confirmed BPM when the artist set one, else the detected BPM. The **grid** is the list of beat and downbeat times the analysis produces from the audio plus the artist's corrections.

**FR-BEAT-01 Upload a beat.** A verified artist uploads one audio file and gets a beat that processes in the background. (PRD §4.6)
- Given a verified artist, when they upload a WAV, AIFF, FLAC, MP3, M4A/AAC, raw AAC, OGG (Vorbis or Opus), Opus or WebM (Opus) file of at most 120 MiB (core's `beat` kind: `files.receive_upload(req, "beat")`), then the answer is 201 with `Location`, the beat has `status: "processing"`, `analysis_status: "pending"`, and the body carries the ingest `job`.
- Given a file whose magic bytes match none of the allowed types, when uploaded, then 415 `unsupported_audio_format`, and nothing is stored.
- Given a `Content-Length` over the cap, or a stream that passes it, then 413 `file_too_large` and no temp file or record remains.
- Given an artist whose storage quota would be exceeded, then 413 `quota_exceeded` (core's `check_quota`, before streaming and again before the record is written).
- Given an unverified artist, then 403 `email_not_verified` (auth's `require_verified_user`).
- Given no `title`, then the title is the file name without extension, trimmed to 120 characters, with control characters removed.

**FR-BEAT-02 Duplicate uploads.** The same file uploaded twice by the same artist does not create a second beat. (PRD §4.6)
- Given a beat whose SHA-256 (computed by core while receiving) matches the uploaded bytes, when the upload finishes, then the new file is deleted and the answer is 409 `duplicate_beat` with `existing_beat_id`; the client opens that beat.

**FR-BEAT-03 Processing state.** A beat shows whether it can be played and whether its analysis is ready. (PRD §4.6)
- Given ingest succeeds, then `status` becomes `ready`, `duration_ms` and the processing, sync, stream and peaks files are set, and beat analysis is queued.
- Given ingest fails permanently (`audio_unreadable`, `no_audio_stream`, `duration_out_of_range`), then `status: "failed"` with that `failure_code`; the UI explains it and offers delete.
- Given ingest fails after its retries for a transient reason (`ingest_failed`), when the artist presses Retry, then `POST /beats/{id}/processing` answers 202 with a new job; for a permanent failure it answers 409 `not_retryable`.
- Given a duration under 10 seconds or over 10 minutes, then the failure code is `duration_out_of_range`.

**FR-BEAT-04 Detected facts.** A ready beat shows its detected BPM with confidence and half/double candidates, key with confidence, loudness, energy curve and rough sections, all read from the latest beat analysis. (PRD §4.5 A, §4.6)
- Given a ready analysis, when the beat is read, then `bpm_detected`, `bpm_confidence`, `key_detected` (pitch_class, mode, confidence) and `duration_ms` are on the beat, and `GET /beats/{id}/analysis` (analysis) gives the full grid, candidates, energy and sections.
- Given confidence below 0.5, then the BPM shows as "about N, please confirm" and the confirm panel opens by default.

**FR-BEAT-05 Confirm or fix the BPM.** The artist confirms the detected BPM or sets another one by tapping, doubling, halving or typing. (PRD §4.6)
- Given a beat, when the artist PATCHes `bpm_confirmed` between 40 and 240 (two decimals), then it is saved, the effective BPM changes at once, `grid_revision` increases by one, and beat analysis is queued with the confirmed BPM as a hint.
- Given `bpm_confirmed: null`, then the confirmation is cleared, the effective BPM returns to the detected one, and the grid is rebuilt.
- Given tap tempo, when the artist taps at least four times, then the client shows the BPM from the median of the last 4 to 16 intervals, ignoring intervals more than 30% from the median and restarting after a 2-second gap; nothing is saved until Confirm.
- Given ×2 or ÷2, then the client doubles or halves the shown BPM, kept within 40 to 240.

**FR-BEAT-06 Fix "the one".** The artist moves the downbeat when the detector put the measure start on the wrong beat. (PRD §4.6)
- Given a ready grid, when the artist PATCHes `downbeat_shift` (0 to 3 beats), then the measures restart that many beats later, `grid_revision` increases, and beat analysis is queued; take analyses on this beat re-time (FR-ANA-16).

**FR-BEAT-07 Fix the key.** The artist sets the key when the detector is wrong. (PRD §4.6)
- Given `key_confirmed: { pitch_class, mode }` with pitch_class 0 to 11 and mode `major` or `minor`, then it becomes the effective key; `null` clears it.

**FR-BEAT-08 Edit details.** Title (1 to 120 characters), producer (up to 120), licence note (up to 500, for where the beat came from and its lease terms) and notes (up to 2000) are editable with JSON Merge Patch. (PRD §4.6)
- Given an empty title, then 400 with `errors.title`.

**FR-BEAT-09 Tags.** A beat carries up to 3 moods and 3 genres from fixed lists, and up to 10 custom tags. (PRD §4.6)
- Given moods, then they come from `SONG_MOODS` (`shared/src/contracts/songs.ts`), the list a song's brief uses, so matching compares like with like; genres come from profile's `GENRES` (`shared/src/contracts/profile.ts`). Anything else is 400 with `errors.moods` or `errors.genres`.
- Given a custom tag, then it is lower-cased, trimmed, inner whitespace collapsed to one space, and must be 2 to 30 characters of letters, digits, spaces or hyphens; duplicates in one beat collapse to one.
- Given an artist who already has 200 distinct custom tags, when a new one is added, then 400 `custom_tag_limit`.
- Given the tag editor, when the artist types, then suggestions come from their own existing custom tags (`GET /beats/tags`).

**FR-BEAT-10 Library list, filters and sort.** The artist finds beats by BPM, key, mood, genre, tag, text and status. (PRD §4.6)
- Given `bpm_min`/`bpm_max`, then beats whose effective BPM is in range match; with `include_half_double=true`, a beat also matches when its effective BPM doubled or halved is in range.
- Given `key` (pitch class) and `mode`, then beats whose effective key matches are returned.
- Given `moods`, `genres` or `tags` (comma-separated, any-of), `q` (words in title, producer or custom tags), `status`, `archived` (default `false`), `duration_min_ms`/`duration_max_ms`, then all given filters apply together.
- Given `sort` in `created_at`, `title`, `bpm`, `duration_ms`, `last_used_at` with `order` `asc` or `desc` (default `created_at desc`), then items come in that order with cursor pagination; an unknown sort or filter is 400.

**FR-BEAT-11 Beat detail.** The artist plays a beat with its waveform, grid overlay, measure numbers, sections band, energy curve and an optional click, to check the grid by ear. (PRD §4.6)
- Given a ready beat, then playback uses the sync copy (FLAC) through the shared Web Audio transport, and the click follows the grid's beat times, accenting downbeats.
- Given the beat detail, then `usage` shows how many songs, takes and mixes use it.

**FR-BEAT-12 Beat matching by rules.** For a song, the server ranks the artist's ready, unarchived beats by an explainable score. (PRD §4.6 "discover suitable beats")
- Given a song, when `GET /songs/{song_id}/beat-matches` is called, then up to 200 candidates are scored 0 to 100 and the top `limit` (default 10, max 50) are returned with the score, each component and a one-line reason per component.
- Components and weights: flow fit 30, tempo fit 15, mood fit 20, energy fit 10, genre fit 15, freshness 10 (rules 3 to 8). A component with no data scores the neutral 50 and says why.
- Given the song has no lyrics, then flow fit is neutral and the reason says "write a few bars to match on flow".

**FR-BEAT-13 Beat matching with AI.** The artist asks the AI to re-rank the top rule matches against the song's brief and lyrics. (PRD §4.6)
- Given rule matches, when `POST /songs/{song_id}/beat-matches/ai-rank` is called, then the top 20 by rules go to `ai.rank_beats(user_id, song, beats)` and the answer lists them in the AI's order with its one-line reason each, plus the rule score.
- Given the AI is unavailable or the budget is used up, then 503 `ai_unavailable` or 429 `ai_budget_exceeded`, and the rules list stays on screen.

**FR-BEAT-14 Use a beat for a song.** From matches or the library, the artist sets the song's beat. (PRD §4.6)
- Given a beat the artist owns, when the `BeatPicker` slot calls `onChange` and the studio sends `PATCH /songs/{song_id}` with `beat_id`, then songs validates it with `beats.get_beat_for_owner`, saves it and calls `beats.mark_beat_used` (FR-SONG-16; an unknown or foreign id is songs' 404 `beat_not_found`, an archived or not-ready beat songs' 409 `beat_unavailable`).
- Given `get_beat_for_owner(user_id, beat_id)`, then it returns the beat in any state except `deleting`, with `id`, `title`, `status`, `archived_at`, effective `bpm`, `bpm_confirmed`, effective `key`, `moods`, `genres`, `custom_tags`, `duration_ms` and `files`, or null, so existing songs and takes keep working with archived beats and the co-writer can read BPM, key and tags; the picker offers only ready, unarchived beats.
- Given the song already has takes recorded over another beat, then the UI warns that those takes keep their own beat.

**FR-BEAT-15 Archive.** The artist hides a beat from the library and matching without breaking songs and takes that use it. (PRD §4.6)
- Given `PATCH { "archived": true }`, then `archived_at` is set, the beat leaves default lists and matching, and existing songs, takes and mixes keep playing it; `false` restores it.

**FR-BEAT-16 Delete.** A beat no take or mix uses is deleted with its files and analyses; a beat that takes or mixes were made on is protected. (PRD §4.6)
- Given no take or mix uses the beat, when `DELETE /beats/{id}`, then 204; songs pointing at it are unlinked (`songs.clear_beat_references`), and the beat, its files and its analyses are gone; a repeat DELETE is 204.
- Given a take or a mix uses it, then 409 `beat_in_use` with `usage` counts, and the UI offers Archive instead; songs alone never block, because a song's beat is a choice, while a take was performed over the beat.

**FR-BEAT-17 Account deletion.** `beats.delete_all_for_user(user_id)` removes every beat, file and (through analysis) analysis of the artist, ignoring usage. (PRD §5)

**FR-BEAT-18 Import a beat.** An artist brings a beat in without the upload form: a WhatsApp attachment, a direct audio link or a YouTube link. The import runs as a background job, and the result goes back to the artist's WhatsApp ([whatsapp.md](whatsapp.md) FR-WA-17). The entry point is `beats.enqueueImport(user_id, { source, url, title?, filename?, notify? })`, called by whatsapp (`source` is `attachment`, `link` or `youtube`; `url` is the gateway media URL for an attachment); there is no web route.
- Given a verified artist, when `enqueueImport` runs, then an `import_beat` job is queued (deduped by user and URL) and the call returns at once. Given 30 uploads and imports in the last hour, then it throws 429 `rate_limited` (one limit shared with FR-BEAT-01).
- Given source `attachment`, then the file is fetched from the WhatsApp gateway's media URL ([whatsapp.md](whatsapp.md) §7 rule 9); given `link`, through the safe downloader; given `youtube`, through the audio service.
- Every downloaded file goes through the same path as an upload: size cap, type sniffing, quota, duplicate check, storing and queueing ingest (`storeReceived`, shared with the upload). The result is an ordinary beat with `status: "processing"` and `import_source` set; its title is the given title (a WhatsApp caption or the title the AI or keywords chose), else the video's title, else the file or link name, else "Imported beat".
- Given analysis ends, ready or failed, then one `beat_imported` event with `beat_id`, title and BPM is sent (BPM is null when analysis failed). Given ingest fails after the import, then `beat_import_failed` with reason `processing_failed`. The notice is claimed once with a single `findOneAndUpdate` on `import_notify`, so a re-run of analysis never sends a second message. Given any failure before the beat exists, then a `beat_import_failed` event carries a short reason: `not_audio`, `too_large`, `too_long`, `duplicate_beat`, `quota_exceeded`, `download_failed`, `youtube_unavailable` or `unsupported_audio_format`.
- Given a file larger than `BEAT_IMPORT_MAX_MB` (default 50), then `too_large` and nothing stays on disk.
- Given a link that is not https, whose host resolves to a private, loopback or link-local address, or whose content type is not audio, then the job fails permanently and nothing is stored.
- Given a YouTube link and `BEAT_IMPORT_YOUTUBE=false`, then `YoutubeImportOffError` is thrown before queueing. With it on, only the audio is fetched and a video over 10 minutes fails with `too_long`.
- Given a duplicate of an existing beat (same SHA-256), then `duplicate_beat`, and the event names the existing beat's title.
- Rights: every import reply tells the artist to import only beats they have the rights to use. The beat's `license_note` is "Imported from <host>" for a link or YouTube, and "Imported from WhatsApp" for an attachment, so the source stays visible.

## 3. Screens and interactions

**Beat library** (`/beats`). Cards in a grid (list view on narrow screens): title, producer, effective BPM (a check mark when confirmed, "~" when detected), key with Camelot code, duration, mood and genre chips, a mini waveform from peaks, play button. One page-level player; starting another beat stops the first.
- Loading: card skeletons. Empty: "Upload your first beat", the formats and limits, a drop zone. Error: problem `detail` with Retry. No match for filters: "No beats match", with Clear filters.
- Filters panel: BPM from and to plus "include half and double time", key and mode select, mood and genre chips, a search box that also matches custom tags, archived toggle, sort select. Filters live in the URL query so a reload keeps them.
- Beat step (`/songs/{id}/beat`, app-ui.md → Studio v2 → Beat page): the same picker, player and Tempo panel for the song's own beat; an upload there joins the song once it is ready.
- Upload: button and drag and drop over the page; several files queue, two upload at a time, each with progress, cancel and its own error (`file_too_large`, `unsupported_audio_format`, `quota_exceeded`, `duplicate_beat` → "Already in your library", with Open).
- Processing cards show a spinner, the stage ("Preparing the beat", "Waiting to find the tempo", "Finding the tempo and key") and the time so far; failed cards show the reason and Delete, plus Retry for `ingest_failed`.

**Beat detail** (`/beats/{beat_id}`). Waveform with beat lines, numbered measures and a sections band (letters A, B, C by repeat group, shaded by energy); energy curve below; transport with click toggle.
- BPM panel: detected BPM, confidence, candidate chips (for example 70 and 140) that set the field, Tap button, ×2, ÷2, number field, Confirm and Clear. Saving shows "Updating grid…" until the new analysis lands.
- "Fix the one": a select shifts the measure start by 0 to 3 beats; the measure numbers update when the grid job finishes.
- Key panel: detected key, confidence, the runner-up (often the relative major or minor), Camelot code, a select to set the key, Clear.
- Facts: duration, loudness (LUFS, true peak), sample rate and format of the original.
- Details form (title, producer, licence note, notes) and the tag editor with allowlist chips and custom tag input with suggestions.
- "Used in": songs (links), take count, mix count. Archive, Delete (disabled with the reason while in use), Re-analyse (shown when the analysis failed or is outdated).

**Beat picker** (the studio's `BeatPicker` slot, props `{ value, onChange, onClose }`, client FR-UI studio slots). The current beat card with play; "Find a beat" opens Matches: ranked list with score and component chips (for example "Flow fit 92: your 16-syllable bars run at 5.3 syllables a second at 95 BPM"), play, "Use this beat"; "Rank with AI" adds the AI order and reasons and notes that it uses the AI budget; a Library tab browses all beats with the same filters.

## 4. API

All under `/api/v1`; every route needs a session (anonymous is 401). Someone else's or a malformed id is 404.

| Method | Path | Purpose | Who | Success | Errors (`code`) |
|---|---|---|---|---|---|
| POST | `/beats` | Upload a beat (multipart `file`, optional `title` field) | verified owner | 201 + `Location`, beat with `job` | 400 `upload_missing`, 403 `email_not_verified`, 409 `duplicate_beat`, 413 `file_too_large` / `quota_exceeded`, 415 `unsupported_audio_format`, 429 `rate_limited` |
| GET | `/beats` | List with filters, sort, cursor | owner | 200 | 400 |
| GET | `/beats/tags` | The artist's custom tags with counts | owner | 200 | — |
| GET | `/beats/{beat_id}` | One beat with `usage` | owner | 200 | 404 |
| PATCH | `/beats/{beat_id}` | Details, tags, `bpm_confirmed`, `downbeat_shift`, `key_confirmed`, `archived` | owner | 200 | 400, 404, 409 `beat_not_ready` (grid fields before the first analysis) |
| POST | `/beats/{beat_id}/processing` | Retry a failed ingest | owner | 202 `job` | 404, 409 `not_retryable` |
| DELETE | `/beats/{beat_id}` | Delete an unused beat (a missing or foreign id also answers 204) | owner | 204 | 404 (malformed id), 409 `beat_in_use` |
| GET | `/songs/{song_id}/beat-matches` | Rule-ranked matches (`limit`) | owner | 200 | 400, 404 |
| POST | `/songs/{song_id}/beat-matches/ai-rank` | AI re-rank of the top 20 | owner | 200 | 404, 409 `no_candidates`, 429 `ai_budget_exceeded`, 503 `ai_unavailable` |

The beat's analysis (`GET`/`POST /beats/{beat_id}/analysis`) is served by analysis. File bytes stream from core's `/files/{file_id}` with Range.

## 5. Data

**`beats`** (owner: beats). Timestamps `created_at`, `updated_at`.

| Field | Type and bounds |
|---|---|
| `owner_id` | ObjectId, required |
| `title` | string 1–120; `producer` ≤ 120; `license_note` ≤ 500; `notes` ≤ 2000 |
| `status` | `processing` \| `ready` \| `failed` \| `deleting`; `failure_code` string or null |
| `analysis_status` | `pending` \| `running` \| `ready` \| `failed` (written through the analysis adapter) |
| `files` | `{ original_id, processing_id, sync_id, stream_id, peaks_id }`, file ids (all but the original null until ingest; `sync_id` equals `processing_id` when the processing copy is 16-bit) |
| `content_sha256` | 64-hex |
| `duration_ms`, `original` | int; `{ format, codec, sample_rate_hz, channels, bit_depth \| null }` |
| `bpm_detected`, `bpm_confidence`, `bpm_confirmed`, `bpm` | number 40–240 or null; 0–1; 40–240 or null; effective BPM (denormalised for filter and sort) |
| `key_detected`, `key_confirmed`, `key` | `{ pitch_class 0–11, mode, confidence? }` or null; effective key |
| `downbeat_shift`, `grid_revision` | int 0–3; int ≥ 0 |
| `energy_mean` | number 0–1 or null (for matching) |
| `moods`, `genres` | ≤ 3 each, allowlisted; `custom_tags` ≤ 10 strings 2–30 |
| `import_source` | `upload` (default), `attachment`, `link`, `youtube` or `stems` (an instrumental from a stem split, through `importFromStorage`) |
| `archived_at`, `last_used_at` | Date or null; `last_used_at` is set by `mark_beat_used` |

Indexes: `{ owner_id, archived_at, created_at: -1, _id: -1 }` (default list); `{ owner_id, bpm, _id }` (BPM range and sort); `{ owner_id, title, _id }` with case-insensitive collation (title sort); `{ owner_id, duration_ms, _id }`; `{ owner_id, last_used_at: -1, _id: -1 }`; `{ owner_id, moods }`, `{ owner_id, genres }`, `{ owner_id, custom_tags }` (multikey filters and the tags list); `{ owner_id, content_sha256 }` unique (duplicates); `{ owner_id, title: "text", producer: "text", custom_tags: "text" }` (search, always with the owner equality).

Files (core `files`, kind `beat`; the role of each file is its slot in `files` above): original (as uploaded), processing (FLAC 48 kHz, original channels up to stereo, 24-bit when the source is 24-bit or float PCM, else 16-bit; read only by the audio service), sync (FLAC 48 kHz 16-bit, the browser's copy for anything timed; the same file as the processing copy when that is 16-bit), stream (AAC-LC 192 kbps in MP4, fast start, previews only), peaks (JSON). All count against the quota. The rules for these copies live in [analysis.md](analysis.md) FR-ANA-01.

Retention: a beat lives until the artist deletes it or their account. Delete removes its files and calls `analysis.delete_all_for_subject` for its analyses.

## 6. Jobs and integrations

- Upload calls `analysis.enqueue_ingest(user_id, { kind: "beat", id })`. The `ingest_audio` job (analysis) writes the derived files, then calls the beats adapter `apply_ingest` and queues `analyze_beat`.
- `analyze_beat` (analysis) runs on upload, on `bpm_confirmed`, `downbeat_shift` changes and on re-run; it reads the beat's hints at job start, so queued changes collapse into one run. On success the adapter `apply_beat_analysis` writes `bpm_detected`, `bpm_confidence`, `key_detected`, `energy_mean`, `analysis_status`.
- Beats registers its adapter with `analysis.register_audio_subject("beat", adapter)` at startup; the adapter loads the beat for a job, applies ingest and analysis summaries, and marks failures. Analysis never imports beats.
- Upload uses core `files.receive_upload(req, "beat")`, `files.check_quota` and `files.store_upload`; auth's `require_verified_user` guards the route.
- Matching calls `songs.get_song_for_owner` (brief), `songs.get_draft`, the lyric engine's `analyzeLyrics(draft)` (from `deps.engine`), `analysis.get_delivery_profile(user_id)`, `profile.get_profile(user_id)` (genres), `songs.count_songs_by_beat(user_id, beat_ids)` (freshness), and for AI ranking `ai.rank_beats`.
- Usage and delete call `recordings.count_takes_for_beat(user_id, beat_id)`, `mix.count_mixes_using_beat(user_id, beat_id)`, `songs.count_songs_by_beat(user_id, [beat_id])` and, on delete, `songs.clear_beat_references(user_id, beat_id)` and `analysis.delete_all_for_subject`.
- **Import** (FR-BEAT-18). `import_beat` (owner beats; concurrency 1, timeout 10 minutes, 3 attempts; [core.md](core.md) §6.3) takes `{ source, url, title, filename, notify }` and is deleted on success. It downloads (attachment: the gateway media URL; link: core's safe downloader, FR-CORE-27; youtube: the audio service's `POST /v1/import/youtube`, which writes the audio to a storage key and returns its duration), calls `storeReceived`, and queues `send_integration_event` through `core.events.enqueue` for `beat_import_failed` on a download or store failure, and for the events above once the beat's analysis ends, when `notify` is `whatsapp`. An attachment with `WHATSAPP_MEDIA_ORIGIN` unset fails with `download_failed`. A retry never creates a second beat: the job's dedupe key (user and URL hash) holds, and an attempt after the first that finds a beat with the same hash and `import_source` returns it. Permanent failures (private address, not audio, too large, too long, duplicate) do not retry; network errors and an audio service that is busy do.
- **Audio service, import endpoint** (owner beats, internal, under the audio service's `/v1/` and the `X-Audio-Token` header). `POST /v1/import/youtube` takes `{ url, output_key, max_duration_s }` and answers `{ duration_s, title }`, or a problem with `code` `invalid_request` (400, a host other than YouTube's), `invalid_storage_key` (a key that is not a `beat` key), `too_long` (422, checked from metadata before the download), `not_audio` (422) or `youtube_unavailable` (502). The server copies the output key into a temp file and always deletes the key. It runs yt-dlp (pinned in the audio image), audio only, refuses hosts other than YouTube's, stops at `max_duration_s` (600) and writes the file to `output_key` on the shared volume. The server calls it only when `BEAT_IMPORT_YOUTUBE` is on.
- **Functions beats exports** (all take `user_id` first and scope by owner): `get_beat_for_owner(user_id, beat_id)` (FR-BEAT-14); `get_beat_summaries(user_id, beat_ids)` → map of id to `{ id, title, bpm, key, status, archived_at }`, leaving out deleting and missing beats (songs' detail and list); `mark_beat_used(user_id, beat_id)` (songs on link, recordings on take create); `delete_all_for_user(user_id)`; and the analysis adapter registered with `register_audio_subject`.

## 7. Rules and edge cases

1. **Magic bytes decide the type.** Core's sniffer checks the bytes against the `beat` allowlist (`wav`, `aif`, `flac`, `mp3`, `m4a`, `aac`, `ogg`, `opus`, `webm`); the file name and the client MIME type are ignored. A file can pass the sniff and still fail ingest (`no_audio_stream` for a video-only MP4, `audio_unreadable` for a truncated file).
2. **Effective values.** `bpm` and `key` are recomputed in the same update that changes the detected or confirmed value, through one function (`beats.service.effective_values`).
3. **Flow fit.** Median written syllables per non-empty bar `s` from `analyzeLyrics`; at effective BPM `b`, one bar per measure gives a rate `r = s × b / 240` syllables per second, and a half-time reading gives `r / 2`; the better of the two is scored. The target band is 4.0 to 6.0 syllables per second; the artist's delivered rate from `get_delivery_profile` (median ± 1) replaces it once take analysis exists. Inside the band scores 100, falling linearly to 0 at 2 syllables per second outside it. The reason names the numbers.
4. **Tempo fit.** The brief's `bpm_min`/`bpm_max`: 100 when the effective BPM, its half or its double is inside, falling linearly to 0 at 15 BPM outside; no range is neutral.
5. **Mood fit.** Share of the brief's moods found in the beat's moods (both `SONG_MOODS`), 0 to 100; no brief mood or no beat mood is neutral.
6. **Energy fit.** The brief's moods set a target energy (aggressive, hype: 0.8; motivational, dark, playful, experimental, storytelling: 0.55; introspective, emotional, romantic, melancholic, chill: 0.3; several moods average) compared with `energy_mean`; distance 0 scores 100, distance 0.5 scores 0.
7. **Genre fit.** 100 when a beat genre is in the profile's genres, 0 when both have genres and none overlap, else neutral.
8. **Freshness.** 100 for a beat no other song uses, 40 when one other song uses it, 0 for more.
9. **Ties.** Equal scores order by `created_at` descending, then `_id`.
10. **Confirm while analysing.** A PATCH during a running `analyze_beat` saves at once; the running job finishes, and one more queued job applies the new hints.
11. **Grid fields before analysis.** `bpm_confirmed`, `downbeat_shift` and `key_confirmed` on a beat without a ready analysis answer 409 `beat_not_ready`, because there is no grid to correct yet.
12. **Delete race.** Delete sets `status: "deleting"` first, so `get_beat_for_owner` stops returning it to new takes and songs; then it counts takes and mixes; if any, it restores the previous status and answers 409; else it clears song references, deletes files and analyses, then the document.
13. **Half and double time.** BPM labels follow the beat's common name (a trap beat with a half-time feel is labelled near 140, not 70) and land in the rap range, 60 to 160 BPM, whenever the half or double reading is plausible (a 100 BPM beat driven by hard eighths is labelled 100, not 200), with the grid and bar numbers built at that tempo; the analysis gives both candidates, and the artist's confirmation always wins.
14. **Archived beats** stay valid for existing songs, takes and mixes and for recording on songs that already use them; they are excluded from lists (unless `archived=true`), matching and the song beat picker.
15. **Upload interrupted.** A client disconnect mid-stream deletes the partial file and creates no beat.
16. **Account deletion** runs `delete_all_for_user` without the usage guard.

## 8. Security and limits

- Every query filters by `owner_id` in the same query; repositories take `{ _id, owner_id }`.
- Uploads: verified artists only; 120 MiB; 10 seconds to 10 minutes; 30 uploads per hour per user (429 `rate_limited` with rate-limit headers); stored under random keys; content sniffed, never trusted by name.
- AI ranking: 20 calls per hour per user plus the AI daily budget; the AI receives titles, tags, BPM, key, energy and section summaries, the brief and at most 32 bars of lyrics; never audio, file names or keys.
- Imports: direct links are https only; the host is resolved, every address is checked (no private, loopback, link-local or unique-local range), and the checked address is the one connected to; at most 3 redirects, each checked again; the response must have an `audio/*` content type; the body is cut at `BEAT_IMPORT_MAX_MB` MiB (default 50, at most 120) and the whole fetch at 120 seconds. YouTube hosts are `youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com` and `youtu.be`. Attachments are fetched only from `WHATSAPP_MEDIA_ORIGIN`.
- Never logged for imports: URLs, hosts and file names.
- Bounds: 200 candidates scored per match request; 10 custom tags per beat; 200 distinct custom tags per artist; `limit` ≤ 100 on lists, ≤ 50 on matches.
- Never logged: file names, titles, licence notes, notes, lyrics.

## 9. Verification

HTTP journeys (`server/test/journeys/beats.test.ts`, real MongoDB, fake audio service and fake AI at the process edge):
- **J-BEAT-01 Upload and process.** Owner uploads a WAV → 201 with job → job runs against the fake audio service → GET shows `ready`, files set → analysis lands → `bpm_detected` set. Anonymous 401; unverified 403; other user GET 404.
- **J-BEAT-02 Upload rejections.** No file part → 400 `upload_missing`; text file renamed `.mp3` → 415 `unsupported_audio_format`; a 121 MiB body → 413 `file_too_large` and no file left in storage; over quota → 413 `quota_exceeded`; the same WAV twice → 409 `duplicate_beat` with `existing_beat_id`; 31st upload in an hour → 429.
- **J-BEAT-03 Failed ingest and retry.** Fake audio answers `audio_unreadable` → `failed`, Retry 409 `not_retryable`; fake answers busy until retries run out → `ingest_failed`, Retry 202 → `ready`.
- **J-BEAT-04 Confirm BPM and fix the one.** PATCH before analysis → 409 `beat_not_ready`; after analysis PATCH `bpm_confirmed: 140` → effective 140, `grid_revision` +1, `analyze_beat` queued with the hint; PATCH `downbeat_shift: 2` → queued; `null` clears; 39 and 241 → 400; other user → 404.
- **J-BEAT-05 Details and tags.** PATCH title, producer, moods, genres, custom tags (normalisation checked); unknown mood → 400; eleventh custom tag → 400; 201st distinct tag → 400 `custom_tag_limit`; `GET /beats/tags` lists counts.
- **J-BEAT-06 List, filter, sort.** Seed beats across BPMs, keys and tags; check each filter alone and combined, `include_half_double`, each sort both ways, cursor paging without duplicates or gaps, unknown sort → 400, archived hidden by default; other user's beats never appear.
- **J-BEAT-07 Matching.** Song with lyrics, brief moods and a BPM range → GET matches ordered by the documented score with component reasons; a beat at half the brief's range scores full tempo fit; song without lyrics → neutral flow fit; POST ai-rank → fake AI order and reasons; fake AI over budget → 429; fake AI down → 503; other user's song → 404.
- **J-BEAT-08 Archive and delete.** Beat with a take → DELETE 409 `beat_in_use` with counts; beat used only by a song → DELETE 204 and the song shows no beat; archive → hidden from list and matching, still readable by id; unused beat → DELETE 204, files and analyses gone, DELETE again 204; other user GET or PATCH → 404, other user DELETE → 204 with the beat untouched.
- **J-BEAT-09 Account deletion.** `delete_all_for_user` removes beats, files and analyses even when in use.

- **J-BEAT-10 Import** (`server/test/journeys/beats.import.test.ts`). With the fake downloader, fake audio service and fake event sink: an attachment, a direct link and a YouTube link each create a processing beat, then `beat_imported` (title, BPM) reaches the sink once the beat is ready. Failures: a private IP, `http://`, a name that resolves to 127.0.0.1, a redirect to a private address, a text/html response, a file over `BEAT_IMPORT_MAX_MB`, a video over 10 minutes, a duplicate, over quota → each a `beat_import_failed` with its reason and no file or beat left; the switch off → refused at queueing; the 31st upload or import in an hour → 429; a retried job makes one beat; an analysis re-run sends no second notice; analysis that fails still sends `beat_imported` with BPM null; an ingest failure sends `processing_failed`.
- **J-BEAT-11 Import and account deletion** (same file). A queued import for a user whose account is deleted creates nothing and sends no event.

Audio service tests (`audio/tests/import/test_youtube.py`, pytest, yt-dlp mocked): a normal video writes the file and returns duration and title; a video over `max_duration_s` is refused before download; a non-YouTube host is refused; an output key outside the storage root is refused; a yt-dlp error becomes `youtube_unavailable`; a missing token is 401.

Unit tests: the address checker (private, loopback, link-local, unique-local and IPv4-mapped IPv6 ranges), the YouTube host list, the content-type check; tag normalisation; effective values; each matching component and the weighted total; tap-tempo median and outlier rules (client, Vitest).

Browser journeys: **E2E-BEAT-02** on a song's Beat step, upload a beat, which joins the song when ready → play it → confirm its tempo → the rail names it → remove it. **E2E-BEAT-01** (`e2e/tests/e2e-beat-01-library.spec.ts`) upload a generated 90 BPM click WAV → wait for ready → detail shows about 90 → tap ×2 → Confirm 180 → grid updates → tag it → filter by tag finds it → delete it.

Audio accuracy for BPM, key and grid is proven in analysis ([analysis.md](analysis.md) §9).

## 10. Open questions

- None. Moods and genres reuse the song and profile lists so matching compares the same words; a beat-only vocabulary would need a mapping and would drift.
