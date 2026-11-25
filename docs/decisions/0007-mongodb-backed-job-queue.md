---
status: accepted
date: 2026-11-26
---
# MongoDB-backed job queue

## Context and problem

Ingest, analysis, renders and audio feedback take seconds to minutes and must survive restarts.

## Decision outcome

A `jobs` collection with lease-based claiming (`findOneAndUpdate` on status and `locked_until`), retries with backoff, and a worker loop inside the server process with a concurrency limit per job type. No Redis.

### Consequences

- Good: no new infrastructure; jobs survive restarts; works with more than one server instance.
- Bad: polling adds a little latency; a very high job volume would need a dedicated queue.
