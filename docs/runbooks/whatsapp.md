# WhatsApp bot

How to run WAHA (the WhatsApp gateway) and n8n (the wiring) next to BARZ, per [ADR 0014](../decisions/0014-use-waha-with-n8n-as-the-whatsapp-integration-hub.md) and the [WhatsApp spec](../specs/whatsapp.md). The bot is a WhatsApp Web session on a **spare SIM**, never a personal number.

## What runs

| Part | Image | Does |
|---|---|---|
| `waha` | `devlikeapro/waha:noweb-2026.11.1` (NOWEB engine) | Holds the linked WhatsApp session and sends each incoming message to n8n |
| `n8n` | `n8nio/n8n:2.49.9` | Runs the two workflows in `n8n/workflows/` |
| `n8n-import` | same as n8n | One-shot: checks the secrets are set, imports and publishes the workflows, then exits. Safe to run again |

Both images are pinned by tag and digest. The flow: WAHA posts to n8n `waha-inbound` → n8n calls `POST /api/v1/integrations/whatsapp/messages` on BARZ with `X-Integration-Token` → n8n sends the reply (and a forward to the owner) through WAHA. BARZ posts events to n8n `barz-events` with `X-Integration-Token: <N8N_EVENTS_TOKEN>` and n8n sends the text.

Memory: about 400 MB for WAHA and 450 MB for n8n once idle (measured), so plan for 1 GB. The 1 GB demo VM cannot also run BARZ; resize it to at least 2 GB first, or run the bot on the laptop.

## Variables

Set these in `.env` (names and comments are in `.env.example` under "WhatsApp infra" and "whatsapp"): `WHATSAPP_ENABLED=true`, `INTEGRATION_TOKEN`, `WHATSAPP_BOT_NUMBER`, `WAHA_API_KEY`, `N8N_ENCRYPTION_KEY`, `OWNER_WHATSAPP_NUMBER`, `N8N_EVENTS_TOKEN`, `N8N_EVENTS_URL`, `WHATSAPP_MEDIA_ORIGIN`. `openssl rand -hex 32` for each secret. The server and n8n read the same `INTEGRATION_TOKEN`, `N8N_EVENTS_TOKEN` and `WAHA_API_KEY`.

## Development

1. In `.env`: `HOST=0.0.0.0` (n8n reaches the server through `host.docker.internal`; the default `127.0.0.1` is not reachable from a container), `N8N_EVENTS_URL=http://127.0.0.1:5678/webhook/barz-events`, `WHATSAPP_MEDIA_ORIGIN=http://127.0.0.1:3010`.
2. If a host firewall blocks containers (ufw does by default), allow Docker's network to reach the server port: `sudo ufw allow from 172.16.0.0/12 to any port 3000 proto tcp`.
3. `docker compose --profile whatsapp up -d`. Plain `docker compose up -d` does not start the bot. `n8n-import` stops with a list of the empty variables if one is missing.
4. Start the server (`pnpm dev`).
5. Open the WAHA dashboard at http://127.0.0.1:3010 (user `admin`, password = `WAHA_API_KEY`). The session `default` starts by itself. Open it, press the QR button and scan the code from the spare SIM's WhatsApp: Settings, Linked devices, Link a device. The status turns `WORKING`.
6. Open n8n at http://127.0.0.1:5678. The first visit asks for an owner account; make one (it stays in the `n8n-data` volume). Under Workflows, "BARZ WhatsApp Inbound" and "BARZ WhatsApp Events" show as published. Run `docker compose exec n8n n8n list:workflow --active=true` to check from a terminal.
7. End-to-end test: in BARZ Settings, press "Get a code", then send `link <code>` to the bot number from your phone. The reply says you are linked. Send `idea: neon rain`; it appears on the Ideas page. From a number that is not linked, send "hello": it gets the welcome and your own WhatsApp (`OWNER_WHATSAPP_NUMBER`) receives the forward.

Executions do not keep their data (successful inbound runs, and all events runs, store nothing; failed inbound runs keep it for 7 days). To debug, open the workflow, Settings, and turn on "Save successful production executions" for a while.

## Production

`deploy/docker-compose.whatsapp.yml` layers over the production file, so the base deploy is unchanged: `docker compose -f docker-compose.prod.yml -f docker-compose.whatsapp.yml up -d` (add `-f docker-compose.atlas.yml` for the demo deploy). Copy the repo's `n8n/` folder (workflows and `import.sh`) next to the compose files in `~/barz`, and add the variables above to `~/barz/.env` with `N8N_EVENTS_URL=http://n8n:5678/webhook/barz-events` and `WHATSAPP_MEDIA_ORIGIN=http://waha:3000`. Recreate the server afterwards so it reads them.

Neither service is public. The dashboards listen on the server's loopback only: open them over SSH, `ssh -L 3010:127.0.0.1:3010 -L 5678:127.0.0.1:5678 deploy@<server>`, then use the same http://127.0.0.1 addresses as in development to scan the QR and create the n8n owner account. Memory limits are 768 MB for WAHA and 1 GB for n8n; both have healthchecks (`docker compose ps`).

## Rotate tokens

Edit `.env`, then recreate: `docker compose [-f ...] --profile whatsapp up -d` (development) or the production command above, plus the server.

| Secret | Notes |
|---|---|
| `INTEGRATION_TOKEN` | Recreate n8n and the server together |
| `N8N_EVENTS_TOKEN` | Recreate n8n and the server together; events retry for a while |
| `WAHA_API_KEY` | Recreate WAHA, n8n and the server; the dashboard password changes with it |
| `N8N_ENCRYPTION_KEY` | Do not rotate: n8n refuses to start on a volume made with another key. Nothing in n8n needs keeping (the workflows are files), so if the key is lost, remove the `n8n-data` volume and start again |

## If the number is banned

WAHA is unofficial and WhatsApp can ban the number (ADR 0014). Signs: the session drops to `FAILED` or `STOPPED` and the QR will not link. Then:

1. Stop sending from that number. Get another spare SIM and register WhatsApp on it.
2. `docker compose --profile whatsapp down`, remove the `waha-sessions` volume (`docker volume rm barz-ai_waha-sessions`), start again and scan the QR with the new SIM.
3. Set `WHATSAPP_BOT_NUMBER` to the new number and recreate the server, so Settings shows it. Linked artists keep their links; they message the new number.
4. Keep the bot quiet to lower the risk: it only answers messages it receives and never sends bulk messages.
