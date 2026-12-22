# Lessons (cross-module)

Rules that apply to more than one module. Module-only rules live in `.claude/skills/<module>/LESSONS.md` as `L-<MOD>-NN`.

Entry format:

`- **L-GLOBAL-NN** <rule>. *Prevents:* <failure>. *Test:* <test id or MISSING>`

Add an entry when a bug or a known trap teaches a rule, in the same change as the fix and its regression test. A `MISSING` test is a gap to close, not a place to stay.

## Database

- **L-GLOBAL-01** Mongoose has `sanitizeFilter: true` on every connection and every query filter is built from parsed, typed values, never from raw `req.body` or `req.query`. *Prevents:* NoSQL operator injection such as `{ "email": { "$ne": null } }` matching any user. *Test:* MISSING (injection journey in `J-AUTH-NN`, to be named in the auth spec)
- **L-GLOBAL-02** `strictQuery` is set explicitly to `"throw"` in the one database setup so an unknown filter key fails loudly, and filters and sort fields are allowlisted per endpoint. *Prevents:* a filter on an unindexed or private field changing results or scanning a collection; the Mongoose default for `strictQuery` has changed between major versions. *Test:* MISSING
- **L-GLOBAL-03** Every repository query filters by `{ _id, owner_id }` in the same query, and a miss is 404. *Prevents:* one artist reading, changing or deleting another's song, beat, take or render. *Test:* MISSING (two-user journeys per module)
- **L-GLOBAL-04** Cross-record references are checked against the owner too: attaching a beat to a song loads the beat by `{ _id, owner_id }` first. *Prevents:* artist B attaching artist A's beat id to a B song and streaming A's file through it. *Test:* MISSING
- **L-GLOBAL-05** Tests use `mongodb-memory-server` as a replica set, not a standalone instance, and its MongoDB major version matches the production image. *Prevents:* transactions failing with "Transaction numbers are only allowed on a replica set member" in tests only, or passing in tests and failing in production. *Test:* MISSING (harness self-check journey in core)
- **L-GLOBAL-06** Writes that touch more than one document run in a transaction; counters use `$inc`; arrays inside a document are bounded by the schema. *Prevents:* half-applied deletes and version restores, lost counter updates, documents growing past the 16 MB limit. *Test:* MISSING
- **L-GLOBAL-07** Every list and filter query has an index and a journey asserts it with `explain`. *Prevents:* collection scans that pass on test data and fail at size. *Test:* MISSING

## HTTP and Express 5

- **L-GLOBAL-08** In Express 5 `req.query` is a read-only getter. Validation never assigns to it; it parses into a new typed object stored on `res.locals` or a request-typed field. *Prevents:* `Cannot set property query of #<IncomingMessage> which has only a getter` in a validation middleware written for Express 4. *Test:* MISSING
- **L-GLOBAL-09** Express 5 path patterns use the new `path-to-regexp` syntax: wildcards are named (`/*splat`), optional segments use braces, and a rejected promise in a handler reaches the error middleware without a wrapper. *Prevents:* routes that silently do not match after copying Express 4 patterns. *Test:* MISSING
- **L-GLOBAL-10** `app.set("trust proxy", <hops>)` is set from config to the exact number of proxies in front of the server (one in production: Caddy), and the session cookie's `Secure` flag comes from `APP_ORIGIN` being `https`, never from the request's protocol, so a proxy misconfiguration can't drop it. *Prevents:* cookies never set behind HTTPS because the app sees plain HTTP, rate limits that count the proxy's IP as one client, and wrong client IPs in logs. *Test:* MISSING
- **L-GLOBAL-11** The app runs on one public origin (`app.<domain>`, with `/api/v1` proxied), CORS allows exactly `APP_ORIGIN` with `credentials: true`, never `*`, and the client always sends `withCredentials`. *Prevents:* browsers dropping the cookie, or any site reading a signed-in artist's responses. *Test:* MISSING
- **L-GLOBAL-12** State-changing requests must carry an allowed `Origin`; the check runs before the route. *Prevents:* cross-site request forgery with a `SameSite=Lax` cookie on top-level navigations. *Test:* J-CORE-03
- **L-GLOBAL-13** Someone else's record is 404 with the same body as a missing one. *Prevents:* leaking which ids exist. *Test:* MISSING
- **L-GLOBAL-14** Streaming endpoints (SSE and file Range) disable response compression buffering and set `Cache-Control: no-store` where private (stored files use `private, no-cache` with their ETag), and the reverse proxy does not buffer `text/event-stream`. *Prevents:* AI text arriving in one burst at the end, and private audio cached by a shared cache. *Test:* J-CORE-04

## Validation and contracts

- **L-GLOBAL-15** The repo uses zod v4 only. Use the v4 API (`z.string().email()` is replaced by `z.email()`, error customisation through `error`, `z.treeifyError` and `z.flattenError` for error output, `z.record` takes two arguments); do not copy v3 snippets. *Prevents:* code that type-checks on v3 examples but fails or changes shape under v4, and field-error maps built from the wrong error structure. *Test:* MISSING
- **L-GLOBAL-16** Every request and response shape is a Zod schema in `shared/src/contracts/`; the server parses requests and the client parses responses with the same schema. *Prevents:* the client and server drifting, and hand-written duplicates. *Test:* MISSING (`pnpm gen:docs` clean-tree check in CI)
- **L-GLOBAL-17** Object ids are validated by the shared `objectId` schema before any query, and a malformed id is 404. *Prevents:* a `CastError` becoming a 500. *Test:* J-CORE-02

## Auth and sessions

