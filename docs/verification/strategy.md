# Verification strategy

How BARZ AI proves that it works. The rule behind everything: a feature is verified when it is used the way the artist uses it, against a running system, and the result is read back. Passing unit tests alone prove nothing about a feature.

Related files: [journeys.md](journeys.md) (browser journeys), [ai-eval.md](ai-eval.md) (live AI evaluation), `.claude/skills/_QA_CHECKLIST.md` (manual checks), `.claude/skills/_CODING_RULES.md` (definition of done), and each module spec's Verification section.

## Test layers

| Layer | Tool | Runs against | Proves | Does not prove |
|---|---|---|---|---|
| Unit | Vitest (shared, server, client), pytest (audio) | Pure functions | Calculations, parsers, state machines, the lyric engine rules, DSP maths | That anything is wired together |
| API journeys | Vitest + supertest | `createApp(deps)` with a real MongoDB replica set from `mongodb-memory-server` | Every endpoint, in client order, per role, with real queries, indexes, transactions and sessions | Real browsers, real Claude, real audio service |
| Audio tests | pytest + FastAPI test client | Generated audio with known answers | Each audio endpoint returns the right answer for a signal whose answer is known | Server integration |
| Contract checks | `pnpm gen:docs` then a clean `git diff` | Zod contracts, models | OpenAPI, `CONTRACTS.md` and `SCHEMA.md` match the code | Behaviour |
| Browser journeys | Playwright (`e2e/`) | The running stack: client, server, audio service, MongoDB | The artist can finish each flow in a real browser | Quality of live AI output |
| Accessibility | `@axe-core/playwright` inside the browser journeys | Rendered pages | No serious or critical axe violations on every screen | Full manual accessibility review |
| Security | Dependency audit, secret scan, header and cookie checks | Lockfiles, repo, running stack | No known-vulnerable dependency, no committed secret, correct headers and cookie flags | A penetration test |
| Performance | Vitest bench, timing assertions in journeys, Lighthouse on landing | Generated data, running stack | The NFR budgets hold on a known data size | Production load |
| Live AI eval | `pnpm ai:eval` | The real Claude API | Prompt quality on a fixed set of Roman Urdu and English cases | Anything in CI (never runs there by default) |

The lowest layer that can prove a rule owns that rule. A rule about syllable counting lives in a unit test. A rule about who may read a song lives in an API journey. A rule about what the artist sees lives in a browser journey.

## Tools and versions to check

Versions live in the lockfiles (`pnpm-lock.yaml`, `uv.lock`) and `.mise.toml`; this list says what to check, not what to pin.

- Node 24 and Python 3.12 from `.mise.toml`; pnpm and uv from the same file or `packageManager`.
- Vitest and supertest for the server; Vitest for shared and client; Testing Library for components that need it.
- `mongodb-memory-server`: its MongoDB binary major version matches the MongoDB image in `docker-compose.yml` and `deploy/docker-compose.prod.yml`. A mismatch hides behaviour differences.
- Playwright with Chromium, Firefox and WebKit; `@axe-core/playwright`.
- pytest, ruff, and the type checker named in `audio/pyproject.toml`.
- `pip-audit` for Python, `pnpm audit` for npm, `gitleaks` for secrets.
- Before adding or upgrading a test tool, read its current docs; do not rely on memory.

## Roles matrix

Every endpoint has an API journey for each row that can reach it. A row that cannot reach it is still tested, for the refusal.

| Role | Who | Expected on a protected endpoint |
|---|---|---|
| Anonymous | No session cookie, or an expired or revoked one | 401 `application/problem+json` |
| Unverified user | Signed up, email not verified | 403 with `code: email_not_verified` on endpoints that need a verified account; the auth endpoints that must work before verification answer normally |
| Owner | The user who owns the record | The happy path |
| Another user | A verified user who does not own the record | 404, never 403, and never any field of the record in the body |

Status codes each endpoint is checked for, where they can apply:

| Status | Check |
|---|---|
| 200, 201, 202, 204 | Happy path; 201 carries `Location`; 202 carries a job; DELETE is 204 and idempotent (a second call is 204 too) |
| 400 | Each validation rule, with `errors` mapped by field; malformed ObjectId in the path answers 404, not 400 |
| 401 | No cookie, tampered cookie, expired session, session of a deleted user |
| 403 | Unverified user; a state-changing request with a missing or foreign `Origin` |
| 404 | Unknown id, another user's id, malformed id |
| 405 | A wrong method on a real path |
| 409 | Stale `revision` on a song write, duplicate unique value, wrong state for the action |
| 413 | Body or upload over the cap |
| 415 | Upload whose magic bytes do not match the allowed types |
| 429 | The rate limit or AI budget, with `Retry-After` where the contract says so |
| 5xx | Never. Every journey asserts that no response in it is 5xx |

