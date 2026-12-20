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

n8n posts every inbound WhatsApp message to one endpoint; BARZ decides who sent it, what they want and what to answer, and n8n sends the answer back. WAHA and n8n hold no product logic. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour spec: `docs/specs/whatsapp.md`. Decision: `docs/decisions/0014-*.md`.

## Built so far

Linking (FR-WA-01..04), the endpoint (FR-WA-05..07), leads (FR-WA-08), the keyword router (FR-WA-09, FR-WA-11) with `save_idea`, `list_songs`, `list_ideas`, `help`, `other`, the voice-note reply (rule 10), privacy (FR-WA-19), the deletion cascade (FR-WA-20) and the Settings page. Not built: AI parsing (FR-WA-10), new song and add to song (FR-WA-13..15), beat import and the event pipe (FR-WA-17, §6.2). Until then `new …`, `add …`, `beat …` and non-voice attachments answer the unknown text plus help.

## Invariants

- The integration route is mounted by core under `/api/v1/integrations` before CORS, the Origin check, the session loader and the general limiter. `requireIntegrationToken` answers 503 `integration_unavailable` when WhatsApp is off, 401 `invalid_integration_token` otherwise unless the SHA-256 of the header equals the SHA-256 of `INTEGRATION_TOKEN` (`timingSafeEqual`). A session cookie never opens it; the token never opens a session route.
- Inbound order: contract parse (400) → `normalisePhone` (400 `invalid_sender`) → per-phone limit 20/min (429) → claim `message_id` in `whatsapp_processed_messages` (redelivery answers `{ reply: null, forward_to_owner: null }`) → link lookup by phone → stranger or artist path. A crash after the claim loses that message (spec rule 5).
- Every artist action uses the link's `user_id`, never anything from the message; other modules are reached only through `ideasModule(core)` and `songsModule(core)`.
- Codes: 6 digits, stored only as HMAC-SHA256 keyed with `INTEGRATION_TOKEN`, one per user (upsert on `user_id`), 10 minutes, deleted by `findOneAndDelete` inside the linking transaction, so a code works once. A refused link (phone or user already linked) throws inside the transaction to roll the code back.
- Wrong codes: `whatsapp_wrong_code` policy, 10 an hour per phone, checked with `limits.check` and counted with `limits.hit`; past it the reply is "too many tries" with 200.
- Leads: `touchLead` upserts and `$inc`s; `claimGreeting` is one conditional update, so exactly one message per 24 hours gets the greeting. A `link <code>` attempt is never a lead and never forwarded (the forward would carry the code). Linking deletes the phone's lead.
- Logs carry `message_id`, the masked phone, `outcome` and `intent` only. No text, code, URL, file name or full phone.
- Replies go through `fitMessage` (1,000 code points); the owner forward through `leadForward` (full number, "[attachment]" for media, 1,000 code points).
- TTL indexes: codes and conversations on `expires_at`, processed ids 24 h on `created_at`. Expiry is still checked in the query (`expires_at > now`), because the TTL monitor runs about once a minute.

## Seams for the next slices

- **AI parsing (FR-WA-10):** `resolveIntent(ctx, text)` in `pocket.ts`. Call `ai.parsePocketMessage(user_id, text, titles)` there, validated with `pocketIntent` from `shared/src/contracts/whatsapp.ts`, and fall back to `parseKeywordCommand(text)`; skip the AI for `help`, `list`/`songs`, `ideas`.
- **New song, add to song (FR-WA-13, 14):** replace the `new_song` and `add_to_song` entries of `handlers` in `createPocketHandlers` (`pocket.ts`). Bars arrive uncapped; cut to `POCKET_BARS_MAX` and say so. Add the commands to `HELP_TEXT` in `replies.ts`.
- **Which song? (FR-WA-15):** `whatsapp_conversations` exists (model, migration, deleted on unlink and account deletion). Check it in `answerArtist` (`whatsapp.service.ts`) before `resolveIntent`.
- **Beats (FR-WA-17):** the `beat_link` handler entry, and the non-voice media branch of `answerArtist`. The events pipe (§6.2) reads the phone from `whatsapp_links` via `repo.findLinkByUser`.

## Settled decisions

| Decision | Reason |
|---|---|
| `INTEGRATION_TOKEN` keys the code HMAC | No second secret; a database dump alone can't brute-force 10^6 codes offline without it |
| GET and DELETE `/me/whatsapp` behind the verified guard | Every studio route is; an unverified artist can't link anyway |
| Settings → WhatsApp is its own section, hidden from the nav when off | `features/` can't import each other, so the card can't sit on auth's Account page |
| Strict inbound contract (unknown fields 400) | n8n is ours; a drifted workflow should fail loudly, not silently drop data |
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
pnpm --filter @barz/server exec vitest run test/journeys/whatsapp.test.ts src/modules/whatsapp src/config.test.ts
pnpm --filter @barz/client exec vitest run src/features/whatsapp
```
