# Dashboard: edges to other modules

## Functions the dashboard calls (server)

- songs `get_song_stats(user_id)` → `{ by_status, archived, total, bars_written }` for counts and stats.
- songs `list_for_dashboard(user_id, { limit: 3 })` → the "continue" song summaries (unarchived, by `activity_at`).
- songs `list_recent_song_events(user_id, { limit: 10 })` → song created, status changed, named version saved.
- songs `get_song_titles(user_id, song_ids)` → titles for activity items; missing ids (deleted songs) drop their items.
- recordings `count_takes_for_user(user_id)` → stats "takes recorded".
- recordings `list_recent_takes_for_user(user_id, { limit: 10 })` → `{ id, at, song_id, role, duration_ms }`.
- ideas `countForUser(user_id)` and `listRecent(user_id, { limit: 3 })` → the Ideas inbox card.
- ai `count_kept_suggestions_for_user(user_id)` → stats "AI ideas kept" (accepted or edited).
- ai `list_recent_kept_suggestions_for_user(user_id, { limit: 10 })` → `{ id, at (decided_at), song_id, kind, status }`.
- mix `list_recent_renders_for_user(user_id, { limit: 10 })` → ready full mixes and masters (renders with `in_history` true, newest by `finished_at`) `{ id, at (finished_at), song_id, kind }`.
- auth `require_user` on `GET /dashboard`.

## Endpoints the dashboard screen calls (client)

- `GET /dashboard` (this module) → summary.
- `GET /songs` (songs) → library pages; list items parsed with the songs contract.
- `POST /songs` (songs) → quick create, then navigate to `/songs/{id}/write`.
- `PATCH /songs/{id}`, `POST /songs/{id}/copies`, `DELETE /songs/{id}` (songs) → card actions.
- `GET /me` through the shared session query (client foundation) → greeting's artist name.

## Query keys and caches

- Factory on root `dashboard`: `summary()`, `songList(filters)` where filters hold `q`, `status`, `sort`, `archived`.
- Card actions invalidate roots `dashboard` and `songs`; studio song changes invalidate `dashboard` (draft and version changes mark it stale without refetch).
- Takes (recordings), suggestions (ai) and renders (mix) mark `dashboard` stale when they change.

## Links out

- Continue card → `/songs/{id}/{write|record|mix}` by next step.
- Activity → version view, Write, History (AI filter), Record (`?take=`), Mix (`?render=`).
- Empty state → `/beats`, `/profile`.

## Contracts used

- `shared/src/contracts/dashboard.ts` (summary), `shared/src/contracts/songs.ts` (song summary, list query, `SONG_STATUSES`).
- recordings, ai, mix → `registerDashboardSource(core, name, { count?, recent })` (`server/src/modules/dashboard/links.ts`) → their counts and recent events join the summary; the dashboard never imports them.
