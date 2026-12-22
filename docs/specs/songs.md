# Songs (SONG)

## 1. Purpose and scope

A song is the project that ties everything together: its brief, its lyrics, its status, its beat, its versions and its creative history. This module owns song records, the lyric draft and its autosave, versions (named and automatic), compare and restore, the creative history timeline, duplicate, archive and delete, and the studio editor shell where the artist writes. It covers PRD §4.1 A and E (multilingual writing, compare original and suggested), §4.6 (organising intros, hooks, verses, bridges and outros; one song links lyrics, beat and recordings), §5 B and C (song management, creative history), §6 and §8 (song workspace).

Out of scope: what the AI proposes (ai), rhyme highlights and the flow panel (lyric-engine, rendered inside the studio through slots), the Record and Mix tabs' contents (recordings, mix), the song list screen (dashboard, which calls this module's list endpoint), collaboration and sharing (PRD §9).

## 2. Requirements

### Songs and the brief

**FR-SONG-01 Create a song.** The artist creates a song with an optional title and an optional brief; it opens in the studio. (PRD §5 B, §6.3)
- Given a signed-in, verified artist, when they POST `/songs` with `{}`, then the answer is 201 with `Location: /api/v1/songs/{id}`, title "Untitled song", status `idea`, an empty draft at revision 0, and language mix `roman_urdu` + `english`, balance `balanced`.
- Given a body with `title` and `brief.theme`, when created, then both are saved as sent (trimmed, NFC-normalised).
- Given a title over 120 characters, an unknown mood, more than 3 moods, or `bpm_min` greater than `bpm_max`, then 400 with `errors` naming each field.
- Given the artist already has 500 songs (not counting deleted ones), when they create another, then 409 `song_limit_reached`.

**FR-SONG-02 Edit title and brief.** The brief holds theme, moods, tone, story, notes, target BPM range and language mix, and saves field by field. (PRD §5 B, §4.2)
- Given a song, when the artist PATCHes `{ "brief": { "notes": "..." } }` (JSON Merge Patch), then only `brief.notes` changes; every other field is untouched.
- Given `{ "brief": { "theme": null } }`, then the theme is cleared.
- Given two tabs editing different brief fields at once, when both PATCH, then both changes survive (each PATCH sets only the fields it carries).
- Given two tabs editing the same brief field, then the later write wins for that field (rule 7.9).

**FR-SONG-03 Status lifecycle.** A song moves through `idea → writing → recording → mixing → finished`; the artist can set any status at any time, and the studio nudges it forward automatically until the artist takes over. (PRD §5 B "track the progress")
- Given a song with `status_source: auto` at `idea`, when the first draft save holds a non-empty bar, then the status becomes `writing`.
- Given `status_source: auto` and a status before `recording`, when recordings reports the first main take (`set_song_milestones` with `has_main_take: true`), then the status becomes `recording`; when mix reports a mix or master, then `mixing`. Automatic moves never go backwards and never reach `finished`.
- Given the artist PATCHes `status`, then the status is set as sent (forwards or backwards), `status_source` becomes `artist`, and automatic moves stop for that song.
- Given the artist sets `finished`, then a named version "Finished" is saved from the current draft (if the newest version already holds the same lyrics and has no name, it is named "Finished" instead), and the response carries its id in `finished_version_id`; at the named-version cap the status still changes and `finished_version_id` is null.
- Every status change is recorded (`status_history`, newest 50 kept) and appears in the history timeline.
- An unknown status is 400.

**FR-SONG-04 Lyric draft model.** The draft is an ordered list of sections, each with a type, an optional label and ordered bars; every section and bar has a stable id. (PRD §4.6 "organise intros, hooks, verses, bridges and outros")
- Section types: `intro`, `verse`, `pre_hook`, `hook`, `chorus`, `bridge`, `outro`, `other`. A blank label displays as the type plus its number among sections of that type ("Verse 2").
- Bounds: at most 40 sections, 64 bars per section, 400 bars and 60,000 characters of bar text in total; a bar is one line of at most 300 characters with no line breaks; a label is at most 40 characters. Empty bars and empty sections are allowed. The total keeps the largest draft, even all in Urdu script (3 bytes a character), under core's 256 KiB JSON body limit.
- Ids match `^[A-Za-z0-9_-]{8,36}$` and are unique across all sections and bars of the draft. Ids never change when text changes, and a bar keeps its id when it moves.
- Given a draft that breaks any bound, has a duplicate id, a malformed id or a line break inside a bar, when saved, then 400 with `errors` keyed by the JSON path (`draft.sections.2.bars.5.text`).
- Text is NFC-normalised before it is stored, hashed or compared.

**FR-SONG-05 Autosave with a revision.** The editor saves the whole draft in the background; every save names the revision it was based on. (PRD §5 B "save unfinished songs")
- Given a draft at revision `n`, when the client PUTs `/songs/{id}/draft` with `base_revision: n`, then 200 with `revision: n+1`, `draft_updated_at` and `stats`; the stored draft equals the sent draft.
- Given `base_revision` is not the current revision, then 409 `revision_conflict` with the extension `current: { revision, draft, draft_updated_at }`; nothing is written.
- Given a save that the server applied but whose answer the client never received, when the client retries with the old base, then 409 carries a `current.draft` equal to the client's draft, and the client adopts the revision without marking any conflict (FR-SONG-06).
- The editor saves 1 second after the last keystroke, at least every 5 seconds while typing continues, and at once on blur of the editor, tab switch, page hide, route leave, and before a restore, a version save, an AI accept or a take starts. At most one save per song is in flight; edits made during a save go in the next one.

