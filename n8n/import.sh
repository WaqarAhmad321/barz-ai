#!/bin/sh
# Runs before n8n starts (docker compose service n8n-import). Refuses to start the stack with an
# empty secret, then imports and publishes every workflow in /n8n/workflows. Safe to run again:
# a workflow keeps its id, so the import updates it in place.
set -eu

missing=""
for name in N8N_ENCRYPTION_KEY INTEGRATION_TOKEN WAHA_API_KEY OWNER_WHATSAPP_NUMBER N8N_EVENTS_TOKEN BARZ_URL; do
  eval "value=\${$name:-}"
  [ -n "$value" ] || missing="$missing $name"
done
if [ -n "$missing" ]; then
  echo "n8n-import: set these in .env first (see .env.example):$missing" >&2
  exit 1
fi

n8n import:workflow --separate --input=/n8n/workflows
for id in $(n8n list:workflow --onlyId); do
  n8n publish:workflow --id="$id"
done
