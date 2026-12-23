# WhatsApp bot

How to run WAHA (the WhatsApp gateway) and n8n (the wiring) next to BARZ, per [ADR 0014](../decisions/0014-use-waha-with-n8n-as-the-whatsapp-integration-hub.md) and the [WhatsApp spec](../specs/whatsapp.md). The bot is a WhatsApp Web session on a **spare SIM**, never a personal number.

## What runs

| Part | Image | Does |
|---|---|---|
| `waha` | `devlikeapro/waha:noweb-2026.11.1` (NOWEB engine) | Holds the linked WhatsApp session and sends each incoming message to n8n |
| `n8n` | `n8nio/n8n:2.49.9` | Runs the three workflows in `n8n/workflows/` |
| `n8n-import` | same as n8n | One-shot: checks the secrets are set, imports and publishes the workflows, then exits. Safe to run again |

With the `chatwoot` profile there is also a support inbox, see [Chatwoot inbox](#chatwoot-inbox).

The images are pinned by tag and digest. The flow: WAHA posts to n8n `waha-inbound` → n8n calls `POST /api/v1/integrations/whatsapp/messages` on BARZ with `X-Integration-Token` → n8n sends the reply (and a forward to the owner) through WAHA. BARZ posts events to n8n `barz-events` with `X-Integration-Token: <N8N_EVENTS_TOKEN>` and n8n sends the text.

Memory: about 400 MB for WAHA and 450 MB for n8n once idle (measured), so plan for 1 GB. The 1 GB demo VM cannot also run BARZ; resize it to at least 2 GB first, or run the bot on the laptop.

## Variables

Set these in `.env` (names and comments are in `.env.example` under "WhatsApp infra" and "whatsapp"): `WHATSAPP_ENABLED=true`, `INTEGRATION_TOKEN`, `WHATSAPP_BOT_NUMBER`, `WAHA_API_KEY`, `N8N_ENCRYPTION_KEY`, `OWNER_WHATSAPP_NUMBER`, `N8N_EVENTS_TOKEN`, `N8N_EVENTS_URL`, `WHATSAPP_MEDIA_ORIGIN`. `openssl rand -hex 32` for each secret. The server and n8n read the same `INTEGRATION_TOKEN`, `N8N_EVENTS_TOKEN` and `WAHA_API_KEY`.

## Development

1. In `.env`: `HOST=0.0.0.0` (n8n reaches the server through `host.docker.internal`; the default `127.0.0.1` is not reachable from a container), `N8N_EVENTS_URL=http://127.0.0.1:5678/webhook/barz-events`, `WHATSAPP_MEDIA_ORIGIN=http://127.0.0.1:3010`.
2. If a host firewall blocks containers (ufw does by default), allow Docker's network to reach the server port: `sudo ufw allow from 172.16.0.0/12 to any port 3000 proto tcp`.
3. `docker compose --profile whatsapp up -d`. Plain `docker compose up -d` does not start the bot. `n8n-import` stops with a list of the empty variables if one is missing.
4. Start the server (`pnpm dev`).
5. Open the WAHA dashboard at http://127.0.0.1:3010/dashboard (user `admin`, password = `WAHA_API_KEY`). The first time, the dashboard says "Server connection failed": under Workers press the pencil, paste `WAHA_API_KEY` into "API Key" and save. The session `default` starts by itself. In its row press the first button (an arrow into a door) to open the QR, and scan the code from the spare SIM's WhatsApp: Settings, Linked devices, Link a device. The status turns `WORKING`. WAHA gives up about two and a half minutes after an unscanned QR and the status turns `FAILED`: press the restart button (circular arrow) in the session's row, then open the QR again.
6. Open n8n at http://127.0.0.1:5678. The first visit asks for an owner account; make one (it stays in the `n8n-data` volume). Under Workflows, "BARZ WhatsApp Inbound" and "BARZ WhatsApp Events" show as published. Run `docker compose exec n8n n8n list:workflow --active=true` to check from a terminal.
7. End-to-end test: in BARZ Settings, press "Get a code", then send `link <code>` to the bot number from your phone. The reply says you are linked. Send `idea: neon rain`; it appears on the Ideas page. From a number that is not linked, send "hello": it gets the welcome and your own WhatsApp (`OWNER_WHATSAPP_NUMBER`) receives the forward.

Executions do not keep their data (successful inbound runs, and all events runs, store nothing; failed inbound runs keep it for 7 days). To debug, open the workflow, Settings, and turn on "Save successful production executions" for a while.

## Chatwoot inbox

Optional, laptop only ([ADR 0017](../decisions/0017-use-chatwoot-as-the-whatsapp-inbox.md)). Every WhatsApp chat shows in one inbox with the bot's replies, and a person can answer from there.

| Part | Image | Does |
|---|---|---|
| `chatwoot` | `chatwoot/chatwoot:v4.21.0-ce` | The inbox, on http://127.0.0.1:3090 |
| `chatwoot-worker` | same | Background jobs, including the webhook to n8n |
| `chatwoot-setup` | same | One-shot: prepares the database, then `chatwoot/setup.rb` creates the admin, the `WhatsApp` inbox, the labels and the bot. Safe to run again |
| `chatwoot-postgres`, `chatwoot-redis` | `pgvector/pgvector:pg16`, `redis:7-alpine` | Its own data, no published ports |

### How it behaves

- A stranger's chat is labelled `lead`, a linked artist's `artist`. When a lead links their number, the label changes to `artist`.
- A customer can ask for a person: `agent`, `human`, or a sentence like `mujhe agent se baat karni hai`. The chat gets the label `human`, a private note mentions the team, the customer is told someone will answer, and the bot goes silent. The note mentions Chatwoot user 1.
- An agent's reply goes out on WhatsApp and adds the label `human`. While a chat has that label or an assignee, the bot is silent in it, link codes included. Press Resolve to hand it back: the next message clears the label and the assignee, and the bot answers.
- Messages typed on the bot's own phone do not show. Attachments show as a placeholder, and an agent's attachment is not sent; a private note says so. A private note also appears when WhatsApp refuses a reply.
- With Chatwoot on, `OWNER_WHATSAPP_NUMBER` may stay empty: strangers are in the inbox, and nothing is forwarded.

### Start it

1. Fill the "Chatwoot" block of `.env` (names and rules are in `.env.example`). The tokens are values you choose; the setup gives them to Chatwoot and n8n reads the same ones, so there is nothing to copy.
2. `docker compose --profile whatsapp --profile chatwoot up -d`. The first start takes about a minute.
3. Sign in at http://127.0.0.1:3090 with `CHATWOOT_ADMIN_EMAIL` and `CHATWOOT_ADMIN_PASSWORD`. Sign-up is off; add people under Settings, Agents.

The chats are under Conversations, tab "Unassigned" or "All"; "Mine" is empty until one is assigned.

### Test it without a phone

`n8n/journeys/chatwoot.ts` plays WAHA: it posts WAHA's webhooks to n8n, answers as an agent and records what would go out. It uses fictional +1 202 555 01xx numbers and deletes its chats afterwards. It also unlinks the artist it logs in as, so give it a test account that has no WhatsApp number linked. With the stack and a BARZ server up and the variables exported:

```bash
docker compose stop waha
docker run --rm --network barz-ai_default --network-alias waha \
  --add-host host.docker.internal:host-gateway -v "${PWD}/n8n/journeys:/journeys:ro" \
  -e CHATWOOT_API_TOKEN -e CHATWOOT_WEBHOOK_TOKEN -e N8N_EVENTS_TOKEN -e BARZ_EMAIL -e BARZ_PASSWORD \
  -e BARZ_URL=http://host.docker.internal:3000 -e BARZ_ORIGIN=http://localhost:5173 \
  node:24-slim node /journeys/chatwoot.ts
docker compose start waha
```

### Memory, and why it is not in production

Measured idle after the journey: 433 MB for the web app, 563 MB for the worker, 101 MB for Postgres and 10 MB for Redis, about 1.1 GB. The caps add up to 2.7 GB, and the one-shot setup may use another 1 GB while it runs. With WAHA (448 MB) and n8n (440 MB) the whole bot is about 2 GB. The shared production server has about 3 GB free and a stem split needs about 2.5 GB of it, so Chatwoot would need a bigger or a separate server. There is no production overlay.

## Production

`deploy/docker-compose.whatsapp.yml` layers over the production file, so the base deploy is unchanged: `docker compose -f docker-compose.prod.yml -f docker-compose.whatsapp.yml up -d` (add `-f docker-compose.atlas.yml` for the demo deploy). Copy the repo's `n8n/` folder (workflows and `import.sh`) next to the compose files in `~/barz`, and add the variables above to `~/barz/.env` with `N8N_EVENTS_URL=http://n8n:5678/webhook/barz-events` and `WHATSAPP_MEDIA_ORIGIN=http://waha:3000`. Recreate the server afterwards so it reads them.

Neither service is public. The dashboards listen on the server's loopback only: open them over SSH, `ssh -L 3010:127.0.0.1:3010 -L 5678:127.0.0.1:5678 deploy@<server>`, then use the same http://127.0.0.1 addresses as in development to scan the QR and create the n8n owner account. Memory limits are 768 MB for WAHA and 1 GB for n8n; both have healthchecks (`docker compose ps`). `WAHA_PORT` and `N8N_PORT` in `.env` move the loopback ports when another app on the server already uses them.

### Dokploy server

For the shared server in [deploy.md](deploy.md), section 16. The bot adds about 0.9 GB of memory in use (1.8 GB at its caps) and 3.5 GB of images, so check `free -m` first: with a stem split running, BARZ alone can already reach about 7 GB of the server's 8.

1. On the server, check the loopback ports are free: `ss -ltn | grep -E ':(3010|5678) '` prints nothing. `/opt/barz/n8n` must exist (deploy.md, section 16, step 1).
2. Write the settings, with the bot's spare SIM first and the owner's own number second. Local numbers are fine:

   ```bash
   cd /opt/barz
   ./setup-dokploy.sh whatsapp 03XXXXXXXXX 03XXXXXXXXX --youtube off
   ```

   It generates the secrets that are missing and keeps the ones that exist, so it is safe to rerun (for a new number, or `--youtube on`). Without `--youtube` the current choice stays. YouTube often refuses downloads from data-centre addresses, so try one link after turning it on.
3. Start the bot and restart the server with the new settings:

   ```bash
   docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml -f docker-compose.whatsapp.yml up -d
   docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml -f docker-compose.whatsapp.yml ps
   ```

   `waha` and `n8n` turn healthy within a minute, and `n8n-import` exits with 0. From now on use these three files for every BARZ command on the server.
4. From your own machine, open the tunnel and leave it running: `ssh -L 3010:127.0.0.1:3010 -L 5678:127.0.0.1:5678 root@<server>`.
5. Link the SIM **[OWNER]**: open http://127.0.0.1:3010/dashboard (user `admin`, password `WAHA_API_KEY` from `/opt/barz/.env`), give the dashboard the same key under Workers, pencil, "API Key", then in the row of the session `default` (status `SCAN_QR_CODE`) press the first button for the QR, and scan it on the spare SIM's phone under WhatsApp, Settings, Linked devices, Link a device. The status turns `WORKING`.
6. Open http://127.0.0.1:5678 and create the n8n owner account.
7. Run the end-to-end test from "Development", step 7.

To turn the bot off, set `WHATSAPP_ENABLED=false` in `.env`, stop it with `docker compose` and the three files, `stop waha n8n`, then run `up -d server`.

## Rotate tokens

Edit `.env`, then recreate: `docker compose [-f ...] --profile whatsapp up -d` (development) or the production command above, plus the server.

| Secret | Notes |
|---|---|
| `INTEGRATION_TOKEN` | Recreate n8n and the server together |
| `N8N_EVENTS_TOKEN` | Recreate n8n and the server together; events retry for a while |
| `WAHA_API_KEY` | Recreate WAHA, n8n and the server; the dashboard password changes with it |
| `CHATWOOT_API_TOKEN`, `CHATWOOT_BOT_TOKEN`, `CHATWOOT_INBOX_IDENTIFIER`, `CHATWOOT_WEBHOOK_TOKEN`, `CHATWOOT_ADMIN_PASSWORD` | Run the `up -d` with both profiles again: the setup writes the new values and n8n is recreated |
| `CHATWOOT_DB_PASSWORD` | Do not change it alone: Postgres keeps the password it was created with |
| `N8N_ENCRYPTION_KEY` | Do not rotate: n8n refuses to start on a volume made with another key. Nothing in n8n needs keeping (the workflows are files), so if the key is lost, remove the `n8n-data` volume and start again |

## If the number is banned

WAHA is unofficial and WhatsApp can ban the number (ADR 0014). Signs: the session drops to `FAILED` or `STOPPED` and the QR will not link. Then:

1. Stop sending from that number. Get another spare SIM and register WhatsApp on it.
2. `docker compose --profile whatsapp down`, remove the `waha-sessions` volume (`docker volume rm barz-ai_waha-sessions`), start again and scan the QR with the new SIM.
3. Set `WHATSAPP_BOT_NUMBER` to the new number and recreate the server, so Settings shows it. Linked artists keep their links; they message the new number.
4. Keep the bot quiet to lower the risk: it only answers messages it receives and never sends bulk messages.
