# Core: journeys

Each flow lists the calls in the order the client or operator makes them, and the journey test that proves it.

## Play a file (J-CORE-04)

1. A feature shows a take, beat, render or avatar and sets the element's `src` to `/api/v1/files/{file_id}`.
2. The browser sends `GET` with `Range: bytes=0-` → 206 with `Content-Range`, `Accept-Ranges: bytes`, `Cache-Control: private, no-cache`.
3. Scrubbing sends further ranges → 206 each; a range past the end → 416.
4. Export uses `?download=1` (or a module route calling `files.send_file` with `attachment_name`, as mix's `/renders/{id}/download` does) → 200 with `Content-Disposition: attachment` and an RFC 6266 `filename*`.
5. Another artist's id → 404; signed out → 401.

## Follow a long task (J-CORE-05, J-CORE-06)

1. A module action (upload a beat, request a render) answers 202 with `{ job: { id, status } }`.
2. The client polls `GET /jobs/{job_id}` on the schedule in `docs/specs/client.md` FR-UI-07: `queued` → `running` with `progress` → `succeeded` with `result` ids.
3. On `failed`, the client shows `error.message` and the module's retry button where offered.
4. A retryable failure shows `queued` again with `attempts` raised until `max_attempts`.

## Upload a file (J-CORE-09)

1. The client sends `multipart/form-data` with one `file` part (and module fields) to the module's endpoint.
2. Core checks `Content-Length` against the kind's cap and the quota, streams to a temp file, sniffs the first bytes, hashes, and checks the quota again.
3. The module stores it (`store_upload` or `store_buffer`) and answers with its resource.
4. Errors: 400 `upload_missing`, 413 `file_too_large` or `quota_exceeded`, 415 `unsupported_audio_format` or `unsupported_image_format`. A wrong request Content-Type is 415 `unsupported_media_type`.

## Hit a limit (J-CORE-07)

1. Requests beyond a policy answer 429 `rate_limited` with `RateLimit`, `RateLimit-Policy` and `Retry-After`.
2. The client disables the action and shows the wait time; after the window the next request succeeds.

## Get a clear error (J-CORE-02, J-CORE-03)

1. Any failure answers problem+json with `code`, `detail` and `request_id`.
2. A 400 carries `errors` keyed by field path, mapped onto form inputs.
3. A state-changing call without an allowed `Origin` answers 403 `origin_rejected`.

## Receive an email (J-CORE-08)

1. An auth action calls `email.queueEmail`; the request answers without waiting.
2. The `send_email` job renders and delivers; in development the message appears in `.data/mail/` as `.eml` and `.json`.
3. On success the job document is deleted; on final failure its data is scrubbed.

## Fetch a link safely (J-CORE-18)

1. A module calls `core.downloads.safeDownload(link, { max_bytes, timeout_ms, accept })`.
2. A non-https link, a user-info part, another port, a private or loopback address, a redirect to either, a wrong content type or a body past the cap → `UnsafeUrlError(reason)` and no temp file stays.
3. A 5xx or network error → `DownloadFailedError(retryable)`; a normal audio answer → a temp file under `<STORAGE_DIR>/tmp/`.
4. `fetchMedia` does the same for the one WhatsApp gateway origin, with its API key and no redirects.

## Send an event to n8n (J-CORE-17)

1. A module calls `core.events.enqueue(event, userId, data)`; with `N8N_EVENTS_URL` unset nothing is queued.
2. The job reads the phone and text from the registered recipient resolver, POSTs to n8n with the token header, and is deleted.
3. A 5xx or network error retries (5 attempts); a 4xx fails at once as `event_refused`; no recipient → dropped.

## Survive a restart (J-CORE-06, J-CORE-13)

1. SIGTERM: readiness turns 503 (on connections already open), in-flight requests finish, new connections are refused.
2. Unfinished jobs go back to `queued` with their attempt refunded; the process exits.
3. On a crash instead, leases run out and the sweep requeues the jobs with `lease_expired`.
4. The next start runs them; the client's polling shows them finish.

## Operate the server (J-CORE-01, J-CORE-10, J-CORE-11, J-CORE-14)

1. Deploy: `docker compose -f docker-compose.prod.yml up -d` runs the one-off `migrate` service (`node dist/migrate.js up`) and starts the server only after it succeeds; dev runs `pnpm --filter @barz/server migrate up`; the server starts only with no pending migration. A lane proves a new migration with `pnpm --filter @barz/server migrate:check` (up, every down, up on a scratch database).
2. `GET /health` answers `{ status: "ok", version, ai_provider }`. The healthcheck calls `/health/ready` (checks `database`, `storage`, `migrations`, `audio_service`, `mail`, `ai`, each `ok`, `fail` or `unconfigured`): `ready`, `degraded` (audio service down, or mail or AI unconfigured) or 503 `not_ready`.
3. Daily at 03:00 Asia/Karachi, `cleanup_storage` removes orphans and old temp files (registered with `jobs.schedule`, as is mix's hourly `render_sweep`).
4. Migration files are `<timestamp>-<module>-<what>.ts` (erasable syntax, no relative imports); the run lock is off (`lockTtl: 0`), so migrations run from one place at a time.
5. The test harness proves it runs on a replica set of the production MongoDB major version.
6. `docker-compose.e2e.yml` overlays the stack with the built server and web images, `AI_PROVIDER=stub`, `MAIL_TRANSPORT=file` (to `.data/mail-e2e`) and `AUDIO_FAULT_INJECTION=true` for the browser journeys (the last mounts `POST`/`DELETE /api/v1/test/audio-faults`, refused in production); CI runs `E2E_REUSE_STACK=true pnpm e2e` against it (the flag makes the Playwright config start no servers of its own). `pnpm --filter @barz/server seed` runs the module seeders through the real services and refuses production.
7. Nightly, the `backup` service dumps the database and syncs the storage volume to the encrypted remote and pings the heartbeat; the `restore` profile brings a backup back (`latest --confirm-overwrite`), drilled per the deploy runbook.
