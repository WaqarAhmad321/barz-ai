---
status: accepted
date: 2026-11-26
---
# Local disk storage on a shared volume

## Context and problem

Beats, takes, renders and avatars must be stored, streamed with Range requests, and read by the audio service without copying large files over HTTP.

## Considered options

- S3-compatible object storage.
- Local disk on a Docker volume shared by the server and the audio service.

## Decision outcome

Local disk on one shared volume, behind the core storage module (`put`, `open`, `delete`, `stat` by random key). Every file has a `files` record with owner, kind, size and a per-user quota. Nightly backups copy the volume and a MongoDB dump off the server.

### Consequences

- Good: simple, fast, fits a single-server deploy, and the audio service reads inputs in place.
- Bad: does not scale across servers; moving to S3 means a new storage driver and a copy job.
