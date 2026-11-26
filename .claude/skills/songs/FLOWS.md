# Songs: flows

Each flow lists the calls in the order the client makes them, and the tests that prove it.

## Start a song

1. `POST /songs` `{ title?, brief: { theme? } }` → 201, `Location`.
2. Navigate to `/songs/{id}/write`; `GET /songs/{id}` and `GET /songs/{id}/draft` in parallel (the route loader prefetches both).
3. Brief sheet: `PATCH /songs/{id}` `{ brief: { … } }` per field, 800 ms after typing stops.
4. First bar typed: `PUT /songs/{id}/draft` `{ base_revision: 0, draft }` → revision 1, status moves to `writing`.

Tests: J-SONG-01, J-SONG-02, E2E-DASH-01.

## Write and autosave

1. Each change: device copy, then 1 s later (5 s at most while typing) `PUT /songs/{id}/draft` `{ base_revision: n, draft }` → `{ revision: n+1 }`.
2. Blur, tab switch, page hide or route leave: the same PUT at once.
3. Network error or 5xx: retry at 2, 5, 10, 30 s, then every 30 s; offline: wait for `online`.

Tests: J-SONG-03, E2E-SONG-01, unit `autosave-machine`.

## Two tabs on one song

1. Tab A `PUT draft` base n → n+1; A posts the revision on `BroadcastChannel`.
2. Tab B (dirty) `PUT draft` base n → 409 `revision_conflict` with `current`.
3. B runs `mergeDrafts(base, local, current.draft)`, then `PUT draft` base n+1 → n+2; banner "Merged changes from another tab".

Tests: J-SONG-04, E2E-SONG-02, unit `merge-drafts`.

## Offline and recovery

1. Offline: edits go to the device copy; indicator "Offline".
2. Tab closed and reopened: `GET draft`; the device copy differs → merge (base, device, server) → `PUT draft`; toast "Recovered unsaved lyrics".

Tests: E2E-SONG-03, E2E-UI-04.

## Save a named version

1. Flush: `PUT draft` if dirty → revision n.
2. `POST /songs/{id}/versions` `{ name, base_revision: n }` → 201.
3. `GET /songs/{id}/versions` refreshes (invalidation).

Tests: J-SONG-05.

## Compare and restore

1. History: `GET /songs/{id}/versions/{a}` and `/{b}` (or the current draft from cache); `diffDrafts` in the browser.
2. Restore: flush → `POST /songs/{id}/versions/{a}/restore` `{ base_revision: n }` → `{ draft, revision, snapshot_version_id }`; the editor adopts the draft as one undo step.

Tests: J-SONG-06, E2E-SONG-04, unit `diff-drafts`.

## Accept an AI suggestion (driven by ai)

1. Co-writer calls `flushDraft()` → revision n.
2. `POST /songs/{id}/suggestions/{sid}/accept` `{ expected_revision: n, … }` (ai) → inside ai's transaction `apply_suggestion` snapshots `ai_accept`, applies the change, bumps the revision.
3. Co-writer calls `adoptServerDraft({ draft, revision })`; the history and dashboard roots are invalidated.
4. Changed target bar → 409 `draft_target_changed`; stale revision → 409 `revision_conflict` (flush and retry). The change kinds are `replace_bars`, `insert_bars`, `insert_sections` (empty `bars` allowed), `set_title` and `update_brief`; the revision is checked for all, the draft revision bumps only when the draft changes.

Tests: J-SONG-07, the ai accept journey.

## Record a take (driven by recordings)

1. Record tab calls `flushDraft()`.
2. recordings creates the take; in its transaction `snapshot_version(take)` pins the lyric version and `set_song_milestones({ has_main_take })` updates progress and status; it also calls beats `mark_beat_used`.

Tests: J-SONG-08, J-SONG-02, J-DASH-03.

## Browse history

1. `GET /songs/{id}/history?limit=20` → items and `next_cursor`.
2. Filter chips: `?types=version,suggestion` (new query key).
3. Load more: `?cursor=<next_cursor>` until null.

Tests: J-SONG-10. Each source (ai `list_suggestions_for_song` by `decided_at`, recordings `list_takes_for_song` by `created_at`, mix `list_renders_for_song` by `finished_at`) takes `(user_id, song_id, { before: { at, id } | null, limit })`.

## Song menu

- Duplicate: `POST /songs/{id}/copies` → 201 → navigate to the copy. J-SONG-11.
- Archive: `PATCH /songs/{id}` `{ archived: true }`; unarchive with `false`. J-SONG-12.
- Delete: `DELETE /songs/{id}` → 204 → navigate home; the `purge_song` job calls `mix.delete_all_for_song`, `recordings.delete_all_for_song`, `ai.delete_all_for_song`. J-SONG-13.
- Download lyrics (.txt): built in the browser from the draft, no request.
- Link a beat: beat picker → `PATCH /songs/{id}` `{ beat_id }` → detail shows the beat and songs calls `mark_beat_used`; 404 `beat_not_found` (unknown or foreign beat) or 409 `beat_unavailable` (archived or not ready) show in the picker. J-SONG-14.
- Status: `PATCH /songs/{id}` `{ status }` (optimistic, rolled back on error). J-SONG-02.

## Account deletion (driven by auth)

1. auth calls `delete_all_for_user(user_id)` → songs, tombstones and versions of that user only.

Tests: J-SONG-16.