- **L-GLOBAL-18** Session tokens are random, stored only as a SHA-256 hash, and sent in an `HttpOnly`, `SameSite=Lax` cookie; the raw token is never logged. *Prevents:* a database read leaking live sessions, and scripts reading the token. *Test:* J-AUTH-02
- **L-GLOBAL-19** Sign-up, sign-in and reset answer the same for known and unknown emails and take comparable time. *Prevents:* account enumeration. *Test:* J-AUTH-01, J-AUTH-05

## Client and build

- **L-GLOBAL-20** Vite exposes only variables prefixed with `VITE_` to the browser bundle, and they hold public values only (the API base URL). Secrets never get the prefix. *Prevents:* a key shipped to every visitor in the built JavaScript. *Test:* MISSING (CI grep of the built client for secret names)
- **L-GLOBAL-21** Server state lives only in TanStack Query with keys from a per-feature factory; mutations invalidate through the factory. *Prevents:* stale lists after a save and duplicated cached copies of one record. *Test:* MISSING

## Files and audio

- **L-GLOBAL-22** Uploads stream to storage with a size cap, are checked by magic bytes, and are stored under random keys; the file name and the client MIME type are never trusted. *Prevents:* path traversal, executables stored as audio, and memory exhaustion on large uploads. *Test:* J-CORE-09
- **L-GLOBAL-23** Audio processing writes new files and never overwrites the original take or beat. *Prevents:* losing a recording to a bad enhance setting. *Test:* MISSING
- **L-GLOBAL-24** The audio service is stateless and idempotent, reachable only on the internal network with a shared token, and reads inputs from the shared volume by key. *Prevents:* exposing DSP endpoints publicly and results that change between retries. *Test:* MISSING

## AI and cost

- **L-GLOBAL-25** Tests and browser journeys never call Claude: the AI port is a fake in API tests and the stub provider in browser journeys, and the stub is refused when `NODE_ENV=production`. *Prevents:* paid calls from CI and a stub answering real artists. *Test:* MISSING (config unit test and production-refusal journey)
- **L-GLOBAL-26** Every external call (Claude, audio service, SMTP) has a timeout and a typed error, and failures reach the client as problem+json with a clear `detail`. *Prevents:* hung requests and raw 500 text. *Test:* J-CORE-15
- **L-GLOBAL-27** AI output is validated against a schema before it is stored or shown, and nothing the AI returns changes lyrics until the artist accepts. *Prevents:* malformed output breaking the editor, and silent replacement of the artist's words. *Test:* MISSING

## Testing

- **L-GLOBAL-28** Fakes exist only at the process edge (`ai`, `audio`, `mailer`) and are parsed with the real response schemas. *Prevents:* green tests against a fake that drifted from the real service. *Test:* MISSING
- **L-GLOBAL-29** Time-dependent rules use the injected `clock`, never `setTimeout` waits. *Prevents:* slow and flaky tests for TTL, expiry and budget resets. *Test:* MISSING
- **L-GLOBAL-30** Audio test fixtures are generated by code with a known answer, with the tolerance and its reason written beside the assertion. *Prevents:* tests that pass on a recorded file by accident and tolerances widened until green. *Test:* MISSING
- **L-GLOBAL-31** Type-check the client with its project build (`pnpm typecheck`, which runs `tsc -b`), not `tsc --noEmit -p .`: the root config is looser than the app config, so a quick per-file check can pass code the project check rejects. *Prevents:* a type error reaching main after a green local run. *Test:* `pnpm check`
- **L-GLOBAL-32** Give a job a dedupe key that names the record it runs, not the subject, when its handler can queue its own successor: the queue merges a same-key enqueue into the still-running job. *Prevents:* a re-run that never starts and a record stuck `queued`. *Test:* J-BEAT-10, J-ANA-05
- **L-GLOBAL-33** Build the four production images locally (server, audio, web, backup) after any change to Dockerfiles, `.dockerignore` or files the server reads at run time; a committed bundle under a `dist` folder needs its own `!` line in `.dockerignore`. *Prevents:* a production image that fails at its copy step while every test passes. *Test:* MISSING (CI builds the images on main)
- **L-GLOBAL-34** Config validation errors name the setting and the rule, never the value: a rejected value is often a secret and startup errors land in container logs. Pydantic settings set `hide_input_in_errors=True`; Zod config errors print only `path: message`. *Prevents:* a token printed into `docker logs`. *Test:* audio/tests/test_platform.py::test_a_rejected_token_never_appears_in_the_error
- **L-GLOBAL-35** Anything the production stack does differently from the dev servers (Caddy's CSP, its X-Forwarded-For handling, the built client) is only tested by the CI browser journeys against the images; run them locally (`COMPOSE_FILE=docker-compose.yml:docker-compose.e2e.yml docker compose up -d --wait --build`, then `E2E_REUSE_STACK=true pnpm e2e`) before merging code that loads scripts, workers or worklets, or that changes the proxy path. E2E setup calls go to `SETUP_API` (straight to the API), so per-address auth limits see each test's own address. *Prevents:* a recorder blocked by the CSP in production while every dev-server test passes; 429s that hide every journey after the twentieth sign-up. *Test:* CI job "browser journeys (Playwright against the built images)"
- **L-GLOBAL-36** Keep `pnpm lint:code` as one ESLint process per top folder: typed linting the whole repo in one process needs over 3 GB of heap and crashes on CI's default 2 GB. A new top folder with TypeScript goes into its list. *Prevents:* a CI lint step that dies out of memory while it passes locally. *Test:* MISSING (CI `pnpm check`)
- **L-GLOBAL-37** Playwright's `toBeVisible` passes on an `sr-only` element (it has a 1 px box), so a journey that waits for "the page has loaded" waits on something only a sighted user sees (a page's own visible heading, a control), not on a heading that may be the screen-reader placeholder. *Prevents:* axe and screenshots running on a loading screen. *Test:* E2E-UI-16
