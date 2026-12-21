# Ideas: edges to other modules

## Ideas calls

- songs `songs.create(user_id, { title, brief: { notes } })` → on `POST /ideas/{id}/song`.
- songs `songs.remove(user_id, song_id)` → deletes the song a lost race created.
- songs `getSongTitles(user_id, song_ids)` → tells a living song from a deleted one.
- core rate limiter → 60 idea writes an hour per user (429 `rate_limited`).
- auth `registerUserDataDeleter(core, "ideas", ...)` → the account-deletion cascade.

## Calls into ideas

- whatsapp → `createIdea(user_id, { text, links, source: "whatsapp" })`, `listRecent`, `countForUser`.
- dashboard → `listRecent(user_id, { limit: 3 })` and `countForUser(user_id)` for the Ideas inbox card.
- auth account deletion → `deleteAllForUser(user_id)`.
