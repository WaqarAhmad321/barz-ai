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

1. Caddy terminates HTTPS on the one public origin `https://app.<domain>`, serves the client and proxies `/api` to the server (there is no `api.<domain>`); `trust proxy` is set to the exact hop count so `req.ip` is the artist's IP. Caddy sends the CSP (`default-src 'self'`, no inline scripts, inline styles for Radix, `frame-ancestors 'none'`), HSTS, `Referrer-Policy: no-referrer` and `Permissions-Policy: microphone=(self)`; it never compresses or buffers the co-writer's event stream, and its access log drops query strings and keeps only the network part of client addresses.
2. Each request gets an id (reused from `X-Request-Id` when it looks safe) and one log line without bodies, cookies or emails.
3. A state-changing request without `Origin: APP_ORIGIN` is refused before its body is read. With the `SameSite=Lax` cookie and JSON-only bodies, this is the CSRF defence.
4. Auth's session loader (returned by its module factory) attaches the user if the cookie is valid. Public routers (health, auth, and the test-only audio-faults route when enabled) come next; everything else sits behind `requireVerifiedUser`.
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

A module enqueues a job (inside its MongoDB transaction when it passes `session`) and answers 202. Recurring system jobs (`cleanup_storage` daily at 03:00 Asia/Karachi, `render_sweep` hourly) are registered with `jobs.schedule`; a fixed dedupe key keeps one instance. The worker inside the server process claims due jobs one at a time with an atomic update that sets a lease. While the handler runs, the worker renews the lease every 20 seconds; if the process dies, the lease runs out and a sweep puts the job back in the queue. Failures retry with growing delays; permanent ones fail at once with a message the artist can read. Concurrency is capped per job type, per `concurrency_group` (the render jobs share the group `render`, capped by `MIX_RENDER_CONCURRENCY`, default 2), in total, and at 10 active jobs per artist per type; clean-up jobs (`purge_song`, `delete_account`, `cleanup_storage`, `render_sweep`) skip that last cap so deleting never fails. The 14 job types, their owners, concurrency, timeouts and attempts are in the spec (§6.3). Payloads never carry the owner; the handler reads `ctx.owner_id`.

## How modules plug in

Each module has one factory that `createApp` calls once, auth first, with the core services: files, storage, jobs, email, the mailer, rate limits, the Claude and audio clients, the n8n event pipe, the safe downloader, transactions, the clock and the engine. The factory returns the module's router (auth also returns the session loader core mounts for every request), registers its job handlers, and may register startup work and a demo seeder. The exact calls are listed in [SKILL.md](SKILL.md).

## How it is deployed

```mermaid
flowchart LR
  B[Browser] -->|HTTPS app.domain| W[web: Caddy + built client]
  W -->|/api| S[server]
  M[migrate one-off] --> DB[(MongoDB replica set)]
  S --> DB
  S --> A[audio service]
  S --- V[(storage volume)]
  A --- V
  K[backup nightly] --> DB
  K --- V
  K -->|rclone crypt| R[(off-site bucket)]
```

One Linux server runs `deploy/docker-compose.prod.yml`: the `web` image (Caddy with the built client and the Caddyfile), a one-off `migrate` run that must succeed before the server starts, the server, the audio service, MongoDB with access control (a `barz` user limited to its database, `backup` and `restore` role users for the backup service) and the `backup` service. Each secret reaches only the services that use it: the root password lives in its own env file that only MongoDB reads. CI builds the four images on every push to `main` and tags them with the commit, which `IMAGE_TAG` picks. Each night the backup dumps the database and syncs the storage volume through an rclone crypt remote (it refuses any other kind), then pings a heartbeat; a guarded `restore` service brings a dump back with the storage as it was at that run. On the shared Dokploy server (`docker-compose.dokploy.yml`) the crypt remote wraps a folder on the same disk, with a retention limit and a free-space floor, and `setup-dokploy.sh` switches email, the WhatsApp bot and backups on one by one. Browser journeys run the same server and web images through `docker-compose.e2e.yml`. Steps, checks and rollback are in `docs/runbooks/deploy.md`.

## Data it keeps

- `files`: one record per stored file (owner, kind `avatar | beat | take | render | analysis`, type, size, hash, key). A beat's or take's derived copies keep kind `beat` or `take`; a render's audio, listen copy and peaks are kind `render`; analysis data files are kind `analysis`. The bytes live on the shared volume under random keys.
- `jobs`: the queue and its history, expiring by TTL after 7 or 30 days.
- `rate_limits`: counters per policy and key, expiring by TTL.
- migrate-mongo's `changelog` (the run lock is off, `lockTtl: 0`).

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

