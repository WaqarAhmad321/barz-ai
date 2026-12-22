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
  M -->|reply, forward_to_owner, sender| N
  N -->|send text| W
  N <-->|messages, labels, agent replies| C[Chatwoot inbox, optional]
  M -->|createIdea, listRecent| I[ideas]
  M -->|listForDashboard| S[songs]
  M -->|enqueueImport| BT[beats]
  BT -->|core events: beat_imported, beat_import_failed| M
  M -->|event with phone and text| N
  B[Artist browser] -->|/me/whatsapp, link-codes| M
```

## Linking a number

1. Settings → WhatsApp → "Get a code": `POST /me/whatsapp/link-codes` stores the HMAC of a random 6-digit code for 10 minutes and returns the code and the bot number.
2. The artist sends `link 123456` (the "Open WhatsApp" button types it in). n8n posts it to BARZ.
3. BARZ normalises the sender to E.164, finds the code by its hash, and in one transaction deletes the code, creates the link and deletes any lead for that phone.
4. The Settings page polls `GET /me/whatsapp` every 3 seconds while the code shows and flips to "connected" with the masked number.

## A message from a linked artist

A pending "which song?" is answered first: if the phone has one and the message is a listed number, the bars go into that song. Otherwise the AI parser reads the message, with the artist's recent song titles, and returns one intent (`save_idea`, `new_song`, `add_to_song`, `list_songs`, `list_ideas`, `beat_link`, `help`, `other`); simple commands skip it, and when it is off, over budget or confused the keyword parser answers instead. A handler map runs one function per intent and returns the reply text. New songs and added bars go through songs' own functions, so a WhatsApp import is undoable from the studio like any other change (`before_import` version).

## Files

| File | Job |
|---|---|
| `whatsapp.routes.ts` | Web routes and the integration route |
| `whatsapp.service.ts` | Linking, status, unlink, the inbound pipeline |
| `pocket.ts` | Intent resolution, the handler map and beat imports from links and attachments |
| `keywords.ts`, `bars.ts`, `link-code.ts`, `phone.ts`, `replies.ts` | Pure logic: keyword parser, bar splitting and cleaning, choice numbers, codes, phone spelling and masking, reply texts |
| `whatsapp.repository.ts`, `whatsapp.model.ts` | The five collections |
| `core/http/integration-token.ts` | The token guard and the integrations router |
| `client/src/features/whatsapp/` | The Settings → WhatsApp page and card |
