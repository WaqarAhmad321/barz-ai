# Beats: how it works

## What it is and who uses it

The beat library is where an artist keeps the instrumentals they write and record on. They drop in files, see each beat's tempo, key, grid, energy and sections, correct the tempo or the downbeat when the computer got it wrong, tag beats by mood and genre, and find beats that suit a song. Only the artist sees their beats.

## The picture

```mermaid
flowchart LR
  A[Artist browser] -->|POST /beats| B[beats module]
  B -->|receive_upload, store_upload| C[core files + storage]
  B -->|enqueue_ingest| D[analysis]
  D -->|ingest_audio, analyze_beat jobs| E[audio service]
  D -->|adapter: apply_ingest, apply_beat_analysis| B
  A -->|GET /songs/:id/beat-matches| B
  B -->|brief, draft, profile, delivery profile| F[songs, lyric engine, profile, analysis]
  B -->|rank_beats| G[ai]
  W[whatsapp] -->|enqueueImport| B
  B -->|import_beat: downloads, events| C
  B -->|POST /v1/import/youtube| E
```

## Walk-through

1. **Upload.** The browser sends one file. Core streams it to a temp file, checks its magic bytes and size, hashes it and stores it under a random key. Beats refuses a file the artist already has (same hash) and creates the beat in `processing`.
2. **Ingest.** Beats asks analysis to ingest the file. The audio service decodes it once into a lossless processing copy (for analysis and mixing), a lossless sync copy (for anything timed in the browser), a small AAC stream copy (for previews) and waveform peaks. The beat becomes `ready`.
3. **Analysis.** The audio service measures tempo with half and double candidates, the grid, key, loudness, energy and rough sections. Analysis hands the headline numbers back through beats' adapter, so the library can filter and sort on them.
3a. **Import.** WhatsApp can hand beats a file instead of the browser: an attachment, a direct audio link or a YouTube link. The `import_beat` job fetches it (links through core's safe downloader, attachments from the WhatsApp gateway only, YouTube through the audio service), then stores it exactly like an upload and the beat follows steps 2 and 3. When analysis ends, one message goes back to the artist through core's event pipe; a failure before the beat exists sends a short reason instead.
4. **Corrections.** The artist taps the tempo, doubles or halves it, types a number, moves "the one", or sets the key. The effective value changes at once; the grid is rebuilt in the background, and every take on the beat is re-timed against it.
5. **Matching.** For a song, beats scores the artist's beats on flow fit (how fast the written bars would run at this tempo, compared with how fast this artist usually raps), tempo fit (the brief's BPM range), mood, energy, genre and freshness. The artist can ask the AI to re-rank the top 20 with a reason each.
6. **Use, archive, delete.** The studio's beat picker sets the song's beat through songs. A beat with takes or mixes can only be archived; an unused one is deleted with its files and analyses, and songs pointing at it are unlinked.

## Data

One collection, `beats`: details, tags, processing and analysis status, file ids, detected and confirmed BPM and key with the effective values, the downbeat shift and grid revision, archive state. Fields and indexes: `SCHEMA.md` and `docs/specs/beats.md` §5. Files are core `files` records of kind `beat`.

## Connections

Every edge is listed in [INTERLINKING.md](INTERLINKING.md). In short: core for uploads and files, auth for the verified-user gate, analysis for ingest and measurements, songs for the brief, draft, usage and unlinking, profile for genres, recordings and mix for usage counts, ai for re-ranking.

## Key decisions

- The artist's correction always wins over the detector, because tempo octave errors and wrong downbeats are normal for any tracker and the grid drives all delivery timing.
- Matching is explainable first: each component has a one-line reason with its numbers; the AI only reorders and explains.
- Lossless sync copies for timing, AAC only for previews: AAC encoders add priming samples that browsers trim inconsistently.
- Moods and genres reuse the song brief and profile lists, so a match compares the same words.

## Rules and limits

120 MiB per upload, 10 seconds to 10 minutes, 30 uploads an hour; 3 moods, 3 genres and 10 custom tags per beat, 200 custom tags per artist; 200 candidates scored per match request; 20 AI re-ranks an hour plus the AI budget. Full list: `docs/specs/beats.md` §7 and §8.

## Tests

Import journeys J-BEAT-10 and J-BEAT-11 in `server/test/journeys/beats.import.test.ts`, with a fake network and event sink. HTTP journeys J-BEAT-01 to J-BEAT-09 in `server/test/journeys/beats.test.ts`: the audio fake answers ingest and beat analysis from each request (writing the files it names), so jobs left from one test can't take another's answers; a stand-in counter marks beats with takes until recordings registers the real one. Unit tests for the scoring rules, effective values and file-name titles (`matching.test.ts`), and tap tempo, filters and key names on the client. Browser journey E2E-BEAT-01 runs against the real audio service. Journeys in order: [FLOWS.md](FLOWS.md).

## Where the code lives

- Server: `server/src/modules/beats/` (`beats.routes.ts`, `beats.service.ts` with the analysis adapter and the songs beat library, `beats.repository.ts`, `beats.model.ts`, `import.ts` (the import job and `enqueueImport`), `matching.ts` scoring rules, `matches.service.ts`, `links.ts` for the takes and mixes usage counters, `index.ts`).
- Analysis it relies on: `server/src/modules/analysis/` (`analysis.service.ts` ingest and beat analysis jobs, `subjects.ts` adapters, `audio-contracts.ts`).
- Client: `client/src/features/beats/` (`routes/` library and beat page, `components/` cards, timeline, tempo and key panels, details and tags, `BeatPicker` slot; `api/` calls, uploads queue, beat player; `lib/` tap tempo, filters, click track).
- Contract: `shared/src/contracts/beats.ts`; key names and Camelot codes in `shared/src/contracts/music.ts`.
- Decisions: `docs/decisions/0006-local-disk-storage-on-a-shared-volume.md`, `0007-mongodb-backed-job-queue.md`, `0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md`.
