# WhatsApp: how it works

## What it is and who uses it

A pocket inbox on the artist's phone. The artist links their WhatsApp number once from Settings, then sends the BARZ bot short commands (`idea …`, `list`, `ideas`, `help`). A stranger who writes to the bot gets a welcome with a sign-up link, and the owner gets the message forwarded so he can answer personally.

## The picture

```mermaid
flowchart LR
  P[Phone] -->|WhatsApp| W[WAHA]
  W -->|webhook| N[n8n]
  N -->|POST /integrations/whatsapp/messages + X-Integration-Token| G[core token guard]
  G --> M[whatsapp module]
  M -->|reply, forward_to_owner| N
  N -->|send text| W
  M -->|createIdea, listRecent| I[ideas]
  M -->|listForDashboard| S[songs]
  B[Artist browser] -->|/me/whatsapp, link-codes| M
```

## Linking a number

1. Settings → WhatsApp → "Get a code": `POST /me/whatsapp/link-codes` stores the HMAC of a random 6-digit code for 10 minutes and returns the code and the bot number.
2. The artist sends `link 123456` (the "Open WhatsApp" button types it in). n8n posts it to BARZ.
3. BARZ normalises the sender to E.164, finds the code by its hash, and in one transaction deletes the code, creates the link and deletes any lead for that phone.
4. The Settings page polls `GET /me/whatsapp` every 3 seconds while the code shows and flips to "connected" with the masked number.

## A message from a linked artist

The keyword parser turns the text into one intent (`save_idea`, `list_songs`, `list_ideas`, `help`, `other`, plus `new_song`, `add_to_song`, `beat_link` that later slices build). A handler map runs one function per intent and returns the reply text. The same intent shape will come from the AI parser, so one dispatcher serves both.

## Files

| File | Job |
|---|---|
| `whatsapp.routes.ts` | Web routes and the integration route |
| `whatsapp.service.ts` | Linking, status, unlink, the inbound pipeline |
| `pocket.ts` | Intent resolution and the handler map |
| `keywords.ts`, `link-code.ts`, `phone.ts`, `replies.ts` | Pure logic: parser, codes, phone spelling and masking, reply texts |
| `whatsapp.repository.ts`, `whatsapp.model.ts` | The five collections |
| `core/http/integration-token.ts` | The token guard and the integrations router |
| `client/src/features/whatsapp/` | The Settings → WhatsApp page and card |
