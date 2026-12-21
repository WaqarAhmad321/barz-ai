# Architecture overview

How BARZ AI is built and why, in the arc42-lite shape: goals, context, containers, building blocks, runtime flows, deployment, crosscutting concepts, quality scenarios and risks. Decisions are in [`../decisions/`](../decisions/); this page links them instead of repeating them. Per-module detail is in each module's `ARCHITECTURE.md` under `.claude/skills/<module>/`.

## 1. Goals and constraints

**Goals**

- A working studio for a rapper: write with an AI co-writer, record over a beat, get delivery feedback, mix and master. Everything is real: no mock screens, no static data ([PRD](../requirements/prd.md)).
- The AI suggests and the artist decides. Nothing replaces the artist's lyrics until they accept it.
- Production-level: secure, tested, observable and recoverable ([non-functional requirements](../requirements/non-functional.md)).
- Explainable end to end by one person.

**Constraints**

| Constraint | Consequence |
|---|---|
| One Linux server with Docker Compose ([ADR-0011](../decisions/0011-single-server-deploy-with-docker-compose.md)) | Simple operations, single point of failure, vertical scaling only |
| MERN in TypeScript, plus Python for audio ([ADR-0001](../decisions/0001-mern-in-typescript-with-a-python-audio-service.md)) | Two runtimes; the server mirrors the audio service's shapes |
| Claude is the AI, `claude-sonnet-5-5` by default ([ADR-0004](../decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md)) | Paid external dependency; a per-user daily budget and an app-wide monthly ceiling cap spend |
| Roman Urdu and English first ([ADR-0005](../decisions/0005-roman-urdu-and-english-first.md)) | Urdu script is stored and shown, with lighter analysis |
| Monorepo with shared Zod contracts ([ADR-0002](../decisions/0002-pnpm-monorepo-with-shared-contracts.md)) | One source for every API shape |
| Landing site on Vercel ([ADR-0010](../decisions/0010-landing-site-as-a-separate-nextjs-app.md)) | A separate build that never imports the app |
| Work proceeds in parallel lanes, one per module | Module boundaries are enforced by lint and ownership |
| The repository is private, all rights reserved; the audio service links pedalboard (GPL-3.0) | If the code is ever open-sourced, the audio service must be released under GPL-3.0 ([ADR-0009](../decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)) |

## 2. Context (C4 level 1)

```mermaid
flowchart LR
  artist([Artist<br/>rapper using a browser])
  operator([Operator<br/>Waqar])
  barz[BARZ AI<br/>songwriting and recording studio]
  claude[(Anthropic API<br/>Claude)]
  smtp[(Email provider<br/>SMTP)]
  vercel[(Vercel<br/>landing site)]
  backup[(Off-server<br/>backup storage)]
  monitor[(Uptime monitor)]

  artist -->|writes, records, mixes| barz
  artist -->|reads about the product| vercel
  vercel -->|links to sign-up| barz
  barz -->|lyrics, chat, delivery numbers| claude
  barz -->|verification and reset mail| smtp
  barz -->|nightly dumps and files| backup
  monitor -->|polls readiness| barz
  operator -->|deploys, restores, reads logs| barz
```

The artist is the only kind of user. There is no admin interface in the MVP; the operator works through the server, logs and the database.

## 3. Containers (C4 level 2)

```mermaid
flowchart TB
  browser([Artist's browser<br/>React SPA + Web Audio + AudioWorklet capture])

  subgraph server_host[One Linux server, Docker Compose]
    caddy[Caddy<br/>HTTPS, static client files, reverse proxy]
    api[server<br/>Express 5 API + job worker]
    audio[audio<br/>FastAPI: analysis and DSP]
    mongo[(MongoDB<br/>single-node replica set)]
    vol[/Shared storage volume<br/>beats, takes, renders, avatars/]
    backup[backup job<br/>dump + volume copy]
  end

  landing[landing<br/>Next.js on Vercel]
  claude[(Anthropic API)]
  smtp[(SMTP)]
  offsite[(Off-server storage)]

  browser -->|HTTPS| caddy
  caddy -->|app.domain /api/v1| api
  caddy -->|static files| browser
  api --> mongo
  api -->|HTTP + token, internal| audio
  api --> vol
  audio --> vol
  api -->|HTTPS| claude
  api --> smtp
  backup --> mongo
  backup --> vol
  backup --> offsite
  landing -->|links| caddy
```

