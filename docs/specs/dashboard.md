# Dashboard (DASH)

## 1. Purpose and scope

The dashboard is the artist's studio home: where they see their songs by status, how far each one has come, what they did recently, and where they start a new song or find an old one. It covers PRD §5 (artist workspace), §5 B (song management, track progress), §6 steps 2–3 (enter the workspace, create a song) and §8 (project dashboard). In the UI it is called "Your studio", never "dashboard".

Out of scope: song records, search and the list query (songs owns `GET /songs`; the dashboard screen calls it), the profile (profile), beats (beats), analytics or charts about audiences (PRD §9).

## 2. Requirements

**FR-DASH-01 Studio home.** Signing in lands the artist on `/`, which shows, top to bottom: a greeting with the artist name, New song, search, "Pick up where you left off", the status chips, the song library, recent activity and a small stats line. (PRD §5, §6.2)
- Given a signed-in artist, when they open `/`, then the screen loads `GET /dashboard` (summary) and `GET /songs` (library) in parallel; each part shows its own loading, error and empty state, so a failed summary never hides the library or the other way round.
- The greeting uses the artist name from the session (`GET /me`), falling back to "Welcome back".

**FR-DASH-02 Songs by status.** The artist sees how many songs sit at each stage and filters the library by stage. (PRD §5 B)
- Given songs in several statuses, when `GET /dashboard` answers, then `counts` holds one number per status for unarchived songs, plus `archived` and `total` (all non-deleted songs).
- Given the artist taps the "Writing 5" chip, then the library shows only writing songs and the URL becomes `/?status=writing`; tapping it again clears it. Several chips can be on at once.
- Another artist's songs never count.

**FR-DASH-03 Progress measure.** Each song has one progress number from 0 to 100, built from what exists for it, plus the next step to take. (PRD §5 B "track the progress of each song")
- Weights: idea described (brief has a theme, story or notes) 10; lyrics 35 × min(bars ÷ 48, 1), where bars are non-empty bars and 48 is a typical song (two 16-bar verses and an 8-bar hook twice); beat linked 10; main take recorded 20; mix rendered 10; master rendered 15. The sum is rounded to the nearest whole number. A song with status `finished` shows 100.
- Next step is the first unmet item in journey order: describe the idea; write lyrics (met at 16 bars, one full verse); pick a beat; record a main take; mix; master; mark it finished. A finished song has no next step.
- Given a song gains a bar, a beat, a main take, a mix or a master, then its progress rises by that item's share; losing one (deleting the only main take) lowers it.
- Progress and next step are computed once, on the server, by songs' `compute_progress`, stored on the song and returned in every song summary; the client never recomputes them, so the dashboard card and the studio always agree.
- The card shows the number, a ring, and on hover or focus the checklist ("Idea ✓ · Lyrics 18 of ~48 bars · Beat — · Take — · Mix — · Master —").

**FR-DASH-04 Pick up where you left off.** The three most recently worked-on songs sit at the top as large cards with their next step. (PRD §6.2)
- Given four unarchived songs, when the artist last edited song B, then `continue` lists B first and holds three songs.
- Archived and deleted songs never appear. With no songs the section is hidden.
- Each card opens the studio on the tab that fits its next step: Write for idea and lyrics, Record for take, Mix for mix and master, Write otherwise.

**FR-DASH-05 Recent activity.** The ten newest creative events across all songs, newest first, each linking to where it happened. (PRD §5 C)
- Kinds: song created, status changed, named version saved, AI suggestion kept (accepted or edited), take recorded, mix or master rendered.
- Given events across songs, when `GET /dashboard` answers, then `activity` holds at most 10 items ordered by `(at, id)` descending, each with the song id and title.
- Given a song is deleted, then its events disappear from the feed at once.
- Links: version → version view; status and creation → Write; suggestion → History filtered to AI; take → Record on that take; render → Mix on that render.
- Copy speaks like a studio friend, not a log: "You kept a punchline in Dhoka", "New take on Raat Ki Baat (main, 2:41)".

**FR-DASH-06 Quick create.** One action starts a song from anywhere on the home screen. (PRD §6.3)
- Given the artist presses New song (or `n` outside a text field), then a small dialog asks "What's it about?" (optional, becomes `brief.theme`) and a title (optional); Enter creates.
- Given the create succeeds, then the studio opens at `/songs/{id}/write` with the brief sheet open.
- Given 409 `song_limit_reached`, then the dialog says so and suggests archiving or deleting songs; the dialog stays open.
- The button is disabled while the request runs, so a double press makes one song.

