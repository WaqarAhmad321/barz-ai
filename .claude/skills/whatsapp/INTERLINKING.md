# WhatsApp: edges to other modules

## WhatsApp calls

- ideas `createIdea(user_id, { text, links, source: "whatsapp" })`, `countForUser`, `listRecent(user_id, { limit: 9 })`.
- songs `listForDashboard(user_id, { limit: 9 })` → the `list` reply.
- core `limits.check/hit` (`whatsapp_inbound` 20/min per phone, `whatsapp_wrong_code` 10/h per phone), `core.rateLimit` (`whatsapp_link_code` 5/h per user), `withTransaction`, `clock`, `logger`.
- auth `registerUserDataDeleter(core, "whatsapp", unlink)` → the account-deletion cascade.

## Calls into whatsapp

- n8n → `POST /api/v1/integrations/whatsapp/messages` with `X-Integration-Token` (body `whatsappInboundMessage`, answer `whatsappReply`).
- core `app.ts` → mounts `createIntegrationsRouter(..., modules.integrations)`; `modules/index.ts` gets `{ router, integrations }` from `createWhatsappModule(core)`.
- auth account deletion → `unlink(user_id)` (link, codes, the phone's conversation).
- client settings layout → `whatsappStatusQuery` to show the WhatsApp nav item only when `enabled`.

## Planned (later slices)

- ai `parsePocketMessage` (FR-WA-10), songs `createSong`, `findSongsByTitle`, `appendSection` (FR-WA-13, 14), beats `enqueueImport` and core `send_integration_event` (FR-WA-17, §6.2).