- JSON bodies up to 256 KiB; uploads up to 5 MiB (avatar), 100 MiB (take), 120 MiB (beat), checked by magic bytes. Beats accept `wav, aif, flac, mp3, m4a, aac, ogg, opus, webm`; takes the same plus `mp4`; AIFF counts for both. Bytes outside the list answer 415 `unsupported_audio_format` (`unsupported_image_format` for avatars); `unsupported_media_type` is only a wrong request Content-Type.
- Storage quota overruns answer 413 `quota_exceeded` for beats, recordings and renders; every rate limit answers 429 `rate_limited`.
- Files leave through `GET /files/{file_id}`; `files.send_file(req, res, owner_id, file_id, { attachment_name? })` streams with Range, ETag and HEAD, and with `attachment_name` answers `Content-Disposition: attachment` (RFC 6266 `filename*`).
- 2 GiB storage per artist by default (`STORAGE_QUOTA_BYTES`).
- General rate limit 600 requests per minute per artist, 300 per anonymous IP.
- Jobs: 60-second lease, backoff from 15 seconds up to 10 minutes, per-type timeouts and attempts in the spec.
- Shutdown finishes in-flight work within 25 seconds, then hands unfinished jobs back to the queue.

## How it is tested

`GET /health` answers `{ status: "ok", version, ai_provider }`; `/health/ready` checks `database`, `storage`, `migrations`, `audio_service`, `mail` and `ai`.

Journeys `J-CORE-01` to `J-CORE-18` run with Vitest and supertest against `createApp` and a real MongoDB replica set from mongodb-memory-server, with migrations applied first. Fakes stand in only at the edge: the mailer, Claude, the audio service, the clock and the download network (name resolution and the HTTPS connection). The startup and shutdown journeys start the real server process: SIGTERM with a slow request and a running job in flight, a crash with a job held, and production refusing test-only settings. `docker-compose.e2e.yml` runs the built server and web images with `AI_PROVIDER=stub`, `MAIL_TRANSPORT=file` and audio fault injection for the browser journeys; `pnpm --filter @barz/server migrate:check` runs every migration up, down and up on a scratch database; the seed script (`pnpm --filter @barz/server seed`) runs the modules' seeders through real services and refuses production. Unit tests cover config parsing, Range parsing, keys, backoff maths, email templates and log redaction. See [FLOWS.md](FLOWS.md).

## Where the code lives

- `server/src/config.ts`, `server/src/main.ts`, `server/src/app.ts`, `server/src/runtime.ts`: config, startup and shutdown, wiring. `createApp(deps)` takes `config`, `logger`, `db`, `storage`, `mailer`, `ai`, `audio`, `clock`, `engine` and an optional `network`; `runtime.ts` builds the real ones for the server and the seed (the engine is a placeholder until the lyric engine lands, then `createEngine(loadEngineData(files))`).
- `server/src/modules/index.ts`: the module factory types and the order they run in.
- `server/src/migrate.ts`, `server/src/seed.ts`, `server/src/core/seed.ts`: the migration runner (`up`, `down`, `status`, `check`) and the demo seed.
- `server/src/core/http/`: errors, problem mapping, Origin check, request ids, 404 and 405.
- `server/src/core/db/`: connection, transactions, migration status.
- `server/src/core/rate-limit/`: the MongoDB store and policies.
- `server/src/core/storage/`, `server/src/core/files/`: storage driver, uploads, quota, streaming, cleanup.
- `server/src/core/jobs/`: queue, worker, registry, status endpoint, maintenance.
- `server/src/core/email/`: mailer, transports, templates.
- `server/src/core/integrations/`: Claude and audio-service clients (`AI_PROVIDER=anthropic` or `stub`; the stub answers by the prompt `kind` and is refused in production). Every audio call sends `X-Audio-Token`, `X-Request-Id`, `X-Job-Id` and `X-Deadline-Ms`.
- `server/migrations/`: every index and schema change.
- `server/test/support/`, `server/test/fakes/`: the harness and edge fakes.
- `docker-compose.yml`, `docker-compose.e2e.yml`, `deploy/` (production compose, `web.Dockerfile`, `Caddyfile`, `mongo-init.js`, `backup.Dockerfile`, `backup.sh`, `restore.sh`, `backup-lib.sh`), `.github/workflows/ci.yml`.
