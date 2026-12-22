# Stems: edges to other modules

## Stems calls

- core files → `receiveUpload(kind "stem")`, `storeUpload`, `checkQuota`, `createFileRecord`, `deleteFileForOwner`, `getFileForOwner`.
- core jobs → `split_stems`, `stems_to_beat`, `clean_take` (concurrency 1 each); `getJobForOwner` to settle a split whose job died.
- core rate limiter → `stem_split`, 10 split requests an hour per artist.
- audio service → `/v1/stems/split`, `/v1/stems/mixdown`, `/v1/analyze/beat` (drums), `/v1/analyze/take/signal` (vocals).
- audio service → the GPU splitter on Modal (`POST /separate`, optional, `STEMS_REMOTE_*`); on any failure the audio service splits on its own CPU.
- recordings `takes.requireTake`, `repo.find`, `repo.countForSong` → from-take checks; `takes.createCleanedTake(user_id, { original_take_id, stem_file_id, idempotency_key })` → clean my take.
- beats `imports.importFromStorage(user_id, key, { title, license_note, import_source: "stems" }, ctx)` → instrumental to beat; `beats.library.findBeat` → already converted?
- auth `registerUserDataDeleter(core, "stems", ...)` and songs `registerSongDataDeleter(core, "stems", ...)` → the cascades.

## Calls into stems

- client `features/stems` → every endpoint; it polls `/jobs/{id}` for the beat and cleaned-take jobs and reads the new beat (`GET /beats/{id}`) and the song's takes. The studio shell reads `GET /stem-splits` for the rail's Stems step.

- songs purge job → `deleteAllForSong(user_id, song_id)`: removes the splits of that song's takes with their files.
- auth account deletion → `deleteAllForUser(user_id)`: removes the split records; core removes the files.
