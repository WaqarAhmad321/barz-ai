---
name: dashboard
description: BARZ AI studio home ("Your studio"). Songs by status, the progress measure and next step, pick up where you left off, recent activity across modules, quick create, search, filter, sort and paging of the song library, simple stats and empty states. Use when touching any file under the paths below.
paths:
  - "server/src/modules/dashboard/**"
  - "client/src/features/dashboard/**"
  - "shared/src/contracts/dashboard.ts"
  - "server/test/journeys/dashboard*.test.ts"
  - "e2e/tests/e2e-dash-*.spec.ts"
---

# Dashboard

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/dashboard.md`.

## Invariants

- The dashboard owns no collection and writes nothing; it reads only through other modules' exported services.
- Progress and next step come from songs' stored `progress` and `next_step` (`compute_progress`); the client never recomputes them.
- The library uses songs' `GET /songs`; the dashboard serves only `GET /dashboard` (counts, stats, continue, activity).
- Every aggregation starts with `$match { owner_id, deleted_at: null }`.
- `ideas: { count, recent } | null` comes from `ideasModule`; a failed lookup is logged and gives `null`, never a failed summary.
- Counts by status exclude archived songs; `archived` and `total` are separate.
- Activity asks each source for at most 10 items, merges by `(at, id)` descending, keeps 10, drops items without a song title.
- Sources: recordings `count_takes_for_user` and `list_recent_takes_for_user`; ai `count_kept_suggestions_for_user` and `list_recent_kept_suggestions_for_user`; mix `list_recent_renders_for_user` (renders have `finished_at` and `in_history`).
- Search text is part of the list query key; old results stay on screen until new ones arrive.
- Filters and sort live in the URL and are parsed with Zod; bad values fall back to defaults.
- Pages of the library are joined with duplicates removed by id.
- Any song change (here or in the studio) invalidates the `songs` and `dashboard` query roots.

## Settled decisions

| Decision | Why |
|---|---|
| Progress = idea 10 + lyrics 35 × min(bars/48, 1) + beat 10 + main take 20 + mix 10 + master 15; finished = 100 | Built from what exists; easy to explain; matches the QA rule |
| Next step = first unmet milestone; lyrics count as met at 16 bars | A verse is 16 bars; 48 is a typical song |
| One summary endpoint, one list endpoint (songs) | One search implementation; summary stays small |
| Activity is merged on read, not stored | No event collection to keep in sync; each source is indexed |
| Status counts exclude archived | The chips add up to what the artist is working on |
| UI calls it "Your studio" | PRD §6: a personal music studio, not a business app |

## Read next

| Need | File |
|---|---|
| Requirements, API, journeys | `docs/specs/dashboard.md` |
| Song list, search and progress storage | `docs/specs/songs.md` FR-SONG-23, §5 |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Query key roots and invalidation map | `docs/specs/client.md` FR-UI-06 |
| Generated API | `CONTRACTS.md` (`pnpm gen:docs`) |
| Visual design | `docs/design/app-ui.md` |

## Verify

```bash
pnpm --filter @barz/server test dashboard     # J-DASH-* journeys
pnpm --filter @barz/server test songs         # J-SONG-15 covers the library query
pnpm --filter @barz/client test dashboard     # URL filters, page join
pnpm e2e --grep "E2E-DASH"                    # browser journeys on the running stack
pnpm check                                    # everything, before done
```
