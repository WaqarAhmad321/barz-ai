# Coding rules

These apply to every module. The global rules in `~/.claude/rules/` (code style, API design, Node/Express, MongoDB, React, verification) apply too; this file pins the project-specific choices they leave open.

## API contract

- Base path `/api/v1`. Paths are plural kebab-case nouns. JSON fields and query parameters are snake_case end to end.
- Every request and response shape is a Zod schema in `shared/src/contracts/<module>.ts`. The server parses with it, the client parses responses with it, and `docs/api/openapi.yaml` is generated from it. Never hand-write a shape twice.
- IDs are 24-hex strings, checked by `contracts/common.ts → objectId` before any query; a malformed or unknown id is 404.
- Timestamps are RFC 3339 UTC strings in JSON, BSON `Date` in Mongo.
- Errors are RFC 9457 `application/problem+json` from the one error middleware: `type` (`urn:barz:problem:<code>`), `title`, `status`, `detail`, `code` (a stable machine string from the catalogue in `docs/specs/core.md`, on every problem) and `request_id`, plus `errors` (field → messages) for 400s. Some codes carry extra fields (a 409 `revision_conflict` carries `current`).
- Lists use cursor pagination: `?limit=` (default 20, max 100) and `?cursor=`, answering `{ "items": [...], "next_cursor": "..." | null }`. Filters and sort fields are allowlisted per endpoint.
- Create returns 201 with `Location`. PATCH is JSON Merge Patch. DELETE returns 204 and is idempotent.
- Someone else's record answers 404, never 403.
- Long work (ingest, analysis, renders, AI feedback on audio) runs as a job: the endpoint answers 202 with `{ "job": { "id", "status" } }` and the client polls `/jobs/{job_id}` or the resource's own status field.
- AI chat streams with Server-Sent Events (`text/event-stream`); event names are part of the AI contract.

## Server

- Layers: `*.routes.ts` → `*.controller.ts` → `*.service.ts` → `*.repository.ts` (the only files importing Mongoose models) → `*.model.ts`. Responses go through DTO functions in `*.dto.ts`.
- `createApp(deps)` takes its collaborators (`config`, `logger`, `db`, `storage`, `mailer`, `ai`, `audio`, `clock`, `engine`), so tests pass fakes at the process edge and nothing reads globals.
- Services take the requester (`user_id`) first and scope every query by it. Repositories filter by `{ _id, owner_id }` in the same query.
- Writes touching more than one document use a transaction. Counters use `$inc`. Arrays inside a document are bounded by the schema and the contract.
- Config is parsed once in `config.ts`; nothing else reads `process.env`.
- Uploads are streamed to storage with a size cap, content checked by magic bytes, never trusting the file name or the client's MIME type. Files are stored under random keys.
- Every external call (Claude, audio service, SMTP) has a timeout and a typed error; failures surface as problem+json with a clear `detail`, never a 500 with raw text.

## Client

- Feature folders: `client/src/features/<feature>/{api,components,hooks,routes}`. Features don't import each other; shared code lives in `client/src/shared/`. One exception, enforced by lint: `features/studio` (the studio shell) may import `features/songs`, because one lane owns both.
- Features refresh each other's data only by invalidating a query-key root registered in `client/src/shared/api/query-keys.ts`, never by importing another feature's keys.
- Server state lives only in TanStack Query. Query keys come from a per-feature key factory.
- One axios instance (`shared/api/http.ts`) with `withCredentials`, problem+json parsing and a 401 handler that sends the user to sign-in.
- Forms: react-hook-form with `zodResolver` using the shared contract schemas. Server field errors map to inputs.
- Every view handles loading, empty, error and success states. No screen shows placeholder or hard-coded data.
- Design tokens and shadcn primitives from `client/src/shared/ui`; no raw palette colours. Both themes are designed. See `docs/design/app-ui.md`.
- Accessible by default: labels on every input, keyboard paths for every action (the editor has shortcuts), focus management in dialogs, `aria-live` for streaming AI text.

## Audio service

- FastAPI with Pydantic models (`extra=forbid`) for every request and response. The server's `core/integrations/audio-service.ts` is a generic transport (token, request id, deadline, per-call timeout); each caller passes its own Zod schema for the endpoints it calls (analysis's mirrors live in `modules/analysis/audio-contracts.ts`, mix's in `modules/mix/dsp-client.ts`), checked against golden JSON responses from the audio tests.
- Stateless and idempotent: same input keys and settings give the same output. Outputs are written to the output key the server provides.
- Every endpoint is covered by pytest on generated audio with known answers (a click track at a known BPM, a tone at a known pitch, a signal at a known loudness).
- `ruff` clean, type-annotated.

## Lyric engine

- Pure functions in `shared/src/engine/`, no I/O, no randomness, deterministic. Runs in the browser (live highlights) and on the server (scoring AI suggestions).
- Every rule (spelling variant, sound mapping, syllable rule) has a unit test with a real Roman Urdu or English example.

## Tests and definition of done

A change is done when, in this order:

1. Unit tests cover the pure logic (engine, DSP maths, parsers, state machines).
2. HTTP journeys (`server/test/journeys/*.test.ts`, Vitest + supertest on `createApp` with a real MongoDB replica set from `mongodb-memory-server`) call every changed endpoint in the order the client does, as: anonymous (401), owner (happy path and every 400/404/409/413/429 it can return), another user (404). No 5xx.
3. The browser journey (`e2e/`) for the flow passes against the running stack when the change touches a user flow.
4. The module's skill files are updated: `SKILL.md`, `ARCHITECTURE.md`, `INTERLINKING.md`, `FLOWS.md`, `LESSONS.md`; generated `CONTRACTS.md` and `SCHEMA.md` are regenerated with `pnpm gen:docs`.
5. `pnpm check` passes (lint, types, tests) and `uv run pytest -q` passes for audio changes.
6. The report says what was verified, with the command and its summary line, and what was not.

Fakes live at the process edge only: `server/test/fakes/{ai,audio,mailer}.ts`. Never mock our own services, the ORM or the HTTP layer.

## Git

- Conventional Commits, lowercase subject, at most 72 characters; the body says why. One concern per commit. No AI attribution lines.
- Lanes work in their own worktree under `.claude/worktrees/<lane>/` on branch `lane/<lane>`, commit as they go, and merge to `main` only after review passes.
- Never commit `.env*` (except `.env.example`), storage data, or anything holding a token.
