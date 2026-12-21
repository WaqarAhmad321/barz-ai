# Songs: edges to other modules

## References (data)

- `songs.owner_id` → `users._id` (auth). Removed by `delete_all_for_user(user_id)`.
- `songs.beat_id` → `beats._id` (beats), optional, same owner, checked with beats `get_beat_for_owner` on every link.
- `song_versions.song_id` → `songs._id`; removed by the purge job and by `delete_all_for_user`.
- `takes.lyric_version_id` (recordings) → `song_versions._id`; the version is pinned (`pinned_by_take`) and never pruned or deletable.
- `suggestions.song_id`, `chat_messages.song_id` (ai), `takes.song_id` (recordings), `mixes.song_id` and `renders.song_id` (mix) → `songs._id`; removed through the purge cascade below.

## Functions songs exports (`server/src/modules/songs/index.ts`)

- ai, recordings, mix, beats, analysis → `get_song_for_owner(user_id, song_id)` → song record without draft, or `NotFoundError` (deleted songs included).
- ai, analysis → `get_draft(user_id, song_id, { version_id? })` → `{ draft, revision, version_id }`.
- ai → `apply_suggestion(user_id, song_id, change, expected_revision, session)` → `{ draft, revision, version_id, applied_bar_ids }`; `change` is `replace_bars`, `insert_bars`, `insert_sections` (a section's `bars` may be empty), `set_title` or `update_brief { theme?, story?, notes_append? }`; the revision is checked for every kind, the draft revision bumps only when the draft changes; throws core `ConflictError` with `revision_conflict` (plus `current.revision`), `draft_target_changed` or `draft_limit_reached`. Runs in ai's transaction; never commits.
- recordings → `snapshot_version(user_id, song_id, "take", session?)` → `{ version_id, number }`; dedupes by content hash and pins.
- recordings → `set_song_milestones(user_id, song_id, { has_main_take }, session?)` after any take is created, deleted or changes role.
- mix → `set_song_milestones(user_id, song_id, { has_mix, has_master }, session?)` after any mix or master render finishes or is deleted.
- recordings → `pin_version(user_id, song_id, version_id, session?)` when a take is re-pinned to another version of the same song.
- beats → `count_songs_by_beat(user_id, beat_ids)` → map of beat id to the count of non-deleted songs (archived included); beats asks before deleting a beat. A beat used only by songs may be deleted (beats FR-BEAT-16); takes and mixes block it with 409 `beat_in_use`.
- beats → `clear_beat_references(user_id, beat_id, session?)` unlinks a deleted beat from songs.
- dashboard → `list_for_dashboard(user_id, { limit })`, `get_song_stats(user_id)`, `get_song_titles(user_id, song_ids)`, `list_recent_song_events(user_id, { limit })`.
- auth → `delete_all_for_user(user_id)` during account deletion.

## Functions songs calls

Modules built after songs don't get imported: they register at start with `registerBeatLibrary`, `registerHistorySource` and `registerSongDataDeleter` from `server/src/modules/songs/index.ts`, and songs calls what is registered.


- beats `get_beat_for_owner(user_id, beat_id)` → link check on PATCH `beat_id`: unknown, foreign or deleting beat → 404 `beat_not_found`; archived or not-ready beat → 409 `beat_unavailable`.
- beats `mark_beat_used(user_id, beat_id)` on link (sets `last_used_at`).
- beats `get_beat_summaries(user_id, beat_ids)` → map id → `{ id, title, bpm, key, status, archived_at }` for song detail and list items.
- History sources share the contract `(user_id, song_id, { before: { at, id } | null, limit })`:
- ai `list_suggestions_for_song` → decided suggestions (accepted, edited, rejected); `at` is `decided_at`.
- recordings `list_takes_for_song` → takes for history; `at` is `created_at`.
- mix `list_renders_for_song` → ready full mixes and masters (`in_history`); `at` is `finished_at`.
- History sources all take `before: { at, id } | null` and return items strictly older in `(at desc, id desc)` order, with an index for that sort.
- Purge job (`purge_song`) → mix `delete_all_for_song(user_id, song_id)`, then recordings `delete_all_for_song(user_id, song_id)` (which also removes those takes' analyses), then ai `delete_all_for_song(user_id, song_id)`; each idempotent.
- core `jobs.enqueue("purge_song", { song_id }, user_id, { dedupe_key: "purge_song:<song_id>" })` on DELETE, before `deleted_at` is set; `jobs.register("purge_song", …)` at start.
- core `with_transaction(fn)` → restore, version saves, finished snapshots and pruning.
- lyric engine `detectScript(line)` (client) → bar `dir`; no server call.
- Song menu "Download lyrics (.txt)" builds the file in the browser from the draft (NFR-PRIV-06); no server call.

## Jobs

- `purge_song` `{ song_id }` (owner on the job; concurrency 2, timeout 2 min, 5 attempts) → sets `deleted_at` if missing → cascade above → versions deleted → song wiped to a tombstone with `expire_at` (TTL 30 days).
- Jobs of other modules that find their song gone (`NotFoundError` from `get_song_for_owner`) finish as cancelled, not failed.

## Client edges

- Studio shell provides `StudioContext` (`client/src/shared/studio/studio-context.ts`) to co-writer (ai), lyric tools (lyric-engine), Record tab (recordings), Mix tab (mix) and the beat picker (beats); `openBrief()` and `openBeatPicker()` open its sheets for the Studio v2 rail and Next button.
- `SongStudio` takes `chrome: StudioChrome` (`Rail`, `Dock`, `Transport`, `Session`) from `features/studio` and draws them inside the context; `Session` wraps the frame with the studio session (`shared/studio/studio-session.ts`: the transport's sources, the recording hand-off, the live take) and the lane mute/solo state (`shared/studio/lane-mix.ts`) the booth, the dock and the transport bar share. `features/studio` reads `GET /songs/{id}/takes` (under the `takes` root), `GET /stem-splits` (under `stems`) and `GET /beats/{id}` (under `beats`) for the rail statuses, the timeline lanes and the transport; it decides with `deriveStepStatuses` and `decideNextAction` in `features/studio/lib/song-progress.ts`, the write step at `WRITE_LYRICS_MIN_BARS` from `shared/src/contracts/songs.ts` (the same constant the dashboard's progress formula uses).
- Studio renders slots `CowriterPane`, `FlowPane`, `BarDecor`, `BarMeta`, `BarNote` (ai's pinned feedback notes), `EditorLegend` (the flow strip), `BeatPicker` from `StudioSlotsProvider`, wired in `client/src/app/studio-slots.ts`. `openPanel("cowriter", { suggestion_id })` opens one suggestion's compare view; `page_card_target` (the Write paper, wide screens only) is where ai portals the writer-loop card.
- The editor seeks the studio transport (`shared/audio`) from bar numbers and reads its position to mark the playing bar.
- ai cowriter → `flushDraft()` before accept, then `adoptServerDraft()` with the accept response.
- recordings booth → sends the studio's current `revision` as the take's `draft_revision`; the server pins the saved draft and reports `lyrics_changed_during_recording`.
- lyric tools → `insertIntoBar()` when the artist picks a rhyme; reads `deferred_draft` for analysis.
- `features/studio` imports `features/songs` through `features/songs/index.ts` only (the one allowed feature-to-feature edge).
- Query keys: songs factory on root `songs`; song changes invalidate roots `songs` and `dashboard`; draft saves `setQueryData` on the draft key and mark `dashboard` stale without refetch.
- `BroadcastChannel('barz:song:<song_id>')` → other tabs of the same song learn the new revision.
- Device storage: `barz:draft:<user_id>:<song_id>` (cleared by the client foundation on sign-out), `barz:studio-panel`, `barz:timeline`.
- Shared helper `client/src/shared/lib/text-diff.ts` `diffBarWords` (client foundation) → compare view; also used by the co-writer's suggestion view.

## Shared vocabulary

- `shared/src/contracts/songs.ts` exports `SONG_MOODS` (also used by beats for mood tags and beat matching) and `SONG_LANGUAGES` (`roman_urdu`, `english`, `punjabi`, `urdu`).
- whatsapp → songs: `createSong(user_id, { title, section? })` (the function behind `POST /songs`, with an optional first section), `findSongsByTitle(user_id, query)` (living, unarchived, up to 5, exact normalised match first, then every query token starting a title token, accents, case, punctuation and doubled letters ignored; matched in memory over at most 500 songs, so regex characters are literal) and `appendSection(user_id, song_id, { type, label, bars }, "whatsapp")` (FR-SONG-26, `pocket.ts`).
