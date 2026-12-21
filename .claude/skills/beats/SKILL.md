---
name: beats
description: BARZ AI beat library. Upload and processing state, detected and confirmed BPM, "fix the one", key fixes, tags, filters, beat matching for a song (rules plus AI re-rank), archive and the in-use delete guard. Use when editing the beats server module, the beats client feature or the beats contract.
paths:
  - "server/src/modules/beats/**"
  - "client/src/features/beats/**"
  - "shared/src/contracts/beats.ts"
---

# Beats

The artist's private beat library and the matching of beats to a song. How BPM, key, grid and sections are computed lives in analysis; this module stores the summaries, takes the artist's corrections and ranks beats. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/beats.md`.

## Invariants

- Every query filters by `{ _id, owner_id }` in the same query; a foreign or unknown id is 404 (DELETE answers 204).
- Uploads go through core `files.receive_upload(req, "beat")`: magic bytes decide the type (WAV, AIFF, FLAC, MP3, M4A, AAC, OGG, Opus, WebM), never the name or client MIME; at most 120 MiB. Wrong bytes are 415 `unsupported_audio_format`, a full quota 413 `quota_exceeded`.
- `bpm` and `key` (effective values) are recomputed in the same update as their detected or confirmed source, only through `beats.service.effective_values`.
- Any change to `bpm_confirmed` or `downbeat_shift` increments `grid_revision` and calls `analysis.enqueue_beat_analysis`; the job reads hints at start.
- `get_beat_for_owner` returns any state except `deleting`, archived included, with `id, title, status, archived_at, bpm, bpm_confirmed, key, moods, genres, custom_tags, duration_ms, files`; callers that assign a beat check `status` and `archived_at` themselves.
- `get_beat_summaries(user_id, beat_ids)` returns `{ id, title, bpm, key, status, archived_at }` per beat (deleting and missing ones left out); `mark_beat_used(user_id, beat_id)` sets `last_used_at` (songs on link, recordings on take create).
- Delete is guarded by takes and mixes only (409 `beat_in_use`); songs are unlinked with `songs.clear_beat_references`.
- Delete sets `status: "deleting"` before counting usage, so no new take or song can attach mid-delete.
- Timed playback (detail with click, recorder, synced takes) uses the sync FLAC, never the AAC stream copy.
- Moods are `SONG_MOODS` (songs contract) and genres are `GENRES` (profile contract); beats has no vocabulary of its own.
- Imports (WhatsApp attachment, direct audio link, YouTube) run as the `import_beat` job through `enqueueImport` and the same `storeReceived` path as an upload. The import notice is claimed once through `claimImportNotice`; the file's source is `import_source`. Downloads go through `core.downloads`, events through `core.events`, YouTube through the audio service's `POST /v1/import/youtube`.
- Beats never imports analysis internals: it registers an adapter with `analysis.register_audio_subject("beat", adapter)`.

## Settled decisions

| Decision | Reason |
|---|---|
| Artist confirmation beats the detector (BPM, the one, key) | Octave and downbeat errors are inherent to tempo estimation; the grid drives every take's timing |
| Match score = flow 30, tempo 15, mood 20, energy 10, genre 15, freshness 10 | Every component is explainable in one sentence; flow fit uses the artist's own delivered rate |
| AI only re-ranks the top 20 by rules, on request (POST) | Bounded cost, GET stays safe and free |
| Archive instead of delete when in use | Takes were performed over the beat; deleting it would orphan their timing |
| Duplicates by SHA-256 per owner (409 `duplicate_beat`) | Retries and repeat drops don't fill the library |
| `include_half_double` filter | A "70" and a "140" beat are often the same feel |

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements and acceptance criteria | `docs/specs/beats.md` |
| How BPM, key, grid and sections are computed | `docs/specs/analysis.md` FR-ANA-02 to FR-ANA-06 |
| Upload, quota and file rules | `docs/specs/core.md` FR-CORE-09, FR-CORE-10 |
| Import from WhatsApp, links and YouTube | `docs/specs/beats.md` FR-BEAT-18 |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server test -- test/journeys/beats.test.ts
pnpm --filter @barz/server test -- test/journeys/beats.import.test.ts
pnpm --filter @barz/client test -- src/features/beats
pnpm e2e -- beats.spec.ts
pnpm check
```