Object-level access is tested with two users in the same journey: user A creates, user B tries to read, change, delete, list and reference the record (for example, attaching A's beat to B's song). B always sees 404, and A's data is unchanged afterwards.

Every journey also checks the response bodies for leaks: no password hash, session token, storage key, other user's id or email.

## Fakes

Fakes exist only at the process edge, where the real thing costs money, is not deterministic, or is outside our control. They are passed into `createApp(deps)`; no code reads a global.

| Fake | Replaces | Behaviour | Why |
|---|---|---|---|
| `server/test/fakes/ai.ts` | The Claude client | Deterministic canned answers keyed by the prompt kind, a streaming mode that emits the real SSE event names, and switchable failures (timeout, overload, invalid output, over budget) | Tests never call Claude; the failure paths must be testable on demand |
| `server/test/fakes/audio.ts` | The audio service client | Returns known JSON for analysis and writes small valid files for renders; failure switches | Server journeys test the server, not DSP; DSP has its own pytest layer |
| `server/test/fakes/mailer.ts` | SMTP | Records messages in memory; the journey reads the verification or reset link from it | Verification and reset flows need the real link, not a stub |

Never faked: MongoDB, the Express app, our own services and repositories, the lyric engine, the job queue, storage (tests use a temporary directory with the real local-disk driver), the clock except through the `clock` dependency.

Fakes are checked against the real thing:

- The audio fake's response shapes are parsed with the same Zod schemas the real client uses, so drift fails the build.
- The audio service pytest suite and the server's audio client contract test share a recorded example per endpoint.
- The AI fake's outputs pass the same output validation as real model output.

## Test data

- Users, songs, beats and takes are built by factories in `server/test/factories/`, through the real services or HTTP, not by inserting documents by hand, so indexes and invariants apply.
- Each journey file creates its own users with unique emails and shares nothing with other files. Files run in parallel against one in-memory replica set with a database per worker.
- Lyric samples are real Roman Urdu and English lines kept in `shared/test/fixtures/`, each with its expected sound key, syllable count and rhyme group.
- Time-dependent rules (TTL, session expiry, budgets that reset daily, lease expiry) use the injected `clock`, never sleeping.

### Generated audio fixtures

