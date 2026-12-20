# WhatsApp: journeys in client call order

HTTP journeys live in `server/test/journeys/whatsapp.test.ts` and `whatsapp.songs.test.ts` (helpers in `whatsapp.harness.ts`). n8n is played by supertest with the test token. No browser journey yet: E2E-WA-01 needs `WHATSAPP_ENABLED` and a fixed `INTEGRATION_TOKEN` in the e2e server env (`e2e/playwright.config.ts` and `docker-compose.e2e.yml`).

## J-WA-01 Link and unlink

1. `GET /me/whatsapp` → `enabled`, not linked, `bot_number`.
2. `POST /me/whatsapp/link-codes` → 201, `Location`, 6-digit code, expiry 10 minutes ahead.
3. Inbound `link <code>` from a new phone → "connect ho gaya"; `GET` → masked number, no full number.
4. The same code again → "code kaam nahi kiya"; `DELETE /me/whatsapp` → 204 twice; the phone is a stranger again.
5. A second code replaces the first; an expired code fails; linked artist → 409; sixth code in an hour → 429.
6. Phone linked to A sends B's code → "pehle se connected", B's code still works elsewhere. Two codes from one phone at once → one link.
7. 10 wrong codes → "Bohat zyada", even for a right code, until the hour passes.
8. Anonymous 401, unverified 403, other methods 405.

## J-WA-02 Token and availability

Missing, wrong or short token, or a session cookie alone → 401; the token on a session route → 401 `unauthenticated`; invalid body → 400; group, `@lid` or junk sender → 400 `invalid_sender`; 17 KB body → 413; unknown integration path → 404, GET → 405; 21st message a minute from one phone → 429 with `Retry-After`; WhatsApp off → 503 `whatsapp_unavailable` on codes, 503 `integration_unavailable` on the endpoint, status `enabled: false`.

## J-WA-03 Idempotency

The same `message_id` twice → one idea, the second answer empty; two identical requests at once → one runs.

## J-WA-04 Strangers and leads

Greeting and forward with the full number; no greeting for 24 hours but the forward stays; the lead counts messages; attachments forward as "[attachment]"; every spelling of one number is one lead; linking deletes it; a wrong code is not forwarded.

## J-WA-05 Keyword commands and object access

Empty lists, `idea` with links (deduplicated, invisible characters stripped), ideas and songs lists with the "more" link, `help` (lists `new` and `add`), `new <name>: bars / bars` and `add <song>` with bars on the next lines (AI off), unknown text → help, `link` from a linked phone, voice note reply, idea cap. A phone linked to A never reads or writes B's ideas or songs; B's unlink never touches A.

## J-WA-06 AI intents

The fake AI scripts each answer with `ctx.fakes.ai.answerNext("pocket_parse", …)`. New song with a title and bars (reply with the `/songs/<id>` link), without a title ("Naya gaana", 0 bars), 17 bars (16 kept, the reply says so); add to song (new last section labelled "WhatsApp", a `before_import` version, restoring it brings the old draft back); idea; `list`, `ideas` and `help` make no AI call; AI `list_songs`, `help`, `beat_link` (unknown text for now) and `other`. Over budget → keywords with no AI call; invalid output twice → keywords.

## J-WA-07 Which song

`add raat: …` with two matching songs (and another artist's song of the same title, never listed) → "Kaunsa gaana? 1) … 2) …" → `2` adds to the second, and a second `2` is ordinary. Other text, a number outside the list and an expired choice each drop it and change nothing. Song deleted meanwhile → "ab studio mein nahi hai"; full draft → "draft bhar gaya"; one revision conflict retried, two → "dobara bhejo". Another artist's title → not found plus the artist's own songs; `add <song>` with no bars → "Koi bar nahi mila".

## J-WA-08 Beats (`beats.import.test.ts`)

An audio attachment (caption becomes the title), a direct audio link and a YouTube link each queue an `import_beat` job and reply that the import started, with the rights note. YouTube off → the off reply; a link that is not audio → saved as an idea; a non-audio attachment → "Sirf audio files"; a voice note → the voice-note reply; an attachment clears a pending which-song choice; over the hourly limit → "Thori der baad". The finished and failed events reach the fake n8n with the phone and text; an unlinked artist's event is dropped.

## J-WA-09 Account deletion, J-WA-10 Privacy

The registered deleter removes the link, codes and conversation of one artist only, leaves leads, and runs twice. Captured logs hold no message text, full phone, code or token.
