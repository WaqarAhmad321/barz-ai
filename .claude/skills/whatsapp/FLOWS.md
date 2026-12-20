# WhatsApp: journeys in client call order

HTTP journeys live in `server/test/journeys/whatsapp.test.ts` (helpers in `whatsapp.harness.ts`). n8n is played by supertest with the test token. No browser journey yet: E2E-WA-01 needs `WHATSAPP_ENABLED` and a fixed `INTEGRATION_TOKEN` in the e2e server env (`e2e/playwright.config.ts` and `docker-compose.e2e.yml`).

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

Empty lists, `idea` with links (deduplicated, invisible characters stripped), ideas and songs lists with the "more" link, `help`, unknown text and not-yet-built commands → help, `link` from a linked phone, voice note reply, idea cap. A phone linked to A never reads or writes B's ideas or songs; B's unlink never touches A.

## J-WA-09 Account deletion, J-WA-10 Privacy

The registered deleter removes the link, codes and conversation of one artist only, leaves leads, and runs twice. Captured logs hold no message text, full phone, code or token.