Audio fixtures are generated by code at test time, never recorded or downloaded, so the expected answer is known by construction. The generator is `audio/tests/fixtures/synth.py` (the analysis spec's name), and a TypeScript twin in `server/test/fixtures/audio.ts` writes the same small WAVs for upload tests and for the browser journeys.

| Fixture | Built as | Known answer |
|---|---|---|
| Click track | Impulses at a fixed BPM | BPM within tolerance; beat grid positions |
| Tone | Sine at a fixed frequency | Pitch in Hz and note name |
| Loudness reference | Sine scaled to a target level | Integrated LUFS and true peak within tolerance |
| Vocal stand-in | Formant-filtered voiced syllables with consonant bursts at known onsets over a click track | Onset times and offsets from the beat; pauses between bursts |
| Noisy vocal | Vocal stand-in plus broadband noise | Enhancement lowers the noise floor by a known margin |
| Silence, clipped, mono, stereo, 44.1 and 48 kHz | Constructed | Edge-case handling (empty input, clipping flagged, resampling) |
| Corrupt file | Valid header, truncated body, or wrong magic bytes | Typed error, never a crash |

Tolerances are written next to each assertion with the reason. A tolerance is never widened to make a test pass.

## Browser journeys

Playwright drives the running stack. The journeys are listed in [journeys.md](journeys.md).

### The stack

- `docker compose up -d` starts MongoDB (single-node replica set) and the audio service. The server and client run from the repo (`pnpm dev`) for local runs, or from the built images in CI (`docker-compose.e2e.yml` overlay).
- Playwright's `webServer` config starts or reuses the server and client, and `e2e/global-setup.ts` waits for `/api/v1/health/ready`.
- Mail uses the file driver. Journeys read verification and reset links from `.data/mail/` through a helper in `e2e/support/mail.ts`.
- Every journey signs up its own artist with a unique email, so journeys are independent and can run in parallel. A cleanup step deletes the user through the real account deletion endpoint.

### Microphone and audio in the browser

- Chromium runs with `--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream` and `--use-file-for-fake-audio-capture=<generated wav>`, so the recorder records a known generated vocal. The microphone permission is granted in the context.
- Upload journeys use generated WAV and MP3 fixtures.
- Playback assertions check the player's state and the waveform elements, not the sound.

### AI without paid calls

Browser journeys never call Claude. The server has the `AI_PROVIDER` setting (`docs/specs/core.md`) with two values, `anthropic` (default) and `stub`. The stub lives in `server/src/core/integrations/`.

- `stub` builds the AI port from a deterministic in-process stub that answers every prompt kind with canned, valid output and streams it with the real SSE event names. It also honours magic trigger phrases for failures (for example a message containing `[[fail:timeout]]`), so the journeys can drive the error paths from the browser.
- Config validation refuses `stub` when `NODE_ENV=production`: the server exits at startup with a clear message. A config unit test and a server journey assert the refusal, and the deploy verification step asserts the production server reports `anthropic`.
- The stub is the same code the server API journeys' fake builds on, so the two do not drift.
- The stub marks its output with a visible tag in the API response (`provider: "stub"` in the AI usage and suggestion metadata, never in the lyric text itself), so a journey can assert it is in stub mode and a report can say so.
- A browser journey therefore proves the product flow around the AI (streaming UI, accept, reject, edit, budget error states, nothing replaced without an accept), not the quality of the model's words. Quality is the live eval's job.

### Rules for browser journeys

- Use role, label and text selectors. A `data-testid` is allowed only where no accessible name exists, and that is a UI bug to fix too.
- No fixed sleeps. Wait on the visible result, a job status, or a network response.
- Traces, screenshots and video are kept on failure and uploaded as CI artifacts.
- Each journey asserts the read-back: after a save, reload the page and check the saved value is shown.
- Each journey fails on any console error and on any 5xx response.

## Accessibility checks

- Every browser journey runs an axe scan at each distinct screen state it reaches (page, open dialog, error state) through a shared helper. Serious and critical violations fail the journey. Moderate ones are listed in the report.
- Both themes are scanned for contrast.
- Keyboard-only paths are tested in the journeys for the studio editor: focus order, dialog focus trap and return, and the editor shortcuts.
- The streaming AI text region has `aria-live`; a journey asserts the attribute.
- Reduced motion is respected (a journey sets `prefers-reduced-motion` and checks the landing animations stop).

## Security checks

| Check | How | Blocks merge |
|---|---|---|
| npm dependencies | `pnpm audit --prod` at high severity and above | Yes |
| Python dependencies | `uv export` into `pip-audit` | Yes |
| Secrets | `gitleaks` on the diff in CI, full history weekly | Yes |
| Headers | An API journey asserts `X-Content-Type-Options`, `Referrer-Policy`, no `X-Powered-By`, and that problem responses are `application/problem+json`; the deploy check asserts HSTS and the CSP on the client through Caddy | Yes (journey), runbook (deploy) |
| Cookies | A journey asserts the session cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, and, when `APP_ORIGIN` is https, `Secure` with the `__Host-` cookie name (auth §8) | Yes |
| Origin check | A journey sends state-changing requests with a foreign and a missing `Origin` and expects 403 | Yes |
| CORS | A journey asserts the allowed origin is echoed with credentials and any other origin gets no CORS headers | Yes |
| Injection | Journeys send `$`-operator objects in JSON bodies and query strings to every filter and login endpoint and expect 400 or no effect, never a match | Yes |
| Upload safety | Journeys send a renamed executable, a wrong MIME type, an oversized body, and a path-like file name and expect 415, 413, and a random storage key | Yes |
| Rate limits | Journeys exceed the limit on auth endpoints and AI endpoints and expect 429 | Yes |
| Enumeration | Sign-up, login and reset answer the same for known and unknown emails | Yes |
| Container images | Image scan (Trivy) of the built server and audio images, high and critical | Yes on main, report on PRs |

## Performance checks

Budgets come from `docs/requirements/non-functional.md` as NFR-PERF-NN ids; each check names the id it enforces.

| Check | How | NFR |
|---|---|---|
| Lyric engine speed | Vitest bench on a song at the maximum bounded size; assertion on the median | NFR-PERF-03 |
| API latency | A journey step times each read endpoint on seeded data and asserts the budget; slow queries are caught by `explain` checks that assert an index is used (no collection scan) on every list and filter endpoint | NFR-PERF-01, NFR-PERF-02, NFR-PERF-11 |
| Job duration | Analysis and render jobs on generated audio of a known length are timed against the budget | NFR-PERF-05, NFR-PERF-06 |
| Upload and streaming | A journey streams a large generated file with Range requests and checks memory stays bounded and the answer is 206 | NFR-PERF-07 |
| Client bundle | A size budget on the built client assets, checked in CI | NFR-PERF-08, client FR-UI-14 |
| Landing | Lighthouse CI on the landing build for performance, accessibility and best practices | NFR-PERF-10 |

Timing budgets are checked on CI hardware with generous margins to avoid flakes; a failure is investigated, never retried until green.

## Usability walkthrough

PRD §6 asks that the app feel "simple, creative and intuitive ... like a personal music studio". No automated layer proves a feel, so before the viva and before any public launch a moderated walkthrough checks it.

- **Who:** 3 to 5 target artists: rappers who write in Roman Urdu mixed with English (at least one who also writes Punjabi), who have not used BARZ AI and did not help design it.
- **What:** each artist does E2E-01 on the production build with their own words: sign up, profile, a song from their own idea, the co-writer, a bar tool, the rhyme finder and flow panel, a beat, a recorded take with feedback, a mix and master, export, a version. The moderator gives the step goals, never the clicks, and the artist thinks aloud. Headphones and a mid-range laptop; about 45 minutes each.
- **Recorded per step:** finished without help, finished with one hint, or not finished; time; a 1–7 ease rating (Single Ease Question) after each of the eight main steps; and at the end a 1–5 rating of "This feels like my own music studio" and one open question about what felt in the way.
- **Pass rule:** at least all but one artist finish the whole flow with no more than two hints in total; the median ease is at least 5 on every main step; the median studio rating is at least 4; and no step stops two or more artists. A step that fails is fixed and re-tested with at least two new artists before the walkthrough counts as passed.
- **Where results go:** the per-step table and the quotes go in the release report and the PM board, not in this folder; recordings are kept only with the artist's consent and deleted after the report.

## CI pipeline

GitHub Actions, one workflow for pull requests and pushes to `main`. Jobs run in this order; jobs on the same line run in parallel.

1. **setup**: checkout, mise (Node, Python), pnpm store cache keyed on `pnpm-lock.yaml`, uv cache keyed on `uv.lock`, install. The `mongodb-memory-server` binary is cached by version.
2. **static** (parallel with 3 and 4): `pnpm lint`, type check for every workspace, `ruff` and the Python type check, and the generated-docs check (`pnpm gen:docs` then fail on a dirty tree).
3. **js-tests**: unit tests and API journeys per workspace (shared, server, client), in a matrix, with coverage reports.
4. **audio-tests**: `uv run pytest -q` with the generated audio fixtures.
5. **security** (parallel with 2 to 4): npm audit, pip-audit, gitleaks.
6. **images**: after 2 to 4, build the server, audio and client images with Buildx and layer cache; scan with Trivy. On pull requests the images are built but not pushed.
7. **e2e**: after 6, start the stack from the built images with the e2e compose overlay (stub AI, file mailer), install Chromium, Firefox and WebKit, run all browser journeys with axe. The cross-browser journeys (E2E-REC-01..04, E2E-MIX-02) run on all three browsers, the rest on Chromium. Traces and videos upload on failure.
8. **landing**: build, lint, type check and Lighthouse CI for `landing/`; runs in parallel with 2.
9. **publish** (main only): after everything is green, push the images to the registry tagged with the commit SHA. Deploy stays a manual step in [deploy.md](../runbooks/deploy.md).

What blocks a merge: every job above. Branch protection requires them on `main`, plus an up-to-date branch. The live AI eval is not part of CI; it runs by hand through `pnpm ai:eval` or a manually triggered workflow with a repository secret, and its result is attached to the report of any change that touches prompts.

A weekly scheduled run repeats the full pipeline plus a full-history secret scan and a fresh dependency audit, so a new advisory shows up without a code change.

## What "verified" means in a report

A report says verified only for what it can back with evidence.

- Each acceptance criterion in the plan or spec lists its evidence: the command and its summary line (for example `pnpm --filter @barz/server test: 214 passed`), or the journey id and result (`J-SONG-04 passed`, `E2E-04 passed`).
- Roles and statuses covered are named; a status or role that was not checked is listed as not verified.
- No 5xx in any journey is stated, not assumed.
- AI-touching changes say which mode ran: fake, stub or live, and attach the eval result if live.
- A skipped, flaky or weakened test is never reported as passing. A flaky test is a bug and is fixed or reported.
- Anything that could not be run (a layer, a browser, a service) is reported as "unknown" with the reason.
- Manual checks from `_QA_CHECKLIST.md` are reported by item name, with the result.
