# Ideas (IDEA)

## 1. Purpose and scope

The artist's idea inbox: short notes and links saved on the go, mostly from WhatsApp ([whatsapp.md](whatsapp.md)), and also typed in the studio. An idea can turn into a song with one tap. This module extends the PRD (it has no ideas section); the requirements below are the source.

Out of scope: tags, folders, search, editing an idea's text, sharing, attachments and audio notes.

## 2. Requirements

**FR-IDEA-01 Save an idea.** A verified artist saves a note. 
- Given text of 1 to 2,000 characters (trimmed, NFC-normalised) and up to 5 `links` (https URLs of at most 2,048 characters), when they POST `/ideas`, then 201 with `Location` and the idea (`id`, `text`, `links`, `source: "web"`, `song_id: null`, `created_at`).
- Given empty or over-long text, a bad link, or more than 5 links, then 400 naming each field.
- Given the artist already holds 500 ideas, then 409 `idea_limit_reached`.
- Ideas saved from WhatsApp use the same service function (`ideas.createIdea`) with `source: "whatsapp"`.

**FR-IDEA-02 List ideas.** The artist reads their inbox, newest first.
- `GET /ideas` with `limit` (default 30, at most 100) and an opaque `cursor` returns `{ items, next_cursor, total }`, ordered by `(created_at desc, id desc)`.
- Given a bad cursor or a `limit` over 100, then 400.
- Another artist's ideas never appear.

**FR-IDEA-03 Delete an idea.** 
- Given the owner, when they DELETE `/ideas/{id}`, then 204 and the idea is gone. A song made from it is untouched.
- Given someone else's, a deleted or a malformed id, then 404.

**FR-IDEA-04 Start a song from an idea.** One tap turns a note into a song.
- Given the owner, when they POST `/ideas/{id}/song`, then a song is created through songs' create function with the idea's first line (up to 120 characters) as the title and the idea text in the brief's notes; the idea's `song_id` is set; the answer is 201 with `{ song_id }`.
- Given the idea already has a living song, then 409 `idea_already_used` with `song_id`. Given that song was deleted, then a new song is made.
- Given two taps at once, then one song is created (the claim is a conditional update on `song_id`).
- Given someone else's idea, then 404 and no song is created.

**FR-IDEA-05 Dashboard card.** The home screen shows an "Ideas inbox" card. See [dashboard.md](dashboard.md) FR-DASH-12.

**FR-IDEA-06 Service functions.** Other modules reach ideas only through `createIdea(user_id, { text, links, source })`, `listRecent(user_id, { limit })` and `countForUser(user_id)` (`ideasModule(core)` in code), each scoped by `user_id` first.

**FR-IDEA-07 Account deletion.** `ideas.delete_all_for_user(user_id)` removes the user's ideas and nothing of anyone else's. Auth calls it ([auth.md](auth.md) FR-AUTH-11). Deleting a song clears nothing in ideas; a stale `song_id` is handled by FR-IDEA-04.

## 3. Screens and interactions

**Ideas page** (`/ideas`, in the app shell navigation next to Beats). A quick-add box on top (a textarea, "Save idea", Ctrl+Enter submits). Below, the list: each row shows the text, its links, a WhatsApp badge when the source is WhatsApp, the time, "Start a song" and "Delete". Delete asks first. A row whose idea has a song shows "Open song" instead of "Start a song". Loading shows skeleton rows; empty says "No ideas yet. Type one above, or send 'idea …' to the BARZ number on WhatsApp"; an error shows a retry. Starting a song navigates to it in the studio. The list loads more on "Load more".

## 4. API

All under `/api/v1`, session required (anonymous is 401).

| Method | Path | Purpose | Who | Success | Errors (`code`) |
|---|---|---|---|---|---|
| GET | `/ideas` | List, cursor paged | owner | 200 | 400 |
| POST | `/ideas` | Save an idea | verified owner | 201 + `Location` | 400, 403 `email_not_verified`, 409 `idea_limit_reached`, 429 `rate_limited` |
| DELETE | `/ideas/{idea_id}` | Delete | owner | 204 | 404 |
| POST | `/ideas/{idea_id}/song` | Start a song from the idea | verified owner | 201 | 403, 404, 409 `idea_already_used`, 429 |

## 5. Data

**`ideas`** (owner: ideas). Timestamps `created_at`, `updated_at`.

| Field | Type and bounds |
|---|---|
| `owner_id` | ObjectId, required |
| `text` | string 1–2,000 |
| `links` | up to 5 https URLs, each at most 2,048 characters |
| `source` | `web` or `whatsapp` |
| `song_id` | ObjectId or null |

Indexes: `{ owner_id, created_at: -1, _id: -1 }` (the list and the dashboard's recent ideas).

Retention: until the artist deletes the idea or the account.

## 6. Jobs and integrations

None. Whatsapp calls `createIdea`, `listRecent` and `countForUser`. Ideas calls songs' create function and `get_song_for_owner` (to see if the idea's song still lives). Dashboard calls `listRecent` and `countForUser`.

## 7. Rules and edge cases

1. **Duplicates are allowed.** Two identical notes are two ideas; the artist deletes one.
2. **Order.** Equal times order by id, so paging never repeats or skips.
3. **Links in WhatsApp text.** The WhatsApp module extracts https URLs from the text into `links` and keeps the full text as it was sent.
4. **Idea cap on WhatsApp.** The cap applies to every source; the WhatsApp reply says so.
5. **Deleted song.** An idea whose song is deleted offers "Start a song" again.

## 8. Security and limits

- Every query filters by `owner_id` in the same query.
- 60 idea writes per hour per user on the web routes (429 `rate_limited`); the WhatsApp route has its own per-phone limit.
- Text is rendered as plain text, links only as `rel="noopener noreferrer"` anchors.
- Never logged: idea text and links.

## 9. Verification

HTTP journeys (`server/test/journeys/ideas.test.ts`, real MongoDB):
- **J-IDEA-01 Create, list, delete.** Owner creates three ideas → list is newest first, `total` 3, cursor paging with `limit=2` has no gaps or repeats → delete one → 204, list shows two. Anonymous 401; unverified POST 403; empty text, 2,001 characters, six links, an http link → 400; 501st idea → 409.
- **J-IDEA-02 Object access.** User B lists: sees none of A's; B deletes A's idea → 404 and it still exists; B starts a song from it → 404 and no song exists.
- **J-IDEA-03 Start a song.** Owner POSTs `/ideas/{id}/song` → 201, the song exists with the title and notes, the idea shows `song_id`; second call 409 with the same `song_id`; after the song is deleted a new call → 201; two parallel calls → one song.
- **J-IDEA-04 Account deletion.** `delete_all_for_user` removes the user's ideas and leaves another user's.
- **J-IDEA-05 From WhatsApp.** An idea saved through the integration endpoint appears in `GET /ideas` with `source: "whatsapp"` (the WhatsApp journeys, J-WA-05, prove the other half).

Unit tests: text and link validation, title from the first line (cut at 120, empty first line skipped).

Browser journey: **E2E-IDEA-01** (`e2e/tests/e2e-idea-01-inbox.spec.ts`) open Ideas → type and save → it appears on top → the dashboard card shows it → Start a song opens the studio with that title → back on Ideas the row says "Open song" → delete another idea → it disappears.

## 10. Open questions

- None. Editing an idea is left out on purpose: an idea is a quick note, and the song is where the text grows.
