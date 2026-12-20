---
name: ideas
description: BARZ AI idea inbox. Short notes and links saved from WhatsApp or the studio, listed newest first, deleted, or turned into a song with one tap; the dashboard Ideas card. Use when editing the ideas server module, the ideas client feature or the ideas contract.
paths:
  - "server/src/modules/ideas/**"
  - "client/src/features/ideas/**"
  - "shared/src/contracts/ideas.ts"
---

# Ideas

The artist's inbox of quick notes. Whatsapp and the web form both save through `ideas.createIdea`; an idea can start a song. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/ideas.md`.

## Invariants

- Every query filters by `owner_id` in the same query; a foreign, deleted or malformed id is 404.
- Other modules reach ideas only through `ideasModule(core)`: `createIdea(userId, { text, links, source })`, `listRecent(userId, { limit })`, `countForUser(userId)`, `deleteAllForUser(userId)`.
- `POST /ideas/{id}/song` creates the song through `songsModule(core).songs.create`, then claims the idea with a conditional update on `song_id`. The loser of a race deletes the song it just made, so two taps leave one living song.
- An idea's `song_id` can point at a deleted song. The check is `songs.getSongTitles` (live songs only); a stale id counts as "no song" and is replaced on the next claim.
- 500 ideas per artist (409 `idea_limit_reached`) for every source; 60 idea writes an hour per user on the web routes (`idea_write` policy, shared by `POST /ideas` and `POST /ideas/{id}/song`).
- Idea text and links are never logged.
- The list cursor is `base64url({ at, id })` over `(created_at desc, _id desc)`; Mongoose 9 needs `mongoose.trusted()` around operator objects in that filter.
- The dashboard card (`ideas: { count, recent } | null`) is optional: a failed lookup gives `null` and never fails the summary.

## Settled decisions

| Decision | Reason |
|---|---|
| Create the song first, then claim; delete the song if the claim loses | Songs own their ids, so an idea cannot reserve one beforehand; the extra song lives for milliseconds and is soft-deleted |
| No edit of an idea | An idea is a quick note; the song is where text grows |
| Duplicates allowed | Two identical notes are two ideas; deleting is one tap |
| Spec's `listRecent` name, not `listIdeas` | The spec and the dashboard and whatsapp specs use `listRecent` |

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements | `docs/specs/ideas.md` |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |
