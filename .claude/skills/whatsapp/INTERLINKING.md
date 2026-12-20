# WhatsApp: edges to other modules

## WhatsApp calls

- ideas `createIdea(user_id, { text, links, source: "whatsapp" })`, `countForUser`, `listRecent(user_id, { limit: 9 })`.
- songs `listForDashboard(user_id, { limit })` → the `list` reply (9), the titles for the AI (50) and the not-found list (5).
- songs `createSong(user_id, { title, section? })` → `new_song`; `findSongsByTitle(user_id, query)` and `appendSection(user_id, song_id, { type: "verse", label: "WhatsApp", bars }, "whatsapp")` → `add_to_song` and the choice.
- ai `parsePocketMessage(user_id, text, titles)` → one intent; every `AppError` means "use keywords".
- core `limits.check/hit` (`whatsapp_inbound` 20/min per phone, `whatsapp_wrong_code` 10/h per phone), `core.rateLimit` (`whatsapp_link_code` 5/h per user), `withTransaction`, `clock`, `logger`.
- beats `enqueueImport(user_id, { source, url, title?, filename?, notify: "whatsapp" })` (FR-WA-17); `YoutubeImportOffError` becomes the YouTube-off reply and 429 the "Thori der baad" reply.
- core `events.setRecipientResolver` → `eventRecipient` supplies the phone and text for `beat_imported` and `beat_import_failed` when the job runs (§6.2).
- auth `registerUserDataDeleter(core, "whatsapp", unlink)` → the account-deletion cascade.

## Calls into whatsapp

- n8n → `POST /api/v1/integrations/whatsapp/messages` with `X-Integration-Token` (body `whatsappInboundMessage`, answer `whatsappReply`).
- core `app.ts` → mounts `createIntegrationsRouter(..., modules.integrations)`; `modules/index.ts` gets `{ router, integrations }` from `createWhatsappModule(core)`.
- auth account deletion → `unlink(user_id)` (link, codes, the phone's conversation).
- client settings layout → `whatsappStatusQuery` to show the WhatsApp nav item only when `enabled`.
