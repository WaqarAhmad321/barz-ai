---
name: recordings
description: BARZ AI takes. Browser recorder over the beat (AudioWorklet capture, count-in, click, device choice, meter), latency estimate and loopback calibration, upload of existing takes, roles, names, best take, pinned lyric version, synced playback, offset nudge, A/B listening and deletion. Use when editing the recordings server module, the recordings client feature or the recordings contract.
paths:
  - "server/src/modules/recordings/**"
  - "client/src/features/recordings/**"
  - "client/src/features/take-editor/**"
  - "shared/src/contracts/recordings.ts"
---

# Recordings

Records and keeps the artist's takes so each one sits on the beat where it was performed. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/recordings.md`.

## Invariants

- One `AudioContext` (the shared one) carries the beat, the count-in, the click and the capture; the beat plays from the studio shell's transport, started with `Transport.playAt` at the context time the count-in ends; nothing timed uses `setTimeout`, media elements or `MediaRecorder`.
- While a take records, the shell holds its transport sources still (`setRecording`): a reschedule would move the beat under the capture and break `beat_anchor_ms`.
- The context is created on a click, with `latencyHint: "interactive"` and no `sampleRate` option.
- Capture runs in an `AudioWorklet` that reports the context frame of its first sample; `beat_anchor_ms` comes from frame numbers only.
- `offset_ms = beat_anchor_ms − latency_ms + nudge_ms`, computed only by `recordings.take_offset_ms`; it is never stored.
- `latency_ms` and `latency_source` are written once at creation and never recomputed.
- In-app takes upload as 24-bit PCM mono WAV with an `Idempotency-Key`; replays return the same take. Uploaded files (WAV, AIFF, FLAC, MP3, M4A, MP4, AAC, OGG, Opus, WebM, at most 100 MiB) are sniffed by magic bytes: wrong bytes 415 `unsupported_audio_format`, full quota 413 `quota_exceeded`.
- Timed playback decodes the FLAC sync copies through the shared transport; AAC stream copies are previews only.
- `getUserMedia` asks for echo cancellation, noise suppression and auto gain off unless the artist switches one on in Pro controls (that reopens the microphone); `getSettings()` is stored, and any setting on without being asked for is shown to the artist.
- The microphone's chain is source → input gain → (meter, capture worklet, monitor). Gain is in the recording; the monitor and its reverb are a branch beside the capture and never are.
- A punched or looped capture keeps a window from the punch-in point and is cut into takes when it stops (`lib/punch.ts` → `cutPasses`), with the latency read then: the browser's output latency still settles just after the microphone opens.
- A take pins its lyrics through `songs.snapshot_version(user_id, song_id, "take")`, and a re-pin calls `songs.pin_version`; `lyric_scope` indexes refer to that pinned version.
- Create calls `beats.mark_beat_used`. Delete asks `mix.count_mixes_using_take` first (409 `take_in_mix`), then calls `mix.remove_take_from_mix(user_id, take_id)`.
- One best take per song and role, set in a transaction and backed by a partial unique index.
- After any create, delete or role change, `songs.set_song_milestones` gets the current `has_main_take`.
- The take editor works in whole samples at 48 kHz; playback and the saved file both come from `bouncePlan` through `scheduleSegments`, so what is heard is what is saved. An edit is always a new take.
- Device labels are never sent to the server; only `input_kind`.

## Settled decisions

| Decision | Reason |
|---|---|
| AudioWorklet PCM capture, not MediaRecorder | MediaRecorder has no timestamp on the audio context clock (Firefox lacks even `BlobEvent.timecode`) and records lossy audio |
| 24-bit WAV upload | AGC is off, so levels can be low; 24 bits keep headroom for mixing; no encoder dependency |
| Calibration in `localStorage`, value copied onto each take | Latency belongs to one browser on one machine; takes stay reproducible |
| Estimate = base + 2 × output latency (else base + 20 ms), labelled | Output latency is reported, input latency is not; Bluetooth under-reports, so calibration is recommended |
| Count-in and click pre-rendered into one buffer | Starts sample-locked with the beat; immune to timer throttling in background tabs |
| Crash-safe chunks in IndexedDB | A crash or failed upload must not lose a performance |
| Recorded takes keep their beat; uploads can change it | A recorded take was performed over that exact beat |
| The booth records on the shell transport, not a player of its own | One clock for the beat, the lanes and the capture: the take grows on its lane in place, and doubles are sung over the main take that plays |

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements and acceptance criteria | `docs/specs/recordings.md` |
| Copies made at ingest, take analysis | `docs/specs/analysis.md` FR-ANA-01, FR-ANA-07 to FR-ANA-15 |
| Upload and quota rules | `docs/specs/core.md` FR-CORE-09, FR-CORE-10 |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server test -- test/journeys/recordings.test.ts
pnpm --filter @barz/client test -- src/features/recordings
pnpm e2e -- record.spec.ts
pnpm check
```
