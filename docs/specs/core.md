# Core

## 1. Purpose and scope

Core is the platform every other module stands on: configuration, logging, errors, the HTTP pipeline, the database connection and migrations, rate limiting, file storage and streaming, background jobs, email, and the clients for Claude and the audio service. It has no screens of its own; artists meet it as fast pages, clear error messages, working uploads and playback, and long tasks that finish even across restarts. It supports PRD §4.4, §4.5, §5 and §8 (accounts, recording, uploads, audio analysis) and ADRs 0003, 0006, 0007 and 0011.

Out of scope: sign-in logic and sessions (auth owns them; core only mounts auth's middleware), module business rules, the Claude prompts (ai) and the audio algorithms (analysis, mix).

## 2. Requirements

**FR-CORE-01 Configuration.** The server reads `process.env` once in `config.ts`, validates every variable in §6.1 with Zod, and exits with a readable list of problems if any is wrong. (PRD §8)
- Given a missing required variable, when the server starts, then it exits with code 1 and names the variable, without printing any value.
- Given `NODE_ENV=production` and `APP_ORIGIN` on `http://`, when the server starts, then it exits with code 1.
- Given `JOB_WORKER_ENABLED=false`, when parsed, then the value is the boolean `false` (string booleans are parsed strictly, never with `z.coerce.boolean`).
- Given some but not all of `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, then it exits naming the missing ones; given none of them, then it starts and email reports itself unavailable (FR-CORE-19).
- Given `NODE_ENV=production` and `AI_PROVIDER=stub`, when the server starts, then it exits with code 1 naming `AI_PROVIDER` (a stub would answer real artists); the same holds for `AUDIO_FAULT_INJECTION=true` (FR-CORE-21).
- Given tests, when they build config, then they pass an explicit object to `parse_config` and never read the ambient environment.

**FR-CORE-02 Problem responses.** Every error answer is `application/problem+json` from the one error middleware, with a `code` from the catalogue in §7.1. (PRD §6)
- Given a body that fails its Zod contract, when sent, then the answer is 400 `validation_failed` with `errors` mapping each field path (`genres.2`) to messages; form-level issues use the key `_root`.
- Given an unexpected exception, when it reaches the middleware, then the answer is 500 `internal_error` with a generic `detail` and the `request_id`, and the stack is logged, never returned.
- Given any problem, then the body has `type` (`urn:barz:problem:<code>`), `title`, `status`, `detail`, `code` and `request_id`.

**FR-CORE-03 Request ids and logs.** Every request gets an id and one structured pino log line; secrets and personal data never reach the logs.
- Given an incoming `X-Request-Id` matching `^[A-Za-z0-9-]{8,64}$`, then it is reused; otherwise a new UUID is made; either way it is echoed in the `X-Request-Id` response header.
- Given a request with a cookie, a password and an email in the body, when it is logged, then the log line holds none of them; it holds method, path without query string, status, duration, request id and `user_id` when signed in.

**FR-CORE-04 HTTP pipeline.** The app applies, in order: request id and logging, `helmet`, `cors()` for exactly `APP_ORIGIN`, the Origin check, the content-type gate, `express.json` (256 KiB, for `application/json` and `application/merge-patch+json`), session loading, the general rate limit, public routers (health, auth), auth's `require_verified_user`, every other router, the 404 catch-all and the error middleware. (ADR 0003)
- Given a POST, PUT, PATCH or DELETE without `Origin` or with an `Origin` other than `APP_ORIGIN`, when it arrives, then the answer is 403 `origin_rejected` before the body is read.
- Given a JSON body over 256 KiB, then 413 `payload_too_large`; given malformed JSON, then 400 `invalid_json`.
- Given a body with a content type other than `application/json` (or `application/merge-patch+json` on PATCH) on a JSON route, or other than `multipart/form-data` on an upload route, then 415 `unsupported_media_type`.
- Given a known path with an unsupported method, then 405 `method_not_allowed` with an `Allow` header; given an unknown path, then 404 `not_found`.
- Given an anonymous request to any path behind the guard, then 401 `unauthenticated`; given a signed-in user whose email is unverified, then 403 `email_not_verified` (auth FR-AUTH-13).

**FR-CORE-05 Rate limiting.** Core provides `rateLimit(policy, options)` middleware (express-rate-limit) and, for keys known only inside a service, `limits.check(policy, key)` (throws 429 when the count is at the limit, without counting), `limits.hit(policy, key)` (counts, then throws when over) and `limits.reset(policy, key)`. All are backed by a MongoDB store so limits survive restarts and hold across instances.
- Given a policy of N per window, when request N+1 arrives inside the window, then the answer is 429 `rate_limited` with `RateLimit` and `RateLimit-Policy` headers (IETF draft 8) and `Retry-After` in seconds.
- Given the window has passed (by the injected clock), then the next request is allowed and the count starts at 1.
- Given two limiters, then each has its own store instance and key prefix.
- Given the general policy, then signed-in requests are keyed by user id and anonymous requests by IP (`ipKeyGenerator`, IPv6 /56).

**FR-CORE-06 Database.** Core opens one Mongoose connection with the global settings in §8 and exposes `withTransaction(fn)` for multi-document writes.
- Given a filter built from request data containing `{ "$ne": null }`, when queried, then it is treated as a literal value (sanitizeFilter) and matches nothing.
- Given `withTransaction` and two writes where the second throws, then neither write persists.
- Given a malformed id in a path, then the contract's `objectId` check answers 404 `not_found` before any query.

**FR-CORE-07 Migrations.** Schema changes and every index ship as migrate-mongo migrations with `up` and `down`; the server refuses to start while a migration is pending.
- Given a pending migration, when the server starts, then it exits with code 1 and names the pending file.
- Given a scratch database, when the suite runs up, down, up, then every step succeeds and the index set matches the models.
- Given the test stack, then it runs `up` before creating the app, as a deploy does.
- Migration files are `server/migrations/<timestamp>-<module>-<what>.ts`, TypeScript with erasable syntax only (Node runs them with type stripping in production) and no relative imports (they break under type stripping; lint refuses them).
- migrate-mongo's run lock is off (`lockTtl: 0`): migrate-mongo 14 builds the lock index without awaiting it and crashes on a fresh database. Migrations therefore run from one place at a time: the deploy's one-off `migrate up` command before servers start, and the test harness once per database.

**FR-CORE-08 Storage.** Files live on disk under `STORAGE_DIR`, addressed only by random keys through `storage.put/open/stat/delete`. (ADR 0006)
- Given `put`, then the bytes are written to a temp file in the same filesystem, flushed, and renamed into place, so a reader never sees a half-written file.
- Given a key that does not match the key pattern, or resolves outside `STORAGE_DIR`, then every storage call throws before touching the filesystem.
- Given `delete` of a missing key, then it succeeds (idempotent).

**FR-CORE-09 File records and quota.** Every stored file has a `files` record with owner, kind, type, size and key; a user's files never exceed `STORAGE_QUOTA_BYTES`.
- Given a user at 1.9 GiB of a 2 GiB quota, when an upload of 110 MiB completes, then 413 `quota_exceeded` and nothing is stored.
- Given a file is deleted, then its bytes stop counting at once (the quota is a sum over records, not a counter).
- Given `get_file_for_owner(user_b, file_of_user_a)`, then it returns null and the API answers 404.

**FR-CORE-10 Uploads.** `files.receiveUpload(req, ownerId, kind)` streams one multipart file to a temp file with the kind's size cap, checks the content by magic bytes against the kind's allowlist, and hashes it; `files.storeUpload` moves it into storage and creates the record.
- Given a `Content-Length` above the kind's cap plus 64 KiB, then 413 `file_too_large` before reading the body.
- Given a stream that passes the cap mid-way, then the upload stops, the temp file is deleted and the answer is 413 `file_too_large`.
- Given a PDF renamed `beat.mp3` with type `audio/mpeg`, then 415 `unsupported_audio_format`; given the same for an avatar, then 415 `unsupported_image_format`.
- Given a file named `../../x`, then it is stored under a random key and the name survives only as a sanitised `download_name`.
- Given a request with no file part or two file parts, then 400 `upload_missing`.
- Given the client disconnects mid-upload, then the temp file is deleted and nothing is recorded.

**FR-CORE-11 File streaming.** `GET /files/{file_id}` streams the owner's file with byte ranges, so audio scrubbing and waveforms work. One function, `files.send_file(req, res, owner_id, file_id, { attachment_name? })`, does it for this route and for module download routes (mix's `/renders/{render_id}/download`). (PRD §4.4)
- Given `Range: bytes=0-1023`, then 206 with `Content-Range: bytes 0-1023/<size>` and 1024 bytes.
- Given a suffix range `bytes=-500`, then the last 500 bytes.
- Given a range starting past the end, then 416 `range_not_satisfiable` with `Content-Range: bytes */<size>`.
- Given several ranges or a malformed Range header, then 200 with the whole file.
- Given `If-None-Match` equal to the file's ETag, then 304.
- Given HEAD, then the headers of the GET with no body.
- Given `attachment_name: "Dhoka (Master).wav"`, then `Content-Disposition: attachment` with an RFC 6266 `filename*` (UTF-8) and an ASCII `filename` fallback, and Range still works.
- Given another user's file, then 404; given no session, then 401.

**FR-CORE-12 File deletion and orphan cleanup.** Deleting a file removes its record first and then the disk file; a daily `cleanup_storage` job removes what crashes leave behind.
- Given `delete_file_for_owner`, then the record is gone at once and the stream endpoint answers 404, even if unlinking fails.
- Given a disk file with no record and older than 24 hours, or a temp file older than 24 hours, when `cleanup_storage` runs, then it is deleted; younger ones are kept.
- Given a record whose disk file is missing, when `cleanup_storage` runs, then it logs an error with the file id and keeps the record.

**FR-CORE-13 Enqueue.** `jobs.enqueue(type, payload, owner_id, options)` validates the payload with the type's schema and stores a queued job; a `dedupe_key` returns the existing active job instead of a duplicate; a `session` puts the insert inside the caller's transaction; `jobs.schedule` keeps recurring system jobs queued. (ADR 0007)
- Given an active job with `dedupe_key` K, when another enqueue uses K, then the existing job is returned and no new document is made.
- Given `session`, when the caller's transaction aborts, then no job exists; when it commits, the job is claimable.
- Given a user with 10 active jobs of one type, when they enqueue an 11th, then 429 `job_limit_reached`.
- Given a payload over 16 KiB or failing the type's schema, then enqueue throws (a programming error, 500). Payloads never carry the owner: handlers read it from `ctx.owner_id`.
- Given `jobs.schedule("render_sweep", { every_ms: 3600000 })` at startup on two instances, then exactly one queued `render_sweep` exists (fixed dedupe key `schedule:render_sweep`); when it ends, in any state, the next is queued one interval after it started. `{ daily_at: "03:00", time_zone: "Asia/Karachi" }` schedules by wall clock.

**FR-CORE-14 Worker.** A worker loop in the server process claims due jobs with a lease, runs the type's handler with a timeout, renews the lease while running, and respects per-type and total concurrency.
- Given two workers polling the same queued job, then exactly one claims it.
- Given a handler running longer than the lease, then heartbeats keep it claimed and no other worker takes it.
- Given a type with concurrency 1 and two due jobs, then the second starts only after the first ends.
- Given types in one `concurrency_group` with cap 2 (mix's `render` group) and three due jobs across them, then two run and the third starts when one ends.
- Given a handler that passes its type's timeout, then it is aborted and the attempt ends with `job_timeout`.

**FR-CORE-15 Retries.** A failed attempt is retried with exponential backoff and jitter until the type's `max_attempts`; permanent errors fail at once.
- Given a retryable error on attempt 1 of 3, then the job returns to `queued` with `run_at` about 15 s later, then about 30 s after attempt 2, then `failed` after attempt 3 with the last error code.
- Given a `PermanentJobError`, then the job is `failed` after one attempt.
- Given a handler that defers (`JobDeferred(delay_ms)`), then the job is queued again at the new time without using an attempt.

**FR-CORE-16 Stuck-job recovery.** At startup and every 30 s, running jobs whose lease has expired are put back in the queue (or failed when out of attempts).
- Given a job whose worker died with the lease expired, when the sweep runs, then it is `queued` with backoff and `error.code` `lease_expired`, or `failed` if attempts are used up.
- Given a stale worker finishing a job that was reclaimed, then its completion is ignored (the update filters on the lease token).

**FR-CORE-17 Job status.** `GET /jobs/{job_id}` shows the owner the job's status, progress, attempts, safe error and result.
- Given the owner, then 200 with `id`, `type`, `status`, `progress`, `attempts`, `max_attempts`, `error`, `result`, `created_at`, `updated_at`, `finished_at`; the payload is never shown.
- Given another user's job or a system job, then 404; given no session, then 401.

**FR-CORE-18 Job retention and user cleanup.** Finished jobs expire by TTL; account deletion can cancel and remove a user's jobs.
- Given a job that succeeds, then `expire_at` is 7 days later; failed or cancelled, 30 days; a succeeded `send_email` job is deleted at once.
- Given `cancel_all_for_user`, then queued jobs become `cancelled` and running jobs get `cancel_requested`, which aborts them at their next heartbeat.

**FR-CORE-19 Email.** `email.queueEmail(template, to, data, ownerId)` enqueues a `send_email` job; its handler renders the template and calls `mailer.send(to, message)`, which delivers it through SMTP in production or as files under `MAIL_DIR` in development.
- Given the file transport, when a message is sent, then `<MAIL_DIR>/<timestamp>-<template>-<id>.eml` and a matching `.json` (template, to, subject, data) appear.
- Given SMTP fails, then the job retries per FR-CORE-15; given it finally fails, then the job's `data` is scrubbed and only the template name remains.
- Given `NODE_ENV=production` and `MAIL_TRANSPORT=file`, then the server refuses to start (a file transport would silently swallow real mail).
- Given `MAIL_TRANSPORT=smtp` with no SMTP settings, then the server starts, logs an error, readiness shows `mail: "unconfigured"`, and `send_email` jobs fail with `mail_unavailable` after their retries; requests that queue mail still answer normally.

**FR-CORE-20 Claude client.** `createAiClient({ ai, logger })` builds the Anthropic client lazily with the model from `AI_MODEL`, a timeout and SDK retries; without a key it reports itself unavailable; with `AI_PROVIDER=stub` it returns the deterministic stub instead. (ADR 0004)
- Given no `ANTHROPIC_API_KEY` and `AI_PROVIDER=anthropic`, when the ai module asks for the client, then it gets `available: false`, the API answers 503 `ai_unavailable`, readiness shows `ai: "unconfigured"`, and nothing crashes at startup.
- Given `AI_PROVIDER=stub` (development, test and the e2e stack only), then the client is the stub in `server/src/core/integrations/ai-stub.ts`: it answers by the request's prompt `kind` (a per-request option the real client never sends upstream) with canned, schema-valid output, streams with the real event shapes, honours the trigger phrases in the ai spec §6.1, and needs no key.
- Given a Claude timeout, overload, 5xx or 429, then `toAiError` maps it to 503 `ai_unavailable`; an auth or request error from Claude is logged and becomes 500 `internal_error`.

**FR-CORE-21 Audio-service client.** `audio.request(path, body, response_schema, options)` calls the internal audio service with the shared token header and a timeout, and parses the answer with the caller's Zod schema.
- Given any call, then it sends `X-Audio-Token`, `X-Request-Id` (the request's or the job's id), `X-Job-Id` inside a job, and `X-Deadline-Ms` (absolute epoch milliseconds: now plus the call's timeout, `options.timeout_ms` or `AUDIO_SERVICE_TIMEOUT_MS`), so the service stops work the server has given up on.
- Given a 503 `busy` with `Retry-After`, then `AudioBusyError(retry_after_ms)`, which a job handler turns into `JobDeferred`.
- Fault injection for browser journeys (test only): given `AUDIO_FAULT_INJECTION=true` (the e2e overlay sets it; production refuses to start with it), then `POST /api/v1/test/audio-faults` with `{ mode: "unavailable" | "rejected", count: 1–10 }` makes the next `count` audio calls made for the signed-in user fail before reaching the service (`AudioUnavailableError`, or `AudioRejectedError` with `audio_unreadable`), and `DELETE` clears it; the faults live in memory per user, so other artists' jobs are untouched. Without the flag the route does not exist (404). E2E-13 step 8 and E2E-17 step 3 use it.
- Given the service is down, times out or answers 5xx, then `AudioUnavailableError` (retryable in jobs, 503 `audio_service_unavailable` in requests).
- Given a 4xx problem body, then `AudioRejectedError` carrying the service's `code` (permanent in jobs).
- Given a response that fails the schema, then `AudioRejectedError` with `audio_response_invalid`, logged with the path.

**FR-CORE-22 Health.** `GET /health` answers while the process lives with `{ "status": "ok", "version": APP_VERSION, "ai_provider": "anthropic" | "stub" }`; `GET /health/ready` checks the database, storage, migrations and the audio service.
- Given everything up, then `/health/ready` is 200 `{ "status": "ready", "checks": {...} }` with each check `ok`.
- Given only the audio service down, then 200 with `status: "degraded"` and `audio_service: "fail"`: accounts, lyrics and the co-writer still work, so the instance still takes traffic.
- Given `mail` or `ai` unconfigured, then they show `unconfigured` and the status is `degraded`; neither check makes a network call.
- Given the database down, storage unwritable, a pending migration or shutdown in progress, then 503 `not_ready` with the failing check named.

**FR-CORE-23 Graceful shutdown.** On SIGTERM or SIGINT the server stops taking work, finishes what it can within `SHUTDOWN_TIMEOUT_MS`, releases what it can't, and exits.
- Given an in-flight request at SIGTERM, then it completes; new connections are refused; readiness answers 503.
- Given a running job at SIGTERM that doesn't finish in time, then it is put back to `queued` with its attempt refunded, so the next start runs it.
- Given the timeout passes, then the process exits with code 1.

**FR-CORE-25 Integration token.** `requireIntegrationToken` guards routes called by other services, not by browsers. It reads `X-Integration-Token` and compares it with `INTEGRATION_TOKEN` in constant time (both hashed first, so lengths do not leak).
- Given a missing or wrong token, then 401 `invalid_integration_token` and the handler never runs. Given `WHATSAPP_ENABLED=false` or no `INTEGRATION_TOKEN`, then 503 `integration_unavailable`.
- Given a session cookie and no token, then 401. The token never opens a session route.
- The route sits outside the session guard and the Origin check; the header is redacted in logs.
- Core mounts every integration route under `/api/v1/integrations` before CORS, the Origin check, the session loader and the general limiter, with its own 16 KB JSON body limit (`createIntegrationsRouter` in `core/http/integration-token.ts`). An unknown path there answers 401 without the token and 404 with it.

**FR-CORE-26 Integration events.** `send_integration_event` (job) POSTs `{ event, phone, text, data }` to `N8N_EVENTS_URL` with `X-Integration-Token: <N8N_EVENTS_TOKEN>`. Its payload holds `{ event, data }`; the artist is the job's owner. The whatsapp module supplies the phone and text when the job runs, through `events.setRecipientResolver` ([whatsapp.md](whatsapp.md) §6.2). Modules call `events.enqueue(event, userId, data)`.
- Given `N8N_EVENTS_URL` is unset, then `events.enqueue` does nothing and the caller carries on. Given no recipient (no resolver, or the artist has no linked phone), then the job ends without a request.
- Given a 5xx, a timeout or a connection error, then it retries (5 attempts, core's backoff); given a 4xx, then `PermanentJobError`. The job is deleted on success, so no phone or text outlives it; a refused event fails with `event_refused`.

**FR-CORE-27 Safe downloader.** `safeDownload(url, { max_bytes, timeout_ms, accept })` fetches a user-supplied link without letting it reach internal services. `fetchMedia(url, { origin, api_key, max_bytes, timeout_ms })` fetches a WhatsApp attachment from the one configured origin with the gateway key, no redirects; any other origin is `UnsafeUrlError("origin")`. Both are reached as `core.downloads.*`; name resolution and the HTTPS connection sit behind the injectable `DownloadNetwork` edge (`createApp` dep `network`). Beats' import uses them ([beats.md](beats.md) FR-BEAT-18).
- Given a scheme other than https, a user-info part in the URL, or a port other than 443, then `UnsafeUrlError("scheme")`.
- Given a host whose resolved addresses include a loopback, private, link-local, unique-local, multicast, unspecified or IPv4-mapped private address, then `UnsafeUrlError("address")`. Every returned address is checked and the connection is made to a checked address.
- Given a redirect, then it is followed at most 3 times and each target is checked again; a redirect to http is refused.
- Given a content type outside `accept`, then `UnsafeUrlError("content_type")` before the body is read. Given a body past `max_bytes` (declared or streamed), then `UnsafeUrlError("too_large")` and the temp file is deleted. Given the total time passes `timeout_ms`, then it aborts.
- A non-2xx answer is `DownloadFailedError(retryable)`, retryable for 5xx and network errors. The result is a temp file under `<STORAGE_DIR>/tmp/` and the response's content type. URLs are never logged.

**FR-CORE-24 App factory. `createApp(deps)` builds the Express app and the job worker from injected collaborators (`config`, `logger`, `db`, `storage`, `mailer`, `ai`, `audio`, `clock`, `engine`); `main.ts` builds the real ones; tests build fakes at the process edge.
- Given `main.ts`, then it reads the lyric engine's data bundle (`shared/data/dist/engine-data.<hash>.txt`, path from the bundle manifest), builds `engine = createEngine(loadEngineData(files))` once, and passes it as `deps.engine`; a missing or mismatched bundle stops startup with exit code 1.
- Given the test harness, then `createApp` gets a real MongoDB replica-set connection, a temp storage dir, the real engine with its packs, and the fakes for mailer, ai, audio and clock, and nothing reads globals.
- Given the harness's `jobs.runUntilIdle()`, then every due job runs to a terminal or deferred state before it resolves.

## 3. Screens and interactions

Core has no screens. What the artist sees from it, rendered by the client foundation:

- **Errors.** A toast or inline message uses the problem's `detail`. 500s add "Reference: <request_id>" so support can find the log line.
- **Rate limits.** 429 shows "Too many tries. Try again in N minutes," with N from `Retry-After`; buttons that caused it stay disabled until then.
- **Long tasks.** A job-backed action shows a progress state from `GET /jobs/{job_id}` (`queued`, `running` with percent, `succeeded`, `failed` with the error message and a retry button where the module offers one, `cancelled`). Polling follows `docs/specs/client.md` FR-UI-07.
- **Playback and avatars.** `<audio>`, wavesurfer and `<img>` point straight at `/api/v1/files/{file_id}`; scrubbing works because of Range support.
- **Maintenance.** When the API answers 503 `not_ready`, the client shows "BARZ is restarting, try again in a moment."

## 4. API

All under `/api/v1`. Shapes are in `shared/src/contracts/common.ts`.

| Method | Path | Purpose | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/health` | Liveness and version | anyone | 200 | — |
| GET | `/health/ready` | Readiness with dependency checks (`ok`, `fail` or `unconfigured` each, no error text) | anyone | 200 | 503 `not_ready` |
| GET, HEAD | `/files/{file_id}` | Stream the owner's file, Range and ETag aware | verified | 200, 206, 304 | 401 `unauthenticated`, 404 `not_found`, 416 `range_not_satisfiable`, 429 `rate_limited` |
| GET | `/jobs/{job_id}` | Job status for the owner | verified | 200 | 401 `unauthenticated`, 404 `not_found`, 429 `rate_limited` |
| POST, DELETE | `/test/audio-faults` | Arm or clear audio fault injection for the signed-in user (only with `AUDIO_FAULT_INJECTION=true`, never in production) | user | 204 | 400 `validation_failed`, 401 `unauthenticated`, 404 `not_found` (flag off) |

File responses carry `Content-Type` from the record, `Accept-Ranges: bytes`, `ETag: "<file_id>"` (stored files never change; also used for `If-Range`), `Cache-Control: private, no-cache` (the browser keeps a copy but must ask the server, which checks the session, before each use, so a beat isn't downloaded again on every visit), `X-Content-Type-Options: nosniff` and `Content-Disposition: inline`; `?download=1` switches to `attachment` with the record's `download_name` (RFC 6266 `filename*`). Job responses carry `Cache-Control: no-store`.

## 5. Data

Core owns `files`, `jobs` and `rate_limits`, plus migrate-mongo's `changelog` (no `changelog_lock`: the run lock is off, FR-CORE-07).

**files**
- `owner_id` ObjectId, required. `kind` enum `avatar | beat | take | render | analysis | stem` (a beat's or take's derived copies keep the subject's kind; a render's audio, listen copy and peaks are `render`; analysis data files are `analysis`; a split's uploaded source, stems and their peaks are `stem`; the role of each file is its slot in the owning record). `storage_key` string, unique, matches the key pattern. `mime` string ≤ 100. `ext` string ≤ 8. `bytes` int ≥ 1. `sha256` 64-hex. `duration_ms` int or null (audio, set by ingest). `download_name` string ≤ 120 or null. `created_at`.
- Indexes: `{ storage_key: 1 }` unique (sweep lookups); `{ owner_id: 1, created_at: -1 }` (quota sum, user cleanup).
- Deletion: by the owning module through `delete_file_for_owner`, and by `delete_all_for_user` at account deletion.

**jobs**
- `type` enum (§6.3). `owner_id` ObjectId or null (system jobs). `payload` object ≤ 16 KiB. `status` enum `queued | running | succeeded | failed | cancelled`. `attempts` int, `max_attempts` int. `run_at` Date. `locked_until` Date or null. `lease_token` string or null. `worker_id` string or null. `cancel_requested` bool. `progress` int 0–100. `result` object ≤ 16 KiB or null. `error` `{ code ≤ 64, message ≤ 300 }` or null. `dedupe_key` string ≤ 200, present only while queued or running. `started_at`, `finished_at`, `expire_at` Date or null. `created_at`, `updated_at`.
- Indexes: `{ status: 1, type: 1, run_at: 1 }` (claim); `{ status: 1, locked_until: 1 }` (stuck sweep); `{ owner_id: 1, type: 1, status: 1 }` (per-user active cap, cancel, delete); `{ dedupe_key: 1 }` unique, partial on `dedupe_key` of type string (dedupe); `{ expire_at: 1 }` TTL, `expireAfterSeconds: 0` (retention).

**rate_limits**
- `_id` string `<policy>:<key>` (emails appear only as SHA-256 hashes). `hits` int. `expires_at` Date.
- Indexes: `_id` (lookup); `{ expires_at: 1 }` TTL.

Retention: jobs per FR-CORE-18; rate-limit windows by TTL; files until their owner or module deletes them.

## 6. Jobs and integrations

### 6.1 Configuration

Every variable, as `.env.example` lists it. Booleans accept only `true` or `false`. Secrets are marked; they are never logged or echoed in errors.

| Variable | Meaning | Required / default | Validation |
|---|---|---|---|
| `NODE_ENV` | Runtime mode | `development` | `development`, `test`, `production` |
| `HOST` | Bind address | `127.0.0.1` (compose sets `0.0.0.0`) | IP or hostname |
| `PORT` | HTTP port | `3000` | int 1–65535 |
| `APP_ORIGIN` | The studio's public origin: Origin check, email links, cookie mode | required | URL origin with no path; `https` in production |
| `APP_VERSION` | Build id shown by `/health` | `dev` | `[A-Za-z0-9._-]{1,64}` |
| `TRUST_PROXY_HOPS` | Reverse proxies in front (Caddy is 1) | `0` | int 0–3 |
| `LOG_LEVEL` | pino level | `info` (`silent` in test) | pino level names |
| `MONGODB_URI` | Connection string including the database name | required | `mongodb://` or `mongodb+srv://` with a database path |
| `STORAGE_DIR` | Storage root shared with the audio service | required | path; must exist and be writable at startup |
| `STORAGE_QUOTA_BYTES` | Per-user storage quota | `2147483648` (2 GiB) | int ≥ 10485760 |
| `STORAGE_ORPHAN_SWEEP` | The daily cleanup deletes stored files older than a day with no `files` record; off for the e2e stacks, which share the dev storage folder with another database | `true` | boolean |
| `MAIL_TRANSPORT` | `smtp` or `file` | `smtp` in production, `file` otherwise | `file` refused in production |
| `MAIL_FROM` | From header | required | `Name <address>` or address |
| `MAIL_DIR` | Output folder of the file transport | `.data/mail` | path |
| `SMTP_HOST` | SMTP server | all three or none; none means email is unavailable | hostname |
| `SMTP_PORT` | SMTP port | `587` | int |
| `SMTP_SECURE` | TLS from connect (port 465); otherwise STARTTLS is required | `false` | boolean |
| `SMTP_USER` | SMTP user | with `SMTP_HOST` | non-empty |
| `SMTP_PASSWORD` | SMTP password (secret) | with `SMTP_HOST` | non-empty |
| `AI_PROVIDER` | `anthropic` (the real Claude client) or `stub` (deterministic stub for development, tests and the e2e stack) | `anthropic` | `stub` refused in production |
| `ANTHROPIC_API_KEY` | Claude key (secret) | optional; missing means the AI is unavailable | starts with `sk-ant-` |
| `AI_MODEL` | Model for the whole app | `claude-sonnet-5-5` | `claude-sonnet-5-5`, `claude-opus-5-5` |
| `AI_TIMEOUT_MS` | Default per-request Claude timeout; the ai module's per-action deadlines (ai spec §7.1) override it per request | `60000` | int 5000–600000 |
| `AUDIO_SERVICE_URL` | Internal audio service base URL | required | `http(s)` URL |
| `AUDIO_SERVICE_TOKEN` | Shared token for the audio service, sent as `X-Audio-Token` (secret) | required | ≥ 32 characters |
| `AUDIO_SERVICE_TIMEOUT_MS` | Default audio call timeout, also the `X-Deadline-Ms` budget | `120000` | int 1000–900000 |
| `AUDIO_FAULT_INJECTION` | Mount the test-only `/test/audio-faults` route (FR-CORE-21) | `false` | boolean; `true` refused in production |
| `JOB_WORKER_ENABLED` | Run the worker in this process | `true` (`false` in test) | boolean |
| `JOB_WORKER_CONCURRENCY` | Total jobs running at once in this process | `4` | int 1–32 |
| `JOB_POLL_INTERVAL_MS` | Idle polling interval | `1000` | int 100–60000 |
| `SHUTDOWN_TIMEOUT_MS` | Hard cap on graceful shutdown | `25000` | int 1000–120000 |

Module variables are defined in their module's spec, added to `config.ts` and `.env.example` in the same change, and prefixed with the module. Today's set:

| Variable | Owner | Meaning | Default | Validation |
|---|---|---|---|---|
| `AI_DAILY_BUDGET_USD` | ai | Spend cap per artist per UTC day | `1.00` | number 0.01–100 |
| `AI_MONTHLY_BUDGET_USD` | ai | App-wide spend ceiling per UTC month; reaching it answers 503 `ai_paused` | `100` | number 1–100000 |
| `WHATSAPP_ENABLED` | whatsapp | Turns the WhatsApp module and its routes on | `false` | boolean |
| `INTEGRATION_TOKEN` | whatsapp | Token n8n sends to BARZ as `X-Integration-Token` (secret) | required when `WHATSAPP_ENABLED=true` | ≥ 32 characters |
| `N8N_EVENTS_URL` | whatsapp | n8n webhook BARZ posts events to | unset: events are skipped | `http(s)` URL; set together with the token |
| `N8N_EVENTS_TOKEN` | whatsapp | Token BARZ sends to n8n (secret) | with `N8N_EVENTS_URL` | ≥ 32 characters |
| `WHATSAPP_BOT_NUMBER` | whatsapp | The bot's number shown in Settings | unset: no number is shown | E.164 |
| `WHATSAPP_MEDIA_ORIGIN` | whatsapp | The only origin an attachment may be fetched from (the WAHA service) | unset: attachment imports fail with `download_failed` | URL origin, no path |
| `WAHA_API_KEY` | whatsapp | Key BARZ sends to WAHA when fetching an attachment (secret) | optional | non-empty |
| `BEAT_IMPORT_YOUTUBE` | beats | Allows YouTube imports through the audio service | `false` | boolean |
| `BEAT_IMPORT_MAX_MB` | beats | Largest file an import accepts, in MiB | `50` | int 1–120 |
| `MIX_RENDER_CONCURRENCY` | mix | Render jobs running at once in this process (the `render` concurrency group) | `2` | int 1–8 |
| `STEMS_ENABLED` | stems | Allows stem splits; `false` answers `stems_unavailable` to every split, beat and cleaned-take request | `true` (production compose sets `false`) | boolean |
| `STEMS_MAX_SECONDS` | stems | Longest input a split accepts | `360` | int 1–900 |

The audio service reads its own environment with pydantic-settings, at startup, with no default for secrets or paths: `AUDIO_SERVICE_TOKEN` (the same secret), `STORAGE_DIR` (the same volume at the same path), `MODEL_DIR`, `AUDIO_WORKERS` (uvicorn worker processes, `2`), `AUDIO_THREADS_PER_WORKER` (`2`) and `LOG_LEVEL`. The analysis spec's audio service platform section defines them; `.env.example` lists them under an `# audio` heading.

It also reads the optional GPU splitter's settings (stems, ADR 0016). All three are empty by default, which means every split runs on the CPU; setting only some of them stops the service at startup:

| Variable | Meaning | Validation |
|---|---|---|
| `STEMS_REMOTE_URL` | Base URL of the splitter deployed on Modal | `https` URL (`http` only on loopback) |
| `STEMS_REMOTE_TOKEN_ID` | Modal proxy token ID, sent as `Modal-Key` (secret) | set with the other two |
| `STEMS_REMOTE_TOKEN_SECRET` | Modal proxy token secret, sent as `Modal-Secret` (secret) | set with the other two |

Compose files (core owns them): `docker-compose.yml` (development MongoDB replica set and the audio service), `docker-compose.e2e.yml` (an overlay that runs the server and client from the built images with `AI_PROVIDER=stub`, `MAIL_TRANSPORT=file` and `AUDIO_FAULT_INJECTION=true` for browser journeys), and `deploy/docker-compose.prod.yml` (images tagged by `IMAGE_TAG`, Caddy, server, audio, MongoDB and a `backup` service). Scripts: `pnpm --filter @barz/server migrate up` (the migration runner; the server image runs `node dist/migrate.js up`), and `pnpm --filter @barz/server seed` (a verified demo artist with a profile, a song with lyrics, a beat and a take, created through the real services; refuses to run when `NODE_ENV=production`).

### 6.2 Storage, uploads and limits

- **Key pattern:** `<kind>/<h2>/<h32>.<ext>`, where `h32` is 32 random hex characters (128 bits) and `h2` its first two characters, for example `take/3f/3fa9…c2.webm`. The owner id never appears in a key. The temp area is `<STORAGE_DIR>/tmp/`, outside the key space.
- **Upload limits per kind** (constants in `shared/src/contracts/common.ts` → `UPLOAD_LIMITS`, so the client shows them):

| Kind | Max bytes | Allowed by magic bytes (detected `ext`) | 415 code | Uploaded by |
|---|---|---|---|---|
| `avatar` | 5 MiB | `jpg`, `png`, `webp` | `unsupported_image_format` | profile (re-encoded before storing) |
| `beat` | 120 MiB | `wav`, `aif`, `flac`, `mp3`, `m4a`, `aac`, `ogg`, `opus`, `webm` | `unsupported_audio_format` | beats |
| `take` | 100 MiB | `wav`, `aif`, `flac`, `mp3`, `m4a`, `mp4`, `aac`, `ogg`, `opus`, `webm` | `unsupported_audio_format` | recordings |
| `render` | not uploadable | written by the audio service | — | mix |

  "MB" in any spec's upload limit means MiB (2^20 bytes), the unit these constants use. The allowlist is keyed by the detected extension, not the detected MIME: browser recordings sniff as `video/webm` or `video/mp4`. Ingest (audio service) confirms an audio-only stream and the duration; the beats and recordings specs set duration caps. Multipart rules: exactly one file part named `file`, at most 10 text fields of at most 16 KiB each (a JSON `metadata` part fits), file name kept only as a sanitised `download_name`.
- **Quota:** `check_quota(user_id, bytes)` sums the user's `files.bytes` and throws 413 `quota_exceeded` if `used + bytes > STORAGE_QUOTA_BYTES`. It runs before streaming (with `Content-Length`) and again with the real size before the record is written; two parallel uploads can overshoot by at most one file, which the next upload sees. Renders check the quota with the module's size estimate before the job calls the audio service.
- **Cleanup:** `cleanup_storage` runs daily at 03:00 Asia/Karachi (`jobs.schedule`). It deletes temp files older than 24 h and storage files without a record older than 24 h, logs counts and missing-file ids, and logs one `ops_summary` line for the operator: free disk on `STORAGE_DIR`, total stored bytes, active jobs by type, the oldest queued job's wait, and failed jobs in the last 24 h.

### 6.3 Jobs

Contract for every module:

- A module registers a handler per type at startup: `jobs.register(type, { payload_schema, handler, concurrency, concurrency_group?, timeout_ms, max_attempts })`. The handler gets `(payload, ctx)` where `ctx` has `job_id`, `owner_id`, `attempt`, `signal` (AbortSignal for timeout, cancel and shutdown), `progress(pct)` (throttled to one write per 2 s) and `logger`. It returns a `result` object (resource ids, never file paths) or throws. A type with no registered handler at claim time is never claimed.
- Enqueue: `jobs.enqueue(type, payload, owner_id, { dedupe_key?, run_at?, session? })`. The payload holds resource ids only; the owner travels on the job. With `session` the insert runs inside the caller's transaction, so a record and its job commit or abort together.
- Recurring system jobs: `jobs.schedule(type, { every_ms } | { daily_at, time_zone })`, called at startup by the owning module, keeps one queued job with `owner_id: null` and the dedupe key `schedule:<type>`.
- Concurrency: per type, plus an optional named group whose cap applies to all its types together (mix's `render` group, capped by `MIX_RENDER_CONCURRENCY`); `JOB_WORKER_CONCURRENCY` caps the process.
- Errors: `PermanentJobError(code, message)` fails at once; `JobDeferred(delay_ms)` reschedules without using an attempt (a job deferred past 24 h fails with `deferred_too_long`); `AudioBusyError` becomes `JobDeferred(retry_after_ms)`; `AudioUnavailableError`, `AiUnavailableError`, timeouts and unknown errors are retryable. `error.message` must be safe to show the artist; internals go to the log.
- Handlers are idempotent: a retried or recovered job must not duplicate output. They write outputs under fresh keys and create records last.
- Claim: one `findOneAndUpdate` on `{ status: "queued", type: { $in: types_with_capacity }, run_at: { $lte: now } }` sorted by `run_at`, setting `status: "running"`, a new `lease_token`, `worker_id`, `locked_until = now + lease` and `$inc attempts`.
- Lease 60 s, heartbeat every 20 s filtered on `{ _id, lease_token, status: "running" }`; a failed heartbeat or `cancel_requested` aborts `ctx.signal`. Completion writes filter on the lease token too.
- Backoff: `min(10 min, 15 s × 2^(attempt−1))`, times a random factor 0.8–1.2.
- Per-user cap: 10 active (queued or running) jobs per type per user; system jobs, clean-up jobs (`purge_song`, `delete_account`, `cleanup_storage`, `render_sweep`) and `send_integration_event` are exempt, so deleting never answers 429 and a burst of finished imports never loses a message.

| Type | Owner module (handler) | Enqueued by | Concurrency | Timeout | Max attempts | Schedule |
|---|---|---|---|---|---|---|
| `send_email` | core | `queueEmail` | 2 | 30 s | 6 | — |
| `send_integration_event` | core | whatsapp, beats | 2 | 15 s | 5 | — |
| `import_beat` | beats | beats, for whatsapp | 1 | 10 min | 3 | — |
| `cleanup_storage` | core | `jobs.schedule` | 1 | 30 min | 3 | daily 03:00 Asia/Karachi |
| `delete_account` | auth | auth | 1 | 10 min | 10 | — |
| `purge_song` | songs | songs | 2 | 2 min | 5 | — |
| `ingest_audio` | analysis | beats and recordings, through analysis | 1 | 5 min | 3 | — |
| `analyze_beat` | analysis | analysis | 1 | 5 min | 3 | — |
| `analyze_take` | analysis | analysis | 1 | 10 min | 3 | — |
| `delivery_feedback` | ai | analysis, when the artist asks | 2 | 2 min | 3 | — |
| `ai_chat_summary` | ai | ai | 2 | 90 s | 3 | — |
| `render_chain` | mix | mix | group `render` | 15 min | 3 | — |
| `render_mix` | mix | mix | group `render` | 15 min | 3 | — |
| `render_master` | mix | mix | group `render` | 15 min | 3 | — |
| `mix_feedback` | mix (calls `ai.mix_advice`) | mix | 2 | 2 min | 2 | — |
| `render_sweep` | mix | `jobs.schedule` | 1 | 10 min | 3 | hourly |
| `split_stems` | stems | stems | 1 | 20 min | 3 | — |
| `stems_to_beat` | stems (calls beats' `importFromStorage`) | stems | 1 | 5 min | 3 | — |
| `clean_take` | stems (calls recordings' `createCleanedTake`) | stems | 1 | 5 min | 3 | — |

Each row matches its owning spec, which explains the numbers; a change to a row changes that spec and this table together. `JOB_TYPES` in `shared/src/contracts/core.ts` lists every type, and the registry in code is checked against it at startup.

### 6.4 Email

- Templates (text and HTML, English, no images or tracking): `verify_email` `{ verify_url, expires_in_hours }`, `account_exists` `{ sign_in_url, reset_request_url }`, `reset_password` `{ reset_url, expires_in_minutes }`, `password_changed` `{ changed_at, reset_request_url }`, `account_deleted` `{}`. Each has a Zod data schema checked by `queueEmail`.
- SMTP through nodemailer with `connectionTimeout` 10 s, `greetingTimeout` 10 s, `socketTimeout` 20 s and `requireTLS` unless `SMTP_SECURE`. `verify()` runs once at startup; a failure is logged as a warning and does not block startup.
- Links put tokens in the fragment (`#token=…`) so they never reach server logs or `Referer`.

### 6.5 External clients

- **Claude:** official Anthropic SDK, `timeout: AI_TIMEOUT_MS`, `maxRetries: 2`. Built on first use. The ai module owns prompts, streaming and budgets.
- **Audio service:** `fetch` with `AbortSignal.timeout`, headers `X-Audio-Token`, `X-Request-Id`, `X-Job-Id` (in jobs) and `X-Deadline-Ms`, JSON in and out, endpoints under `/v1/`. `audio.health()` calls `GET /v1/health` with a 2 s timeout. The server allocates every output key with `storage.newKey`; the service writes outputs to those keys atomically (temp then rename) and never deletes; the calling job registers each output with `files.createFileRecord` after the call succeeds. Each calling module mirrors the service's Pydantic models in its own Zod schemas (analysis in `server/src/modules/analysis/audio-contracts.ts`, mix in `server/src/modules/mix/audio-contracts.ts`). Core owns the service shell (`audio/app/main.py`, `audio/app/core/`); its contract (auth, headers, keys, errors, concurrency) is the audio service platform section of the analysis spec.
- **Lyric engine:** the server's `deps.engine` (FR-CORE-24); modules use it, never load the packs themselves.

### 6.6 Functions core exports to modules

Names are as the code spells them; modules reach them through `CoreServices` (`.claude/skills/core/SKILL.md`, "How a module plugs in").

- Storage: `storage.newKey(kind, ext)`, `storage.put(key, source)`, `storage.open(key, range?)`, `storage.stat(key)`, `storage.delete(key)`.
- Files: `files.receiveUpload(req, ownerId, kind)`, `files.storeUpload(ownerId, received)`, `files.discardUpload(received)`, `files.storeBuffer(ownerId, kind, buffer, meta)`, `files.createFileRecord(ownerId, { kind, storage_key, mime, ext, bytes, sha256, duration_ms?, download_name? })` (registers a file the audio service wrote, after `storage.stat` confirms it), `files.getFileForOwner(ownerId, fileId)`, `files.sendFile(req, res, ownerId, fileId, { attachment_name?, as_attachment? })`, `files.checkQuota(ownerId, bytes)`, `files.deleteFileForOwner(ownerId, fileId)`, `files.deleteAllForUser(userId)`.
- Jobs: `jobs.register(type, definition)`, `jobs.enqueue(type, payload, ownerId, { dedupe_key, run_at, session })`, `jobs.schedule(type, schedule)`, `jobs.getJobForOwner(ownerId, jobId)`, `jobs.cancelAllForUser(userId)`, `jobs.countRunningForUser(userId)`, `jobs.deleteAllForUser(userId)`.
- Email: `email.queueEmail(template, to, data, ownerId, { session? })`; the edge collaborator is `mailer.send(to, message)`, called only by the `send_email` handler.
- Events: `events.enqueue(event, userId, data, { session? })`, `events.setRecipientResolver(resolver)`, `events.enabled`.
- Downloads: `downloads.safeDownload(link, { max_bytes, timeout_ms, accept, signal? })`, `downloads.fetchMedia(link, { origin, api_key, max_bytes, timeout_ms, signal? })`; both return a temp file and its content type.
- Integrations: `createAiClient({ ai, logger })`, `toAiError(error)`, `audio.request(path, body, schema, { timeoutMs?, requestId?, jobId?, userId? })`, `audio.health()`, `engine`.
- HTTP: `rateLimit(policy, { key, limit?, fail_open? })`, `limits.check/hit/reset(policy, key)`, `withTransaction(fn)`, the typed errors (`NotFoundError`, `ConflictError(code)`, `ForbiddenError(code)`, `ValidationError`, `PayloadTooLargeError(code)`, `UnsupportedMediaTypeError`, `ServiceUnavailableError(code)`), and `clock.now()`.

## 7. Rules and edge cases

### 7.1 Error code catalogue

`ProblemCode` in `contracts/common.ts` is the union of both tables; a module that needs a new code adds a row to the module table and the enum in the same change. A code means one thing everywhere.

**Platform codes** (any module may answer them):

| Code | Status | When |
|---|---|---|
| `validation_failed` | 400 | Body, query or params fail the contract; `errors` holds field messages |
| `invalid_json` | 400 | Body is not valid JSON |
| `upload_missing` | 400 | Multipart without exactly one `file` part |
| `unauthenticated` | 401 | No session, or it expired or was revoked |
| `email_not_verified` | 403 | Signed in, email not verified (auth's guard) |
| `origin_rejected` | 403 | State-changing request without an allowed `Origin` |
| `not_found` | 404 | Unknown route, malformed or unknown id, or someone else's record |
| `method_not_allowed` | 405 | Known path, unsupported method |
| `payload_too_large` | 413 | JSON body over 256 KiB |
| `file_too_large` | 413 | Upload over its kind's cap |
| `quota_exceeded` | 413 | Upload or render would pass the user's storage quota |
| `unsupported_media_type` | 415 | Wrong request content type for the route |
| `unsupported_audio_format` | 415 | Beat or take bytes are not an allowed audio container |
| `unsupported_image_format` | 415 | Avatar bytes are not JPEG, PNG or WebP |
| `range_not_satisfiable` | 416 | Range starts past the end of the file |
| `rate_limited` | 429 | Over a rate limit; `Retry-After` set |
| `job_limit_reached` | 429 | 10 active jobs of that type already |
| `internal_error` | 500 | Unexpected failure; logged with the request id |
| `ai_unavailable` | 503 | Claude unconfigured, down, overloaded or timed out |
| `audio_service_unavailable` | 503 | Audio service down or timed out during a request |
| `not_ready` | 503 | Readiness fails or the server is shutting down |

**Module codes** (answered only by their owner):

| Code | Status | Owner | When |
|---|---|---|---|
| `token_invalid` | 400 | auth | Verification or reset token unknown, used or expired |
| `password_incorrect` | 400 | auth | Re-entered current password is wrong |
| `invalid_credentials` | 401 | auth | Sign-in email or password wrong, one answer for both |
| `email_already_verified` | 409 | auth | Resend asked for a verified account |
| `image_too_small` | 400 | profile | Avatar under 128 × 128 px |
| `image_unreadable` | 400 | profile | Avatar sniffs as an image but can't be decoded |
| `revision_conflict` | 409 | songs, mix | Write against a stale revision (a song draft, a mix's `If-Match`) |
| `song_limit_reached`, `draft_limit_reached`, `version_limit_reached` | 409 | songs | Per-artist or per-song caps |
| `draft_target_changed`, `version_in_use` | 409 | songs | See the songs spec |
| `beat_not_found` | 404 | songs | A song link names a beat that isn't in the artist's library |
| `beat_unavailable` | 409 | songs | A song link names an archived or not yet ready beat |
| `custom_tag_limit` | 400 | beats | Too many custom tags |
| `duplicate_beat`, `beat_in_use`, `beat_not_ready`, `no_candidates` | 409 | beats | See the beats spec |
| `beat_fixed_for_recorded_take` | 400 | recordings | Recorded take's beat can't change |
| `take_limit`, `take_in_mix` | 409 | recordings | See the recordings spec |
| `not_retryable` | 409 | beats, recordings, ai | Retry asked for something that can't be retried (a permanent failure, a refused turn) |
| `idempotency_key_reused` | 422 | recordings | Same `Idempotency-Key`, different request |
| `different_songs` | 400 | analysis | Comparison of takes from two songs |
| `analysis_not_ready` | 409 | analysis, mix | The take has no ready analysis yet |
| `take_not_ready` | 409 | analysis, mix | The take isn't ingested yet |
| `not_latest_message`, `generation_in_progress`, `target_not_found`, `suggestion_resolved` | 409 | ai | See the ai spec |
| `ai_refused` | 422 | ai | Claude declined the request |
| `ai_budget_exceeded` | 429 | ai | The artist's daily AI budget is used; `Retry-After` to 00:00 UTC |
| `ai_invalid_output` | 502 | ai | Claude's output failed its schema twice |
| `ai_paused` | 503 | ai | The app's monthly AI ceiling is reached |
| `server_restarting` | 503 | ai | A streamed reply ended by shutdown; sent only as the SSE `error` event |
| `invalid_range` | 400 | mix | Preview range under 5 s, over 60 s or outside the song |
| `mix_exists`, `nothing_to_mix`, `take_not_in_song`, `track_exists`, `track_limit`, `take_missing`, `mix_too_long`, `no_full_render`, `render_not_ready` | 409 | mix | See the mix spec |
| `revision_required` | 428 | mix | Mix write without `If-Match` |
| `invalid_integration_token` | 401 | core | Integration route without the right `X-Integration-Token` |
| `integration_unavailable` | 503 | core | Integration route while `WHATSAPP_ENABLED=false` or no `INTEGRATION_TOKEN` |
| `invalid_sender` | 400 | whatsapp | Inbound `from` is not a phone number (a group or hidden id) |
| `already_linked` | 409 | whatsapp | Link code asked for while a number is linked |
| `whatsapp_unavailable` | 503 | whatsapp | Link code asked for while WhatsApp is off |
| `split_in_progress`, `split_limit_reached`, `split_not_ready`, `already_converted` | 409 | stems | See the stems spec |
| `audio_too_long` | 422 | stems | A take longer than `STEMS_MAX_SECONDS` sent to split |
| `stems_unavailable` | 503 | stems | A split, beat or cleaned-take request while `STEMS_ENABLED=false` |

Job `error.code` values (shown through `/jobs/{id}`, not HTTP statuses): `job_timeout`, `lease_expired`, `deferred_too_long`, `payload_invalid`, `handler_failed`, `cancelled`, `mail_unavailable`, plus handler codes defined in the owning spec: `ingest_failed`, `audio_unreadable`, `no_audio_stream`, `duration_out_of_range`, `audio_response_invalid` (analysis), `render_failed` (mix), `too_long`, `quota_exceeded`, `split_failed`, `split_not_ready`, `duplicate_beat`, `take_missing`, `take_limit` (stems), and `ai_unavailable`, `ai_budget_exceeded`, `ai_refused`, `ai_invalid_output`, `ai_paused` (ai, on `delivery_feedback`).

The audio service answers its own problem codes to the server only, never to browsers: `invalid_request`, `invalid_storage_key` (400), `unauthorized` (401), `input_not_found` (404), `unsupported_audio_format` (415), `audio_unreadable`, `no_audio_stream`, `duration_out_of_range` (422), `busy` (503 with `Retry-After`), `deadline_exceeded` (504), `internal_error` (500). The calling job maps them as FR-CORE-21 says.

### 7.2 Rules

1. Nothing but `config.ts` reads `process.env`; nothing but repositories imports Mongoose models.
2. Every query carries the owner in the same filter; core's own repositories do too (`files`, `jobs`).
3. An unknown error never leaks its message; typed errors carry a safe `detail`.
4. A crash between writing a file and recording it leaves an orphan, never a record without a file; the sweep removes orphans.
5. Storage files are immutable: a new version is a new key, which is why the ETag is the file id.
6. A Range header on HEAD returns the 206 headers with no body.
7. Two enqueues with the same `dedupe_key` at the same moment: one insert wins, the other hits the unique index and returns the winner.
8. A job whose payload fails its schema at claim is `failed` with `payload_invalid`, not retried.
9. Cancelled jobs never turn into `succeeded`: completion filters on `status: "running"`.
10. The worker stops claiming once shutdown begins; recovery at the next start picks up anything left.
11. If the database is unreachable at startup, the server retries for 30 s, then exits with code 1 so Docker restarts it.
12. `unhandledRejection` and `uncaughtException` are logged as fatal and the process exits with code 1.
13. Claude and the audio service failing never crash a request: they map to 503 with a clear `detail`.
14. Email failure never fails the request that queued it; the job retries.

## 8. Security and limits

- **Mongoose globals:** `sanitizeFilter: true`, `strictQuery: "throw"`, `autoIndex: false` (indexes come from migrations in every environment), `transactionAsyncLocalStorage: true`; update pipelines are opted into per query (`updatePipeline: true`) only in core's rate-limit store.
- **HTTP:** `helmet` defaults (with `Referrer-Policy: no-referrer`) and `x-powered-by` disabled; `trust proxy` set to `TRUST_PROXY_HOPS`, never `true`; `cors()` allows exactly `APP_ORIGIN` with `credentials: true`. The intended setup is one origin (Caddy in production, the Vite proxy in development), so CORS only matters if the client is served from another port in development. Server `requestTimeout` 10 min (slow uploads), `headersTimeout` 60 s.
- **Origin check:** state-changing methods must carry `Origin` equal to `APP_ORIGIN`; SameSite=Lax cookies and JSON-only bodies are the other two layers against CSRF.
- **Rate limits:** general policy 600 requests per minute per user, 300 per minute per anonymous IP; file streaming and job polling count toward it. Module policies (auth, uploads, AI) are in their specs.
- **Storage:** keys are generated, never taken from input; every path is resolved and checked to stay inside `STORAGE_DIR`; files are served only to their owner with `nosniff`.
- **Logs:** pino redacts `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]` and the outgoing `x-audio-token`; request and response bodies are never logged; query strings are dropped from logged URLs; emails are logged as user ids only; the client IP (the real one, through `trust proxy`) is logged truncated to /24 for IPv4 and /48 for IPv6. Mail jobs log the template and job id, never the recipient or data.
- **Secrets:** `ANTHROPIC_API_KEY`, `AUDIO_SERVICE_TOKEN`, `SMTP_PASSWORD` live only in `.env` or the deploy's secrets; config errors name the variable, never the value.
- **Caddy (deploy):** one origin, `https://app.<domain>`, serving the client and proxying `/api/v1/*` to the server; HTTPS with HSTS (one year, `includeSubDomains`); request body cap 130 MB (above the largest upload); no response buffering or `encode` for `text/event-stream` and no `encode` for audio and images; an access log that records paths without query strings (the landing hand-off carries lyrics in `/sign-up?bars=`); `Permissions-Policy: microphone=(self)`; and a CSP for the client: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. Scripts are files only (the theme script is `/theme-init.js`); inline styles are allowed because Radix positions popovers with `style` attributes.

## 9. Verification

Journeys (`server/test/journeys/core.*.test.ts`, Vitest and supertest on `createApp`, real MongoDB replica set):

- **J-CORE-01 Health and readiness.** GET `/health` → 200 with `version` and `ai_provider`. GET `/health/ready` → 200 `ready`. Fake audio down → 200 `degraded`. No AI key or SMTP settings → 200 `degraded` with `unconfigured`. Shutdown flag set → 503 `not_ready`. Anonymous only.
- **J-CORE-02 Problem responses.** Unknown path for a signed-in artist, or outside `/api/v1` → 404 `not_found` problem with `request_id`; an anonymous unknown `/api/v1` path → 401 `unauthenticated` (the session guard runs before the catch-all, so private routes stay unlisted); malformed JSON → 400 `invalid_json`; 300 KiB body → 413 `payload_too_large`; `text/plain` body → 415; DELETE on `/health` → 405 with `Allow`; malformed id on `/jobs/xyz` → 404; private path anonymous → 401. No 5xx.
- **J-CORE-03 Origin check.** POST with no `Origin` → 403 `origin_rejected`; foreign `Origin` → 403; `APP_ORIGIN` → passes; GET without `Origin` → passes.
- **J-CORE-04 File streaming.** Owner gets a seeded file: GET 200 with headers; `bytes=0-1023` → 206; `bytes=-500` → 206; `bytes=999999999-` → 416; two ranges → 200; `If-None-Match` → 304; HEAD → headers only; `?download=1` → attachment. Another user → 404; anonymous → 401.
- **J-CORE-05 Job status and retries.** A job for the owner, enqueued through `jobs.enqueue` with a test-registered handler: GET `/jobs/{id}` → `queued`; `runUntilIdle` → `succeeded` with `result`. A failing test handler → `queued` with backoff, then `failed` with its code after `max_attempts`. An enqueue inside an aborted `withTransaction` leaves no job. Another user → 404; system job → 404; anonymous → 401.
- **J-CORE-06 Lease recovery and scheduling.** Claim a job, advance the clock past the lease, run the sweep → `queued` with `lease_expired`; the stale worker's completion is ignored; dedupe returns the active job; the 11th active job → 429 `job_limit_reached`. Two `jobs.schedule` calls for one type → one queued job; it runs and the next is queued an interval later. Three due jobs in a group capped at 2 → two run at once.
- **J-CORE-07 Rate limits.** Exceed the general policy with the fake clock → 429 `rate_limited` with `RateLimit`, `RateLimit-Policy`, `Retry-After`; advance past the window → 200.
- **J-CORE-08 Email.** `queueEmail` → `send_email` job → fake mailer holds `{ template, to, data }`; job document deleted. Fake mailer set to fail → retries, then `failed` with `data` scrubbed. No SMTP settings → `mail_unavailable` after the retries.
- **J-CORE-09 Uploads and quota.** Through `PUT /me/avatar`: no file → 400 `upload_missing`; PDF bytes → 415 `unsupported_image_format`; 6 MiB → 413 `file_too_large` with no temp file left; a user seeded near quota → 413 `quota_exceeded`; deleting a seeded file frees the space; aborted upload → no temp file and no record.
- **J-CORE-10 Storage cleanup.** Seed an orphan file and a temp file older than 24 h, and a younger orphan; run `cleanup_storage` → old ones gone, young one kept, record with a missing file logged.
- **J-CORE-11 Migrations.** On a scratch database: up, down, up succeed; startup with a pending migration exits with code 1.
- **J-CORE-12 Logs.** Capture pino output during a sign-up and a log-in: no cookie, password, token or email appears; `X-Request-Id` is echoed and matches the log line.
- **J-CORE-13 Shutdown.** Start the real server on a free port with a slow request and a running job; send SIGTERM → the request completes, readiness 503, the job is back to `queued` with its attempt refunded, the process exits 0 within the timeout.
- **J-CORE-14 Harness self-check.** The test database reports a replica set; its MongoDB major version equals the one pinned for production; a two-write transaction commits and a failing one rolls back; `autoIndex` is off and the migrated indexes exist.
- **J-CORE-16 Integration token.** Run on the real whatsapp route in J-WA-02 (`server/test/journeys/whatsapp.test.ts`): no header, wrong header, a session cookie alone → 401 `invalid_integration_token`; right header → 200; `WHATSAPP_ENABLED=false` → 503; the token never appears in captured logs.
- **J-CORE-17 Integration events.** `events.enqueue` → job → the fake n8n receives the body and header; a 500 retries, a 400 fails at once; no `N8N_EVENTS_URL` → nothing queued; no linked phone → dropped; the job is deleted after sending. Runs in `server/test/journeys/beats.import.test.ts`.
- **J-CORE-18 Safe downloader.** Against a local stub server and a fake resolver: `http://`, a port, user-info, 127.0.0.1, 10.0.0.1, 169.254.169.254, `::1`, `::ffff:10.0.0.1` and a name with one private address among several → refused; a redirect to a private address → refused; `text/html` → refused before the body; a body past the cap → refused with no temp file left; a slow body → timeout; a normal audio response → temp file and content type; `fetchMedia` from another origin → refused, from the set origin → the file with the API key sent. Runs in `server/test/journeys/core.downloads.test.ts`; address rules also in `server/src/core/net/address.test.ts`.
- **J-CORE-15 Integration clients. Against a local stub HTTP server at the process edge: connection refused, a 5xx and a timeout → `AudioUnavailableError`; 503 `busy` → `AudioBusyError` with the wait; a 4xx problem → `AudioRejectedError` with its code; a body failing the schema → `audio_response_invalid`; `X-Audio-Token`, `X-Request-Id` and `X-Deadline-Ms` are sent and the token is never logged. `createAiClient` without a key → unavailable; with `AI_PROVIDER=stub` → the stub, answering by `kind`; `toAiError` maps SDK timeout, 429, 529 and 5xx errors, and an `overloaded_error`, `rate_limit_error`, `api_error` or `timeout_error` event inside a started stream (a status-less `APIError`), to `ai_unavailable`; through a route, the stub's `[[fail:midstream-overload]]` (the error event after the first text) answers 503 with `Retry-After`. Config with `NODE_ENV=production` and `AI_PROVIDER=stub`, or with `AUDIO_FAULT_INJECTION=true` → exit code 1. With the flag on in test: arm two `unavailable` faults for user A → A's next two audio calls fail without a network call and user B's succeed; with the flag off → `/test/audio-faults` is 404.

Unit tests: config parsing (each rule in §6.1), problem mapping, Range parsing, key generation and validation, backoff maths, template rendering (escaping, links present), rate-limit window maths.

Browser journeys: none of core's own; every e2e journey exercises the pipeline, and `e2e` reads verification links from `MAIL_DIR`'s `.json` files.

## 10. Open questions

- **Production email provider and sender.** Which SMTP provider and which sender address and domain (SPF and DKIM must be set up for it). Until then, production runs with email reported unavailable, so no new artist can verify an address.
- **Storage quota.** 2 GiB per artist is the default (about 40 full-length WAV beats plus takes and renders). Confirm or set another number for the server's disk.