**FR-DASH-07 Search.** The artist finds a song by title, theme or any line of its lyrics. (PRD §5 C "access previously created songs")
- Given the artist types in search (or presses `/` to focus it), then after 250 ms with at least 2 characters the library shows matches from `GET /songs?q=`; the URL keeps `q`.
- The previous results stay on screen until the new ones arrive (`placeholderData: keepPreviousData`), and results always belong to the text in the box, because `q` is part of the query key.
- Given no match, then "No songs match "…"" with Clear search. Esc clears the box.

**FR-DASH-08 Filter, sort and paging.** The library filters by status and archived, sorts by recent, created, title or progress, and loads more as the artist scrolls. (PRD §5 B)
- Filters and sort live in the URL (`?q=&status=&sort=&archived=1`) and are parsed with Zod; an invalid value falls back to the default and the URL is corrected with `replace`.
- Pages come from `useInfiniteQuery` on `next_cursor`; a "Load more" button sits at the end and also fires when it scrolls into view.
- Pages are joined with duplicates removed by id, because a song edited during paging can move between pages.
- The "Archived" toggle shows only archived songs.

**FR-DASH-09 Simple stats.** One quiet line of numbers that feel like a studio, not a report. (PRD §5)
- `stats`: songs in progress (unarchived, not finished), finished songs, bars written (non-empty bars across all non-deleted songs), takes recorded, AI ideas kept (accepted or edited suggestions).
- Shown only when the artist has at least one song.

**FR-DASH-10 Empty states.** Every empty view says what to do next, with real actions and no sample data. (PRD §6)
- New artist (`counts.total` 0): "Your studio is ready." with an inline "What's on your mind?" field and Start writing (same as quick create), plus links to add a beat (`/beats`) and set up the artist profile (`/profile`).
- Filter with no songs: "No songs in Mixing yet." Archived with none: "Nothing archived." Search with none: FR-DASH-07.

**FR-DASH-11 Card actions.** Each library card opens the song, and its menu changes status, duplicates, archives or unarchives, and deletes. (PRD §5 B)
- Status and archive update the card at once (optimistic) and roll back with a toast if the server refuses.
- Delete asks first (what goes, that the beat stays, and Archive as the gentler option), then removes the card.
- After any of these, and after any song change made in the studio, the `dashboard` and `songs` query roots are invalidated, so counts, progress, continue and activity are fresh when the artist comes back.

**FR-DASH-12 Ideas inbox.** A small card shows the artist's newest ideas ([ideas.md](ideas.md)).
- Given ideas exist, then `GET /dashboard` carries `ideas: { count, recent }` (the three newest, text cut to 120 characters, with `id`, `source`, `created_at`) from `ideas.countForUser` and `ideas.listRecent`; the card lists them with "Open Ideas" and a count.
- Given none, then the card says "No ideas yet. Send 'idea …' on WhatsApp or add one here." linking to `/ideas`.
- Another artist's ideas never count. A failed ideas lookup makes `ideas` `null` (the card hides) and does not fail the summary.

## 3. Screens and interactions

Visual design is in `docs/design/app-ui.md`; this section is behaviour only.

- **Loading.** Summary skeleton (greeting, three continue cards, chips) and library skeleton (six cards) appear separately.
- **Errors.** Summary error: a slim inline message with Retry where the summary would be. Library error: the library area shows the error with Retry. A background refetch that fails keeps the old data and shows a toast (client FR-UI-08).
- **Library card.** Title, status chip, progress ring, theme line, up to three moods, bar count, beat chip (title and BPM), "Edited 2h ago" (`Intl.RelativeTimeFormat`), menu button. The whole card is one link; the menu is a separate button inside it.
- **Keyboard.** `n` new song, `/` search, `?` shortcuts; arrow keys do not move between cards (Tab does), so the grid behaves like a list of links.
- **Phone.** One column; continue cards scroll sideways in a snap row; chips scroll sideways; New song is the centre button of the bottom navigation.

## 4. API

