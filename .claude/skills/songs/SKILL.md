---
name: songs
description: BARZ AI song projects and the studio editor shell. The brief, status lifecycle, lyric draft (sections and bars with stable ids), autosave with revisions and a three-way merge on 409, named and automatic versions, compare, restore, the creative history timeline, duplicate, archive, delete with cascade, song-beat link, the Write and History pages, and the Studio v2 shell (progress rail, Next action, timeline dock, transport bar). Use when touching any file under the paths below.
paths:
  - "server/src/modules/songs/**"
  - "client/src/features/songs/**"
  - "client/src/features/studio/**"
  - "shared/src/contracts/songs.ts"
  - "server/test/journeys/songs.*.test.ts"
  - "e2e/tests/e2e-song-*.spec.ts"
---

# Songs

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/songs.md`.

## Invariants

- The artist's words are never lost: every draft write is guarded by `draft_revision`, a 409 carries the current draft, and the client merges three ways (`mergeDrafts`). There is no "force save".
- A draft write is one `findOneAndUpdate({ _id, owner_id, deleted_at: null, draft_revision: base })` with `$inc`; never read-modify-save.
- Section and bar ids are stable: text edits and moves keep them, split keeps the first half's id, merge keeps the earlier bar's id, inserts get new ids. React keys, suggestion targets and diffs all use them, never array indexes.
- The editor never adopts server data while it has unsaved edits; server-made drafts (AI accept, restore) enter through `adoptServerDraft`, merged and undoable.
- One save in flight per song; the request body is read from the editor when it is sent, never queued stale.
- Restore, `apply_suggestion`, finished and named snapshots and rolling pruning run in one transaction, the session on every call, nothing in parallel inside it.
- Named and take-pinned versions are never pruned; only rolling versions beyond the newest 50 are.
- Every read refuses `deleted_at` songs, including `get_song_for_owner`, so other modules see 404 the moment a song is deleted.
- Text is NFC-normalised on client and server before saving, hashing or comparing.
- Script direction is derived per bar from `detectScript`, never stored.
- `apply_suggestion` accepts `replace_bars`, `insert_bars`, `insert_sections` (empty `bars` allowed), `set_title` and `update_brief`; the revision is checked for every kind, the draft revision bumps only when the draft changes.
- Beat links: unknown or foreign beat 404 `beat_not_found`, archived or not-ready 409 `beat_unavailable`; `count_songs_by_beat` and `clear_beat_references` serve beats; `mark_beat_used` runs on link.
- `appendSection` (whatsapp) is the only other draft writer: one transaction that checks archived and the draft bounds, writes with the revision guard, then takes the `before_import` version of the old draft; one revision conflict is retried, the second is thrown. Archived songs refuse it (`song_archived`) even though the editor still edits them.
- Bar placement on the beat has one source, `client/src/shared/studio/draft-bars.ts` (`sectionBlocks`, `barStartSeconds`, `barIdAtSeconds`, `filledBarCount`): the lyric page's bar numbers, the playing-bar mark, the timeline and the rail all use it, so a bar number never lands on a different bar than the timeline draws.
- The Write heading and context line are pure (`lib/write-heading.ts`); the page never reads the server for them.
- `progress`, `next_step` and `milestones` are server-owned; PATCH cannot set them; only `compute_progress` and `set_song_milestones` change them.

## Settled decisions

| Decision | Why |
|---|---|
| Whole-draft PUT with `base_revision` | Draft is bounded (≤ 400 bars), so a full save is small; the server stays simple |
| Three-way merge in the client, conflict copies kept as extra bars | Never drops text; deterministic and unit-testable |
| Device copy in `localStorage` (`barz:draft:<user_id>:<song_id>`) | Survives crashes, offline and expired sessions |
| Compare in the browser with `diffDrafts` and shared `diffBarWords` (jsdiff) | Both drafts are loaded and bounded; one diff shared with the co-writer |
| Automatic versions on restore, AI accept, take, finished and WhatsApp import (`before_import`); dedupe by content hash | Every big change is undoable without flooding the list |
| Archive is filing only; archived songs stay editable | No other module needs an archived check |
| Delete hides at once, purges by job, leaves a 30-day tombstone | Crash-safe cascade; repeat DELETE is 204 for the owner, 404 for others |
| Search is an escaped literal `$regex` on `search_text` within one owner | Substring match for Roman Urdu and Urdu script; bounded by the 500-song cap |
| Status: artist can set any; auto moves forward only while `status_source` is `auto` | The artist owns the song; nudges help until they take over |

## Read next

| Need | File |
|---|---|
| Requirements, API, data, journeys | `docs/specs/songs.md` |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Studio context and slots contract | `docs/specs/client.md` FR-UI-12 |
| Progress formula | `docs/specs/dashboard.md` FR-DASH-03 |
| Generated API and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |
| Visual design | `docs/design/app-ui.md` |

## Verify

```bash
pnpm --filter @barz/server test songs          # J-SONG-* journeys
pnpm --filter @barz/client test studio songs   # merge, diff, autosave machine, editor reducer
pnpm e2e --grep "E2E-SONG"                     # browser journeys on the running stack
pnpm check                                     # everything, before done
```
