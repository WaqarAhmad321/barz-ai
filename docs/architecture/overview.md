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
| Claude is the AI, `claude-sonnet-5-5` by default ([ADR-0004](../decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md)) | Paid external dependency; a per-user daily budget caps spend |
| Roman Urdu and English first ([ADR-0005](../decisions/0005-roman-urdu-and-english-first.md)) | Urdu script is stored and shown, with lighter analysis |
| Monorepo with shared Zod contracts ([ADR-0002](../decisions/0002-pnpm-monorepo-with-shared-contracts.md)) | One source for every API shape |
| Landing site on Vercel ([ADR-0010](../decisions/0010-landing-site-as-a-separate-nextjs-app.md)) | A separate build that never imports the app |
| Work proceeds in parallel lanes, one per module | Module boundaries are enforced by lint and ownership |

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
  browser([Artist's browser<br/>React SPA + Web Audio + MediaRecorder])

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
  caddy -->|/api/v1| api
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
| client | React 19, Vite, TanStack Query | The studio UI. Runs the lyric engine for live highlights. Records and plays audio. Served as static files by Caddy. |
| server | Express 5, Mongoose, Zod, pino | The API at `/api/v1`, sessions, ownership checks, jobs, the Claude client, storage. The only process that talks to MongoDB, Claude and the audio service. |
| audio | FastAPI, librosa, pedalboard, pyloudnorm, ffmpeg | Stateless analysis and DSP. Reads and writes the storage volume at the keys the server gives it. |
| MongoDB | 7.x, replica set `rs0` of one node | All records, sessions, jobs. The replica set is there for transactions. |
| storage volume | Docker volume, local disk | All binary files, behind the core storage module ([ADR-0006](../decisions/0006-local-disk-storage-on-a-shared-volume.md)). |
| Caddy | Caddy 2 | TLS certificates, security headers, compression, routing, request ids. |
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

- `createApp(deps)` takes `config`, `logger`, `storage`, `mailer`, `ai`, `audio` and `clock`. Tests pass fakes at the process edge; nothing reads globals.
- A module writes only to its own collections and reads other modules only through their exported service functions. The collection list and the main edges are in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md).
- The job worker runs inside the server process with a concurrency limit per job type ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)).

### 4.2 client

