---
name: whatsapp
description: BARZ AI WhatsApp pocket inbox. Phone linking with one-time codes, the token-authenticated n8n endpoint (POST /integrations/whatsapp/messages), stranger leads and owner forwards, the keyword command parser and intent dispatcher, idempotency on message_id, per-phone rate limits, the Settings → WhatsApp page. Use when editing the whatsapp server module, the whatsapp client feature, the whatsapp contract or core's integration-token guard.
paths:
  - "server/src/modules/whatsapp/**"
  - "client/src/features/whatsapp/**"
  - "shared/src/contracts/whatsapp.ts"
  - "server/src/core/http/integration-token.ts"
  - "server/test/journeys/whatsapp.*"
---

# WhatsApp

n8n posts every inbound WhatsApp message to one endpoint; BARZ decides who sent it, what they want and what to answer, and n8n sends the answer back. WAHA and n8n hold no product logic. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/whatsapp.md`. Decisions: `docs/decisions/0014-*.md` and, for the optional Chatwoot inbox (n8n checks there for a human takeover before it calls BARZ), `0017-*.md`.

## Built so far

Linking (FR-WA-01..04), the endpoint (FR-WA-05..07), leads (FR-WA-08), the router with AI parsing and keyword fallback (FR-WA-09..11), `save_idea`, `new_song`, `add_to_song`, the "which song?" choice (FR-WA-12..15), the lists and `help` (FR-WA-16, 18), beat import from attachments and links (FR-WA-17), the event texts for the n8n pipe (§6.2), the voice-note reply (rule 10), privacy (FR-WA-19), the deletion cascade (FR-WA-20) and the Settings page.

## Invariants

- The integration route is mounted by core under `/api/v1/integrations` before CORS, the Origin check, the session loader and the general limiter. `requireIntegrationToken` answers 503 `integration_unavailable` when WhatsApp is off, 401 `invalid_integration_token` otherwise unless the SHA-256 of the header equals the SHA-256 of `INTEGRATION_TOKEN` (`timingSafeEqual`). A session cookie never opens it; the token never opens a session route.
- Inbound order: contract parse (400) → `normalisePhone` (400 `invalid_sender`) → per-phone limit 20/min (429) → claim `message_id` in `whatsapp_processed_messages` (redelivery answers `{ reply: null, forward_to_owner: null, sender: null }`) → link lookup by phone → stranger or artist path. A crash after the claim loses that message (spec rule 5).
- Every artist action uses the link's `user_id`, never anything from the message; other modules are reached only through `ideasModule(core)` and `songsModule(core)`.
- Codes: 6 digits, stored only as HMAC-SHA256 keyed with `INTEGRATION_TOKEN`, one per user (upsert on `user_id`), 10 minutes, deleted by `findOneAndDelete` inside the linking transaction, so a code works once. A refused link (phone or user already linked) throws inside the transaction to roll the code back.
- Wrong codes: `whatsapp_wrong_code` policy, 10 an hour per phone, checked with `limits.check` and counted with `limits.hit`; past it the reply is "too many tries" with 200.
- Leads: `touchLead` upserts and `$inc`s; `claimGreeting` is one conditional update, so exactly one message per 24 hours gets the greeting. A `link <code>` attempt is never a lead and never forwarded (the forward would carry the code). Linking deletes the phone's lead.
- Logs carry `message_id`, the masked phone, `outcome` and `intent` only. No text, code, URL, file name or full phone.
- Replies go through `fitMessage` (1,000 code points); the owner forward through `leadForward` (full number, "[attachment]" for media, 1,000 code points).
- Intent resolution (`resolveIntent` in `pocket.ts`): empty text, `help`, `list`/`songs` and `ideas` never call the AI. Otherwise `ai.parsePocketMessage(user_id, text, up to 50 recent titles)`; any `AppError` from it (unavailable, over budget, paused, rate limited, refused, invalid output, input too long) or an `other` answer falls back to `parseKeywordCommand`, silently. Anything else thrown is a bug and propagates.
- Bars from either parser go through `pocketBars` (`bars.ts`): NFC, refused characters stripped, one line, cut to 300 characters, at most 16 (`POCKET_BARS_MAX`), and the reply says when bars were cut. No bars for `add` → "Koi bar nahi mila", nothing changes; no bars for `new` → an empty song.
- Song lookups go only through `songs.findSongsByTitle(user_id, …)` and `songs.appendSection(user_id, …)`, both scoped by the link's user. One match, or exactly one exact (normalised) match, appends at once; none lists 5 recent songs; several store the choice.
- The pending choice is one `whatsapp_conversations` row per phone (`saveSongChoice` upserts, 10 minutes). `answerArtist` calls `answerChoice` before anything else: `takeSongChoice` reads and deletes it in one `findOneAndDelete` filtered on `expires_at > now`, so any message ends it; only a listed number (`2`, `2.`, `2)`) answers it, anything else is handled as a new message. The song id is checked again by `appendSection` (deleted → "ab studio mein nahi hai").
- appendSection outcomes map to replies, never to 5xx: `not_found`, `song_archived`, `draft_limit_reached`, `revision_conflict` (after songs' one retry).
- TTL indexes: codes and conversations on `expires_at`, processed ids 24 h on `created_at`. Expiry is still checked in the query (`expires_at > now`), because the TTL monitor runs about once a minute.

## Beat import and events

- `beat_link` in `createPocketHandlers` (`pocket.ts`): a YouTube link queues a `youtube` import (or answers `youtubeOff`), an https path ending in an audio extension queues a `link` import, any other link is saved as an idea. `importAttachment` takes `audio/*` media only, with the caption as the title. Both call `beats.enqueueImport`; a rate limit or job cap answers "Thori der baad".
- An attachment ends a pending which-song choice before it is handled; voice notes are still refused.
- `eventRecipient` (`whatsapp.service.ts`) is registered with `core.events.setRecipientResolver`: it reads the link with `repo.findLinkByUser` at send time and writes the text with `eventText` (`replies.ts`), so no phone or text is stored in a job. No link means the event is dropped.

## Settled decisions

| Decision | Reason |
|---|---|
| `INTEGRATION_TOKEN` keys the code HMAC | No second secret; a database dump alone can't brute-force 10^6 codes offline without it |
| GET and DELETE `/me/whatsapp` behind the verified guard | Every studio route is; an unverified artist can't link anyway |
| Settings → WhatsApp is its own section, hidden from the nav when off | `features/` can't import each other, so the card can't sit on auth's Account page |
| Strict inbound contract (unknown fields 400) | n8n is ours; a drifted workflow should fail loudly, not silently drop data |
| An AI `other` still gets the keyword parser | A model miss on `idea …` or `new …` shouldn't lose a clear command; the stub provider answers `other`, so local runs behave like keywords |
| Two exact matches are still ambiguous | Two songs can share a title; guessing would put bars in the wrong one |
| The choice stores cleaned bars, not the message | The number reply must not need the AI or the original text again |
| Start the test clock at real time | TTL counts from MongoDB's clock; a fake date in the past would expire rows mid-test |

## Read next

| For | Read |
|---|---|
| How it works, for a human | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Requirements | `docs/specs/whatsapp.md`, `docs/specs/core.md` FR-CORE-25 |
| Generated contracts and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server exec vitest run test/journeys/whatsapp.test.ts test/journeys/whatsapp.songs.test.ts src/modules/whatsapp src/config.test.ts
pnpm --filter @barz/client exec vitest run src/features/whatsapp
```