| Container | Technology | Responsibility |
|---|---|---|
| client | React 19, Vite, TanStack Query | The studio UI. Runs the lyric engine for live highlights. Records takes as 24-bit WAV through an AudioWorklet and plays audio through Web Audio. Served as static files by Caddy on the one public origin `app.<domain>`. |
| server | Express 5, Mongoose, Zod, pino | The API at `/api/v1`, sessions, ownership checks, jobs, the Claude client, storage. The only process that talks to MongoDB, Claude and the audio service. |
| audio | FastAPI, librosa, pedalboard, pyloudnorm, ffmpeg | Stateless analysis and DSP. Reads and writes the storage volume at the keys the server gives it. |
| MongoDB | 7.x, replica set `rs0` of one node | All records, sessions, jobs. The replica set is there for transactions. |
| storage volume | Docker volume, local disk | All binary files, behind the core storage module ([ADR-0006](../decisions/0006-local-disk-storage-on-a-shared-volume.md)). |
| Caddy | Caddy 2 | TLS certificates, security headers and the CSP, compression (never for audio or SSE), routing, an access log without query strings. |
| backup | Shell and cron in a container | Nightly dump and volume copy to off-server storage. |
| landing | Next.js, Tailwind v4, GSAP | The marketing site. Independent deploy. |

## 4. Building blocks

### 4.1 server

```mermaid
flowchart TB
  subgraph core[core]
    cfg[config.ts]
    log[logger + request ids]
    err[error middleware<br/>problem+json]
    db[database + migrations]
    sess[session middleware]
    rl[rate limits]
    stor[storage]
    jobs[job queue + worker]
    clients[claude client, audio client, mailer]
    health[health + readiness]
  end
  subgraph modules[modules, each routes → controller → service → repository → model]
    auth; profile; songs; dashboard; ai; beats; recordings; analysis; mix
  end
  shared[@barz/shared<br/>contracts, engine, constants]

  modules --> core
  modules --> shared
  ai -->|asks to apply a change| songs
  recordings -->|reads| songs
  recordings -->|reads| beats
  analysis -->|reads| recordings
  analysis -->|reads| beats
  mix -->|reads| recordings
  mix -->|reads| analysis
  dashboard -->|reads via services| songs
  auth -->|delete_all_for_user| modules
```

