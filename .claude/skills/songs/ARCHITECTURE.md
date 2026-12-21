# Songs: how it works

## What it does

A song is the artist's project: a brief (theme, moods, tone, story, notes, BPM range, language mix), a status, the lyrics, a beat, and everything that happened to it. This module stores songs, saves the lyrics as the artist types, keeps versions they can compare and restore, shows the song's creative history, and draws the studio around the editor. Every other studio feature (co-writer, lyric tools, recordings, mix) hangs off a song.

## Who uses it

- The artist, in the studio (`/songs/:songId/...`): writing on the Write tab, browsing the History tab, using the header and song menu.
- The dashboard, which lists and searches songs through `GET /songs`.
- Other server modules, through the service functions in [INTERLINKING.md](INTERLINKING.md).

## How a save works

```mermaid
sequenceDiagram
  participant E as Editor (tab B)
  participant A as Autosave controller
  participant S as Songs API
  participant DB as MongoDB
  E->>A: artist types (draft changes)
  A->>A: copy to device, wait 1 s
  A->>S: PUT /songs/{id}/draft { base_revision: 7, draft }
  S->>DB: findOneAndUpdate where draft_revision = 7
  alt revision matches
    DB-->>S: updated (revision 8)
    S-->>A: 200 { revision: 8 }
    A->>A: base = sent draft, clear device copy
  else tab A saved first
    S-->>A: 409 revision_conflict + current draft (revision 8)
    A->>A: mergeDrafts(base, local, remote)
    A->>S: PUT { base_revision: 8, merged }
    S-->>A: 200 { revision: 9 }
  end
```

Walk-through:
1. The editor holds the live draft. The autosave controller (a small state machine) keeps the last confirmed draft and revision as its "base".
2. Every change is copied to the device at once and sent a second after typing stops (sooner on blur, tab switch or leaving).
3. The server writes only if the revision still matches, in one database call, and bumps the revision.
4. If another tab or device saved first, the server answers 409 with what it has. The client merges bar by bar: one-sided changes win; a bar both sides changed keeps both texts, the local one as a marked extra bar. Then it saves the merge.
5. Offline or failing, the controller retries on a schedule and keeps the device copy; reopening the studio recovers it.

## Data

- `songs`: one document per song with its brief, status and status history (last 50), the draft (sections and bars, bounded: 40 sections, 64 bars each, 400 bars, 300 characters a bar), `draft_revision`, stats, `search_text`, milestones from recordings and mix, stored `progress` and `next_step`, `beat_id`, archive and delete marks.
- `song_versions`: snapshots of the draft with a number, an optional name, a reason (`manual`, `finished`, `before_restore`, `ai_accept`, `take`, `before_import`), a content hash and a take pin.
- Field list and indexes: `docs/specs/songs.md` §5 and the generated `SCHEMA.md`.

## Connections

