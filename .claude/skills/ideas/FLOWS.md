# Ideas: journeys in client call order

HTTP journeys live in `server/test/journeys/ideas.test.ts`; the browser journey `E2E-IDEA-01` in `e2e/tests/e2e-idea-01-inbox.spec.ts`.

## J-IDEA-01 Create, list, delete

1. `POST /ideas` three times → 201 with `Location`.
2. `GET /ideas?limit=2` then `cursor=` → newest first, no gaps or repeats, `total` set.
3. `DELETE /ideas/{id}` → 204; the list shrinks.
4. Errors: 401, 403 unverified, 400 per field, 409 `idea_limit_reached`, 429.

## J-IDEA-02 Object access

1. Artist B lists, deletes and starts a song from A's idea → nothing of A's shows, 404, 404, and no song is made.

## J-IDEA-03 Start a song

1. `POST /ideas/{id}/song` → 201 `{ song_id }`; the song has the title and notes; the idea shows `song_id`.
2. Again → 409 `idea_already_used` with the same `song_id`; after deleting the song → 201 with a new one.
3. Two parallel calls → one 201, one 409, one song.

## J-IDEA-04 Account deletion and dashboard

1. `deleteAllForUser` removes only that artist's ideas.
2. `GET /dashboard` carries `ideas: { count, recent }` with text cut at 120 characters.

## J-IDEA-05 From WhatsApp

1. An idea saved through `createIdea` with `source: "whatsapp"` appears in `GET /ideas`.