- `createApp(deps)` takes `config`, `logger`, `db`, `storage`, `mailer`, `ai`, `audio`, `clock` and `engine` (the lyric engine built from its data bundle). Tests pass fakes at the process edge (`mailer`, `ai`, `audio`, `clock`); nothing reads globals.
- A module writes only to its own collections and reads other modules only through their exported service functions. The collection list and the main edges are in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md).
- The job worker runs inside the server process with a concurrency limit per job type and per group (mix's three render types share one), and recurring system jobs (`cleanup_storage` daily, `render_sweep` hourly) ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). The job types and their owners are in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md) and core §6.3.

### 4.2 client

- `app/` holds the router, providers and the auth guard. `shared/` holds the API layer (one axios instance with problem+json parsing), the design system and hooks.
- `features/<feature>/{api,components,hooks,routes}` per module. Features do not import each other.
- Server state lives only in TanStack Query. The lyric engine runs in the browser from `@barz/shared`; heavy highlight work stays under a frame budget ([NFR-PERF-03](../requirements/non-functional.md#3-performance-nfr-perf)).
- Audio: an `AudioWorklet` on the beat's own `AudioContext` for sample-accurate capture (encoded to 24-bit WAV in a Worker; `MediaRecorder` is never used for in-app takes), the shared Web Audio transport for synced playback and loopback latency calibration, and peaks-file waveforms. Audio code is loaded only on the routes that use it ([NFR-PERF-08](../requirements/non-functional.md#3-performance-nfr-perf)).

### 4.3 audio service

- `/v1/ingest/*` and `/v1/analyze/*` (analysis), `/v1/dsp/*` (enhance, mix, master), `/v1/import/youtube` (beats). Every request names input keys, settings and an output key. The same input and settings give the same output, so a retried job is safe ([NFR-REL-01](../requirements/non-functional.md#4-reliability-nfr-rel)).
- Libraries and licence note: [ADR-0009](../decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md).
- Reachable only from the server on the internal network, with the shared token header `X-Audio-Token`; every call also carries `X-Request-Id` and a deadline (`X-Deadline-Ms`). The server allocates output keys and registers the files afterwards; the service never deletes.

### 4.4 shared

- `contracts/` the Zod schemas for every API shape. `engine/` the lyric engine. `constants` limits used on both sides. No Node-only or browser-only code.
- The engine is pure and deterministic: spelling to sound keys, syllables, rhyme scoring, flow analysis ([ADR-0008](../decisions/0008-own-phonetic-lyric-engine.md)).

## 5. Runtime views

### 5.1 Sign-in

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  A->>C: email and password
  C->>S: POST /auth/sessions
  S->>S: rate limit by IP and email
  S->>M: find user by email
  S->>S: verify argon2id hash
  alt wrong credentials, unknown email or account being deleted
    S-->>C: 401 problem+json (code invalid_credentials, one answer for all)
  else ok
    S->>M: insert session (SHA-256 of random token, expires_at)
    S-->>C: 201 + Set-Cookie (HttpOnly, Secure, SameSite=Lax) + the GET /me body
    C->>C: guard reads email_verified and onboarding_completed
    C->>C: unverified → /verify-email; no artist name → /onboarding; else next or home
  end
```

### 5.2 Co-writer chat streaming

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server (ai module)
  participant M as MongoDB
  participant L as Claude API
  A->>C: sends a message
  C->>S: POST /songs/{id}/chat/messages (text/event-stream)
  S->>M: load song (owner scoped), summary and recent messages, reserve budget
  alt budget used up
    S-->>C: 429 ai_budget_exceeded (problem+json, before any stream)
  else
    S->>M: save the user message
    S-->>C: SSE event: start
    S->>L: stream request (cached tools, system prompt and history; fresh song context)
    loop tokens
      L-->>S: text delta
      S-->>C: SSE event: delta
    end
    opt the model proposes lines (propose_lyrics)
      S-->>C: SSE event: drafting, then suggestion (stored as pending)
    end
    L-->>S: end, usage
    S->>M: save assistant message, settle the reservation in ai_usage
    S-->>C: SSE event: done (assistant message, budget)
  end
  Note over S,C: failure mid-stream → SSE event: error (ai_unavailable, ai_refused or server_restarting)
  Note over C: client closes the stream or calls /chat/stop → server aborts the Claude call
```

### 5.3 Accepting a suggestion

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  A->>C: Accept (or edit, then accept)
  C->>S: POST /songs/{id}/suggestions/{sid}/accept (expected_revision)
  S->>M: begin transaction
  S->>M: load suggestion (owner scoped, status pending)
  S->>S: songs.apply_suggestion checks the revision, the target bars' text and the bounds
  alt stale revision, changed target or too large
    S-->>C: 409 revision_conflict, draft_target_changed or draft_limit_reached
    C->>A: explains and offers Load latest or Compare with current
  else
    S->>M: snapshot the draft as an ai_accept song_version
    S->>M: apply the change, bump the revision
    S->>M: mark suggestion accepted (or edited, storing the final lines)
    S->>M: commit
    S-->>C: 200 { suggestion, draft, revision }
  end
  Note over S: accepting a decided suggestion again answers 409 suggestion_resolved and changes nothing
```

### 5.4 Record a take, ingest, analysis, AI feedback

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  participant V as storage volume
  participant U as audio service
  participant L as Claude API
  A->>C: record over the beat
  C->>C: AudioWorklet capture on the beat's AudioContext, 24-bit WAV, latency compensation
  C->>S: POST /songs/{id}/takes (multipart, Idempotency-Key, size cap)
  S->>S: check magic bytes and quota while streaming
  S->>V: write under a random key
  S->>M: transaction: file record, take, take-pinned lyric version
  S->>M: enqueue ingest_audio
  S-->>C: 201 take with its job
  loop worker
    S->>M: claim ingest_audio with a lease
    S->>U: POST /v1/ingest/audio (input key, output keys)
    U->>V: decode, write processing, sync and stream copies and peaks
    U-->>S: duration, format, warnings
    S->>M: register the files, mark the take ready, enqueue analyze_take
    S->>U: POST /v1/analyze/take/signal, then /align (lyric tokens from the engine), then /delivery
    U-->>S: quality, word timing against the grid, pauses, breaths, syllables, clarity
    S->>M: save the analysis
  end
  C->>S: poll GET /jobs/{id}, then GET /takes/{id}/analysis
  A->>C: Get feedback
  C->>S: POST /takes/{id}/feedback → 202 delivery_feedback job
  S->>L: the digest: numbers and lyric text (no audio)
  L-->>S: plain-language feedback
  S->>M: save feedback on the analysis
```

If the audio service is busy, the job defers without using an attempt; if it is down, the job retries with backoff and then fails with a retryable reason, while the take is already saved. If Claude fails, the numbers stay and the feedback job retries, then shows a clear failure the artist can retry ([NFR-REL-04](../requirements/non-functional.md#4-reliability-nfr-rel)).

### 5.5 Mix render

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  participant U as audio service
  participant V as storage volume
  A->>C: changes a knob (PATCH /songs/{id}/mix with If-Match), presses Full mix
  C->>S: POST /songs/{id}/mix/renders { kind: mix }
  S->>S: resolve the plan from the mix, compute the settings hash
  alt ready render with this hash and DSP version
    S-->>C: 200 existing render
  else
    S->>M: transaction: insert render (queued, plan stored) and its render_mix job
    S-->>C: 202 { render, job }
    S->>M: claim job (render concurrency group)
    S->>U: POST /v1/dsp/chain per missing stem, then /v1/dsp/mix (input keys, plan, output keys)
    U->>V: run the chains, place and sum, write the float mix, listen copy and peaks
    U-->>S: loudness, true peak, auto gains, stage report
    S->>M: register files, mark render ready, set song milestones
  end
  C->>S: poll GET /renders/{id}
  C->>S: GET /files/{id} (Range) to play before and after, level-matched
```

The originals are never overwritten; every render is a new file ([`_PROJECT_OVERVIEW.md`](../../.claude/skills/_PROJECT_OVERVIEW.md)).

## 6. Deployment view

```mermaid
flowchart LR
  internet((Internet))
  vercel[Vercel<br/>landing, own domain or subdomain]
  subgraph host[Server: 4 vCPU, 16 GB, 320 GB NVMe]
    direction TB
    caddy[caddy<br/>ports 80, 443]
    subgraph edge[network: edge]
      caddy
    end
    subgraph internal[network: internal, no published ports]
      server
      audio
      mongo
      backup
    end
    v1[(volume: storage)]
    v2[(volume: mongo_data)]
    v3[(volume: caddy_data)]
  end
  internet --> caddy
  internet --> vercel
  caddy --> server
  server --> audio
  server --> mongo
  server --- v1
  audio --- v1
  mongo --- v2
  caddy --- v3
  backup --- v1
  backup --- v2
```

**Caddy routes**

| Host and path | Goes to |
|---|---|
| `app.<domain>` `/api/v1/*` | `server:3000`. SSE routes have response buffering off and no short timeout. Request size limits per route. |
| `app.<domain>` anything else | Static client files with SPA fallback to `index.html`. Hashed assets are cached for a year; `index.html` is not cached. |
| `<domain>` and `www` | Vercel (DNS points there; Caddy does not serve it). |
| anything on port 80 | Redirect to HTTPS. |

**Networks and volumes**

- Caddy is on `edge` and `internal`; it is the only container that publishes ports. The audio service and MongoDB are on `internal` only.
- `storage` is mounted read-write in the server and the audio service and read-only in the backup job. `mongo_data` belongs to MongoDB. Caddy keeps its certificates in `caddy_data`.
- Compose health checks use `/api/v1/health` and `/api/v1/health/ready`. Containers restart automatically (`restart: unless-stopped`), and resource limits are set in compose ([NFR-CAP-06](../requirements/non-functional.md#5-capacity-nfr-cap)).
- Images are built in CI, tagged with the commit (`IMAGE_TAG`), and pulled on the server. Migrations run as a one-off command before the new server starts; the server refuses to start while one is pending. The steps, checks and rollback are in `docs/runbooks/deploy.md`.
- Backups: nightly `mongodump` and a volume copy, encrypted, sent off the server ([NFR-REL-05](../requirements/non-functional.md#4-reliability-nfr-rel)). Restore steps are in the deploy runbook and are tested.

## 7. Crosscutting concepts

**Auth and sessions.** Opaque tokens in an HttpOnly cookie, hashed in MongoDB, argon2id passwords, an allowed `Origin` on every write ([ADR-0003](../decisions/0003-server-sessions-in-httponly-cookies.md)). Every route is authenticated unless it is listed as public (sign-up, sign-in, verification, reset, health), and every studio route also needs a verified email (403 `email_not_verified`).

**Owner scoping.** Services take the requester first. Repositories filter by `{ _id, owner_id }` in one query. Someone else's record is 404, never 403.

**Errors.** One error middleware turns everything into RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, `code`, `request_id` and `errors` for field errors. Every `code` is in the catalogue in core §7.1, and a code means one thing everywhere. Unknown errors are logged and returned as a generic 500 `internal_error`. Contract rules are in [`_CODING_RULES.md`](../../.claude/skills/_CODING_RULES.md).

**Jobs.** Long work is a document in `jobs` (`queued`, `running`, `succeeded`, `failed` or `cancelled`) with a lease, attempts and backoff, claimed by the worker with `findOneAndUpdate`. Endpoints answer 202 with a job, or 201 with the record and its job, and the client polls `GET /jobs/{id}` ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). Handlers are idempotent so a re-run after a crash is safe; a job and the record it belongs to are written in one transaction.

**Storage.** One module with `put`, `open`, `delete` and `stat` by random key, a `files` record per file with owner, kind, size and duration, a per-user quota, and owner-only streaming with Range ([ADR-0006](../decisions/0006-local-disk-storage-on-a-shared-volume.md)). The audio service reads the same volume by key.

**Config.** One `config.ts` parses environment variables with Zod at start and exits on failure. `.env.example` lists every variable. Integrations that are not configured report themselves unavailable instead of crashing.

**Logging.** pino to stdout, one JSON line per request with a request id, redaction of cookies, headers and tokens, no bodies and no personal data ([NFR-PRIV-04](../requirements/non-functional.md#2-privacy-nfr-priv), [NFR-OBS-01](../requirements/non-functional.md#9-observability-nfr-obs)).

**Shared contracts.** Zod schemas in `shared/src/contracts/` are the one description of the API. The server parses requests with them, the client parses responses, and `docs/api/openapi.yaml` is generated ([ADR-0002](../decisions/0002-pnpm-monorepo-with-shared-contracts.md)). The audio service has Pydantic models, mirrored by Zod schemas in each calling module (analysis, mix), which pass them to core's audio client; golden response files keep the two in step.

**The lyric engine, in two places.** The same pure TypeScript runs in the browser (live highlights, rhyme finder, flow panel) and on the server (verifying and ranking AI suggestions, syllables per bar for delivery analysis). It has no I/O and no randomness, so both places give the same answer for the same text ([ADR-0008](../decisions/0008-own-phonetic-lyric-engine.md)). A shared fixture test runs it under both Node and a browser.

**AI.** Claude proposes; the engine checks; the artist decides. A suggestion is stored with its status and changes nothing until accepted. Prompts live in `server/src/modules/ai/prompts/`. Prompt caching and the daily budget are in [ADR-0004](../decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md). Tests use a fake AI at the process edge; live quality is measured by `pnpm ai:eval`.

**Testing.** Pure logic gets unit tests. Every endpoint gets HTTP journeys against `createApp` with a real MongoDB replica set, as anonymous, owner and another user. Browser journeys run against the full stack. Fakes exist only at the process edge (`ai`, `audio`, `mailer`).

## 8. Data and consistency

- Multi-document writes (accept a suggestion, delete an account, create a render record with its job) run in a transaction. This is why MongoDB runs as a replica set even on one node.
- Counters use `$inc`. A draft has a revision number; a write with an old revision answers 409 `revision_conflict`.
- Document arrays are bounded by schema and contract. Growing lists (messages, suggestions, versions) are collections of their own.
- Collections, owners and edges are listed in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md); fields and indexes are in each module's generated `SCHEMA.md`.

## 9. Account deletion

`POST /me/deletion` (with the password) signs the artist out everywhere and schedules auth's `delete_account` job 15 minutes later; the job calls every module's `delete_all_for_user`, then core removes the user's files and jobs. It reports a count per collection, and a journey test scans every collection and the volume afterwards ([NFR-PRIV-01](../requirements/non-functional.md#2-privacy-nfr-priv)).

## 10. Quality scenarios

| Scenario | Source and stimulus | Response and measure | NFR |
|---|---|---|---|
| Typing stays smooth | Artist types in a 64-bar song | Highlights update for the edited bar in at most 8 ms | NFR-PERF-03 |
| First token | Artist sends a chat message | First token in at most 3 s at p95 | NFR-PERF-04 |
| Server restarts during analysis | Deploy while a take is being analysed | Job resumes after lease expiry and finishes | NFR-REL-01, NFR-REL-08 |
| Claude is down | API errors for 10 minutes | AI routes answer 503 `ai_unavailable`; writing, recording and mixing still work | NFR-REL-04 |
| Disk lost | Server disk fails | Restore from last night's backup in at most 4 hours, losing at most 24 hours of data | NFR-REL-05, NFR-REL-06 |
| Another artist's data | User A requests user B's take id | 404, no data and no hint it exists | NFR-SEC-07 |
| Credential stuffing | 1,000 sign-in attempts from one IP | 429 after 10 failures for one email from that IP, and after 50 failures from the IP across emails; the real owner on another IP is not locked out (only 30 failures an hour on the email limit it) | NFR-SEC-03 |
| Malicious upload | A script renamed to `.wav` | Refused by magic bytes at upload (415 `unsupported_audio_format`), nothing stored; a file that passes the sniff but doesn't decode fails ingest with `audio_unreadable` | NFR-SEC-06 |
| Runaway AI spend | One user scripts the chat endpoint | Daily budget stops them at the cap, even in parallel | NFR-COST-02 |
| Spike of uploads | 10 artists upload 2-minute takes at once | Last analysis done in about 2.5 minutes; queue visible; no failures | NFR-CAP-03 |
| Keyboard-only artist | Writes, records and mixes without a mouse | Every action reachable, focus visible, changes announced | NFR-A11Y-02, NFR-A11Y-03 |
| Account deleted | Artist deletes their account | No record or file remains | NFR-PRIV-01 |
| Move to S3 | Owner needs more storage | One new storage driver and a copy job; no module changes | NFR-PORT-01 |
| Bad deploy | New version fails readiness | Rollback to the previous image tag by the runbook; migrations are reversible | NFR-MNT-07 |

## 11. Risks and technical debt

| Risk | Why it matters | What we do |
|---|---|---|
| **Single server.** One machine is one point of failure; a disk, network or provider problem takes everything down. | Availability target is 99.5 percent, not high availability. | Daily off-server backups, a tested restore, an external uptime check, an infrastructure rebuild runbook. Accept the downtime risk. |
| **Storage and the audio service share a disk.** Moving either off the server needs object storage first. | The scale-out path has a prerequisite. | Keep all access behind the storage interface ([NFR-PORT-01](../requirements/non-functional.md#11-portability-nfr-port)). |
| **pedalboard is GPL-3.0** ([ADR-0009](../decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)). | The repository is private, all rights reserved, and running the service ourselves distributes nothing. Giving the audio service's code or image to anyone brings GPL terms for it. | Keep the audio service separate behind an HTTP boundary. If the code is ever open-sourced, release the audio service under GPL-3.0; get a legal read before any other distribution, and be ready to replace pedalboard (for example with Faust or SoX chains) if that matters. |
| **Roman Urdu quality.** Spelling is irregular; the sound rules and lexicon are our own, and the AI's Roman Urdu is uneven. | Bad rhymes or stiff lines damage trust. | Rule-by-rule engine tests with real examples, the fixed eval set in `pnpm ai:eval`, the Opus switch, and a way for the artist to correct a word's sound. Expect tuning after real use. |
| **Browser recording latency.** Output and input latency, Bluetooth and USB audio add 20 to 300 ms of delay that varies by device and browser. | Takes would sit off the beat and make the timing analysis wrong. | Capture with an AudioWorklet on the beat's own clock (sample-accurate), measure the round trip with a loopback calibration, store `latency_ms` and its source per take (the offset is derived), let the artist nudge it, and recommend wired headphones. Safari and Firefox differ and are checked each release ([NFR-BRO-02](../requirements/non-functional.md#7-browser-support-nfr-bro)). Some drift remains and the analysis says when timing is uncertain. |
| **Forced-alignment model licence.** Matching lyrics to audio for per-word timing needs an alignment model, and many have non-commercial or unclear licences. | A model with a restrictive licence blocks a commercial launch. | The aligner is `wav2vec2-xlsr-53-espeak-cv-ft` (Apache-2.0) on ONNX ([ADR-0013](../decisions/0013-lyric-alignment-with-wav2vec2-phonemes-on-onnx.md)); the non-commercial MMS weights stay out unless the owner decides otherwise. When alignment can't place a take, delivery analysis falls back to onsets and tempo alone. |
| **AI price and model change.** The cost estimates assume current Sonnet-class prices. | The bill can move without a code change. | Per-user and global budgets, usage stored per call, prompt caching, and a re-check of prices before launch ([NFR-COST-01](../requirements/non-functional.md#8-cost-nfr-cost)). |
| **MongoDB as a job queue** ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). Polling adds latency, and heavy job volume adds database load. | Fine at this scale; a limit at higher scale. | Job counts and wait time are in the daily `ops_summary` log line ([NFR-CAP-07](../requirements/non-functional.md#5-capacity-nfr-cap)); move to a dedicated queue when wait time grows. |
| **CPU-bound audio on a shared host.** A render or analysis competes with the API for the same 4 cores. | Latency of normal requests can rise during renders. | Two audio workers at most, lower process priority for the audio container, API latency checked under load ([NFR-PERF-01](../requirements/non-functional.md#3-performance-nfr-perf)). |
| **Two runtimes.** Node and Python each need builds, tests and updates ([ADR-0001](../decisions/0001-mern-in-typescript-with-a-python-audio-service.md)). | More upkeep. | One `pnpm check` plus `uv run pytest`, both in CI. |
| **No admin tools.** Support and moderation use the database and logs. | Slow handling of user issues. | Operator scripts for export, delete and usage; build an admin view only when needed. |
| **Privacy statements depend on a third party.** The AI data note relies on Anthropic's current terms. | Terms can change. | Re-read the terms before launch and when they change; the privacy page links them. |

## 12. Where to read next

- Requirements: [`../requirements/prd.md`](../requirements/prd.md), [`../requirements/non-functional.md`](../requirements/non-functional.md).
- Behaviour per module: [`../specs/README.md`](../specs/README.md).
- Decisions: [`../decisions/`](../decisions/).
- Conventions: [`_CODING_RULES.md`](../../.claude/skills/_CODING_RULES.md), [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md).
- Docs index: [`../README.md`](../README.md).
