# Ideas: how it works

## What it is and who uses it

A pocket inbox. The artist jots a line or a link, from the studio or from WhatsApp, and later turns it into a song. Only the artist sees their ideas.

## The picture

```mermaid
flowchart LR
  A[Artist browser] -->|/ideas| B[ideas module]
  W[whatsapp module] -->|createIdea| B
  D[dashboard] -->|countForUser, listRecent| B
  B -->|songs.create| S[songs]
  X[auth deletion] -->|deleteAllForUser| B
```

## Walk-through

1. **Save.** `POST /ideas` validates text (1 to 2,000 characters) and up to five https links, checks the 500 cap and inserts with `source: "web"`. WhatsApp calls the same service function with `source: "whatsapp"`.
2. **List.** Newest first, cursor paged, with the total.
3. **Start a song.** The first non-empty line (up to 120 characters) becomes the title and the whole text the brief's notes. The idea records the new `song_id`; a second tap answers 409 with that id until the song is deleted.
4. **Delete.** Removes the idea only; a song made from it stays.

## Data

One collection, `ideas` (see `SCHEMA.md`), indexed by `{ owner_id, created_at: -1, _id: -1 }`.

## Where the code is

- Server: `server/src/modules/ideas/` (`ideas.routes.ts`, `ideas.service.ts`, `ideas.repository.ts`, `ideas.model.ts`, `idea-title.ts`, `index.ts`); migration `server/migrations/20261220000000-ideas-ideas.ts`.
- Client: `client/src/features/ideas/`; the dashboard card is in `client/src/features/dashboard/`.
- Contract: `shared/src/contracts/ideas.ts`; the dashboard field is in `shared/src/contracts/dashboard.ts`.