| Method | Path | Purpose | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/dashboard` | Summary: counts, stats, continue, activity | signed-in owner | 200 | 401 |

The library uses songs' `GET /songs` and `POST /songs` (`docs/specs/songs.md` §4). The dashboard serves no list of its own, so search, filter and paging have one implementation.

## 5. Data

The dashboard owns no collection and writes nothing. It reads through other modules' services, each served by an index they own:

| Read | Service | Index it needs (owner) |
|---|---|---|
| counts, bars written | songs `get_song_stats` | `songs { owner_id, archived_at, status, … }` (songs) |
| continue | songs `list_for_dashboard` | `songs { owner_id, archived_at, activity_at, _id }` (songs) |
| song events, titles | songs `list_recent_song_events`, `get_song_titles` | `song_versions { owner_id, created_at, _id }`, `songs { owner_id, … }` (songs) |
| takes count, recent takes | recordings `count_takes_for_user`, `list_recent_takes_for_user` | `takes { owner_id, created_at: -1, _id: -1 }` (recordings) |
| ideas kept, recent kept | ai `count_kept_suggestions_for_user`, `list_recent_kept_suggestions_for_user` | `suggestions { owner_id, status, decided_at: -1, _id: -1 }` (ai) |
| recent renders | mix `list_recent_renders_for_user` | `renders { owner_id, finished_at: -1, _id: -1 }` partial on `in_history: true` (mix) |

## 6. Jobs and integrations

No jobs. `GET /dashboard` calls the reads above in parallel (no transaction is needed; each read is a consistent single query), asks each activity source for 10 items, merges by `(at, id)` descending, keeps 10, and drops items whose song title is missing (a song being purged).

## 7. Rules and edge cases

1. Counts by status exclude archived songs; `archived` and `total` are separate numbers, so the chips add up to the unarchived total.
2. Every aggregation starts with `$match { owner_id, deleted_at: null }`, so it uses the owner index and never sees another artist's data.
3. A song can appear in "continue" and in the library at once; both read the same stored progress.
4. Activity from a module that throws fails the whole summary (Retry), never a silently shorter feed.
5. Progress uses the milestones songs stores; recordings and mix push their truth through `set_song_milestones` after every change, so there is no nightly recount and no drift.
6. The greeting never blocks on the profile: the session query is already loaded by the auth guard.
7. Deep links with filters (`/?status=finished&sort=title`) work after sign-in through the guard's `next` handling.

## 8. Security and limits

- Signed-in only; every read is scoped by `user_id`; there is nothing to address by id, so no 404 path.
- Default per-user rate limit from core; the summary is at most a few small indexed reads.
- Logs carry counts and timings, never titles or lyrics.

## 9. Verification

Journey tests (`server/test/journeys/dashboard.test.ts`), as anonymous (401), owner, and a second artist whose data must never appear:
- **J-DASH-01 New artist.** GET `/dashboard` → all counts 0, stats 0, `continue` and `activity` empty; anonymous → 401.
- **J-DASH-02 Counts by status.** Songs in each status plus two archived → per-status counts exclude archived, `archived` 2, `total` right; the second artist's songs are not counted.
- **J-DASH-03 Progress steps.** One song through: create (0, next `describe_idea`), theme (10), 24 bars (28, `write_lyrics` met at 16), beat (38), `set_song_milestones({ has_main_take: true })` (58), mix (68), master (83), status finished (100, no next step); the same numbers in `GET /songs` items and `GET /songs/{id}`; removing the main take lowers it.
- **J-DASH-04 Continue.** Four songs, edit one → it is first; three items; archived and deleted excluded.
- **J-DASH-05 Activity.** Seed a named version, a status change, a kept suggestion, a take and a render through their services → ten newest by `(at, id)`, titles attached; delete a song → its items gone; second artist's absent.
- **J-DASH-06 Stats.** Bars written counts non-empty bars only; takes and kept suggestions match their modules.
- **J-DASH-08 Ideas inbox.** No ideas → `ideas.count` 0; four ideas → count 4 and the three newest first; another artist's ideas excluded.
- **J-DASH-07 Quick create.** POST `/songs` with a theme → summary shows it in `idea` and first in `continue`.
- Search, filter, sort and paging of the library: **J-SONG-15** (`docs/specs/songs.md`).

Unit tests: `compute_progress` weights, rounding, the 16-bar next-step rule and finished (lives in songs, specified here); activity merge and cut; URL filter parsing with invalid values; page join with duplicate removal.

Browser journeys (`e2e/tests/e2e-dash-NN-<slug>.spec.ts`): **E2E-DASH-01** new artist: empty state, type an idea, Start writing, studio opens with the theme set, back home shows the card; **E2E-DASH-02** search with debounce, chips, sort, archived toggle, URL kept on reload, Clear; **E2E-DASH-03** card actions (status, archive, duplicate, delete) and a change made in the studio show on return; **E2E-DASH-04** phone viewport, no horizontal scroll, axe clean.

## 10. Open questions

None. Decisions taken here, with reasons: progress is built from what exists (QA "progress reflects lyrics, beat, take, mix and master"), with fixed weights that are easy to explain in a viva; the 48-bar and 16-bar marks follow the common rap structure; the dashboard reuses `GET /songs` instead of its own list so search has one implementation; counts exclude archived songs so the chips add up.
