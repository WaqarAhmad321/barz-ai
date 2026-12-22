---
status: accepted
date: 2026-12-22
---
# Use Chatwoot as the WhatsApp inbox, wired by n8n

## Context and problem

The bot answers linked artists well, but a stranger's message was only forwarded to the owner's own WhatsApp. There was no history, no way to answer as BARZ, and no way to stop the bot while a person talks. The inbox must be free, run on one machine, and work next to WAHA and n8n ([0014](0014-use-waha-with-n8n-as-the-whatsapp-integration-hub.md)).

## Considered options

- Chatwoot, mirrored by WAHA's built-in Chatwoot app: in the free image, with media and delivery ticks. It writes to Chatwoot from its own Redis queue, separately from the bot, so n8n can't be sure the conversation exists when it checks for a takeover or sets a label. It also only runs with a linked number, so nothing could be tested without a phone.
- Chatwoot, mirrored by n8n through an API-channel inbox: one flow per message, in a fixed order (show it, check for a takeover, then run the bot). Every step can be tested with a fake WAHA. Text only, unless more steps are added.
- An inbox page inside BARZ: no new service, but it means building and maintaining a support tool.

## Decision outcome

Chatwoot community edition with an API-channel inbox, wired by n8n. The takeover check has to run before the bot answers, and the whole path has to be testable without a phone; both matter more here than media mirroring. BARZ gains one field: its answer says whether the sender is an artist or a stranger, which becomes the label.

- A conversation is taken over while it has an assignee or the `human` label. An agent's reply sets that label. The first message after a resolve clears both, so the bot is back.
- Bot messages are written with the bot's own token. Only messages written by a user account go out to WhatsApp, so a bot message can't loop back.
- Both webhooks drop an id they have already handled.

### Consequences

- Good: every chat and reply is in one place, a person can take over, and the path is covered by a journey that needs no number.
- Good: it is optional. With no Chatwoot token set, the workflows behave as before.
- Bad: about 1.1 GB more memory and 1.6 GB of images, so it does not fit on the shared production server today. It runs on the laptop only; there is no production overlay.
- Bad: attachments show as a placeholder such as `[audio: beat.mp3]`, and an agent's attachment is not sent. Messages typed on the bot's own phone do not show.
- Bad: Chatwoot blocks webhooks to private addresses by default. That guard is turned off so it can reach n8n, which is acceptable while only the team can sign in.
- If Chatwoot is down the bot keeps answering, even in a chat a person had taken over.
