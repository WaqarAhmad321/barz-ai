# Non-functional requirements

How well BARZ AI must work, not what it does. Every requirement has an id, a target a test or a measurement can check, and how it is verified. Module specs in [`../specs/`](../specs/README.md) cite these ids in their security and limits sections. The architecture view ties them to scenarios in [`../architecture/overview.md`](../architecture/overview.md#10-quality-scenarios).

Reference machine for every timing below: one Linux server with 4 vCPU, 16 GB RAM and an NVMe disk, running the full production compose stack ([ADR-0011](../decisions/0011-single-server-deploy-with-docker-compose.md)). Reference client: a mid-range laptop (4 cores, 8 GB) on a current Chrome, over a 20 Mbit/s connection with 80 ms round-trip time.

Verification names: **journey** means an HTTP journey test (`server/test/journeys/`), **e2e** a Playwright journey, **load** a script in `scripts/load/` run against the compose stack, **audit** a manual or tool-assisted check recorded in `docs/verification/`, **CI** a gate in the pipeline.

## 1. Security (`NFR-SEC`)

The baseline is OWASP ASVS 4.0 level 2, for the controls that apply to a first-party web app and API.

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-SEC-01 | Sessions are opaque random tokens in an HttpOnly, Secure, SameSite=Lax cookie. The database stores only a SHA-256 hash with a TTL index ([ADR-0003](../decisions/0003-server-sessions-in-httponly-cookies.md)). | Token has at least 256 bits of entropy. Idle expiry 14 days, absolute expiry 30 days. Sign-out and password change revoke sessions at once. No token reaches JavaScript, logs or URLs. | journey: cookie flags, reuse after sign-out answers 401; audit: grep of logs |
| NFR-SEC-02 | Passwords are hashed with argon2id and checked against a length rule and a common-password list. | Minimum 10 characters, maximum 128. Hash parameters at or above the OWASP minimum. Verify time on the reference server is 100 to 500 ms. Responses for unknown email and wrong password are identical in body and within 50 ms in the median. | journey; unit test on the hasher settings |
| NFR-SEC-03 | Abuse-prone routes are rate limited per IP and per account. | Sign-in: 10 per 15 minutes per IP and 5 failures per 15 minutes per email. Sign-up, password reset and email-verification resend: 5 per hour per IP. AI routes: per-user limits from the AI spec. Over the limit answers 429 with `Retry-After` and `RateLimit-*` headers. | journey: each limited route reaches 429 |
| NFR-SEC-04 | Every state-changing request is checked against an allowed `Origin`, and CORS uses an explicit allowlist with credentials. | A foreign `Origin` on POST, PATCH, PUT or DELETE answers 403 problem+json. No `Access-Control-Allow-Origin: *` anywhere. | journey |
| NFR-SEC-05 | Security headers and a strict CSP are sent on the app and the API. | Caddy and the server send HSTS (one year, includeSubDomains), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` allowing only the microphone for the app origin, `frame-ancestors 'none'`. CSP for the app: `default-src 'self'`, no `unsafe-inline` or `unsafe-eval` for scripts, `connect-src 'self'`, `media-src 'self' blob:`. Scanner grade A or better. | CI: header test against the running stack; audit: Mozilla Observatory scan before each release |
| NFR-SEC-06 | Uploads are streamed, size capped and content checked. | Size caps per kind (beat, take, avatar) from the module specs, enforced while streaming, over the cap answers 413. Type decided by magic bytes and a probe decode, never by file name or client MIME. Files are stored under random keys, served with `Content-Disposition` and `nosniff`, and only to their owner. A file that fails the probe is deleted and answers 400. | journey: oversize, wrong type, renamed file, truncated file |
| NFR-SEC-07 | Every record is scoped to its owner. | User A reading or changing user B's song, beat, take, render, file, job or suggestion gets 404, on every endpoint. Repositories filter by `{ _id, owner_id }` in the same query. | journey: two-user case for every endpoint, run in CI |
| NFR-SEC-08 | Input is validated and queries cannot be injected. | Every body, param and query is parsed by its Zod contract. Mongoose runs with `sanitizeFilter` and `strictQuery: 'throw'`. Malformed ids answer 404. No 5xx on any malformed input. | journey fuzz table per endpoint; lint rule on `$where` |
| NFR-SEC-09 | Secrets come from the environment and are validated at start. | `config.ts` exits on a missing or malformed value. No secret in the repository, images, logs or error bodies. The Anthropic key and the audio-service token exist only in the server and audio containers. | CI: secret scan (gitleaks) on every push; journey: startup fails without a required variable |
| NFR-SEC-10 | The audio service and MongoDB are unreachable from outside. | Only Caddy publishes ports (80 and 443). The audio service needs the shared token header; a request without it answers 401. MongoDB requires authentication and listens on the internal network only. | audit: external port scan of the server before launch; journey: audio service without token |
| NFR-SEC-11 | Dependencies are patched. | No known high or critical vulnerability in the lockfiles at release. Dependabot or equivalent opens updates weekly. Base images are rebuilt at least monthly. | CI: `pnpm audit`, `pip-audit`, image scan (trivy) |
| NFR-SEC-12 | Email flows use single-use hashed tokens. | Verification and reset tokens are random, hashed at rest, single use, and expire in 24 hours and 1 hour. A reused or expired token answers 400 with a stable `code`. | journey |

## 2. Privacy (`NFR-PRIV`)

Personal data held: email address, password hash, artist name, bio and profile picture, genres and languages, session user agent and creation time, and the artist's own creative work (lyrics, chat messages, beats, takes, renders). A voice recording is personal data and is treated as such. There is no analytics profile and no advertising identifier.

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-PRIV-01 | Account deletion removes everything the user owns, including files. | After `DELETE /me` completes, no document in any collection and no file on the storage volume references the user. The job reports counts per collection. Deleted within 24 hours of the request, at most 5 minutes in the normal case. | journey: create data in every module plus files, delete, then scan all collections and the volume |
| NFR-PRIV-02 | Backups do not keep deleted data forever. | Backups are kept 30 days. A deleted user's data is gone from all backups within 30 days. The privacy page says so. | audit: retention setting in the backup script; restore test checks the policy |
| NFR-PRIV-03 | Retention is bounded for operational data. | Sessions expire by TTL. Auth tokens expire by TTL. Finished jobs are kept 14 days, failed jobs 30 days. Request logs are kept 30 days. Rendered previews with no recent use are kept as the mix spec says. | journey: TTL index exists; ops check: log rotation setting |
| NFR-PRIV-04 | No personal data in logs. | Logs hold request id, method, route pattern, status, duration and user id. They never hold email, name, lyrics, chat text, cookies, tokens, request bodies or file names. | journey: a test sends known sentinel values and asserts none appears in captured log output; `redact` paths in the logger config |
| NFR-PRIV-05 | AI data handling is stated and minimal. | Lyrics and chat text for the song in use are sent to the Anthropic API to produce suggestions, and nothing else about the user is sent (no email, no name beyond the artist name the artist chose to use in prompts). Under Anthropic's commercial API terms inputs are not used to train models; the privacy page states this and links the terms. Audio files are never sent to the AI; only derived numbers and text (tempo, timing, per-bar notes) are. | audit: review of the prompt builders for fields sent; unit test on the context builder |
| NFR-PRIV-06 | The artist can see and take their data. | Each song exports as text, and each file is downloadable by its owner. A full export of the account is a documented operator script in the MVP. | journey: export endpoints; runbook |
| NFR-PRIV-07 | Cookies are limited to what the app needs. | One session cookie, no third-party cookies, no tracking scripts in the app. The landing site loads no tracker without consent. | e2e: cookie list after sign-in; Lighthouse on landing |

## 3. Performance (`NFR-PERF`)

Server timings are measured at the server over the compose network, with MongoDB warm and a seeded database of 100 users and 2,000 songs. Percentiles are over at least 1,000 requests.

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-PERF-01 | Normal reads are fast. | `GET` of a single record or a first page of a list: p95 at most 150 ms, p99 at most 400 ms, at 20 requests per second. | load |
| NFR-PERF-02 | Normal writes are fast. | Create, patch, autosave of a draft: p95 at most 250 ms at 10 requests per second. | load |
| NFR-PERF-03 | Live rhyme highlighting keeps up with typing. | On a 64-bar song of about 8 words a bar, the engine recomputes highlights for the edited bar and its neighbours in at most 8 ms (p95) per keystroke, and a full recompute of all 64 bars takes at most 50 ms (p95), on the reference client. The main thread is never blocked for more than 50 ms by the engine. | unit benchmark in `shared/` run in CI against a fixed 64-bar fixture; e2e: typing test records long tasks |
| NFR-PERF-04 | The co-writer feels immediate. | Time from sending a chat message to the first streamed token: p50 at most 1.5 s, p95 at most 3 s with `claude-sonnet-5-5`. The server's own overhead before the Claude call is at most 100 ms. | `pnpm ai:eval` latency report (live, run on demand, not in CI); journey with the fake AI measures server overhead |
| NFR-PERF-05 | Audio ingest and analysis are bounded by audio length. | Ingest (decode, normalise, waveform peaks) at most 3 s per minute of audio. Analysis (tempo, key, loudness, onsets, pitch, timing against the beat) at most 15 s per minute of audio, on the reference server with the service otherwise idle. A 3-minute take is analysed in at most 45 s. | pytest timing tests on generated 60 s audio, with a budget set 2x above the target to avoid flakes; load for the end-to-end figure |
| NFR-PERF-06 | Mix renders finish in a useful time. | A 3-minute song with a beat and up to 6 vocal tracks, each with a full chain, renders a preview in at most 45 s and a final master in at most 90 s. Progress is visible within 2 s of starting. | pytest on a generated 3-minute fixture; load |
| NFR-PERF-07 | Streaming audio starts quickly. | `GET /files/{id}` with a Range header answers the first byte within 100 ms p95 and sustains at least 20 MB/s locally. | load |
| NFR-PERF-08 | The client bundle is small. | Initial JavaScript for the sign-in route at most 180 KB gzip. Studio route chunk at most 350 KB gzip, loaded on demand. wavesurfer.js and the audio features are loaded only on routes that use them. Largest single chunk at most 400 KB gzip. | CI: bundle size check that fails the build over budget |
| NFR-PERF-09 | The app is responsive after load. | Largest Contentful Paint at most 2.5 s and Interaction to Next Paint at most 200 ms on the dashboard and studio routes on the reference client, throttled to the reference network. | audit: Lighthouse CI on the dashboard, with the production build |
| NFR-PERF-10 | The landing page scores well. | Lighthouse mobile on the Vercel build: performance at least 90, accessibility at least 95, best practices at least 95, SEO at least 95. LCP at most 2.5 s, CLS at most 0.1. GSAP and heavy effects load after first paint. | CI: Lighthouse CI on the landing preview deployment |
| NFR-PERF-11 | Queries stay indexed. | No collection scan on a hot path: every list and lookup uses an index, shown by `explain` in tests. | journey: explain assertions on the main list queries |

## 4. Reliability (`NFR-REL`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-REL-01 | Jobs survive restarts. | A job running when the server or audio container stops is claimed again after its lease expires (at most 2 minutes) and finishes with the same result. No job is lost or run to completion twice with different outputs. Job handlers are idempotent ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). | journey: kill the worker mid-job and assert completion; audio idempotency test |
| NFR-REL-02 | Failures are retried, then reported. | Transient failures retry with backoff, at most 3 attempts. After that the job is `failed` with a user-readable reason, and the UI shows it with a retry action. | journey with fakes that fail |
| NFR-REL-03 | Shutdown is graceful. | On SIGTERM the server stops accepting connections, finishes in-flight requests, stops claiming jobs, lets running jobs finish or release their lease, closes MongoDB and exits within 30 s. SSE streams receive a final `error` event with code `server_restarting`. | journey: SIGTERM during a request and a job |
| NFR-REL-04 | Dependency failures degrade with clear errors. | Claude down or slow: AI routes answer 503 `ai_unavailable` within 30 s, and the rest of the app works. Audio service down: new audio jobs queue and wait, uploads still save, and the UI says analysis is delayed. SMTP down: sign-up still succeeds and the email retries. MongoDB down: `/health/ready` fails and requests answer 503 problem+json. No raw error text reaches a client. | journey: each fake failing in turn |
| NFR-REL-05 | Backups run daily with a recovery point of 24 hours. | A MongoDB dump and a copy of the storage volume run nightly, are encrypted, and are copied off the server. RPO 24 hours. Backup failure raises an alert. | ops check: backup log and alert test |
| NFR-REL-06 | Restore is tested. | A restore runbook exists and is executed on a clean machine before launch and every quarter. Recovery time objective is 4 hours. The test restores both the database and the files and signs in as a seeded user. | audit: dated restore record in the runbook log |
| NFR-REL-07 | Availability target. | 99.5 percent monthly for the app and API (about 3.6 hours of downtime a month), excluding planned maintenance announced a day ahead. This is a target for one server, not a guarantee. | uptime monitor report |
| NFR-REL-08 | Deploys do not lose work. | A deploy restarts the server in under 30 s, drafts autosaved before the restart are kept, and the client retries failed saves without losing text. | e2e: type, restart the server, text still present |
| NFR-REL-09 | No double application of retried writes. | Retried client writes (autosave, accept suggestion) are safe: a stale revision answers 409 `revision_conflict`, a repeated accept is a no-op. | journey |

## 5. Capacity (`NFR-CAP`)

Estimated for the reference server, with the assumptions written out so they can be checked against real use.

Assumptions: an active artist session is 90 minutes. In a day an active artist sends about 30 chat messages, runs about 20 bar tools, uploads one beat, records about 6 takes of 2 minutes and renders 2 mixes. A take is stored as the browser's compressed capture (about 1 MB per minute) plus a 48 kHz 16-bit mono WAV analysis copy (about 5.8 MB per minute). A mix render is a 3-minute stereo WAV and an MP3. This puts a fully worked song at roughly 150 MB of files. Text data per song (lyrics, versions, chat, suggestions) is under 2 MB.

| Id | Requirement | Target | How it was estimated |
|---|---|---|---|
| NFR-CAP-01 | Concurrent signed-in users. | 50 users with open sessions at the same time, with 10 of them actively saving or chatting, all within the performance targets above. | API load is small: 10 active users make about 5 requests per second. The Node server is not the limit; the audio service is (see CAP-03). |
| NFR-CAP-02 | Registered users. | 500 accounts, with about 100 active in a week. | Storage (CAP-04) decides this number. |
| NFR-CAP-03 | Audio throughput. | 2 audio jobs run at once (2 of 4 vCPU each, since librosa and pedalboard use about one core in practice), 4 queued per user at most. At the PERF-05 rate, the server analyses about 8 minutes of audio per minute of wall time. 10 artists who each upload a 2-minute take at the same moment wait about 2.5 minutes for the last result. | PERF-05 and PERF-06 times, divided by the worker count |
| NFR-CAP-04 | Storage per user. | Quota 2 GB per user, enforced in core storage. A 320 GB disk holds the data of 100 users at full quota (200 GB) plus 25 percent headroom for renders, backups staging and the system. Most users stay far below the quota, which is why 500 accounts are supportable. | 2 GB is about 13 fully worked songs at 150 MB |
| NFR-CAP-05 | MongoDB size. | Under 2 GB for 500 users, so it fits in memory with its working set. | 500 users x 50 songs x 2 MB worst case is 50 GB, which is unrealistic for the MVP; expected average is 5 songs a user, which is 5 GB at the extreme and under 2 GB in practice. Revisit when the database passes 4 GB. |
| NFR-CAP-06 | Memory. | Server container at most 1 GB, audio service at most 3 GB with 2 jobs, MongoDB cache limited to 4 GB, Caddy under 100 MB. Total under 10 GB of the 16 GB. | Container limits set in compose; a render of a 3-minute stereo song at 48 kHz in float32 is about 70 MB per track, so 7 tracks and buffers stay under 1.5 GB per job |
| NFR-CAP-07 | Capacity is visible. | Disk use, queue depth and job wait time are shown by the metrics endpoint or the operator log, and alerts fire at 80 percent disk and at a queue wait over 10 minutes. | ops check |

## 6. Accessibility (`NFR-A11Y`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-A11Y-01 | WCAG 2.2 level AA on the app and the landing page. | No axe-core violations of level A or AA on every route, in both themes. Text contrast 4.5:1, interface contrast 3:1. Target size at least 24 by 24 px. | e2e: axe on every route in CI; audit: manual pass with a screen reader on the sign-in, dashboard and studio routes |
| NFR-A11Y-02 | The editor is fully keyboard operable. | Every action in the lyric editor works with the keyboard alone: moving between bars, selecting a bar, opening the bar tools, accepting, rejecting and editing a suggestion, opening the rhyme finder, switching sections. A visible focus ring. No keyboard trap. Shortcuts are listed in a help dialog and do not clash with browser or screen-reader keys. | e2e: a journey that writes, tools a bar and accepts a suggestion with the keyboard only |
| NFR-A11Y-03 | The recorder and the mixer are keyboard operable. | Record, stop, play, seek, set the take offset, mute, solo, change a level and a chain setting, and start a render all work by keyboard. Sliders have keyboard steps and an `aria-valuetext` in real units (dB, ms). Waveform regions have a keyboard equivalent (a list or number fields). | e2e keyboard-only journey on the recorder and mixer |
| NFR-A11Y-04 | Dynamic content is announced. | Streaming AI text is in an `aria-live="polite"` region, and announces when it completes rather than per token. Job progress and errors are announced. Toasts are not the only place an error appears. | e2e: assertions on live regions; audit: screen-reader pass |
| NFR-A11Y-05 | Colour is never the only signal. | Rhyme highlights carry a pattern or label as well as colour, with a colour-blind-safe palette. Analysis marks (rushed, late) have text. | audit: simulated colour-vision check; e2e |
| NFR-A11Y-06 | Motion is optional. | `prefers-reduced-motion` turns off GSAP animation on the landing page and non-essential motion in the app. | e2e: emulated reduced motion |
| NFR-A11Y-07 | Right-to-left text works. | Urdu-script lines display right to left and mixed lines keep their order, with `dir="auto"`. | e2e: a mixed-script bar |

## 7. Browser support (`NFR-BRO`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-BRO-01 | The app works on the latest two stable versions of Chrome, Edge, Firefox and Safari (desktop). | All journeys pass on each; recording works on each. Phones are best effort: the app is usable for reading, writing and playback; recording is supported on current Chrome and Safari on mobile. | e2e on Chromium, Firefox and WebKit in CI; manual recording check per release on real Chrome, Edge, Firefox and Safari |
| NFR-BRO-02 | Recording uses `MediaRecorder` with a format the browser supports, and the server accepts what the browser produces. | Chrome, Edge and Firefox produce WebM/Opus or Ogg/Opus; Safari produces MP4/AAC. The server's probe decodes all of them. Echo cancellation, noise suppression and auto gain are turned off for the capture. | journey: upload a fixture in each format; manual check |
| NFR-BRO-03 | Unsupported browsers fail clearly. | A browser without `MediaRecorder` or `getUserMedia` still lets the artist upload takes, and the recorder explains why recording is off. | e2e: feature-stripped browser |
| NFR-BRO-04 | The microphone path is explained when blocked. | Permission denied, no device and device in use each show a different, actionable message. | e2e |

## 8. Cost (`NFR-COST`)

Prices are the published API prices for a Sonnet-class model, assumed at 3 USD per million input tokens, 15 USD per million output tokens, and cache reads at one tenth of the input price. They are an assumption to re-check against the live price list before launch, because the figure moves with the model.

| Id | Requirement | Target | How it was estimated |
|---|---|---|---|
| NFR-COST-01 | AI cost for a typical active artist per day at the default model. | At most 0.60 USD a day. Chat turn: 5,000 cached context tokens (0.0015 USD), 1,000 fresh input tokens (0.003 USD), 500 output tokens (0.0075 USD), so about 0.012 USD. 30 turns is 0.36 USD. A bar tool call is about 0.008 USD, so 20 calls are 0.16 USD. Delivery feedback is about 0.03 USD for each analysed take, 6 takes is 0.18 USD, which brings the heavy day to about 0.70 USD. The typical day without every take analysed is under 0.60 USD. | Token counts come from `ai_usage` once there is real use; until then they are estimates |
| NFR-COST-02 | A hard daily cap per user. | The per-user daily budget (default 1.00 USD equivalent in tokens, set by `AI_DAILY_BUDGET_TOKENS`) refuses further AI calls with 429 `ai_budget_exceeded` and shows the artist when it resets (UTC midnight). The cap holds under parallel requests. | journey: exhaust the budget with the fake AI; concurrent requests do not pass the cap |
| NFR-COST-03 | The worst-case monthly AI bill is bounded. | 100 weekly-active users at the hard cap every day is 3,000 USD a month, which is the ceiling, not the forecast. Forecast at 100 weekly-active users, each active 3 days a week at 0.50 USD, is about 650 USD a month. A global monthly cap (`AI_MONTHLY_BUDGET_USD`) stops all AI spend when reached and alerts the operator. | journey; ops check |
| NFR-COST-04 | Server cost. | One 4 vCPU, 16 GB, 320 GB server at about 40 to 80 USD a month, plus off-server backup storage at under 10 USD, a domain, and Vercel's free tier for the landing site. Email is on a free or low tier. Target total infrastructure under 100 USD a month, excluding AI. | Provider price lists at design time |
| NFR-COST-05 | Cost is visible. | Per-user daily token use is stored in `ai_usage` and the artist can see their own remaining budget. The operator can total spend for a day by script. | journey: `/ai/usage` |
| NFR-COST-06 | Prompt caching is used. | The system prompt and the song context are cached. The measured cache-read share of input tokens in a chat of 10 turns is at least 70 percent. | `pnpm ai:eval` report |

## 9. Observability (`NFR-OBS`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-OBS-01 | Logs are structured and go to stdout. | One JSON line per request from pino-http with `req_id`, `user_id` (if signed in), method, route pattern, status and duration, plus job lines with `job_id` and `type`. Docker rotates logs (50 MB by 5 files). | journey: parse captured log lines |
| NFR-OBS-02 | Every request has an id. | The server accepts a valid `X-Request-Id` from Caddy or generates one, returns it in the response header and in every problem+json body as `request_id`, and passes it to the audio service. A support report can be traced end to end by that id. | journey |
| NFR-OBS-03 | Health and readiness are separate. | `GET /api/v1/health` answers 200 if the process is up. `GET /api/v1/health/ready` answers 200 only if MongoDB answers, the storage volume is writable and the job worker's last heartbeat is under 60 s old; it reports the audio service and Claude as `ok`, `degraded` or `unconfigured` without failing readiness. Compose health checks use them. | journey: stop MongoDB, readiness fails |
| NFR-OBS-04 | Errors are visible to the operator. | Every unhandled error and every failed job is logged at error level with its stack (never sent to the client). Failed jobs and error rates raise an alert by email or chat. An error tracker (Sentry or similar, with personal data scrubbed) is optional. | ops check: force an error, see the alert |
| NFR-OBS-05 | Uptime is watched from outside. | An external monitor calls the readiness URL and the landing page every minute and alerts on 2 consecutive failures. | ops check |
| NFR-OBS-06 | Key metrics exist. | Request count and latency by route, job counts and wait by type, AI token use, disk free. A simple authenticated `/metrics` endpoint (Prometheus text) bound to the internal network, or a daily summary log line if no monitoring stack is run. | ops check |

## 10. Maintainability (`NFR-MNT`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-MNT-01 | One command runs every gate. | `pnpm check` runs lint, type check and tests for every workspace, and `uv run pytest -q` and `ruff` for audio. It passes on main at all times. | CI |
| NFR-MNT-02 | Types are strict. | TypeScript `strict` with `noUncheckedIndexedAccess`; no `any`, `@ts-ignore` or non-null `!`. Python is annotated and type-checked. | CI: lint and type check |
| NFR-MNT-03 | Test coverage where it matters. | Every endpoint has a journey test for anonymous, owner and another user. Lyric engine rules have unit tests with real examples. Line coverage of `shared/src/engine/` at least 90 percent, server services at least 80 percent. | CI: coverage thresholds |
| NFR-MNT-04 | Docs are generated where possible. | `docs/api/openapi.yaml`, each module's `CONTRACTS.md` and `SCHEMA.md` come from `pnpm gen:docs`. CI fails if regenerating changes a committed file. | CI: gen:docs diff check |
| NFR-MNT-05 | Breaking API changes are caught. | CI compares the generated OpenAPI with main and fails on a breaking change without a new version path. | CI: OpenAPI diff |
| NFR-MNT-06 | Module boundaries hold. | Lint rules forbid importing a module's repository or model from another module, forbid features importing each other in the client, and forbid Mongoose outside repositories. | CI: lint |
| NFR-MNT-07 | Migrations are reversible. | Every migration has `up` and `down` and runs forward, back and forward on a scratch database in CI. | CI |
| NFR-MNT-08 | Complexity stays low. | Function cyclomatic complexity at most 10 by lint, files under 400 lines by convention. | CI: lint |
| NFR-MNT-09 | New engineers can start in an hour. | A clean clone runs `mise install`, `pnpm install`, `docker compose up -d`, `pnpm dev` and `pnpm check` to green with only `.env.example` copied and an Anthropic key added. | runbook `local-dev.md`, verified on a clean checkout |

## 11. Portability (`NFR-PORT`)

| Id | Requirement | Target | Verified by |
|---|---|---|---|
| NFR-PORT-01 | Storage can move to S3 later. | All file access goes through the core storage interface (`put`, `open`, `delete`, `stat` by key). No module builds a file path itself. Swapping the driver changes one module and adds a copy job. The audio service reads and writes through keys the server gives it ([ADR-0006](../decisions/0006-local-disk-storage-on-a-shared-volume.md)). | lint: no direct `fs` import outside storage; a second in-memory driver passes the same storage tests |
| NFR-PORT-02 | More server instances can run later. | The server keeps no state in process memory that matters: sessions, jobs, rate limits and budgets are in MongoDB (or a shared store when rate limits move). Jobs use leases. With two server containers against one database, every journey passes. | journey run with two instances behind Caddy |
| NFR-PORT-03 | The audio service can scale out. | It is stateless. Moving it to its own host needs object storage first; until then it stays beside the server. | design review; documented in the overview |
| NFR-PORT-04 | The app runs anywhere Docker runs. | Dev and prod use the same images. No cloud-provider SDK in the code. Configuration is only environment variables. | CI builds the production images and starts the stack |
| NFR-PORT-05 | The model can change. | `AI_MODEL` selects the model with no code change ([ADR-0004](../decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md)). | journey: config test |
