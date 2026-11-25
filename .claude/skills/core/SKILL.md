---
name: core
description: BARZ AI server platform layer. Config and env validation, the Express 5 pipeline (helmet, Origin check, CORS, body limits, session loading, the verified guard), problem+json errors and the shared error-code catalogue, pino logging with redaction, the Mongoose connection, transactions and migrate-mongo migrations, the MongoDB rate-limit store, file storage, uploads, quota and Range streaming, the MongoDB job queue and worker, email (SMTP and the dev file transport), the Claude and audio-service clients, health, graceful shutdown and the createApp test harness. Use when touching any file under the paths below.
paths:
  - "server/src/core/**"
  - "server/src/app.ts"
  - "server/src/main.ts"
  - "server/src/config.ts"
  - "server/migrations/**"
  - "server/migrate-mongo-config.js"
  - "server/test/support/**"
  - "server/test/fakes/**"
  - "server/test/journeys/core.*.test.ts"
  - "shared/src/contracts/common.ts"
  - "docker-compose.yml"
  - "deploy/**"
  - ".github/**"
---

# Core

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/core.md`.

## Invariants

- Only `config.ts` reads `process.env`. Tests pass an explicit object to `parse_config`.
- Every error leaves through the one error middleware as problem+json with `code` and `request_id`. Unknown errors become 500 `internal_error` and their message stays in the log.
- Codes come from the catalogue in `docs/specs/core.md` §7.1 and `ProblemCode`; a new code is added to both in the same change.
- Mongoose globals: `sanitizeFilter: true`, `strictQuery: "throw"`, `autoIndex: false`, `transactionAsyncLocalStorage: true`. Operators core builds itself (`$in`, `$lte`, `$lt`) are wrapped in `mongoose.trusted()`.
- Indexes exist only through migrations, in every environment; `main.ts` refuses to start with a pending migration.
- Storage keys come from `storage.new_key`, match the key pattern and resolve inside `STORAGE_DIR`. No filesystem path is ever built from input.
- Writes go to a temp file, are flushed and renamed. The `files` record is created after the file exists and deleted before the file is unlinked.
- The quota is a sum over `files.bytes`, checked before streaming and again before the record is written.
- After a claim, every job write filters on `lease_token`; completion also filters on `status: "running"`.
- Handlers are idempotent, return ids in `result`, and put only artist-safe text in `error.message`.
- A succeeded `send_email` job is deleted; a failed one has its `data` scrubbed (links carry tokens).
- Every external call (Claude, audio service, SMTP) has a timeout and a typed error.
- Time comes from `deps.clock`; services never call `Date.now()` or `new Date()` for rules.
- `createApp(deps)` reads no globals; fakes exist only for `mailer`, `ai`, `audio` and `clock`.

## Settled decisions

| Decision | Why |
|---|---|
| Own MongoDB store for express-rate-limit (`rate_limits`, TTL) | Limits survive restarts and hold across instances; `rate-limit-mongo` is unmaintained |
| `limits.check/hit/reset` beside the middleware | Email-keyed limits need the parsed body, inside the service |
| busboy for multipart, `file-type` for sniffing | Direct control of the size cap, magic bytes and abort cleanup |
| Allowlist by detected extension | Browser recordings sniff as `video/webm` and `video/mp4` |
| Email always through a `send_email` job | Retries; requests never wait on SMTP; reset timing hides accounts |
| Tokens in link fragments (`#token=`) | Never in proxy logs or `Referer` |
| Readiness `degraded` (200) when only the audio service is down | The studio still works for accounts, lyrics and AI |
| Unconfigured SMTP or Claude reports itself unavailable | No crash at start; partial SMTP config still fails fast |
| `cors()` allows exactly `APP_ORIGIN` | One origin in practice; never `*` |
| Problem `type` is `urn:barz:problem:<code>` | Stable and needs no docs site |
| Per-user cap of 10 active jobs per type | One artist can't starve the queue |
| `Cache-Control: private, no-store` on files | No private audio left in a shared computer's cache |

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
pnpm --filter @barz/server migrate:check        # up, down, up on a scratch database
pnpm check                                      # everything, before done
docker compose up -d && curl -s localhost:3000/api/v1/health/ready   # real stack readiness
```