- **ai** accepts a suggestion through `apply_suggestion`, inside ai's own transaction, so the draft change, its version and the suggestion's status land together. The change is `replace_bars`, `insert_bars`, `insert_sections` (a section's `bars` may be empty, so `structure` appends empty sections), `set_title` or `update_brief { theme?, story?, notes_append? }`; the revision is checked for every kind and the draft revision is bumped only when the draft changes.
- **recordings** pins the lyrics a take was sung against with `snapshot_version(take)` and reports takes through `set_song_milestones({ has_main_take })`.
- **mix** reports mixes and masters through `set_song_milestones({ has_mix, has_master })`. Status runs `idea → writing → recording → mixing → finished`.
- **beats** owns the beat a song points at; songs checks ownership and readiness on link (404 `beat_not_found` for an unknown or foreign beat, 409 `beat_unavailable` for an archived or not-ready one) and calls beats `mark_beat_used`. Beats asks songs `count_songs_by_beat`; a beat used only by songs can be deleted, and beats then calls `clear_beat_references` to unlink it.
- **Plug-in points:** modules built after songs register with it at start (`registerBeatLibrary`, `registerHistorySource`, `registerSongDataDeleter` in `links.ts`), so songs never imports them; until one registers, its part is empty (no beats to link, no takes in history).
- **History** reads suggestions, takes and renders from ai, recordings and mix through one registered contract, `(user_id, song_id, { before: { at, id } | null, limit })`, and merges them with versions and status changes.
- **Delete** runs the `purge_song` job (concurrency 2, 2 minutes, 5 attempts) that calls the registered deleters in order mix, recordings, ai, then removes versions and leaves a 30-day tombstone.
- **Export:** the song menu's "Download lyrics (.txt)" builds the text file in the browser from the draft; no server call.
- **Client:** the studio shell provides the studio context and slots (`docs/specs/client.md` FR-UI-12) that co-writer, lyric tools, recordings, mix and the beat picker plug into.

## Key decisions

- Whole-draft saves with a revision, plus a client merge, instead of operational transforms: simple, explainable in a viva, and safe because nothing is ever thrown away.
- Automatic versions before restores and AI accepts and for takes, deduplicated by content hash, so every big change can be undone without a cluttered list. Named versions and versions a take points at are kept forever; the rest roll at 50.
- Compare runs in the browser on bounded drafts; there is no compare endpoint.
- Deleting hides the song everywhere at once, then a background job removes every module's data; a short-lived tombstone keeps a repeated delete harmless.
- Status is the artist's call; the studio nudges it forward (writing, recording, mixing) only until the artist sets it.
- Urdu-script bars are shown right to left, decided per bar at render time.

## Rules and limits

- 500 songs per artist; 200 named and 50 rolling versions per song; 60,000 characters of lyrics per draft, which keeps every save under core's 256 KiB body limit.
- Rate limits: 120 draft saves a minute; 60 creates or copies an hour; 30 version saves or restores a minute.
- Another artist's song, version or history is 404, never 403.
- Lyrics, titles and briefs never appear in logs.

## How it is tested

- HTTP journeys `J-SONG-01` to `J-SONG-17` run the API on a real MongoDB replica set in client order, as anonymous, owner and another artist.
- Unit tests cover the pure parts: `mergeDrafts`, `diffDrafts`, `diffBarWords`, the autosave state machine, paste parsing, id rules, `compute_progress`, content hashing.
- Browser journeys `E2E-SONG-01` to `E2E-SONG-07` cover autosave, two tabs, offline recovery, versions, Urdu script, keyboard-only use and phones; `E2E-SONG-08` to `E2E-SONG-10` (`e2e-song-03-studio-shell.spec.ts`) cover the Studio v2 rail statuses, step keys, Next decisions, the timeline dock with the beat lane, and the phone rail and sheets; `E2E-SONG-11` to `E2E-SONG-13` (`e2e-song-04-write-page.spec.ts`) cover the Write page heading, the margin co-writer and the writer-loop card on the page, bar numbers moving the playhead with the playing bar marked, and the phone bottom sheet.
- The full list is in [FLOWS.md](FLOWS.md) and `docs/specs/songs.md` §9.

## Where the code lives

- `server/src/modules/songs/`: routes, controller, `songs.service.ts` (create, list, edit, autosave, copy, delete, purge job, milestones), `versions.service.ts` (snapshots, named versions, restore), `history.service.ts`, `suggestions.ts` (`apply_suggestion`), repositories, models, DTOs, `draft.ts` (stats, hash, search text), `progress.ts` (progress, next step, automatic status), `song-state.ts` (derived fields shared by every write), `links.ts` (the registries other modules plug into), and `index.ts` (`songsModule(core)`, the functions other modules may call).
- `client/src/features/songs/`: song API and mutations (`api/`), pure logic (`lib/merge-drafts.ts`, `lib/diff-drafts.ts`, `lib/editor-ops.ts`, `lib/autosave.ts`, `lib/write-heading.ts` for the Write page's Roman Urdu heading and context line), the editor (`editor/`), the studio provider (`studio/song-studio.tsx`, `studio/use-autosave.ts`), header parts and dialogs (`components/`), and the Write, History, version and compare routes (Write is the Studio v2 paper page: context line, heading, flow strip slot, the editor, and the element the co-writer's writer-loop card portals into; bar numbers seek the studio transport and the bar under the playhead is marked while it plays); `index.ts` is the surface the studio imports.
- `client/src/features/studio/`: the studio route layout (the song's transport and timeline state around `SongStudio`), the Studio v2 chrome (`StudioRail` with the Next button, `TimelineDock` with lane mute/solo, starred and openable clips and the live take, `TransportBar` with loop, and `StudioSession`, which puts the beat and each lane's playing take on the transport), the pure `song-progress.ts` (step statuses, Next decision table) and `timeline-layout.ts` (lanes, the take each lane plays). `SongStudio` always draws this chrome; the frame alone (rail without statuses) shows only while the song opens or fails to load.
- `client/src/shared/studio/studio-context.ts` (the contract every in-song feature reads) and `client/src/shared/lib/text-diff.ts` (`diffBarWords`).
- `shared/src/contracts/songs.ts` and `song-history.ts`: request and response schemas, limits and vocabularies.
- Related ADRs: 0002 (shared contracts), 0005 (Roman Urdu and English first), 0007 (job queue).