**FR-SONG-06 Conflicts never lose text.** When two tabs or devices edit the same song, the client merges both sides bar by bar. (PRD §5 B, §7 "preserve the artist's original meaning")
- Given a 409, then the client runs a three-way merge of its last confirmed draft (base), its editor draft (local) and `current.draft` (remote), saves the result with `base_revision: current.revision`, and shows "Merged changes from another tab".
- A bar changed on one side only takes that side's text. A bar changed differently on both sides keeps the remote text in place and inserts the local text as a new bar right after it, marked "two versions" in the editor until the artist edits or deletes one.
- A bar deleted on one side and edited on the other is kept with the edit. A bar added on either side is kept. A section deleted on one side but changed on the other is kept.
- Section type and label conflicts take the local value. Order: if only one side reordered a list, its order wins; if both did, remote order wins and local additions go after their nearest local predecessor.
- The merge is a pure, deterministic function (`mergeDrafts(base, local, remote)`) covered by unit tests for every rule above.
- After a merge the banner offers "Review marked bars" (jumps through the marked bars) and "Compare" (opens compare of the remote draft against the merged one).

**FR-SONG-07 Unsaved, offline and failed saves.** The artist always knows whether their words are safe, and nothing typed is lost to a closed tab, a crash, a lost connection or an expired session. (PRD §5 B)
- The save indicator shows one of: Saved (with relative time), Unsaved changes, Saving…, Offline (changes kept on this device), Couldn't save (with Retry), Merged changes.
- Every change is mirrored, at most every 500 ms, to a device copy (`localStorage` key `barz:draft:<user_id>:<song_id>` holding base revision, base draft and local draft). It is removed when the server confirms a save that includes it.
- Given a network error or a 5xx, then the client retries after 2, 5, 10 and 30 seconds, then every 30 seconds, while online; given the browser is offline, it waits for the `online` event and saves at once.
- Given a 400 on save (a bound broken, for example after a large paste merge), then the editor shows which bound and keeps the text local until it is fixed.
- Given the studio opens and a device copy exists that the server does not have, then the client merges it (base, device local, server) and saves, and shows "Recovered unsaved lyrics from your last session".
- Given unsaved or in-flight changes, when the artist closes the tab, the browser's leave prompt appears; when they navigate inside the app, the client flushes the save, and only if that fails asks "Stay" or "Leave (kept on this device)".

### Versions and history

**FR-SONG-08 Named versions.** The artist saves a named snapshot of the lyrics at any time and keeps it forever. (PRD §5 B, §5 C)
- Given the client has flushed its save at revision `n`, when it POSTs `/songs/{id}/versions` with `{ name, base_revision: n }`, then 201 with the version (number, name, reason `manual`, stats); the draft is unchanged.
- Given `base_revision` is stale, then 409 `revision_conflict` (the client flushes and retries).
- Given 200 named versions already exist for the song, then 409 `version_limit_reached`.
- The artist can rename any version and can name an automatic one, which keeps it forever (PATCH `{ name }`); a name is 1 to 80 characters. Clearing the name is allowed only on automatic versions, which then become rolling again.
- Version numbers count up per song (v1, v2, …) and are never reused.

**FR-SONG-09 Automatic versions and retention.** The studio snapshots the lyrics automatically before every restore, before every accepted AI suggestion and for every recorded take, so any of them can be undone or revisited. (PRD §5 C "maintain a history of creative changes")
- Reasons: `before_restore`, `ai_accept` (the draft just before the AI change), `take` (the lyrics a take was recorded against), `finished` (FR-SONG-03), `manual`, `before_import` (the draft just before bars arrived from WhatsApp).
- Given the newest version of the song has the same content hash as the draft being snapshotted, then no new version is made and the existing one is returned (and, for `take`, pinned).
- Named versions (any version with a name, including `manual` and `finished`) and take-pinned versions are kept until the song is deleted. Other automatic versions are rolling: the newest 50 per song are kept and older ones are deleted in the same transaction that adds a new one.
- A take-pinned version cannot be deleted: DELETE answers 409 `version_in_use`. Other versions can be deleted by the artist.

**FR-SONG-10 Compare two versions.** The artist compares any two of {current draft, any version} bar by bar and word by word. (PRD §4.1 E, §5 C "compare different versions")
- Bars are matched by id. Then unmatched bars with identical text in the same section are matched as unchanged.
- Each bar is marked unchanged, changed (with word-level insertions and deletions inside the bar), added, removed, or moved (same id, different section or position).
- Word diff uses the shared `diffBarWords` helper (jsdiff `diffWords`; Urdu-script bars pass an `Intl.Segmenter('ur', { granularity: 'word' })`), so whitespace-only changes are not marked.
- A summary line counts bars added, removed, changed and moved. Comparing a version with itself shows "No changes".
- The diff runs in the browser from the two drafts the client already has (both bounded); the server has no compare endpoint.

**FR-SONG-11 Restore a version.** Restoring makes a version's lyrics the current draft without losing the current one. (PRD §5 C "recover earlier lyric versions")
- Given the client has flushed its save at revision `n`, when it POSTs `/songs/{id}/versions/{version_id}/restore` with `{ base_revision: n }`, then in one transaction the current draft is snapshotted as a `before_restore` version (its context records which version was restored; it shows as "Before restoring v{number}"), the draft becomes the version's draft, and the revision becomes `n+1`; the answer carries the new draft, revision and `snapshot_version_id`.
- Given a stale `base_revision`, then 409 `revision_conflict` and nothing changes.
- The restored version itself is unchanged and stays in the list; another open tab merges the restore on its next save (FR-SONG-06).

**FR-SONG-12 Creative history timeline.** The History tab lists every creative event of the song, newest first: song created, status changes, versions, AI suggestions decided (accepted, edited or rejected), takes recorded and renders made. (PRD §5 C "revisit previous AI suggestions", "maintain a history of creative changes")
- Given events from several modules, when the client GETs `/songs/{id}/history?limit=20`, then items come newest first by `(at, id)`, with `next_cursor`; following cursors to the end returns every event exactly once with no gaps, even when events share a timestamp.
- Given `types=version,take`, then only those types are returned.
- Each item links to its subject: a version opens the version view; a suggestion shows original and proposal with a word diff; a take opens the Record tab on that take; a render opens the Mix tab on that render.

### Song actions

**FR-SONG-13 Duplicate.** The artist copies a song to try a new direction. (PRD §5 B)
- Given a song, when the artist POSTs `/songs/{id}/copies`, then 201 with a new song: title "<title> (copy)" (cut to 120 characters), the same brief, draft (same ids), beat and language mix; revision 0, no versions, no takes, no chat, no mix; status `writing` if the draft has text, else `idea`; `status_source: auto`.
- The copy counts toward the 500-song limit.