- `app/` holds the router, providers and the auth guard. `shared/` holds the API layer (one axios instance with problem+json parsing), the design system and hooks.
- `features/<feature>/{api,components,hooks,routes}` per module. Features do not import each other.
- Server state lives only in TanStack Query. The lyric engine runs in the browser from `@barz/shared`; heavy highlight work stays under a frame budget ([NFR-PERF-03](../requirements/non-functional.md#3-performance-nfr-perf)).
- Audio: `MediaRecorder` for capture, Web Audio for playback and latency measurement, wavesurfer.js for waveforms. Audio code is loaded only on the routes that use it ([NFR-PERF-08](../requirements/non-functional.md#3-performance-nfr-perf)).

### 4.3 audio service

- `/v1/ingest/*` and `/v1/analyze/*` (analysis), `/v1/dsp/*` (enhance, mix, master). Every request names input keys, settings and an output key. The same input and settings give the same output, so a retried job is safe ([NFR-REL-01](../requirements/non-functional.md#4-reliability-nfr-rel)).
- Libraries and licence note: [ADR-0009](../decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md).
- Reachable only from the server on the internal network with a shared token header.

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
  alt wrong credentials or unverified email
    S-->>C: 401 problem+json (code invalid_credentials or email_not_verified)
  else ok
    S->>M: insert session (SHA-256 of random token, expires_at)
    S-->>C: 201 + Set-Cookie (HttpOnly, Secure, SameSite=Lax)
    C->>S: GET /me (cookie)
    S->>M: find session by token hash, load user
    S-->>C: 200 user
    C->>C: route to dashboard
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
  C->>S: POST /songs/{id}/chat (SSE)
  S->>M: load song (owner scoped), recent messages, today's usage
  alt budget used up
    S-->>C: 429 ai_budget_exceeded
  else
    S->>M: save the user message
    S->>L: stream request (cached system prompt + song context)
    loop tokens
      L-->>S: text delta
      S-->>C: SSE event: delta
    end
    L-->>S: end, token counts
    S->>M: save assistant message, add tokens to ai_usage ($inc)
    S-->>C: SSE event: done (message id, usage)
  end
  Note over S,C: Claude timeout or error → SSE event: error with code ai_unavailable
  Note over C: client closes the stream → server aborts the Claude call
```

### 5.3 Accepting a suggestion

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  A->>C: Accept (or edit, then accept)
  C->>S: POST /songs/{id}/suggestions/{sid}/accept (draft revision)
  S->>M: begin transaction
  S->>M: load suggestion (owner scoped, status pending)
  S->>S: songs service checks revision and target bars still match
  alt draft changed since the suggestion
    S-->>C: 409 revision_conflict
    C->>A: shows the diff against the current text
  else
    S->>M: apply change to the draft, bump revision
    S->>M: write an automatic song_version
    S->>M: mark suggestion accepted (or edited, storing the final text)
    S->>M: commit
    S-->>C: 200 song with new revision
  end
  Note over S: a repeated accept is a no-op that returns the same result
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
  C->>C: MediaRecorder capture, measured latency offset
  C->>S: POST /songs/{id}/takes (stream upload, size cap)
  S->>V: write under a random key
  S->>S: check magic bytes
  S->>M: insert file, take; enqueue ingest job
  S-->>C: 201 take, job id (202 style status)
  loop worker
    S->>M: claim job with a lease
    S->>U: POST /v1/ingest (input key, output keys)
    U->>V: decode, normalise, write analysis copy and peaks
    U-->>S: duration, sample rate, peaks key
    S->>M: update file, enqueue analysis job
    S->>U: POST /v1/analyze/take (take key, beat key, offset)
    U-->>S: tempo, onsets, timing per bar, pauses, loudness, pitch
    S->>S: engine gives syllables per bar for the lyric version
    S->>M: save analysis
    S->>L: delivery numbers + lyric text (no audio)
    L-->>S: plain-language feedback
    S->>M: save feedback, mark job done
  end
  C->>S: poll GET /jobs/{id}
  S-->>C: status, then the analysis and feedback
```

If the audio service is down, the job waits and retries; the take is already saved and playable. If Claude fails, the numbers are saved and the feedback job retries later ([NFR-REL-04](../requirements/non-functional.md#4-reliability-nfr-rel)).

### 5.5 Mix render

```mermaid
sequenceDiagram
  actor A as Artist
  participant C as client
  participant S as server
  participant M as MongoDB
  participant U as audio service
  participant V as storage volume
  A->>C: changes levels and chains, presses Render
  C->>S: POST /songs/{id}/mix/renders (settings)
  S->>M: save mix settings, compute settings hash
  alt render with this hash exists
    S-->>C: 200 existing render
  else
    S->>M: insert render (queued), enqueue render job
    S-->>C: 202 job id
    S->>M: claim job
    S->>U: POST /v1/dsp/mix (track keys, chains, levels, master, output key)
    U->>V: read tracks, run pedalboard chains, sum, limit, measure loudness
    U->>V: write master file and preview
    U-->>S: loudness (LUFS), true peak, file keys
    S->>M: save render, mark job done
  end
  C->>S: poll GET /jobs/{id}
  C->>S: GET /files/{id} (Range) to play before and after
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
- Images are built in CI, tagged with the commit, and pulled on the server. Migrations run before the new server starts. The steps, checks and rollback are in `docs/runbooks/deploy.md`.
- Backups: nightly `mongodump` and a volume copy, encrypted, sent off the server ([NFR-REL-05](../requirements/non-functional.md#4-reliability-nfr-rel)). Restore steps are in the deploy runbook and are tested.

## 7. Crosscutting concepts

**Auth and sessions.** Opaque tokens in an HttpOnly cookie, hashed in MongoDB, argon2id passwords, an allowed `Origin` on every write ([ADR-0003](../decisions/0003-server-sessions-in-httponly-cookies.md)). Every route is authenticated unless it is listed as public (sign-up, sign-in, verification, reset, health).

**Owner scoping.** Services take the requester first. Repositories filter by `{ _id, owner_id }` in one query. Someone else's record is 404, never 403.

**Errors.** One error middleware turns everything into RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, `request_id`, `errors` for field errors and a stable `code` where the client must branch. Unknown errors are logged and returned as a generic 500. Contract rules are in [`_CODING_RULES.md`](../../.claude/skills/_CODING_RULES.md).

**Jobs.** Long work is a document in `jobs` with a lease, attempts and backoff, claimed by the worker with `findOneAndUpdate`. Endpoints answer 202 with a job id and the client polls ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). Handlers are idempotent so a re-run after a crash is safe.

**Storage.** One module with `put`, `open`, `delete` and `stat` by random key, a `files` record per file with owner, kind, size and duration, a per-user quota, and owner-only streaming with Range ([ADR-0006](../decisions/0006-local-disk-storage-on-a-shared-volume.md)). The audio service reads the same volume by key.

**Config.** One `config.ts` parses environment variables with Zod at start and exits on failure. `.env.example` lists every variable. Integrations that are not configured report themselves unavailable instead of crashing.

**Logging.** pino to stdout, one JSON line per request with a request id, redaction of cookies, headers and tokens, no bodies and no personal data ([NFR-PRIV-04](../requirements/non-functional.md#2-privacy-nfr-priv), [NFR-OBS-01](../requirements/non-functional.md#9-observability-nfr-obs)).

**Shared contracts.** Zod schemas in `shared/src/contracts/` are the one description of the API. The server parses requests with them, the client parses responses, and `docs/api/openapi.yaml` is generated ([ADR-0002](../decisions/0002-pnpm-monorepo-with-shared-contracts.md)). The audio service has Pydantic models, mirrored by Zod schemas in the server's audio client.

**The lyric engine, in two places.** The same pure TypeScript runs in the browser (live highlights, rhyme finder, flow panel) and on the server (verifying and ranking AI suggestions, syllables per bar for delivery analysis). It has no I/O and no randomness, so both places give the same answer for the same text ([ADR-0008](../decisions/0008-own-phonetic-lyric-engine.md)). A shared fixture test runs it under both Node and a browser.

**AI.** Claude proposes; the engine checks; the artist decides. A suggestion is stored with its status and changes nothing until accepted. Prompts live in `server/src/modules/ai/prompts/`. Prompt caching and the daily budget are in [ADR-0004](../decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md). Tests use a fake AI at the process edge; live quality is measured by `pnpm ai:eval`.

**Testing.** Pure logic gets unit tests. Every endpoint gets HTTP journeys against `createApp` with a real MongoDB replica set, as anonymous, owner and another user. Browser journeys run against the full stack. Fakes exist only at the process edge (`ai`, `audio`, `mailer`).

## 8. Data and consistency

- Multi-document writes (accept a suggestion, delete an account, create a render record with its job) run in a transaction. This is why MongoDB runs as a replica set even on one node.
- Counters use `$inc`. A draft has a revision number; a write with an old revision answers 409 `revision_conflict`.
- Document arrays are bounded by schema and contract. Growing lists (messages, suggestions, versions) are collections of their own.
- Collections, owners and edges are listed in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md); fields and indexes are in each module's generated `SCHEMA.md`.

## 9. Account deletion

`DELETE /me` asks auth to call every module's `delete_all_for_user`, then core storage removes the user's files. It runs as a job with a count per collection, and a journey test scans every collection and the volume afterwards ([NFR-PRIV-01](../requirements/non-functional.md#2-privacy-nfr-priv)).

## 10. Quality scenarios

| Scenario | Source and stimulus | Response and measure | NFR |
|---|---|---|---|
| Typing stays smooth | Artist types in a 64-bar song | Highlights update for the edited bar in at most 8 ms | NFR-PERF-03 |
| First token | Artist sends a chat message | First token in at most 3 s at p95 | NFR-PERF-04 |
| Server restarts during analysis | Deploy while a take is being analysed | Job resumes after lease expiry and finishes | NFR-REL-01, NFR-REL-08 |
| Claude is down | API errors for 10 minutes | AI routes answer 503 `ai_unavailable`; writing, recording and mixing still work | NFR-REL-04 |
| Disk lost | Server disk fails | Restore from last night's backup in at most 4 hours, losing at most 24 hours of data | NFR-REL-05, NFR-REL-06 |
| Another artist's data | User A requests user B's take id | 404, no data and no hint it exists | NFR-SEC-07 |
| Credential stuffing | 1,000 sign-in attempts from one IP | 429 after 10; no account lock-out for the real owner beyond 5 failures per 15 minutes on the email | NFR-SEC-03 |
| Malicious upload | A script renamed to `.wav` | Rejected by magic bytes and probe decode, deleted, answers 400 | NFR-SEC-06 |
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
| **pedalboard is GPL-3.0** ([ADR-0009](../decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)). | Running it in our own service is fine; giving the audio service's code or image to others brings GPL terms for it. | Keep the audio service separate behind an HTTP boundary. Get a legal read before any distribution or open-sourcing, and be ready to replace pedalboard (for example with Faust or SoX chains) if that matters. |
| **Roman Urdu quality.** Spelling is irregular; the sound rules and lexicon are our own, and the AI's Roman Urdu is uneven. | Bad rhymes or stiff lines damage trust. | Rule-by-rule engine tests with real examples, the fixed eval set in `pnpm ai:eval`, the Opus switch, and a way for the artist to correct a word's sound. Expect tuning after real use. |
| **Browser recording latency.** `MediaRecorder` and Bluetooth or USB audio add 50 to 300 ms of unknown delay that varies by device and browser. | Takes would sit off the beat and make the timing analysis wrong. | Measure latency with a calibration step, store `offset_ms` per take, let the artist nudge it, and recommend wired headphones. Safari and Firefox differ and are checked each release ([NFR-BRO-02](../requirements/non-functional.md#7-browser-support-nfr-bro)). Some drift remains and the analysis says when timing is uncertain. |
| **Forced-alignment model licence.** Matching lyrics to audio for per-word timing needs an alignment model, and many have non-commercial or unclear licences. | A model with a restrictive licence blocks a commercial launch. | The analysis spec records the model and licence chosen. Until checked, alignment is an optional step and delivery analysis works from onsets and tempo alone. Confirm the licence before any paid use. |
| **AI price and model change.** The cost estimates assume current Sonnet-class prices. | The bill can move without a code change. | Per-user and global budgets, usage stored per call, prompt caching, and a re-check of prices before launch ([NFR-COST-01](../requirements/non-functional.md#8-cost-nfr-cost)). |
| **MongoDB as a job queue** ([ADR-0007](../decisions/0007-mongodb-backed-job-queue.md)). Polling adds latency, and heavy job volume adds database load. | Fine at this scale; a limit at higher scale. | Job counts and wait time are watched ([NFR-CAP-07](../requirements/non-functional.md#5-capacity-nfr-cap)); move to a dedicated queue when wait time grows. |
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
