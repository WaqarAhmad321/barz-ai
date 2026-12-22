# Recordings

## 1. Purpose and scope

Takes: the artist records vocals in the browser over the song's beat, or uploads takes recorded elsewhere, and every take sits on the beat at the right moment. The module owns the browser recorder (device choice, meter, count-in, click, sample-accurate capture), latency compensation and calibration, the take library per song (roles, names, best take, pinned lyric version), synced playback with the beat, the offset nudge, A/B listening and deletion. Covers PRD §4.4 and the recording half of §4.5 C ("compare different takes").

Out of scope: what is measured in a take (analysis, [analysis.md](analysis.md)), processing and mixing takes (mix), vocal effects printed into a recording, punch-in that replaces part of an existing take (a punched recording is a new take on its own bars; originals are never overwritten).

## 2. Requirements

Words: **beat time** is a position in the beat's audio, in milliseconds from its first sample. A take's **offset** (`offset_ms`) is the beat time of the take's first sample: `offset_ms = beat_anchor_ms − latency_ms + nudge_ms` (one helper, `recordings.take_offset_ms`). **Round-trip latency** is the time from the browser scheduling a sound to that sound coming back through the microphone into the same audio context.

**FR-REC-01 Pre-flight.** Before recording, the artist sees what will be used and fixes problems first. (PRD §4.4)
- Given the record screen, then it shows: the beat (the song's beat, or a picker), the microphone permission state, an input device select, a live input meter, the latency status and the headphone reminder.
- Given permission is denied, then the screen explains how to allow the microphone in the current browser and offers Try again; nothing records.
- Given no input device, then Record is disabled with "No microphone found".
- Given the song has no beat, then the artist can record a cappella (no count-in, no click, no timing analysis) or pick a beat.

**FR-REC-02 Device choice and meter.** The artist picks the input and sees its level live. (PRD §4.4)
- Given permission, then devices come from `enumerateDevices()` (labels appear only after permission) and the last choice is remembered per browser by `deviceId`; an unplugged device falls back to the default with a notice.
- Given the meter, then it shows peak and RMS in dBFS with hold, turns amber above −6 dBFS and red at −1 dBFS, and it reads "Too quiet" while the held peak is under −30 dBFS.
- Output plays to the system output; an output device select is not built yet.

**FR-REC-03 Raw capture.** The microphone is captured without the browser's voice-call processing unless the artist asks for it. (PRD §4.4)
- Given `getUserMedia` and the default settings, then the constraints ask for `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`, `channelCount: 1` (ideal) and the chosen `deviceId` (exact).
- Given the track starts, then `getSettings()` is read and stored on the take (`capture.applied`); if any of the three is on without being asked for, the screen warns "Your browser kept voice processing on; levels may pump and the sound may be thinner".
- Given the track delivers two channels, then the recorder keeps the louder channel when one is more than 30 dB quieter, else averages both.

**FR-REC-04 Headphones.** The artist is reminded that the beat must not reach the mic. (PRD §4.4)
- Given the first recording of a browser session, then a reminder asks for wired headphones and explains why (speakers leak the beat into the take; Bluetooth adds 100 ms or more of delay and, when its mic is used, drops the mic to phone quality); "Don't show again" is remembered per browser.
- Given the input or output device label contains "Bluetooth", "AirPods", "Hands-Free" or "Headset", then a persistent warning shows on the record screen.

**FR-REC-05 Record over the beat.** The artist records a take while the beat plays, with count-in, optional click and a start point. (PRD §4.4)
- Given Record, then one `AudioContext` (created on the click, `latencyHint: "interactive"`, no forced sample rate) plays the beat's sync copy, and capture starts on the same context clock.
- Given a start measure (default 1) and a count-in of 0, 1 or 2 measures, then clicks on each beat of the count-in, accented on the one, precede the start measure; the beat plays from the start measure.
- Given the click is on, then it sounds on every beat of the grid during the take, at its own volume; the count-in and click are pre-rendered into one buffer started at the same context time as the beat, so they cannot drift.
- Given the beat has no ready grid, then count-in and click are disabled with the reason.
- Given a take, the teleprompter shows the draft's bars; choosing a lyric scope is not built yet, so takes save `lyric_scope: null` (the whole version).
- Given Stop (Space or R), Esc (discard after confirm), or 10 minutes reached (warning at 9:30), then capture stops and the review opens.
- Given the device is unplugged or permission revoked mid-take, then capture stops, what was captured is kept for review, and a notice says why.
- Given recording is running, then a screen wake lock is requested where supported.

**FR-REC-06 Sample-accurate capture.** The recorded audio is tied to the beat to the sample. (PRD §4.4)
- Given capture, then an `AudioWorklet` processor on the same context receives the mic frames and reports the context frame of its first captured sample; with the frame at which the beat source started and the beat time it started from, the client computes `beat_anchor_ms`.
- Given the recording stops, then the frames are encoded on the main thread to a 24-bit PCM mono WAV at the context sample rate (a Worker is not used yet).
- Given `MediaRecorder`, then it is not used for in-app takes: it gives no timestamp on the audio context clock and records lossy audio.

**FR-REC-07 Crash-safe recording.** A take survives a crash or a failed upload. (PRD §4.4)
- Given capture, then frames are appended to IndexedDB about every second with the take's metadata and its idempotency key.
- Given the page reloads with an unsaved recording, then a banner offers Save or Discard; recoveries older than 7 days, or beyond the newest 3, are purged.
- Given IndexedDB is unavailable (private window), then recording still works in memory with a notice that a crash would lose it.

**FR-REC-08 Latency compensation.** Each take is shifted by the round-trip latency so it sits where the artist performed it. (PRD §4.4)
- Given a saved calibration for the current device pair, then `latency_ms` is the calibrated round trip and `latency_source: "calibrated"`.
- Given none, then `latency_ms` is the estimate `round(2 × outputLatency × 1000 + baseLatency × 1000)` where `outputLatency` exists, else `round(baseLatency × 1000) + 20`; `latency_source: "estimated"`, and the record screen recommends calibrating.
- Given the take, then `latency_ms` (0 to 1000) and `latency_source` are stored and never recomputed later, so analyses stay reproducible.

**FR-REC-09 Loopback calibration.** The artist measures the real round trip once per setup. (PRD §4.4)
- Given Calibrate, then the screen asks the artist to hold a headphone earcup against the mic (or turn speakers on low with headphones unplugged) and plays 10 band-limited chirps 400 ms apart through the same context; the worklet records them and the client cross-correlates each with the emitted chirp.
- Given at least 7 detections whose spread (max − min) is at most 3 ms, then the round trip is their median and the result shows with Save.
- Given fewer detections or more spread, then it fails with what to try (louder, closer, quieter room) and nothing is saved.
- Given Save, then the result is kept in `localStorage` under the key (input `deviceId`, output sink id or `default`, context sample rate, browser family) with the measurement time; it is offered again until a key part changes, and the screen suggests re-calibrating after 30 days.

**FR-REC-10 Review and save.** After recording, the artist listens with the beat and keeps or discards the take. (PRD §4.4)
- Given the review, then the take plays whole, from its first sample to its last, over the beat at its computed offset, whatever loop was left on, with the waveform drawn from the captured frames.
- Given Keep, then the client uploads the WAV (multipart `file`) with the take metadata (one `metadata` text field, JSON, at most 2 KiB, parsed with the contract) and an `Idempotency-Key`; the answer is 201 with `Location`, the take in `processing`, and its ingest `job`.
- Given the same `Idempotency-Key` again (a retry after a lost response), then the existing take is returned and no second take is created.
- Given "Keep and record again", then the take uploads in the background and a new recording starts with the same settings.
- Given the upload fails, then the take stays in IndexedDB and the review offers Retry.

**FR-REC-11 Pin the lyric version.** Each take remembers which lyrics it was recorded against. (PRD §4.4 "associate recordings with lyric versions")
- Given a take is created and the draft has bars, then the server calls `songs.snapshot_version(user_id, song_id, "take")` and stores the returned `lyric_version_id`; an empty draft stores `null`.
- Given the client sends `draft_revision` and the song's draft has changed since, then the take still pins the current draft and the response flags `lyrics_changed_during_recording: true`; the UI says so.
- Given `PATCH lyric_version_id` with another version of the same song, then recordings calls `songs.pin_version(user_id, song_id, version_id)`, the take is re-pinned and re-analysed from alignment; a version of another song is 404.

**FR-REC-12 Upload an existing take.** The artist uploads a vocal recorded elsewhere. (PRD §4.4)
- Given a verified artist and a WAV, AIFF, FLAC, MP3, M4A or MP4 audio (AAC, including Safari and phone voice-memo recordings), raw AAC, OGG, Opus or WebM (Opus, including other apps' MediaRecorder files) up to 100 MiB (core's `take` kind) and 3 seconds to 10 minutes, then 201 as in FR-REC-10 with `source: "uploaded"`, `latency_ms: 0`, `latency_source: "none"`.
- Given `timing_hint: "starts_with_beat"` (default), then `beat_anchor_ms` is 0 (a DAW export that starts with the beat).
- Given `timing_hint: "contains_beat"`, then the analysis measures where the beat sits in the take and the measured offset becomes `beat_anchor_ms` when its confidence is at least 0.8 (else the take keeps 0 and the UI asks for a nudge).
- Given `timing_hint: "no_beat"`, then `beat_id` is null and timing analysis is skipped.
- Given another type, more than 100 MiB, a full storage quota or an out-of-range duration, then 415 `unsupported_audio_format`, 413 `file_too_large`, 413 `quota_exceeded`, or the take fails ingest with `duration_out_of_range`.

**FR-REC-13 Roles, names and notes.** Each take has a role, a name and notes. (PRD §4.4)
- Given a new take, then `take_number` is the song's next number and the default name is "Take {take_number}"; `role` is `main`, `double` or `adlib` (default `main`).
- Given PATCH `name` (1 to 80), `role` or `notes` (up to 1000), then it is saved; a role change re-analyses (ad-libs are not aligned to lyrics).

**FR-REC-14 Best take.** The artist marks one best take per role in a song. (PRD §4.4)
- Given `PATCH { "is_best": true }`, then in one transaction any other best take of the same song and role is unset and this one is set.
- Given `false`, then it is unset; a song may have no best take for a role.

**FR-REC-15 Takes list.** The song's takes are listed with quick facts. (PRD §4.4 "organise recordings by song")
- Given `GET /songs/{song_id}/takes`, then items carry name, role, best flag, duration, status, source, beat, created time and an analysis summary (status, pocket, tightness, quality warnings count) from `analysis.get_analysis_summaries`.
- Given `role`, `best=true`, `beat_id` filters and `sort` in `created_at`, `name`, `duration_ms` (`order` asc or desc, default `created_at desc`), then cursor pagination applies; unknown filters are 400.

**FR-REC-16 Synced playback and waveform.** A take plays over its beat exactly where it was performed, with waveforms for both. (PRD §4.4 "play, pause, review; waveforms")
- Given a ready take, then the shared Web Audio transport decodes the take's and the beat's sync copies and starts both on one context so the take's first sample plays at beat time `offset_ms`; seeking, looping a region and per-track volume and mute keep that relation.
- Given the waveforms, then they draw from the peaks files; clicking seeks the transport; the cursor follows the transport, not a media element.
- Given a negative offset (the take starts during the count-in), then the take's lead-in plays before the beat starts.

**FR-REC-17 Offset nudge.** The artist moves a take earlier or later by ear. (PRD §4.4)
- Given the nudge panel, then −10, −1, +1, +10 ms buttons, the `[` and `]` keys (Shift for 10 ms) and a number field change `nudge_ms` live during playback; Save PATCHes `nudge_ms` (−2000 to 2000), Reset returns to 0.
- Given a saved nudge, then the take's analysis re-times (delivery stage only).
- Given the analysis suggests a nudge (possible latency error, or a measured beat in the take), then the panel shows "Apply suggested −38 ms" and applies it on click; nothing changes without the click.

**FR-REC-18 A/B listening.** The artist compares two takes of the same song by ear. (PRD §4.4 "compare vocal performances", §4.5 C)
- Given two selected takes, then the A/B view plays the beat with take A or B, switching at the same position with a 10 ms crossfade on `A`, `B` or Tab.
- Loudness matching waits for take analysis; the page says so.
- Given the takes' summaries, then they show side by side, with a link to the bar-by-bar comparison (analysis).

**FR-REC-19 Change a take's beat.** An uploaded take can be linked to the beat it was recorded on. (PRD §4.4)
- Given an uploaded take, then `PATCH beat_id` (an owned beat, or null) saves and re-analyses; a recorded take's beat cannot change (400 `beat_fixed_for_recorded_take`), because it was performed over that beat.

**FR-REC-20 Delete a take.** The artist deletes a take and everything derived from it. (PRD §4.4)
- Given a take no mix track uses (`mix.count_mixes_using_take` is 0), then `DELETE /takes/{id}` is 204, its files and analyses are removed, and recordings calls `mix.remove_take_from_mix(user_id, take_id)`, which deletes the take's cached stem renders (and any track added while the delete ran); repeating it is 204.
- Given a take a mix track uses, then 409 `take_in_mix`, and the UI says to remove it from the mix first.

**FR-REC-21 Song milestone.** After a take is created, deleted or changes role, recordings sends `songs.set_song_milestones(user_id, song_id, { has_main_take })` with whether the song still has a main take that is not failed. (PRD §5 B progress)

**FR-REC-22 Song and account deletion.** `recordings.delete_all_for_song(user_id, song_id)` and `delete_all_for_user(user_id)` remove takes, their files and (through analysis) their analyses, ignoring the mix guard. (PRD §5)

**FR-REC-23 Retry processing.** A take whose ingest failed for a transient reason can be retried. (PRD §4.4)
- Given `failure_code: "ingest_failed"`, then `POST /takes/{take_id}/processing` is 202 with a new job; other failures are 409 `not_retryable`.

**FR-REC-24 Punch in and out.** The artist records only a chosen range of bars. (PRD §4.4)
- Given punch is on with a range and a pre-roll of 0, 1 or 2 bars, then the beat starts that many bars early (bars before bar 1 are clicks only), only the audio between the points is kept, and the take stops by itself at the out point.
- Given the take, then its samples are cut one round trip after each point, with the latency measured when it stops and stored on it, so `offset_ms` is the punch-in downbeat and `duration_ms` is the range's length; `start_measure` is the first bar.
- Given Stop during the pre-roll, then nothing is kept and no review opens.
- A range is never shorter than the 3 seconds a take needs at ingest (two bars at 90 BPM). Punch is off on every visit; its range and pre-roll are remembered per browser.

**FR-REC-25 Loop recording.** The punched range repeats and each pass is its own take. (PRD §4.4)
- Given Loop, then beat and click repeat the range until Stop or 10 passes; the capture runs on without a break and is cut into passes afterwards, all with the same `offset_ms`.
- Given Stop mid-pass, then that pass is kept when it lasts at least 3 seconds or is the only one.
- Given the review, then the artist hears each pass and keeps all of them or one; each uploads with its own `Idempotency-Key`, and a failed upload leaves it and the later ones in review. The crash copy is the whole recording as one take.

**FR-REC-26 Headphone mix.** What the artist hears has its own levels and never changes the recording. (PRD §4.4)
- Given the beat, click and voice levels (−40 dB, which is off, to +6 dB), then they change the output only; the beat's level is given back when the artist leaves the page.
- Given Hear myself (off on every visit), then the microphone plays in the headphones, with an optional reverb, through a branch beside the capture; the screen says to wear headphones, how late the voice is, and that Bluetooth adds delay.

**FR-REC-27 Input gain and processing.** The artist sets the input level and sees what the browser really gives. (PRD §4.4)
- Given an input gain (−12 to +24 dB, 0 by default, remembered per browser), then it sits before the meter, the capture and the monitor, so the saved take changes by exactly that much, and the screen says so.
- Given a peak at full scale after the gain, then a clip light stays lit until it is pressed.
- Given echo cancellation, noise suppression or auto gain is switched, then the microphone is opened again with that constraint and the switch shows the value `getSettings()` reports.

**FR-REC-28 Edit a take.** The artist cuts bad parts out of a take and moves off-beat parts, and keeps the result as a new take. (PRD §4.4)
- Given a ready take, then Edit (in the take's "…" menu and on the take page) opens it over its beat as one region on the bar grid; the artist splits at the playhead, deletes, moves, trims, duplicates, mutes and levels regions, with undo and redo.
- Given an edit, then playback plays it at once; the beat doesn't restart.
- Given a cut, then a 5 ms fade closes each side; where regions overlap the one moved last is heard, with a 10 ms crossfade. A split that moved nothing changes no sound.
- Given Save as new take, then the browser renders a 24-bit mono WAV at 48 kHz and uploads it through `POST /songs/{song_id}/takes` with the original's role, beat and lyric scope and the name "<name> (edited)". A recorded take keeps its latency and capture facts, with `beat_anchor_ms` set so the file starts where the original starts, nudge included. An uploaded take's file starts with the beat (silence before the vocal). The original take is never changed; the new one pins the current lyrics and is analysed like any take.
- Given it is saved, then "Use this take" stars it on its lane.
- Given unsaved edits, then leaving the page asks first.
- Given the take's analysis timed its bars, then "Fix timing" offers the bars whose average is at least twice the analysis's tolerance off the artist's own pocket, cuts each in the quietest moment beside it and moves it back by that average, as one undoable step. Without such bars it is hidden.

## 3. Screens and interactions

Routes (client FR-UI-01): `/songs/:songId/record` (the booth and the takes panel), `/record/new` (redirects to `/record#booth`, the old record screen's address), `/record/takes/:takeId` (take detail), `/record/takes/:takeId/edit` (the take editor), `/record/ab?a=&b=` (A/B view), and analysis's `/record/takes/:takeId/analysis` and `/record/compare?a=&b=`.

**Record step: the booth** (`/songs/{song_id}/record`, a child route of the studio layout that reads the studio context; `client/src/features/recordings`; app-ui.md → Studio v2 → Record page). It records on the studio shell's transport, so there is one clock for the beat, the lanes and the capture.
- Layout: the stage (lyrics over the beat and voice waveforms) with the controls under it, beside a Takes column; on a wide window nothing scrolls but the takes. The heading (screen readers) is the Roman Urdu line from the pure `boothHeading` (`lib/booth.ts`), first match wins: no filled bars → "Pehle likho, phir record karo."; no main take that didn't fail → "<section at the start bar> record karo." ("Pehla take record karo." without one); several main takes and none starred → "Sabse acha take chuno."; no double → "Ab doubles record karo."; no ad-lib → "Ad-libs daalo."; otherwise "Awaaz pakki. Ab mix karo.".
- Stage: "Main · next is Take 4" (one past the song's highest take number) and "REC 0:12.6"; the written bars under their section names, the bar under the shell's playhead large and bold and kept in place while the list scrolls itself (never the page). Choosing a line moves the playhead to its bar and makes it the start bar. The voice waveform grows from the live microphone while recording; otherwise it is the chosen lane's starred or newest take at its beat time. During the count-in a large count (4, 3, 2, 1) shows.
- Controls: the lane (Main, Double, Ad-lib); the round record button ("Record", or "Stop recording" while recording; `R` does the same); Count-in and Click toggles; the input meter in dB, or "Use my microphone" until one is open. Record on a fresh page opens the microphone and loads the beat and the lanes' takes onto the shell transport first. An assertive live region says "Recording started" and "Recording stopped".
- Booth settings: the beat line ("Recording over “Raat Drill”", or why there is no count-in), input select, latency with Calibrate, start bar, count-in length (1 or 2 measures). The Bluetooth, voice-processing, private-browsing and no-beat notes show under the stage when they apply.
- Recording: the count-in and click are pre-rendered on the audio context; the shell transport starts the beat from the start bar at the exact context time the count-in ends (`Transport.playAt`), and the capture's beat anchor comes from that frame. While recording the take grows live in `rec` on its lane in the timeline, the transport bar's play button becomes "Stop recording" and Space stops the take; loop is switched off.
- Review: "Play over the beat" plays the new take whole (a temporary source on the shell transport at its beat time; a count-in puts its start before 0) with the beat and the other lanes, the lane's old take silent; Keep, Keep and record again, Discard. Upload progress bar; failure keeps the take with Retry. The live clip stays on the lane ("New take") until Keep or Discard.
- Recovery banner when an unsaved recording exists.
- Takes column: takes grouped by role, best take first, then newest. Each row: star (best take), name, time, duration, source, a small waveform, one line from the take's analysis (`lib/take-insight.ts`; the list polls until the analysis settles) and a menu with Open details, the lane and Delete. Compare picks two takes → Compare A/B or Compare delivery. Upload asks for the timing hint, then the file. Loading skeleton; empty "No takes yet"; error with Retry; rows say "Getting your take ready", "Waiting to check timing", "Checking timing and matching lyrics" with the time so far, or why they failed, with Retry.

**Calibration dialog.** Steps with a picture of earcup-to-mic, Start, a progress strip of 10 chirps (each tick green when found), result in ms with spread, Save or Try again, and the failure advice. Focus is trapped; Esc closes.

**Take detail** (`/songs/{song_id}/record/takes/{take_id}`). Two lanes (beat, take) with waveforms on a shared beat-time axis, measure numbers on top; transport with loop; nudge panel; details (name, role, notes, beat, lyric version with "Change", capture facts: browser, sample rate, latency and its source, voice processing state); a tab link to the take's analysis (analysis feature).

**Take editor** (`/songs/{song_id}/record/takes/{take_id}/edit`, `client/src/features/take-editor`). See app-ui.md → Studio v2 → Take editor.

**A/B view** (`/songs/{song_id}/record/ab?a=…&b=…`). One beat lane and two take lanes, A/B toggle, Match loudness, loop, per-take summary columns, "Bar-by-bar comparison" link.

Accessibility: every control has a label and a key; the meter has an `aria-live` text level every second while the check runs; colour states also carry text.

## 4. API

All under `/api/v1`; every route needs a session (anonymous is 401). Someone else's or a malformed id is 404, except DELETE, where a missing or foreign id answers 204.

| Method | Path | Purpose | Who | Success | Errors (`code`) |
|---|---|---|---|---|---|
| POST | `/songs/{song_id}/takes` | Create a take from a recorded or uploaded file (multipart `file` + `metadata` text field, `Idempotency-Key` header) | verified owner | 201 + `Location`, take with `job` (replay: 201 with the original take) | 400, 400 `upload_missing`, 403 `email_not_verified`, 404, 409 `take_limit`, 413 `file_too_large` / `quota_exceeded`, 415 `unsupported_audio_format`, 422 `idempotency_key_reused` (same key, different song), 429 `rate_limited` |
| GET | `/songs/{song_id}/takes` | List a song's takes | owner | 200 | 400, 404 |
| GET | `/takes/{take_id}` | One take | owner | 200 | 404 |
| PATCH | `/takes/{take_id}` | `name`, `role`, `notes`, `is_best`, `nudge_ms`, `lyric_version_id`, `lyric_scope`, `beat_id` (uploaded only) | owner | 200 | 400, 400 `beat_fixed_for_recorded_take`, 404 |
| POST | `/takes/{take_id}/processing` | Retry a failed ingest | owner | 202 `job` | 404, 409 `not_retryable` |
| DELETE | `/takes/{take_id}` | Delete a take | owner | 204 | 404 (malformed id), 409 `take_in_mix` |

Calibration has no endpoint: it is a property of one browser on one machine and lives there; the value used is stored on each take. Analysis of a take is served by analysis (`/takes/{take_id}/analysis`, `/takes/{take_id}/feedback`).

## 5. Data

**`takes`** (owner: recordings). Timestamps `created_at`, `updated_at`.

| Field | Type and bounds |
|---|---|
| `owner_id`, `song_id` | ObjectId, required |
| `beat_id` | ObjectId or null |
| `lyric_version_id` | ObjectId or null; `lyric_scope` `{ section_indexes: int[] ≤ 50 }` or null (whole version) |
| `source` | `recorded` \| `uploaded`; `timing_hint` `starts_with_beat` \| `contains_beat` \| `no_beat` (uploads) |
| `take_number`, `name`, `notes` | int ≥ 1; string 1–80; ≤ 1000 |
| `role`, `is_best` | `main` \| `double` \| `adlib`; boolean |
| `status`, `failure_code` | `processing` \| `ready` \| `failed`; string or null |
| `analysis_status` | `pending` \| `running` \| `ready` \| `failed` (through the analysis adapter) |
| `files` | `{ original_id, processing_id, sync_id, stream_id, peaks_id }` (as beats) |
| `duration_ms`, `original` | int; `{ format, codec, sample_rate_hz, channels, bit_depth }` |
| `timing` | `{ beat_anchor_ms: int −60000..600000, latency_ms: int 0–1000, latency_source: calibrated \| estimated \| none, nudge_ms: int −2000..2000, start_measure: int ≥ 1 \| null }` |
| `capture` | `{ browser_family, context_sample_rate_hz, input_kind: builtin \| usb \| bluetooth \| unknown, applied: { echo_cancellation, noise_suppression, auto_gain_control, channel_count }, count_in_measures, click }` or null for uploads |
| `idempotency_key` | string ≤ 64 or null |
| `cleaned_from` | take id or null: the take whose vocal stem this one is (stems' "clean my take") |

`offset_ms` is not stored; DTOs and `get_take_for_owner` add it through `take_offset_ms`. Device labels are never stored, only the coarse `input_kind`.

Indexes: `{ owner_id, song_id, created_at: -1, _id: -1 }` (list, history); `{ owner_id, created_at: -1, _id: -1 }` (dashboard recent takes and count); `{ owner_id, song_id, role, created_at: -1, _id: -1 }` (role filter); `{ song_id, take_number }` unique (numbering); `{ owner_id, song_id, role }` unique partial on `is_best: true` (one best per role); `{ owner_id, beat_id }` (beat usage, re-time on grid change); `{ owner_id, idempotency_key }` unique partial on a string key (replays).

Files (core `files`, kind `take`; each file's role is its slot in `files`): original, processing (FLAC 48 kHz mono, 24-bit for in-app takes), sync (FLAC 48 kHz 16-bit; the processing file when that is 16-bit), stream (AAC-LC 128 kbps mono MP4, previews), peaks (JSON). Rules in [analysis.md](analysis.md) FR-ANA-01.

Retention: until the artist deletes the take, the song or the account. At most 300 takes per song.

## 6. Jobs and integrations

- Create calls auth's `require_verified_user`, `songs.get_song_for_owner`, `beats.get_beat_for_owner` (when `beat_id`), core `files.receive_upload(req, "take")`, `files.check_quota`, `files.store_upload`, `songs.snapshot_version(user_id, song_id, "take", session)` inside the take's insert transaction, `songs.set_song_milestones`, `beats.mark_beat_used` (when `beat_id`), then `analysis.enqueue_ingest(user_id, { kind: "take", id })`. The `ingest_audio` job queues `analyze_take` on success.
- PATCH of `nudge_ms` calls `analysis.enqueue_take_analysis(user_id, take_id, { stages: ["delivery"] })`; of `lyric_version_id`, `lyric_scope` or `role`, stages `align` and `delivery`; of `beat_id`, all stages.
- Recordings registers its adapter with `analysis.register_audio_subject("take", adapter)`: it loads a take with its offset, beat, lyric version and scope; applies ingest results; applies a measured `beat_anchor_ms` for `contains_beat` uploads; lists take ids on a beat (for re-timing after a grid change).
- Delete calls `mix.count_mixes_using_take(user_id, take_id)`, core `files.delete_file_for_owner` per file, `analysis.delete_all_for_subject`, `mix.remove_take_from_mix(user_id, take_id)` and `songs.set_song_milestones`.
- **Functions recordings exports** (all take `user_id` first and scope by owner):
  - `get_take_for_owner(user_id, take_id)` → the take with `offset_ms` (through `take_offset_ms`), or `NotFoundError`; mix and analysis read takes through it.
  - `list_takes_for_song(user_id, song_id, { before, limit })` → at most `limit` takes strictly older than `before` (`{ at, id } | null`) in `(created_at desc, id desc)` order, each with id, name, role, duration, status and `created_at`; songs' history source contract (index `{ owner_id, song_id, created_at: -1, _id: -1 }`); mix uses it to pick the newest take per role.
  - `count_takes_for_beat(user_id, beat_id)` (beats' usage and delete guard), `count_takes_for_user(user_id)` (dashboard stats).
  - `list_recent_takes_for_user(user_id, { limit })` → the newest takes across the artist's songs (`limit` up to 20) with `take_id`, `song_id`, `name`, `role`, `duration_ms` and `created_at`, for dashboard activity (index `{ owner_id, created_at: -1, _id: -1 }`).
  - `take_offset_ms(timing)`, `delete_all_for_song(user_id, song_id)`, `delete_all_for_user(user_id)`, and the analysis adapter.
- Songs' purge job and auth's account deletion call `recordings.delete_all_for_song` and `recordings.delete_all_for_user`.

## 7. Rules and edge cases

1. **One clock.** The beat, the count-in, the click and the capture all run on one `AudioContext`; nothing timed uses `setTimeout`, media elements or `MediaRecorder`.
2. **No forced sample rate.** The context is created without `sampleRate`, so it runs at the device rate; Firefox before 148 throws when a mic stream joins a context at another rate.
3. **Sync copies only.** Timed playback decodes the FLAC sync copies, never the AAC stream copies, whose encoder priming (1024 samples from ffmpeg's AAC encoder) browsers may or may not trim.
4. **Latency sign.** A take records late by the round trip, so `latency_ms` is subtracted; a positive `nudge_ms` moves the take later.
5. **Estimates are labelled.** `outputLatency` exists in Chrome 102+, Firefox 70+ and Safari 18.4+, and under-reports on Bluetooth; `MediaTrackSettings.latency` is not used (Chrome reports a fixed value, Safari none). Estimated takes say so in the UI and in analysis.
6. **Numbering race.** Two takes created at once both read the next `take_number`; the unique index rejects one, which retries with the next number (up to 3 times).
7. **Best take race.** The transaction makes concurrent "mark best" calls end with exactly one best per role.
8. **Idempotency.** The key is scoped to the owner; the same key with another song is 422 `idempotency_key_reused`; keys are kept with the take.
9. **Draft changed mid-take.** Handled by FR-REC-11; the pin is always a real version, never a guess.
10. **Beat archived later.** A take keeps playing its beat; an archived beat is still returned by `get_beat_for_owner`.
11. **Take on a deleting beat.** `get_beat_for_owner` returns nothing for a beat being deleted, so the create answers 404 for that `beat_id`.
12. **Stereo uploads.** Ingest keeps the louder channel when the other is more than 30 dB quieter (an interface input recorded as stereo), else downmixes (FR-ANA-01).
13. **Lyric scope.** Section indexes refer to the pinned version, which never changes; indexes outside it are 400.
14. **A cappella takes** have `beat_id: null`; playback and analysis skip the beat.
15. **Background tab.** Capture and playback keep running (audio rendering is not throttled); the UI catches up when visible.

## 8. Security and limits

- Owner scoping on every query (`{ _id, owner_id }`); `song_id` in paths is checked through `songs.get_song_for_owner`.
- Uploads: verified artists only; 100 MiB; WAV, AIFF, FLAC, MP3, M4A, MP4, AAC, OGG, Opus and WebM by magic bytes; 3 seconds to 10 minutes; 60 take uploads per hour per user (429 `rate_limited`); content sniffed by magic bytes; random storage keys.
- 300 takes per song (409 `take_limit`).
- The microphone is opened only after a click on the record screen and closed (tracks stopped) when the screen unmounts or recording ends.
- Never logged: device labels, file names, names, notes, lyrics.

## 9. Verification

HTTP journeys (`server/test/journeys/recordings.test.ts`, real MongoDB, fake audio service at the process edge):
- **J-REC-01 Save a recorded take.** Owner POSTs a generated 24-bit WAV with recorded metadata and a key → 201, `processing`, job, `lyric_version_id` set via songs, song milestone `has_main_take` true → ingest runs (fake) → `ready`, files set → `analyze_take` queued. Anonymous 401; unverified 403; other user's song 404.
- **J-REC-02 Idempotent replay.** Same request and key twice → one take, both 201 with the same id; same key on another song → 422.
- **J-REC-03 Upload rejections.** No file part → 400 `upload_missing`; metadata over 2 KiB or failing the contract → 400 with `errors`; disguised text file → 415 `unsupported_audio_format`; 101 MiB → 413 `file_too_large`, no stored bytes; over quota → 413 `quota_exceeded`; 301st take → 409 `take_limit`; 61st upload in an hour → 429.
- **J-REC-04 Upload timing hints.** `starts_with_beat` → anchor 0; `contains_beat` with the fake measuring 1250 ms at 0.9 → anchor 1250; at 0.5 → anchor 0; `no_beat` → `beat_id` null.
- **J-REC-05 List and filter.** Seed takes of each role → list order, role and best filters, sorts both ways, cursors without gaps; summaries present; other user's takes never listed.
- **J-REC-06 Edit, best and nudge.** PATCH name, role, notes; mark best twice in the same role → one best; `nudge_ms` 2001 → 400; `nudge_ms` −38 → `offset_ms` changes by −38 and a delivery-only analysis job is queued; `lyric_version_id` of another version of the song → pinned through `songs.pin_version` (that version can no longer be deleted); `lyric_version_id` of another song → 404; recorded take `beat_id` → 400 `beat_fixed_for_recorded_take`.
- **J-REC-07 Draft changed during recording.** Send an old `draft_revision` → 201 with `lyrics_changed_during_recording: true`.
- **J-REC-08 Delete.** Take used by a mix track → 409 `take_in_mix`; unused → 204, files and analyses gone, `remove_take_from_mix` called (its cached stems gone), milestone recomputed (last main take gone → `has_main_take` false), again 204; other user's DELETE → 204, take untouched.
- **J-REC-09 Retry processing.** Transient ingest failure → Retry 202 → ready; permanent → 409.
- **J-REC-10 Song and account deletion.** `delete_all_for_song` and `delete_all_for_user` remove takes, files and analyses.
- **J-REC-11 Service functions.** `list_takes_for_song` pages with `before` and `limit` to the end without gaps or duplicates, two takes created in the same millisecond included; `count_takes_for_user`, `count_takes_for_beat` and `list_recent_takes_for_user` count and list only the owner's takes.

Unit tests (client, Vitest): `take_offset_ms`; `beat_anchor_ms` from frame numbers; latency estimate formula; calibration detection (synthetic chirps with a known 41 ms delay and noise → 41 ± 0.5 ms; inconsistent detections → failure); WAV encoder (header, 24-bit packing, round trip); stereo channel choice; count-in and click buffer rendering on the grid (clicks within one sample of the grid's beat times).

Browser journeys (`e2e/tests/e2e-rec-NN-<slug>.spec.ts`, Playwright with a fake microphone fed from a generated WAV of a voice-like signal on known beat positions, run on Chromium, Firefox and WebKit):
- **E2E-REC-01 Record → analyse.** Sign in → song with a ready 90 BPM beat → record screen → grant the fake mic → count-in 1 → record 8 measures → stop → review → Keep → take appears → analysis completes → delivery map shows bars with timing within 15 ms of the known positions (latency forced to a known value through the calibration path).
- **E2E-REC-02 Calibration.** A loopback fake (output routed into the fake input with a known delay) → calibration result equals the delay ± 1 ms → saved → next take uses `calibrated`.
- **E2E-REC-03 Crash recovery.** Record, reload mid-take → banner → Save → take uploaded once.
- **E2E-REC-04 Sync copies decode.** Each engine decodes a 16-bit FLAC sync copy with `decodeAudioData` and plays take and beat with a measured offset error of at most one render quantum.
- **E2E-REC-09 Take editor.** Open a take from its menu → split it in four → drag one part, nudge it → delete another, undo, redo → play → leave is stopped → save → star it; the stored file matches the original where nothing changed, carries the moved part at its new time and is silent where a part was deleted.

## 10. Open questions

- None. Desktop Chrome, Edge, Firefox and Safari are the supported recording browsers; mobile browsers can record, and the screen recommends calibration there.