**FR-SONG-14 Archive.** The artist files away songs they are not working on. (PRD §5 B "organise")
- Given a song, when the artist PATCHes `{ "archived": true }`, then `archived_at` is set and the song leaves the default list; `{ "archived": false }` brings it back.
- An archived song stays fully usable: open, edit, record and mix all work.

**FR-SONG-15 Delete with cascade.** Deleting a song removes it and everything made for it, except beats, which stay in the library. (PRD §5 B)
- Given a song, when the artist DELETEs `/songs/{id}`, then 204; at once every read of the song or its nested paths answers 404, here and in every module (`get_song_for_owner` refuses it).
- A `purge_song` job then calls `mix.delete_all_for_song`, `recordings.delete_all_for_song` and `ai.delete_all_for_song`, deletes the song's versions, and wipes the song to a tombstone (owner and deletion time only) that expires 30 days later.
- Given the artist DELETEs the same song again while the tombstone exists, then 204 and nothing else happens. Another user gets 404.
- Given the purge job fails part-way, then it retries and finishes; every step is idempotent.

**FR-SONG-16 Song and beat.** A song may use one beat from the artist's library. (PRD §4.6 "associate lyrics, beats and recordings")
- Given the artist's own ready, unarchived beat, when they PATCH `{ "beat_id": "<id>" }`, then the song detail shows the beat's title, BPM and key, and songs calls `beats.mark_beat_used`; `null` unlinks it.
- Given a beat id that is not in the artist's library (another artist's, unknown or being deleted), then 404 `beat_not_found`, the same answer for every case, and the song is unchanged.
- Given the artist's beat is archived or not ready yet, then 409 `beat_unavailable` for a new link; a song already linked to a beat that is archived later keeps it.
- Songs never block a beat's deletion: beats counts songs with `count_songs_by_beat` to show its usage, and when it deletes a beat it calls `clear_beat_references`, which unlinks the beat from every song of the artist (beats spec FR-BEAT-16; takes and mixes are what block a delete).

**FR-SONG-17 Script direction per bar.** Urdu-script bars render right to left; Roman Urdu and English bars left to right; each bar decides for itself. (PRD §4.1 A, ADR 0005)
- The editor sets each bar's `dir` from the lyric engine's `detectScript(text)`: `urdu` → `rtl` with `lang="ur"`, `latin` → `ltr`, `mixed` → `auto`, `none` (empty or no letters) → the section direction (`ltr`).
- Bar inputs use `unicode-bidi: plaintext`, so typing an Urdu bar flips direction as the first strong character arrives, and the caret moves naturally.
- Script is derived on render and never stored.

### The studio editor

**FR-SONG-18 Studio layout and steps.** The studio is one screen per song, laid out as Studio v2 (`docs/design/app-ui.md` → Studio v2): a top bar, a progress rail of seven steps (Idea, Beat, Write, Record, Stems, Mix, Release) with a Next button, the step's page, a timeline dock and a transport bar; everything stays connected to the song. (PRD §6)
- Routes: `/songs/:songId/beat`, `/write`, `/record` (and its children), `/stems`, `/mix`, `/history` (plus `/history/versions/:versionId` and `/history/compare`); `/songs/:songId` redirects to `/write`. Idea opens the brief sheet; Release opens `/mix` until `/release` exists. The step is in the URL, so reload and back keep it. History is a link in the top bar.
- Given a song, then each rail step shows a status dot and line derived by `deriveStepStatuses` from the song, the live draft, its takes and its stem splits, and the Next button shows the first matching row of `decideNextAction` (app-ui.md → Studio v2 → Next action); N runs it, 1 to 6 (and Ctrl/Cmd+1 to 6) go to Beat, Write, Record, Stems, Mix, Release, T opens or closes the timeline. Single keys never fire while typing.
- Given the artist opens the timeline, then it shows a ruler, the draft's sections, the beat's waveform and the ready takes by role; it is a resizable dock on desktop and a bottom sheet on a phone.
- The studio header shows the title (editable inline), the status menu, the beat's BPM, key and title, the save indicator, Brief, Save version, Beat (opens the beat picker), Co-writer, Flow, History and the song menu (Duplicate, Archive, Delete).
- Switching tabs flushes the draft save first. The autosave controller lives at the studio level, so it keeps running across tabs.
- Write step: a paper page led by a context line ("Draft 7 · edited 4 min ago · Hook and Verse 1 are down") and a Roman Urdu heading for the next section to write (`writeHeading`, app-ui.md → Studio v2 → Write page), then the flow strip and the lyric sheet. Wide screens (1280 px and up): the page's margin on the right holds the side panel with two panes, Co-writer (ai) and Flow and rhymes (lyric-engine). The panel's open state and pane are remembered per device.
- A new song opens on Write with the Brief sheet open and the theme field focused ("What's this song about?"); closing it lands the caret in the first bar.

**FR-SONG-19 Writing behaviour.** Writing bars feels like typing in a notebook, with structure when the artist wants it. (PRD §4.1 A)
- Enter splits the bar at the caret: the current bar keeps its id and the text before the caret; a new bar after it gets the rest. Backspace at the start of a bar merges it into the previous bar (the previous bar keeps its id); in an empty bar it deletes the bar.
- Arrow up on the first line of a bar or down on the last line moves to the neighbouring bar.
- Pasting several lines creates one bar per line; a line like `[Hook]` or `[Verse 2]` starts a new section of that type; blank lines are dropped. A paste that would break a bound inserts what fits and says how many lines were left out. The "Paste lyrics" button under the last section opens a large box for the same thing: its lines go after the song's last bar, or fill an empty song.
- Sections can be added (type picker), renamed, retyped, moved, collapsed and deleted; deleting a section with text asks first and is undoable.
- Undo and redo cover typing (coalesced per bar per second), structure changes, pastes, merges and adopted AI accepts, 200 steps deep, per open studio.

