---
name: core
description: BARZ AI server platform layer. Config and env validation, the Express 5 pipeline (helmet, Origin check, CORS, body limits, session loading, the verified guard), problem+json errors and the shared error-code catalogue, pino logging with redaction, the Mongoose connection, transactions and migrate-mongo migrations, the MongoDB rate-limit store, file storage, uploads, quota and Range streaming, the MongoDB job queue and worker, email (SMTP and the dev file transport), the Claude and audio-service clients, health, graceful shutdown and the createApp test harness. Use when touching any file under the paths below.
paths:
  - "server/src/core/**"
  - "server/src/app.ts"
  - "server/src/main.ts"
  - "server/src/config.ts"
  - "server/migrations/**"
  - "server/src/migrate.ts"
  - "server/src/runtime.ts"
  - "server/src/seed.ts"
  - "server/src/modules/index.ts"
  - "server/test/support/**"
  - "server/test/fakes/**"
  - "server/test/journeys/core.*.test.ts"
  - "shared/src/contracts/common.ts"
  - "docker-compose.yml"
  - "docker-compose.e2e.yml"
  - "deploy/**"
  - ".github/**"
  - ".env.example"
  - "eslint.config.js"
---

# Core

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/core.md`.

## Invariants

- Only `config.ts` reads `process.env`. Tests pass an explicit object to `parseConfig`.
- Every error leaves through the one error middleware as problem+json with `code` and `request_id`. Unknown errors become 500 `internal_error` and their message stays in the log.
- Codes come from the catalogue in `docs/specs/core.md` §7.1 and `ProblemCode`; a new code is added to both in the same change.
- Mongoose globals: `sanitizeFilter: true`, `strictQuery: "throw"`, `autoIndex: false`, `transactionAsyncLocalStorage: true`. Operators core builds itself (`$in`, `$lte`, `$lt`) are wrapped in `mongoose.trusted()`.
- Indexes exist only through migrations, in every environment; `main.ts` refuses to start with a pending migration. Files are `server/migrations/<timestamp>-<module>-<what>.ts`, erasable TypeScript syntax only, no relative imports. migrate-mongo's run lock is off (`lockTtl: 0`; there is no `changelog_lock`), so migrations run from one place at a time.
- Storage keys come from `storage.newKey`, match the key pattern and resolve inside `STORAGE_DIR`. No filesystem path is ever built from input.
- Writes go to a temp file, are flushed and renamed. The `files` record is created after the file exists and deleted before the file is unlinked.
- The quota is a sum over `files.bytes`, checked before streaming and again before the record is written.
- After a claim, every job write filters on `lease_token`; completion also filters on `status: "running"`.
- Handlers are idempotent, return ids in `result`, and put only artist-safe text in `error.message`.
- A succeeded `send_email` job is deleted; a failed one has its `data` scrubbed (links carry tokens).
- Test-only audio fault injection: `AUDIO_FAULT_INJECTION=true` (set by `docker-compose.e2e.yml`, refused in production) mounts `POST`/`DELETE /api/v1/test/audio-faults`; without it the route is 404.
- Every external call (Claude, audio service, SMTP) has a timeout and a typed error. Audio calls send `X-Audio-Token`, `X-Request-Id`, `X-Job-Id`, `X-Deadline-Ms`.
- `jobs.enqueue(..., { dedupe_key, run_at, session })` joins the caller's transaction when `session` is set; recurring jobs use `jobs.schedule`; render jobs share `concurrency_group` `render` (`MIX_RENDER_CONCURRENCY`). Payloads never carry the owner (`ctx.owner_id`). The per-user cap (10 active per type) skips the clean-up types `purge_song`, `delete_account`, `cleanup_storage` and `render_sweep`, and `send_integration_event`, so deleting never answers 429 and finished imports never lose their message.
- `JOB_TYPES` in `shared/src/contracts/core.ts` has 16 types (send_email, send_integration_event, import_beat, cleanup_storage, delete_account, purge_song, ingest_audio, analyze_beat, analyze_take, delivery_feedback, ai_chat_summary, render_chain, render_mix, render_master, mix_feedback, render_sweep); `docs/specs/core.md` §6.3 holds owner, concurrency, timeout and attempts.
- File kinds are `avatar | beat | take | render | analysis`; caps avatar 5 MiB, beat 120 MiB, take 100 MiB; AIFF is allowed for beats and takes. Quota is 413 `quota_exceeded`, rate limits 429 `rate_limited`, `unsupported_media_type` only a wrong request Content-Type.
- Time comes from `deps.clock`; services never call `Date.now()` or `new Date()` for rules.
- `createApp(deps)` reads no globals (`deps`: `config`, `logger`, `db`, `storage`, `mailer`, `ai`, `audio`, `clock`, `engine`, and an optional `network` (the safe downloader's DNS and HTTPS edge), built for real by `openAppDeps` in `server/src/runtime.ts`, shared by `main.ts` and `seed.ts`); fakes exist only for `mailer`, `ai`, `audio`, `clock` and `network` (`server/test/fakes/network.ts`: `StubServer` plays the internet, WAHA or n8n; `FakeNetwork` resolves names to stub addresses). `AI_PROVIDER=stub` and `AUDIO_FAULT_INJECTION=true` are refused in production.
- Service-to-service routes live under `/api/v1/integrations`, mounted by `createIntegrationsRouter` (`core/http/integration-token.ts`) before CORS, the Origin check, the session loader and the general limiter: `requireIntegrationToken` (503 `integration_unavailable` when off, 401 `invalid_integration_token`, SHA-256 then `timingSafeEqual`), a 16 KB JSON limit and its own 404. A module hands its routes over as `ModuleRouters.integrations`. `X-Integration-Token` is redacted in logs.
- The verified-session guard runs before the 404 catch-all, so an anonymous request to an unknown `/api/v1` path answers 401 `unauthenticated` (private routes stay unlisted); a signed-in artist, or a path outside `/api/v1`, gets 404 `not_found`.
- The general limiter (300 a minute per client IP, 600 per signed-in account, keyed through `TRUST_PROXY_HOPS`) fails open: when MongoDB can't count, requests pass uncounted, so health still answers during an outage. Route policies fail closed unless they pass `fail_open`.
- Each request logs one line with `req.id`, method, path without query, status, duration, `user_id` (or null) and `ip` cut to /24 or /48; never a body, cookie, token or email.
- The production stack (`deploy/`) has one origin: Caddy serves the client and proxies `/api` on `APP_ORIGIN`, with core's CSP (`script-src 'self'`, `style-src 'self' 'unsafe-inline'` for Radix's style attributes), HSTS, a 130 MB body cap, no `encode` for event streams or media, and an access log without query strings.

## How a module plugs in

Each module's factory in `server/src/modules/<module>/<module>.routes.ts` is a `ModuleRouterFactory`, `(core: CoreServices) => Router`; auth's is an `AuthModuleFactory` returning `{ router, sessionLoader }`, and core mounts that loader globally. Factories run once in `createApp`, auth first. From `core`:

- `core.files`: `receiveUpload(req, ownerId, kind)`, `storeUpload(ownerId, received)`, `discardUpload(received)`, `storeBuffer(ownerId, kind, buffer, meta)`, `createFileRecord(ownerId, input)`, `getFileForOwner`, `sendFile(req, res, ownerId, fileId, { attachment_name?, as_attachment? })`, `checkQuota(ownerId, bytes)`, `deleteFileForOwner`, `deleteAllForUser`. `core.storage.newKey(kind, ext)` allocates keys for audio-service outputs.
- `core.jobs`: `register(type, { payload_schema, handler, concurrency, concurrency_group?, timeout_ms, max_attempts })` with `handler(payload, ctx)` (`ctx.job_id`, `owner_id`, `attempt`, `signal`, `progress(pct)`, `logger`), `enqueue(type, payload, ownerId, { dedupe_key?, run_at?, session? })`, `schedule(type, { every_ms } | { daily_at, time_zone })` (call it from `core.onStart`), `getJobForOwner`, `cancelAllForUser`, `countRunningForUser`, `deleteAllForUser`. Errors: `PermanentJobError`, `RetryableJobError`, `JobDeferred` from `core/jobs/errors.ts`.
- `core.email.queueEmail(template, to, data, ownerId, { session? })`; only the `send_email` handler calls `core.mailer.send(to, message)`. `core.mailer.status` is `ok` or `unconfigured`.
- `core.rateLimit(policy, { key, limit?, fail_open? })` middleware, and `core.limits.check/hit/reset(policy, key)` inside services, with a policy `{ name, limit, window_ms }`; each policy counts under its own name.
- `core.ai` (`provider`, `model`, `available`, `stream(request, { kind, signal?, timeout_ms?, max_retries? })`) and `toAiError(error)` from `core/integrations/ai.ts`; `core.audio.request(path, body, schema, { timeoutMs?, requestId?, jobId?, userId? })` (pass `userId` so test fault injection can target the artist) and `core.audio.health()`.
- `core.events`: `enqueue(event, userId, data, { session? })` queues `send_integration_event` (payload `{ event, data }`, owner on the job); `setRecipientResolver(resolver)` is set once by whatsapp and returns the phone and text when the job runs. With `N8N_EVENTS_URL` unset, `enqueue` does nothing.
- `core.downloads`: `safeDownload(link, { max_bytes, timeout_ms, accept, signal? })` for artist-supplied https links and `fetchMedia(link, { origin, api_key, max_bytes, timeout_ms, signal? })` for the one WhatsApp gateway origin; both return a temp file (`temp_path`, `bytes`, `sha256`, `head`, content type) and throw `UnsafeUrlError(reason)` or `DownloadFailedError(retryable)`.
- `core.withTransaction(fn)`, `core.clock.now()`, `core.engine`, `core.logger`, the typed errors in `core/http/errors.ts`, and `getRequestUser(req)` from `core/http/session.ts`.
- `core.onStart(task)` for startup work (schedules), and `core.addSeeder(module, seeder)` for the local demo seed: `seeder(seed)` returns the slots it filled (`artist`, `song_id`, `beat_id`, `take_id`), through the module's real services, safe to run twice.

## Settled decisions

| Decision | Why |
|---|---|
| Own MongoDB store for express-rate-limit (`rate_limits`, TTL) | Limits survive restarts and hold across instances; `rate-limit-mongo` is unmaintained |
| `limits.check/hit/reset` beside the middleware | Email-keyed limits need the parsed body, inside the service |
| busboy for multipart, `file-type` for sniffing | Direct control of the size cap, magic bytes and abort cleanup |
| Allowlist by detected extension | Browser recordings sniff as `video/webm` and `video/mp4` |
| One origin `https://app.<domain>`, CSP without inline scripts | No CORS surface; no `api.<domain>` |
| Email always through a `send_email` job | Retries; requests never wait on SMTP; reset timing hides accounts |
| Tokens in link fragments (`#token=`) | Never in proxy logs or `Referer` |
| Readiness `degraded` (200) when only the audio service is down | The studio still works for accounts, lyrics and AI |
| Unconfigured SMTP or Claude reports itself unavailable | No crash at start; partial SMTP config still fails fast |
| `cors()` allows exactly `APP_ORIGIN` | One origin in practice; never `*` |
| Problem `type` is `urn:barz:problem:<code>` | Stable and needs no docs site |
| Per-user cap of 10 active jobs per type | One artist can't starve the queue |
| `Cache-Control: private, no-cache` on files | A 10 MB beat isn't downloaded again on every visit; the copy is used only after the server has checked the session and answered 304 |
| Migrations run in a one-off `migrate` service before every server start | One runner at a time (the lock is off); a deploy can't start a server on an old schema |
| MongoDB with access control and a `barz` user limited to its database | A leaked server credential can't read or drop anything else |
| Root, backup and restore passwords in env files only their services read; backups dump as a `backup`-role user, restores write as a `restore`-role user | The server and `migrate` read all of their env file, so the root password never reaches them, and a leaked backup container can only read |
| Backups through an rclone crypt remote with clear directory names; the scripts refuse any other remote type | Contents and file names are encrypted, while lifecycle rules can still expire `mongo/` and `storage/deleted/` after 30 days |
| No volume over the audio image's `/models` | A rebuilt image never keeps running stale models |

## Read next

| Need | File |
|---|---|
| Requirements, config table, codes, journeys | `docs/specs/core.md` |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Rules shared by all modules | `.claude/skills/_LESSONS.md`, `.claude/skills/_CODING_RULES.md` |
| Decisions | `docs/decisions/0003`, `0006`, `0007`, `0011` |
| Generated API and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server test core            # J-CORE-* journeys and core unit tests
pnpm --filter @barz/server migrate:check        # up, every down, up on a scratch database
pnpm check                                      # everything, before done
pnpm --filter @barz/server seed                 # module seeders through real services; refuses production
docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --wait --build && E2E_REUSE_STACK=true pnpm e2e
docker compose -f deploy/docker-compose.prod.yml config --no-env-resolution   # with the deploy variables set
```
