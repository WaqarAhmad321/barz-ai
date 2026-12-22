# Stems: how it works

## What it is and who uses it

An artist splits any song, or one of their own takes, into four stems: vocals, drums, bass and other. A split lives in its own library and offers three things: the instrumental as a new beat, the vocal stem of a take as a cleaned take, and a flow study of the acapella (tempo, syllables per beat, pocket and tightness). Only the artist sees their splits.

## The picture

```mermaid
flowchart LR
  A[Artist browser] -->|/stem-splits| S[stems module]
  S -->|split_stems job| AU[audio service /v1/stems/split]
  AU -->|song, when configured| GPU[GPU splitter on Modal]
  S -->|flow study| AN[audio service /v1/analyze/beat, /v1/analyze/take/signal]
  S -->|stems_to_beat job| MX[audio service /v1/stems/mixdown]
  MX --> B[beats importFromStorage]
  S -->|clean_take job| R[recordings createCleanedTake]
  SG[songs purge] -->|deleteAllForSong| S
  X[auth deletion] -->|deleteAllForUser| S
```

## Walk-through

1. **Split.** `POST /stem-splits` (multipart) stores the upload as a `stem` file; `POST /stem-splits/from-take` points at a ready take's original file. Both check availability, the hourly limit, one active split and the 50-split cap, then write the split and its `split_stems` job in one transaction.
2. **The job.** It asks the audio service to write eight keys (audio FLAC and peaks JSON per stem), checks the artist's quota for their bytes, registers them as `stem` files and stores them on the split. Demucs runs on a Modal GPU when one is configured. Without one, or when the GPU call fails, it runs on the CPU under the audio host's heavy-memory lock. One split runs at a time.
3. **Flow study.** Beat analysis on the drums stem gives the grid; take signal analysis on the vocal stem gives the syllable onsets and active span. `flow.ts` turns them into syllables per beat and the pocket against the sixteenth grid. The split is then `ready`.
4. **Instrumental → beat.** `stems_to_beat` sums drums, bass and other into a temporary `stem` key, hands it to beats' `importFromStorage` (same sniffing, quota, duplicate check and ingest as an upload, `import_source: "stems"`), then deletes the key.
5. **Clean my take.** `clean_take` asks recordings to copy the vocal stem into a new take on the same song with the original's role, beat, lyric version and timing and `cleaned_from` set. Demucs keeps the input's length, so the timing still lines up.
6. **Delete.** 409 while queued or running; otherwise the stem files and an uploaded source go, the split record goes, and beats or takes made from it stay.

## Data

One collection, `stem_splits` (see `SCHEMA.md`), indexed by `{ owner_id, created_at: -1, _id: -1 }`, `{ owner_id, status }` and `{ owner_id, "source.song_id" }`. Files are core's `files` records of kind `stem`. Takes gain `cleaned_from`; beats gain `import_source: "stems"`.

## Where the code is

- Server: `server/src/modules/stems/` (`stems.routes.ts`, `stems.service.ts`, `stems.jobs.ts`, `audio.ts`, `flow.ts`, `stems.repository.ts`, `stems.model.ts`, `index.ts`); migrations `20261221000200-recordings-cleaned-from.ts` and `20261221000300-stems-stem-splits.ts`.
- Audio: `audio/app/stems/` (Demucs separator, split and mixdown; `remote.py` calls the GPU, `wire.py` is the audio format both ends share, `gpu_service.py` is the GPU's HTTP side); `audio/modal_app/stems.py` deploys it to Modal.
- Contract: `shared/src/contracts/stems.ts`.
- Client: `client/src/features/stems/` (the Stems step: start, progress, the open split's player and actions, the list); the open split lives in the studio session (`shared/studio/studio-session.ts`, `shared/studio/split-layout.ts`), which plays its stems on the shell transport and draws them as timeline lanes.
