# Recordings: how it works

## What it is and who uses it

The Record tab of a song. The artist puts on headphones, picks a microphone, records takes over the song's beat in the browser, or uploads a vocal recorded elsewhere, then listens back, names takes, marks the best one per role (main, double, ad-lib) and compares two by ear. The hard part is time: a take must sit on the beat exactly where it was performed, despite the delay between the browser playing a sound and the microphone hearing it.

## The picture

```mermaid
flowchart LR
  subgraph Browser
    S[Beat sync copy] --> C((AudioContext))
    K[Count-in + click buffer] --> C
    M[Mic, raw] --> W[AudioWorklet recorder]
    C --> O[Headphones]
    W --> I[(IndexedDB chunks)] --> V[WAV encoder worker]
  end
  V -->|POST /songs/:id/takes + Idempotency-Key| R[recordings module]
  R -->|snapshot_version, pin_version, set_song_milestones| SO[songs]
  R -->|store_upload| CO[core files]
  R -->|enqueue_ingest| AN[analysis] --> AS[audio service]
```

## Walk-through

1. **Pre-flight.** The record screen asks for the microphone, lists inputs (and outputs in Chrome and Edge), shows a live meter with a level check, reminds the artist about wired headphones and shows the latency status.
2. **Recording.** One audio context plays the beat's lossless sync copy, a pre-rendered count-in and click buffer, and feeds the raw microphone into an AudioWorklet. Because everything shares one clock, the client knows which beat position was playing when the first sample was captured (`beat_anchor_ms`). Chunks go to IndexedDB every second.
3. **Latency.** The recorded voice arrives late by the round trip (output plus input delay). A one-time loopback test plays 10 chirps into the mic and measures that round trip; without it, the browser's reported latency gives a labelled estimate. The value used is stored on the take.
4. **Saving.** On Keep, a worker encodes a 24-bit WAV and uploads it with the metadata and an idempotency key. The server pins the lyric version, updates the song's milestone, stores the file and queues ingest, which makes the processing, sync, stream and peaks copies, then analysis.
5. **Listening.** The shared transport plays the beat and the take from their sync copies on one clock, at `offset_ms`. The artist can nudge the take by ear; a saved nudge re-times the analysis. The A/B view switches between two takes at the same position, loudness-matched.
6. **Uploads.** An existing vocal is uploaded with a timing hint: it starts with the beat, it has the beat audible in it (the analysis finds the offset), or it has no beat.

## Data

One collection, `takes`: song, beat, pinned lyric version and scope, source, number, name, role, best flag, status, file ids, duration, timing (`beat_anchor_ms`, `latency_ms`, `latency_source`, `nudge_ms`), capture facts and the idempotency key. Fields and indexes: `SCHEMA.md` and `docs/specs/recordings.md` §5. Calibrations live only in the browser.

## Connections

All edges: [INTERLINKING.md](INTERLINKING.md). Songs (ownership, version pin, milestones, the studio context), beats (the beat), core (uploads, files), analysis (ingest, analysis, summaries), mix (the delete guard and cleanup), auth (verified gate).

## Key decisions

- AudioWorklet capture instead of MediaRecorder (whose formats are accepted only as uploads), for a sample-accurate anchor on the beat clock and lossless audio.
- Loopback calibration is the accurate path; the estimate exists so a first take still lands close.
- Lossless sync copies for every timed playback; AAC copies only for previews.
- Every recording is a new take; nothing replaces part of an existing one.

## Rules and limits

10 minutes per take, 100 MiB per upload, 60 uploads an hour, 300 takes per song, nudge ±2000 ms, latency 0–1000 ms. Edge cases (numbering race, draft changed mid-take, stereo inputs, unplugged devices): `docs/specs/recordings.md` §7.

## Tests

HTTP journeys J-REC-01 to J-REC-11 in `server/test/journeys/recordings.test.ts` (fake audio service; a stand-in for mix's take hooks). Client unit tests for the offset maths, the beat anchor from frame numbers, the latency estimate, channel choice, the 24-bit WAV encoder, count-in and click planning, and chirp detection (a known 41 ms delay found within 1 ms). Browser journeys on Chromium with a fake microphone fed from a generated voice-like WAV: E2E-REC-01 records over a real 90 BPM beat, keeps the take, waits for real ingest, plays it and saves a nudge; E2E-REC-02 uploads two takes and opens A/B; E2E-REC-05 records in the booth onto the shell transport and the timeline. Journeys in order: [FLOWS.md](FLOWS.md).

## Where the code lives

- Server: `server/src/modules/recordings/` (`recordings.routes.ts` with its registrations, `takes.service.ts` with the analysis adapter, `takes.repository.ts`, `takes.model.ts`, `links.ts` for mix's take hooks, `index.ts`). `takeOffsetMs` lives in `shared/src/contracts/recordings.ts`, used by both sides.
- Client: `client/src/features/recordings/` (`api/recorder.ts` the engine: capture worklet loaded from `client/public/capture-processor.js`, microphone, count-in and click on one clock, chirp calibration; `api/` calls, saving, playback and decoding hooks; `lib/` capture maths, cue planning, calibration maths and store, IndexedDB crash store; `components/` the booth, teleprompter, takes panel, meter, calibration dialog, recovery banner; `lib/booth.ts` the booth heading, teleprompter lines and count-in; `routes/` the Record step (booth and takes), take page, A/B).
- Take editor: `client/src/features/take-editor/` (`lib/edit-model.ts` the regions, `lib/bounce-plan.ts` what sounds and its fades, `lib/schedule.ts` playback and render, `lib/fix-timing.ts`).
- Shared client audio: `client/src/shared/audio/` (transport, `decode.ts`, `click.ts`, the `wav.ts` encoder).
- Contract: `shared/src/contracts/recordings.ts`.
- Decisions: `docs/decisions/0006-local-disk-storage-on-a-shared-volume.md`, `0007-mongodb-backed-job-queue.md`.