**FR-SONG-20 Bar selection and bar tools.** The artist selects bars and opens the AI and rhyme tools on them. (PRD §4.1 B, C, D)
- Clicking a bar's number selects it and, when the song's beat has a BPM, moves the studio transport's playhead to the start of that bar (bars laid end to end from bar 1, as the timeline draws them); the clock and the timeline follow. While the transport plays, the bar under the playhead is marked (a bar on the left edge and a raised row, `aria-current`). Shift+click or Shift+Up/Down from a selected bar extends the selection within one section (a selection is always contiguous within one section).
- A selection shows a floating toolbar above it with the bar tools slot (ai: rewrite, punch up, continue and others), Find rhymes (opens the Flow and rhymes pane on the bar's last word), Copy and Delete. With no selection, Ctrl/Cmd+K opens the same tools on the bar holding the caret.
- The studio exposes the selection (section id, bar ids, their texts and the draft revision) through the studio context (`docs/specs/client.md` FR-UI-12); the bar tools never write the draft themselves.
- Given the artist accepts an AI suggestion, the server's new draft is adopted into the editor as one undoable step, merged with any edits typed while the accept was running.
- Find rhymes calls `openPanel("flow", { tab: "rhymes", query })`; the bar tools open the co-writer through `openPanel("cowriter", …)` (client FR-UI-12).

**FR-SONG-21 Keyboard shortcuts.** Every studio action has a keyboard path; `?` lists them all.
- While typing: Ctrl/Cmd+S save now; Ctrl/Cmd+Shift+S save a named version; Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; Enter new bar; Ctrl/Cmd+Enter new section after this one; Alt+Up/Down move the bar; Alt+Shift+Up/Down move the section; Ctrl/Cmd+K bar tools; Ctrl/Cmd+\ show or hide the side panel; Esc clear the selection, then leave the bar.
- Outside a text field: 1 to 6 go to the steps (Beat, Write, Record, Stems, Mix, Release); N runs the Next action; T opens or closes the timeline; L loops the section under the playhead; Space plays or pauses the studio transport (and stops a take while the booth records); B open the brief; ? show shortcuts.
- Shortcuts never use combinations the browser reserves (Ctrl+1–9, Ctrl+L, Ctrl+T, Ctrl+W, Cmd+Option+arrows).

**FR-SONG-22 Mobile behaviour.** The studio works on a phone. (PRD §6)
- Below 900 px: one column; the progress rail becomes one line ("3/7 Write · 12 of 16 bars") over seven segments that opens a sheet of the steps, beside the Next button; the timeline opens as a bottom sheet; the side panel panes open as a bottom sheet (85% of the screen) from the top bar's Co-writer and Flow buttons; the section outline opens from a sheet; the selection toolbar becomes a bottom action sheet; long-press on a bar number selects it.
- Bar text is at least 16 px so iOS does not zoom; the active bar stays visible above the on-screen keyboard (`visualViewport`).
- 768 to 1279 px: the editor fills the width and the side panel slides over it.

### For other modules

**FR-SONG-23 Song list.** `GET /songs` serves the artist's songs for the dashboard with search, filter, sort and cursor pagination. (PRD §5 C "access previously created songs")
- Filters: `status` (comma list), `archived` (`false` default, `true` for archived only), `q` (2 to 100 characters, case-insensitive substring of title, theme, tone and every bar's text, Roman Urdu or Urdu script).
- Sort: `recent` (last activity, default), `created`, `title` (case-insensitive), `progress`; every sort breaks ties by id.
- Given a bad cursor, an unknown sort or status, `limit` above 100, or `q` of one character, then 400. A `q` containing regex or `$` operators matches it literally.
- Each item carries title, status, progress, next step, milestones, stats, moods, theme, beat summary, archived and activity times; never the draft.

**FR-SONG-24 Service functions.** Other modules reach songs only through the functions listed in §6 (and `INTERLINKING.md`), each scoped by `user_id` first.
- `apply_suggestion` and `snapshot_version` run inside the caller's transaction when given a session, and leave nothing behind when it aborts.

**FR-SONG-26 Pocket helpers.** Whatsapp adds bars to and finds songs through two functions, so the studio's rules (bounds, revisions, versions) apply to a message as they do to the editor. ([whatsapp.md](whatsapp.md) FR-WA-13, FR-WA-14)
- `appendSection(user_id, song_id, section, source)`: given a living, unarchived song, then in one transaction it snapshots the draft as it was with reason `before_import` (written after the guarded draft update, so an abort leaves no document behind), appends the section (type, label, bars) with new server ids at the end, bumps the revision and moves `activity_at`. It reads the revision first and writes with the revision check; given a `revision_conflict` it re-reads and retries once, then throws `ConflictError("revision_conflict")`.
- Given the section would break the draft bounds (FR-SONG-04), then `ConflictError("draft_limit_reached")` and nothing changes. Given an archived song, then `ConflictError("song_archived")`; given another user's or a deleted song, then `NotFoundError`.
- Given the draft equals the newest version's content, then no duplicate version is made (the existing dedupe) and the restore path still works.
- `findSongsByTitle(user_id, query)` returns up to 5 `{ id, title, status, activity_at, exact }` of the user's living, unarchived songs: an exact normalised match first, then songs where every query token starts a title token (case-insensitive, accents and punctuation ignored, doubled letters counted once for Roman Urdu spellings such as `raat`/`rat`), newest activity first. An empty query returns none. Regex characters in the query match literally.
- `source` is `"whatsapp"` or `"web"`; it is logged with the change and not stored in a new field.
- `createSong(user_id, { title, section? })` (the function behind `POST /songs`) is callable by whatsapp with a title and an optional first section; ideas calls the service's `create` with a brief.
- Given an archived song, `song_archived` (409) is a new problem code; only `appendSection` raises it.

**FR-SONG-25 Account deletion.** `delete_all_for_user(user_id)` removes every song, tombstone and version of the user and nothing of anyone else's. (Called by auth.)

## 3. Screens and interactions

Visual design (tokens, type, components) is in `docs/design/app-ui.md`; this section is behaviour only.

**Studio, Write tab.**
- Loading: header and editor skeleton; the editor never shows before the draft has loaded, so nothing typed can race the first load.
- Not found (404, deleted, or another artist's): "This song isn't in your studio" with a link home.
- Error: the editor area shows the error with Retry; the header still works.
- Empty draft: one empty Verse section with one empty bar, caret in it, placeholder "Write your first bar…".
- Each bar row: number (selects and moves the playhead), the text input with the lyric-engine highlight layer behind it, a syllable count at the end (lyric-engine slot), and the co-writer's notes for that bar under it (ai slot). A "two versions" marker sits on merge copies.
- Save indicator: as FR-SONG-07; announced politely to screen readers only for Offline, Couldn't save and Merged.

**Brief sheet.** Theme, moods (up to 3 chips), tone, story, notes, target BPM (two number inputs, 40–220), languages (chips) and balance (Mostly Urdu, Balanced, Mostly English). Each field saves 800 ms after typing stops, with its own small "Saved" tick and inline field errors.

**Status menu.** The five statuses with a short line each; the current one checked. Choosing `finished` shows "Saved a version: Finished" (or the cap message).

**History tab.** Filter chips (All, Versions, AI, Takes, Mixes, Status), a day-grouped list, "Load more" at the end (also triggered by scrolling near it). Version items: View, Compare with current, Restore, Name or Rename, Delete (hidden for take-pinned). Empty: "Your song's story starts here. Save a version or try the co-writer."

**Version view.** Read-only lyrics with the version's name, reason, time and stats; buttons Compare with current and Restore. Restore asks: "Replace the current lyrics with v{n}? The current lyrics are saved as a version first."

**Compare view.** Two pickers (From, To), each "Current draft" or a version; side by side at 1024 px and above, one column below. Changed words carry both colour and a strike or underline, and each bar carries a text marker (+, −, ~, moved), so colour is never the only signal. Actions: Restore From (when From is a version).

**Song menu.** Duplicate (opens the copy), Archive or Unarchive, Download lyrics (.txt: a plain-text file of the current draft with section headings, built in the browser from the loaded draft, named `<title>.txt`; NFR-PRIV-06), Delete (dialog names what goes: versions, takes, mixes and the co-writer chat, and that the beat stays; suggests Archive instead).

## 4. API

All under `/api/v1`, all need a verified user (`require_verified_user`, FR-AUTH-13). Someone else's song is 404.

| Method | Path | Purpose | Success | Errors (`code`) |
|---|---|---|---|---|
| GET | `/songs` | List, search, filter, sort | 200 `{ items, next_cursor }` | 400, 401 |
| POST | `/songs` | Create | 201 + `Location` | 400, 401, 403 `email_not_verified`, 409 `song_limit_reached`, 429 |
| GET | `/songs/{song_id}` | Detail: title, brief, status, milestones, progress, beat summary, revision | 200 | 401, 404 |
| PATCH | `/songs/{song_id}` | Merge patch title, brief, status, beat_id, archived | 200 detail (+ `finished_version_id`) | 400, 401, 404, 404 `beat_not_found`, 409 `beat_unavailable` |
| DELETE | `/songs/{song_id}` | Delete and purge | 204 | 401, 404 |
| POST | `/songs/{song_id}/copies` | Duplicate | 201 + `Location` | 401, 404, 409 `song_limit_reached` |
| GET | `/songs/{song_id}/draft` | Current draft and revision | 200 | 401, 404 |
| PUT | `/songs/{song_id}/draft` | Autosave `{ base_revision, draft }` | 200 `{ revision, draft_updated_at, stats }` | 400, 401, 404, 409 `revision_conflict`, 413 `payload_too_large`, 429 |
| GET | `/songs/{song_id}/versions` | Version summaries, newest first | 200 `{ items, next_cursor }` | 400, 401, 404 |
| POST | `/songs/{song_id}/versions` | Save a named version `{ name, base_revision }` | 201 + `Location` | 400, 401, 404, 409 `revision_conflict` / `version_limit_reached`, 429 |
| GET | `/songs/{song_id}/versions/{version_id}` | One version with its draft | 200 | 401, 404 |
| PATCH | `/songs/{song_id}/versions/{version_id}` | Name or rename `{ name }` | 200 | 400, 401, 404, 409 `version_limit_reached` |
| DELETE | `/songs/{song_id}/versions/{version_id}` | Delete a version | 204 | 401, 404, 409 `version_in_use` |
| POST | `/songs/{song_id}/versions/{version_id}/restore` | Restore `{ base_revision }` | 200 `{ draft, revision, snapshot_version_id }` | 400, 401, 404, 409 `revision_conflict` |
| GET | `/songs/{song_id}/history` | Timeline `?types=&limit=&cursor=` | 200 `{ items, next_cursor }` | 400, 401, 404 |

`restore` is a deliberate custom action: it has no natural noun and is guarded by `base_revision`, so a retried request cannot apply twice.

## 5. Data

**`songs`** (owner: songs)

| Field | Type and bounds |
|---|---|
| `owner_id` | ObjectId, required |
| `title` | string 1–120 |
| `brief` | `theme` ≤ 200, `moods` ≤ 3 of `SONG_MOODS` (introspective, aggressive, emotional, storytelling, experimental, hype, romantic, dark, motivational, chill, playful, melancholic), `tone` ≤ 120, `story` ≤ 2,000, `notes` ≤ 5,000, `bpm_min`/`bpm_max` int 40–220 or null, `language_mix` { `languages` 1–4 unique of `roman_urdu`, `english`, `punjabi`, `urdu`; `balance` `mostly_urdu` / `balanced` / `mostly_english` } |
| `status` | enum of five; `status_source` `auto` / `artist`; `status_history` ≤ 50 `{ id, from, to, source, at }` (`$push` with `$slice: -50`) |
| `draft` | `{ sections: [{ id, type, label, bars: [{ id, text }] }] }`, bounds in FR-SONG-04 |
| `draft_revision` | int ≥ 0, changed only with `$inc` inside a revision-guarded update |
| `draft_stats` | `{ section_count, bar_count (non-empty bars), word_count }` |
| `draft_updated_at`, `activity_at` | Date; `activity_at` moves with `$max` on every write here and every `set_song_milestones` |
| `search_text` | lower-cased, NFC text of title, theme, tone and every bar, rebuilt on every save |
| `milestones` | `{ has_main_take, has_mix, has_master }` booleans, set only through `set_song_milestones` |
| `progress`, `next_step` | int 0–100 and `describe_idea` / `write_lyrics` / `pick_beat` / `record_take` / `mix` / `master` / `mark_finished` / null, recomputed together by `compute_progress` on every write (rules: `docs/specs/dashboard.md` FR-DASH-03) |
| `beat_id` | ObjectId or null |
| `version_seq` | int, `$inc` per version |
| `archived_at`, `deleted_at`, `expire_at` | Date or null; `expire_at` is set on purge (deleted + 30 days) |
| `created_at`, `updated_at` | timestamps |

Indexes (each serves the query beside it; all list queries also filter `deleted_at: null`):
- `{ owner_id: 1, archived_at: 1, activity_at: -1, _id: -1 }`: default list, dashboard "continue".
- `{ owner_id: 1, archived_at: 1, status: 1, activity_at: -1, _id: -1 }`: status filter, counts by status.
- `{ owner_id: 1, archived_at: 1, created_at: -1, _id: -1 }`: sort by created.
- `{ owner_id: 1, archived_at: 1, title: 1, _id: 1 }` with collation `{ locale: "en", strength: 2 }`: sort by title (the query uses the same collation).
- `{ owner_id: 1, archived_at: 1, progress: -1, _id: -1 }`: sort by progress.
- `{ owner_id: 1, beat_id: 1 }` partial on `beat_id` set: `count_songs_by_beat` and `clear_beat_references`.
- `{ expire_at: 1 }` TTL, `expireAfterSeconds: 0`: tombstone expiry.
- Search scans `search_text` within one artist's songs through the owner index; the 500-song cap bounds that scan.

**`song_versions`** (owner: songs)

| Field | Type and bounds |
|---|---|
| `owner_id`, `song_id` | ObjectId |
| `number` | int, unique per song |
| `name` | string 1–80 or null |
| `reason` | `manual`, `finished`, `before_restore`, `ai_accept`, `take`, `before_import` |
| `context` | small object: `restored_from_version_id`, or `suggestion_id` and `suggestion_kind` |
| `pinned_by_take` | boolean |
| `draft`, `draft_revision`, `stats`, `content_hash` | snapshot, SHA-256 of the canonical draft JSON |
| `created_at` | Date |

Indexes: `{ song_id: 1, number: 1 }` unique; `{ owner_id: 1, song_id: 1, number: -1 }` list and newest-version check; `{ owner_id: 1, song_id: 1, created_at: -1, _id: -1 }` history; `{ owner_id: 1, song_id: 1, name: 1, pinned_by_take: 1, number: -1 }` rolling prune and named count.

Retention: named and take-pinned versions until the song is deleted; rolling versions newest 50 per song. Song deletion removes all versions in the purge job; account deletion removes all of the user's songs and versions directly.

## 6. Jobs and integrations

**Job `purge_song`.** Registered with `jobs.register("purge_song", …)` (concurrency 2); payload `{ song_id }`, owner from the job. DELETE first loads the song by `{ _id, owner_id }` (404 if absent), then in one transaction sets `deleted_at` and enqueues the job with `dedupe_key: "purge_song:<song_id>"` and the transaction's `session`, and answers 204. The handler sets `deleted_at` itself if it is still missing (a crash between enqueue and mark), then calls in order `mix.delete_all_for_song`, `recordings.delete_all_for_song` (which removes take analyses), `ai.delete_all_for_song`, deletes `song_versions`, and wipes the song to a tombstone with `expire_at`. Each step is idempotent; a missing song is done, not an error. 5 attempts with backoff, 2-minute timeout per attempt.

**Functions songs exports** (all take `user_id` first, scope by owner and refuse deleted songs; errors are core's typed errors):
- `get_song_for_owner(user_id, song_id)` → song record without draft (id, title, brief, status, beat_id, draft_revision, milestones, archived_at); throws `NotFoundError`.
- `get_draft(user_id, song_id, { version_id? })` → `{ draft, revision, version_id }` (revision null for a version); throws `NotFoundError`.
- `apply_suggestion(user_id, song_id, change, expected_revision, session)` → `{ draft, revision, version_id, applied_bar_ids }`. `change` is one of:
  - `replace_bars { section_id, bar_ids (contiguous), original_texts, new_bars [{ text }] }`;
  - `insert_bars { section_id, after_bar_id | null, new_bars }`;
  - `insert_sections { after_section_id | null, sections [{ type, label, bars }] }`, where a section's `bars` may be empty (the `structure` tool appends empty sections; an empty section shows one empty bar in the editor);
  - `set_title { title }`;
  - `update_brief { theme?, story?, notes_append? }` (the `concept` tool): `theme` and `story` replace those fields, `notes_append` is added to the end of `notes` after a blank line.

  In the caller's session: checks `expected_revision` (else `ConflictError("revision_conflict")` with `current: { revision }`), checks targets exist and `original_texts` match (else `ConflictError("draft_target_changed")`), checks the draft and brief bounds (else `ConflictError("draft_limit_reached")`), snapshots `ai_accept`, applies the change with new server ids, and bumps the revision when the draft changed (`set_title` and `update_brief` leave the draft and its revision as they are). Does not start or commit a transaction.
- `snapshot_version(user_id, song_id, reason, session?)` → `{ version_id, number }`. Recordings calls it with `take`; songs uses it internally for the other reasons. Dedupes by content hash and pins for `take`.
- `pin_version(user_id, song_id, version_id, session?)`: recordings calls it when a take is re-pinned to another version of the same song; sets `pinned_by_take`; throws `NotFoundError` for a version of another song.
- `set_song_milestones(user_id, song_id, patch, session?)` with `patch` ⊆ `{ has_main_take, has_mix, has_master }`: recordings sends its current truth after any take is created, deleted or changes role; mix after any mix or master render finishes or is deleted. Recomputes progress, auto-advances status, moves `activity_at`.
- `count_songs_by_beat(user_id, beat_ids)` → map of beat id to the number of non-deleted songs (archived included) linked to it (missing ids map to 0); beats uses it for a beat's usage and for matching freshness.
- `clear_beat_references(user_id, beat_id, session?)` → number of songs unlinked: sets `beat_id: null` on every song and tombstone of the user that points at the beat, moving `activity_at` only on live songs; beats calls it when it deletes a beat. Idempotent.
- `list_for_dashboard(user_id, { limit })` → most recently active, unarchived song summaries.
- `get_song_stats(user_id)` → `{ by_status, archived, total, bars_written }`.
- `get_song_titles(user_id, song_ids)` → map of id to title, deleted songs left out.
- `list_recent_song_events(user_id, { limit })` → newest named versions, status changes and song creations across the artist's songs.
- `delete_all_for_user(user_id)`.

**Functions songs calls:** beats `get_beat_for_owner` (link check), `get_beat_summaries(user_id, beat_ids)` (beat summary in detail and list) and `mark_beat_used`; ai `list_suggestions_for_song`, recordings `list_takes_for_song`, mix `list_renders_for_song` (history); `mix.delete_all_for_song(user_id, song_id)`, `recordings.delete_all_for_song(user_id, song_id)`, `ai.delete_all_for_song(user_id, song_id)` (purge); core `jobs.enqueue`, `jobs.register`, `with_transaction`.

**History sources contract.** Each source takes `(user_id, song_id, { before, limit })` where `before` is `{ at, id } | null`, returns at most `limit` items with `(at, id)` strictly older than `before` in `(at desc, id desc)` order, and has an index matching that sort. The sources: ai's decided suggestions (`at` = `decided_at`), recordings' takes (`at` = `created_at`), mix's ready full mixes and masters (`at` = `finished_at`); songs' own versions and status changes complete the timeline. Songs asks each source for `limit` items, merges them by `(at, id)`, keeps the first `limit`, and encodes the last item's `(at, id)` as the cursor. Object ids are unique across collections, so `(at, id)` is a total order.

## 7. Rules and edge cases

1. A draft write is one `findOneAndUpdate({ _id, owner_id, deleted_at: null, draft_revision: base }, …)`; no read-modify-save. A miss is then told apart: no song → 404, otherwise 409 with the current draft.
2. Restore, `apply_suggestion`, named and finished snapshots, and rolling pruning each run in one transaction with the session passed to every operation and no parallel operations inside it.
3. Identical change on both sides merges cleanly, so a retried save never makes "two versions" copies.
4. The editor never adopts a refetched draft while it has unsaved changes; window-focus refetch only updates a clean editor. Other tabs are told about new revisions over a `BroadcastChannel` (`barz:song:<song_id>`) so a clean tab updates at once and a dirty tab merges before its next save.
5. A merged draft that breaks a bound is kept on the device and not sent until the artist fixes it; the indicator says why.
6. Paste and AI inserts get new ids; split keeps the first half's id; merge keeps the earlier bar's id; move keeps the id. Ids are never reused within a song.
7. Starting a take, saving a version, restoring and accepting a suggestion all flush the save first and send the confirmed revision, so the version, take or accept matches what the artist sees.
8. A suggestion targeting a bar that has since changed is refused (`draft_target_changed`), never applied to different words.
9. Brief and title use per-field last-write-wins; a merge patch only sets the fields it carries, so different fields never clobber each other.
10. Status set by the artist is never changed automatically afterwards.
11. Deleting a song hides it everywhere at once (`deleted_at`) before anything is purged; jobs in flight for its takes find no song and finish as cancelled.
12. A beat linked to a song is checked by `{ _id, owner_id }` on every PATCH. Reads treat a `beat_id` whose beat no longer exists as no beat (`get_beat_summaries` returns nothing for it), so a delete racing a link never shows a broken beat.
13. History never returns a partial timeline: if any source throws, the request fails and the client shows Retry. A timeline with a module's events missing would look like lost work.
14. Search escapes the query as a literal before it becomes a `$regex`, wrapped in `mongoose.trusted()` because `sanitizeFilter` is on.
15. Duplicate titles are allowed; songs are told apart by id.
16. Concurrent `snapshot_version` calls for the same song cannot share a version number: `number` comes from `$inc` on `version_seq` and a unique index backs it.

## 8. Security and limits

- Every query filters `{ _id, owner_id }` (and `song_id` for versions); a version id from another song is 404.
- Limits: 500 songs per artist; draft bounds in FR-SONG-04; core's 256 KiB JSON body limit; 200 named versions and 50 rolling versions per song.
- Rate limits per user: `PUT /draft` 120 per minute; `POST /songs` and `POST /copies` 60 per hour; `POST /versions` and restore 30 per minute. Over the limit is 429 with `Retry-After`.
- Logs never hold lyrics, brief text or titles; they carry ids, revisions and counts.
- The device draft copy is keyed by user id and cleared on sign-out (`docs/specs/client.md` FR-UI-04).
- Lyrics are rendered as text, never as HTML.

## 9. Verification

Journey tests (`server/test/journeys/songs.*.test.ts`), each run as anonymous (401), owner, and another user (404):
- **J-SONG-01 Create and open.** POST `/songs` `{}` → 201 + Location; GET detail; GET draft (revision 0, empty); 400s for title, moods, BPM range; malformed id 404; with 500 songs seeded through the repository, the next create → 409 `song_limit_reached`; another user 404 on detail and draft.
- **J-SONG-02 Brief and status.** PATCH brief fields one at a time, null clears, untouched fields kept; first non-empty draft save moves `idea → writing`; `set_song_milestones({ has_main_take: true })` moves to `recording`; artist PATCH `status` sets `status_source: artist`, then milestones no longer move it; `finished` returns `finished_version_id`; bad status 400.
- **J-SONG-03 Autosave.** PUT base 0 → 200 rev 1; stats right; PUT base 0 again → 409 `revision_conflict` with `current.draft`; 400 for 401 bars, a 301-character bar, 60,001 characters in total, a duplicate id, a line break; 413 `payload_too_large` for a 300 KB body; the largest valid all-Urdu-script draft saves; Urdu-script and mixed bars round-trip byte for byte after NFC.
- **J-SONG-04 Two tabs.** Tab A and B load rev n; A saves; B saves with base n → 409; B saves its client-merged draft with base n+1 → 200; GET shows both edits.
- **J-SONG-05 Named versions.** Flush, POST version → 201; stale base → 409; list newest first with cursor; GET one; rename; name an automatic one; 201st named → 409 `version_limit_reached`; delete; version id of another song in the path → 404.
- **J-SONG-06 Restore.** Save v1, edit, restore v1 → draft equals v1, a `before_restore` version holds the edited draft, revision bumped; stale base → 409 and nothing changed.
- **J-SONG-07 apply_suggestion.** Through the service in a real transaction: success makes an `ai_accept` version and bumps the revision; `insert_sections` with empty `bars` appends empty sections; `update_brief` sets theme and story and appends to notes without changing the draft revision; `set_title` changes the title; wrong revision → `ConflictError("revision_conflict")`; changed target text → `ConflictError("draft_target_changed")`; over bounds → `ConflictError("draft_limit_reached")`; caller aborts → no version and no change remain.
- **J-SONG-08 Take snapshots.** `snapshot_version(take)` twice on the same lyrics → one version, pinned; DELETE it → 409 `version_in_use`; `pin_version` on a rolling version pins it; `pin_version` with another song's version → `NotFoundError`.
- **J-SONG-09 Rolling retention.** 55 restores alternating between two versions (so every snapshot differs) → 50 rolling versions remain; named and pinned ones untouched.
- **J-SONG-10 History.** Seed versions, status changes, decided suggestions, takes and renders through their modules' services, two of them at the same millisecond; page with `limit=3` to the end: newest first, no duplicates, no gaps; `types` filter; another user 404.
- **J-SONG-11 Duplicate.** 201; copy has brief, draft and beat, no versions or takes, status by content; another user 404.
- **J-SONG-12 Archive.** Archived song absent from the default list, present with `archived=true`; still accepts draft saves.
- **J-SONG-13 Delete.** 204; detail, draft, versions, history and `get_song_for_owner` → 404 at once; after the purge job: no versions, takes, mix, renders, chat or suggestions for the song, the beat still exists; repeat DELETE → 204; another user 404; purge job run twice → no error.
- **J-SONG-14 Beat link.** Own ready beat → detail shows title and BPM; another artist's or unknown beat → 404 `beat_not_found`, song unchanged; archived or processing beat → 409 `beat_unavailable`; `count_songs_by_beat` counts archived songs and skips deleted ones, per beat id; `clear_beat_references` unlinks every song of the owner and none of another user's; `null` unlinks.
- **J-SONG-15 List.** `q` finds by title, theme and a lyric substring in Roman Urdu and Urdu script; `q` of `.*` and `{"$ne":1}` match literally; status filter; each sort pages to the end without duplicates; bad cursor, unknown sort, `limit=101` → 400; `explain` shows an index scan.
- **J-SONG-18 Pocket helpers.** `appendSection` on a song with 5 bars → new section at the end, a `before_import` version holds the old draft, restoring it returns the old draft, revision bumped; a conflicting save between read and write → one retry succeeds; a draft at the bar limit → `draft_limit_reached`, nothing changed; an archived song → `song_archived`; another user's song → not found. `findSongsByTitle`: exact beats partial, token order ignored, case ignored, at most 5, other users' songs never returned, `.*` matches literally.
- **J-SONG-16 Account deletion. `delete_all_for_user(A)` removes A's songs, tombstones and versions; B's are untouched.
- **J-SONG-17 Limits.** `PUT /draft` past 120 per minute → 429 with `Retry-After`.

Unit tests (Vitest): `mergeDrafts` (every rule in FR-SONG-06, plus retried save and bound overflow), `diffDrafts` and `diffBarWords` (Roman Urdu, English, Urdu script, whitespace-only, moved bars, identical), the autosave state machine (debounce, max wait, single flight, retry schedule, offline, conflict), paste parsing, split and merge id rules, `compute_progress`, content hash canonicalisation, NFC handling.

Browser journeys (`e2e/tests/e2e-song-NN-<slug>.spec.ts`): **E2E-SONG-01** write, wait for Saved, reload, text intact; **E2E-SONG-02** two tabs edit the same bar, both texts present with a "two versions" mark; **E2E-SONG-03** go offline, type, reload, back online, text saved and recovered; **E2E-SONG-04** save version, edit, compare shows word changes, restore; **E2E-SONG-05** an Urdu-script bar renders `rtl` beside a Roman Urdu bar; **E2E-SONG-06** keyboard-only: create section, split and merge bars, open bar tools, switch tabs; **E2E-SONG-07** phone viewport: the studio rail, sheets, no horizontal scroll. **E2E-SONG-08** the Studio v2 rail shows the song's step statuses, 1 to 5 move between steps but never while typing, and Next follows the decision table (2b on Write, 2 elsewhere, N runs it); **E2E-SONG-09** a written song with a beat gets rows 4 and 4b, and T opens the timeline with the section row and the beat's waveform, kept open across a reload; **E2E-SONG-10** at 390 px the rail is one line that opens the steps sheet, a step closes it, and the timeline opens as a sheet, with no sideways scroll; **E2E-SONG-11** the Write heading follows the draft ("Pehla bar likho.", then "Hook likho.") with its context line and flow strip, the margin co-writer rewrites a selected bar that is accepted, and the writer loop's card runs on the page, not in the margin; **E2E-SONG-12** with a beat, a bar number moves the playhead (the clock reads 005.1.1 for bar 5) before the beat has played, and while it plays exactly one bar is marked, none once paused; **E2E-SONG-13** at 390 px the co-writer opens as a full-width bottom sheet.

## 10. Open questions

None. Decisions taken here, with reasons: whole-draft PUT with a revision and a client-side three-way merge (simple server, no text ever dropped, draft is bounded so payloads stay small); compare runs in the browser (both drafts are already loaded and bounded; one implementation shared with the co-writer's suggestion view); archived songs stay editable (archive is filing, not locking, and no other module needs an archived check); finished saves a named version (PRD §6 step 11 "save the final version"); a 30-day tombstone makes a repeated delete answer 204 for the owner while other users still get 404.
