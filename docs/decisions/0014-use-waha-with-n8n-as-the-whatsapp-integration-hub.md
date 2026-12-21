---
status: accepted
date: 2026-12-20
---
# Use WAHA (unofficial, QR-linked WhatsApp) with n8n as the integration hub

## Context and problem

Artists want to save an idea, start a song or send a beat from WhatsApp while out, and strangers should be able to message the BARZ number and reach the owner. This is a semester project with no company behind it, so the setup must cost nothing, run on one machine and be demonstrable live. The logic must stay testable with fakes, under the project's rules.

## Considered options

- Meta WhatsApp Cloud API: official and stable, but it needs a verified Meta business, message templates for anything outside the 24-hour window and a public webhook. Approval takes time a semester does not have.
- Twilio WhatsApp sandbox: quick to start, but every user must first send a join phrase to a shared number, and the sandbox is not a product.
- WAHA (WhatsApp HTTP API, NOWEB engine) linked by QR code to a spare SIM: free, works in minutes, any number, but unofficial.
- Put the gateway calls straight into the BARZ server instead of n8n: fewer parts, but the owner wants the wiring visible and editable, and the forward-to-owner and event delivery are exactly what n8n is for.

## Decision outcome

WAHA as the gateway on a spare SIM, and n8n as the integration hub, both self-hosted in Docker next to BARZ. n8n receives WAHA's webhook, calls one token-protected BARZ endpoint, and sends back the reply and any forward to the owner. BARZ sends its own events (a beat imported or failed) to n8n. All product logic (who the sender is, intent parsing, song, idea and beat changes) stays in the BARZ server. The workflows are JSON files in the repo, imported at startup.

### Consequences

- Good: no business verification, no per-message cost, a live demo with the owner's own phone, and the logic tested with fakes at the process edge (tests never call WAHA, n8n or Claude).
- Bad: WAHA is not endorsed by WhatsApp and breaks its terms; the number can be banned. The bot runs only on a spare SIM, never a personal number, and the runbook says what to do after a ban. Moving to the Cloud API later changes only n8n and the sender id format, not BARZ.
- Bad: WAHA and n8n add about 450 MB of memory (about 150 MB and 300 MB), so the stack does not fit on the 1 GB VM next to BARZ until it is resized; until then it runs on the owner's laptop.
- Bad: one more integration token in each direction, kept in environment variables and never logged.
- Bad: YouTube import is legally grey, so it ships behind a config switch and every import reply carries a rights note.
