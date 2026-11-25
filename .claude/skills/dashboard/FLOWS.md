# Dashboard: flows

Each flow lists the calls in the order the client makes them, and the tests that prove it.

## Open the studio home

1. Guard: session query (`GET /me`, already cached after sign-in).
2. `GET /dashboard` and `GET /songs?sort=recent&limit=20` in parallel.
3. Scroll to the end: `GET /songs?…&cursor=<next_cursor>` until `next_cursor` is null.

Tests: J-DASH-01, J-DASH-02, J-DASH-04, J-DASH-05, J-DASH-06.

## First song for a new artist

1. `GET /dashboard` → `counts.total` 0 → empty state.
2. Type an idea, Start writing: `POST /songs` `{ brief: { theme } }` → 201.
3. Navigate to `/songs/{id}/write` (brief sheet open).
4. Back home: `GET /dashboard` refetches (root invalidated) → the song is in `idea` and first in continue.

Tests: J-DASH-07, E2E-DASH-01.

## Search, filter and sort

1. Type 2+ characters: after 250 ms `GET /songs?q=…` (URL `?q=` updated with `replace`).
2. Tap a status chip: `GET /songs?status=writing` (several chips → comma list).
3. Change sort or the archived toggle: `GET /songs?sort=title` / `?archived=true`.
4. Reload: the same query from the URL.

Tests: J-SONG-15, E2E-DASH-02.

## Card actions

1. Status: `PATCH /songs/{id}` `{ status }` (optimistic) → invalidate `songs`, `dashboard`.
2. Archive or unarchive: `PATCH /songs/{id}` `{ archived }` (optimistic) → invalidate.
3. Duplicate: `POST /songs/{id}/copies` → 201 → invalidate.
4. Delete: confirm → `DELETE /songs/{id}` → 204 → invalidate.

Tests: J-SONG-02, J-SONG-11, J-SONG-12, J-SONG-13, E2E-DASH-03.

## Progress moves with the work

1. Write bars (`PUT draft`), link a beat (`PATCH beat_id`), record a main take (recordings), render a mix and master (mix).
2. Back home: `GET /dashboard` and `GET /songs` show the new progress and next step.

Tests: J-DASH-03, E2E-DASH-03.
