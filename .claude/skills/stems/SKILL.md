---
name: stems
description: BARZ AI stem splitter. Splits an upload or a take into vocals, drums, bass and other with Demucs (a Modal GPU when configured, the audio service's CPU otherwise); turns the instrumental into a beat, the vocal stem of a take into a cleaned take, and runs a flow study on the acapella. Use when editing the stems server module, its jobs or the stems contract.
paths:
  - "server/src/modules/stems/**"
  - "shared/src/contracts/stems.ts"
  - "audio/app/stems/**"
  - "audio/modal_app/**"
---

# Stems

Four-stem splits as a library of their own, with three actions on a ready split. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/stems.md`; the engine choice: ADR 0015; the GPU and its fallback: ADR 0016.

## Invariants

- Every query filters by `owner_id` in the same query; someone else's split, take or file is 404.
- `STEMS_ENABLED=false` makes every create, beat and cleaned-take request 503 `stems_unavailable` before anything else runs; list, read, delete and streaming keep working.
- Caps run before heavy work: availability, the `stem_split` policy (10 an hour), one active split per artist, 50 splits, then the upload. A take over `STEMS_MAX_SECONDS` is 422 `audio_too_long` before queueing; an upload's length is only known in the job.
- The split and its `split_stems` job are written in one transaction; the split keeps `job_id`.
- A split whose job failed or was cancelled while the split still says `queued` or `running` is failed with `split_failed` the next time it is read (`settle`), so a job that died on its last attempt never blocks the artist.
- `split_stems` writes to fresh `stem/` keys each attempt and deletes every one of them, and any file record it made, when the attempt fails. A retry after the stems are stored skips straight to the flow study.
- A busy audio service defers the job (no attempt used). Rejections (`too_long`, `duration_out_of_range`, `audio_unreadable`, `unsupported_audio_format`) and `quota_exceeded` fail at once; anything else retries up to 3 attempts, then `split_failed`.
- The GPU is an audio-service detail: the server never knows which one split a song. A failed GPU call falls back to the CPU inside the same `/v1/stems/split` call; it is never an error to the server.
- Only a CPU split takes the host's heavy-memory lock. The GPU call must not, and its timeout leaves room for a CPU split before the caller's deadline.
- `separator.py` runs on both ends, so the GPU image pins the versions in `audio/uv.lock`; redeploy the Modal app when it, `wire.py` or `gpu_service.py` changes.
- The flow study never fails a split: only a busy service or an abort escapes it; anything else gives `flow.status: "failed"`. Its analysis data files are deleted after each call; they are never registered.
- A take split uses the take's own original file (`source.file_id`) and never deletes it; an upload split owns its uploaded file and deletes it with the split.
- `stems_to_beat` and `clean_take` are queued with a dedupe key per split; a beat or cleaned take that still exists makes a new request 409 `already_converted`.
- A retried `stems_to_beat` that finds a beat with the same hash and `import_source: "stems"` takes it as its own; a retried `clean_take` finds its take by the idempotency key `stems_clean_<split_id>`.

## Settled decisions

| Decision | Reason |
|---|---|
| The cleaned take gets its own copy of the vocal stem (kind `take`) | Deleting the split must not break the take |
| Flow tempo from the drums stem; the vocal's own tempo when the drums are silent (< −50 LUFS) or the analysis refuses | A drumless split still gets a flow study |
| Pocket is the median signed offset from the nearest sixteenth; tightness the median absolute spread around it | Robust to a few stray onsets, and explainable with one sentence each |
| `settle` on read instead of a sweep job | A split stuck by a dead job only matters when the artist looks or splits again |
| No unique index for "one split at a time" | Concurrency 1 on the job type already serialises the work; the check is a courtesy, not a safety net |

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements | `docs/specs/stems.md` |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |
