# Module specs

One behaviour spec per module: what it must do, how the artist uses it, the endpoints it serves, the data it keeps, and how it is proven. Specs are written before code and kept true afterwards. Exact request and response fields live in the Zod contracts (`shared/src/contracts/`), not here.

## Format

Every spec uses these sections, in this order:

1. **Purpose and scope.** Two to four sentences. PRD sections it covers. What is out of scope.
2. **Requirements.** `FR-<CODE>-NN` (codes in `.claude/skills/_MODULE_MAP.md`). Each has one-sentence behaviour, the PRD reference, and acceptance criteria as short Given / When / Then bullets that a test can check.
3. **Screens and interactions.** What the artist sees and does, screen by screen: states (loading, empty, error, success), keyboard shortcuts, what each button does.
4. **API.** A table: method, path, purpose, who may call it, success status, error statuses with their `code`. One line each.
5. **Data.** Collections owned, key fields with types and bounds, indexes (with the query each serves), retention and deletion.
6. **Jobs and integrations.** Background jobs (type, input, output, retries, timeouts) and external calls.
7. **Rules and edge cases.** Numbered. Empty, duplicate, too large, concurrent edits, failures of each dependency, what wins on conflict.
8. **Security and limits.** Ownership checks, rate limits, size limits, budgets, what is never logged.
9. **Verification.** Journey tests `J-<CODE>-NN` (name, steps in client order, roles covered), unit test areas, browser journeys `E2E-<CODE>-NN` (files `e2e/tests/<id in lower case>-<slug>.spec.ts`; cross-module ones are `E2E-NN` in `docs/verification/journeys.md`), and for audio and AI the evaluation method.
10. **Open questions.** Only what truly needs the product owner; everything else is decided in the spec with a reason.

## Specs

| Module | Spec |
|---|---|
| core | [core.md](core.md) |
| auth | [auth.md](auth.md) |
| profile | [profile.md](profile.md) |
| songs | [songs.md](songs.md) |
| dashboard | [dashboard.md](dashboard.md) |
| client foundation | [client.md](client.md) |
| lyric engine | [lyric-engine.md](lyric-engine.md) |
| ai | [ai.md](ai.md) |
| beats | [beats.md](beats.md) |
| recordings | [recordings.md](recordings.md) |
| analysis | `analysis.md`: written, pending owner decision (not yet in the repo) |
| mix | [mix.md](mix.md) |
| ideas | [ideas.md](ideas.md) |
| whatsapp | [whatsapp.md](whatsapp.md) |
| stems | [stems.md](stems.md) |
| landing | [../design/landing.md](../design/landing.md) |

## Words used everywhere

- **Bar**: one line of lyrics. **Section**: a named group of bars (intro, hook, verse, pre-hook, chorus, bridge, outro, other).
- **Draft**: the song's current lyrics. **Version**: a saved snapshot of the draft.
- **Brief**: the song's theme, mood, tone, story and notes.
- **Suggestion**: anything the AI proposes; it changes nothing until accepted.
- **Take**: one recording of a vocal part. **Role**: main, double or ad-lib.
- **Measure**: one musical bar of the beat (usually four beats), not to be confused with a lyric bar. **Beat time**: a position on the beat's own timeline. **Offset**: how far a take's start sits from the beat's start after latency compensation.
- **Chain**: an ordered list of audio effects with settings. **Render**: a file produced by running a chain, a mix or a master.
- **Stem**: one track's rendered audio (an enhanced vocal, the beat). **Preview**: a quick render of a selected range that matches the final render sample for sample. **Plan**: the full, resolved list of processing steps and settings a render runs, saved with the render.
