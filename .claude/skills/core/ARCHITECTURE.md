# Core: how it works

## What it does

Core is the floor every other module stands on. It turns environment variables into a checked config, runs the HTTP pipeline every request passes through, answers every error in one shape, talks to MongoDB, keeps files on disk and streams them back, runs background jobs, sends email, and holds the clients for Claude and the audio service. It has no screens. Artists notice it only when it works: pages answer fast, errors say what to do, audio scrubs smoothly, and a render started before a restart still finishes.

## Who uses it

Every server module. Auth plugs its session middleware into core's pipeline; profile, beats and recordings upload through core; analysis and mix run their heavy work as core jobs; ai builds its Claude client from core; the client polls core's job endpoint and plays files from core's file endpoint.

## How a request flows

```mermaid
flowchart LR
  B[Browser] --> C[Caddy HTTPS]
  C --> R[request id + pino log]
  R --> H[helmet, CORS]
  H --> O{Origin allowed?}
  O -- no --> E403[403 origin_rejected]
  O -- yes --> P[content-type gate, JSON 256 KiB]
  P --> S[load_session from auth]
  S --> L[general rate limit]
  L --> PUB[health + auth routers]
  L --> G{verified user?}
  G -- no --> E401[401 / 403]
  G -- yes --> M[module routers]
  M --> EM[error middleware: problem+json]
```

1. Caddy terminates HTTPS and forwards to the server; `trust proxy` is set to the exact hop count so `req.ip` is the artist's IP.
2. Each request gets an id (reused from `X-Request-Id` when it looks safe) and one log line without bodies, cookies or emails.
3. A state-changing request without `Origin: APP_ORIGIN` is refused before its body is read. With the `SameSite=Lax` cookie and JSON-only bodies, this is the CSRF defence.
4. Auth's `load_session` attaches the user if the cookie is valid. Public routers (health, auth) come next; everything else sits behind auth's `require_verified_user`.
5. Controllers parse input with the shared Zod contracts and call services. Anything thrown ends in the error middleware, which answers problem+json with a stable `code`.

## How background work flows

```mermaid
flowchart LR
  A[module action] -->|enqueue| J[(jobs)]
  W[worker loop] -->|claim with lease| J
  W --> HND[module handler]
  HND --> AU[audio service]
  HND --> CL[Claude]
  HND --> F[(files)]
  W -->|heartbeat, complete, retry| J
  UI[client] -->|GET /jobs/id| J
```

A module enqueues a job and answers 202. The worker inside the server process claims due jobs one at a time with an atomic update that sets a lease. While the handler runs, the worker renews the lease every 20 seconds; if the process dies, the lease runs out and a sweep puts the job back in the queue. Failures retry with growing delays; permanent ones fail at once with a message the artist can read. Concurrency is capped per job type, in total, and at 10 active jobs per artist per type.

## Data it keeps

- `files`: one record per stored file (owner, kind, type, size, hash, key). The bytes live on the shared volume under random keys.
- `jobs`: the queue and its history, expiring by TTL after 7 or 30 days.
- `rate_limits`: counters per policy and key, expiring by TTL.
- migrate-mongo's `changelog` and `changelog_lock`.

The exact fields are generated in [SCHEMA.md](SCHEMA.md); [the spec](../../../docs/specs/core.md) lists bounds, indexes, the config table and the error codes.

## Connections

Every edge is listed in [INTERLINKING.md](INTERLINKING.md). The important ones: auth provides the session middleware core mounts; modules call core's files, jobs, email and integration functions; the audio service reads and writes the shared volume by key; the client reads `/jobs/{id}` and `/files/{id}`.

## Key decisions

- MongoDB job queue with leases, no Redis ([ADR 0007](../../../docs/decisions/0007-mongodb-backed-job-queue.md)).
- Local disk on a shared volume behind a small storage interface ([ADR 0006](../../../docs/decisions/0006-local-disk-storage-on-a-shared-volume.md)).
- Server sessions in HttpOnly cookies with an Origin check ([ADR 0003](../../../docs/decisions/0003-server-sessions-in-httponly-cookies.md)).
- One server with Docker Compose and Caddy ([ADR 0011](../../../docs/decisions/0011-single-server-deploy-with-docker-compose.md)).
- Email always goes through a job, so a slow mail server never slows a request and a password reset takes the same time for known and unknown emails.
- Rate limits use a MongoDB store so a restart doesn't reset brute-force counters.
- If SMTP or Claude isn't configured, that part reports itself unavailable and the rest keeps working.

## Rules and limits

- JSON bodies up to 256 KiB; uploads up to 5 MiB (avatar), 100 MiB (take), 120 MiB (beat), checked by magic bytes.
- 2 GiB storage per artist by default (`STORAGE_QUOTA_BYTES`).
- General rate limit 600 requests per minute per artist, 300 per anonymous IP.
- Jobs: 60-second lease, backoff from 15 seconds up to 10 minutes, per-type timeouts and attempts in the spec.
- Shutdown finishes in-flight work within 25 seconds, then hands unfinished jobs back to the queue.

## How it is tested

Journeys `J-CORE-01` to `J-CORE-15` run with Vitest and supertest against `createApp` and a real MongoDB replica set from mongodb-memory-server, with migrations applied first. Fakes stand in only at the edge: the mailer, Claude, the audio service and the clock. The shutdown journey starts the real server process and sends it SIGTERM. Unit tests cover config parsing, Range parsing, keys, backoff maths and email templates. See [FLOWS.md](FLOWS.md).

## Where the code lives

- `server/src/config.ts`, `server/src/main.ts`, `server/src/app.ts`: config, startup and shutdown, wiring.
- `server/src/core/http/`: errors, problem mapping, Origin check, request ids, 404 and 405.
- `server/src/core/db/`: connection, transactions, migration status.
- `server/src/core/rate-limit/`: the MongoDB store and policies.
- `server/src/core/storage/`, `server/src/core/files/`: storage driver, uploads, quota, streaming, cleanup.
- `server/src/core/jobs/`: queue, worker, registry, status endpoint, maintenance.
- `server/src/core/email/`: mailer, transports, templates.
- `server/src/core/integrations/`: Claude and audio-service clients.
- `server/migrations/`: every index and schema change.
- `server/test/support/`, `server/test/fakes/`: the harness and edge fakes.
