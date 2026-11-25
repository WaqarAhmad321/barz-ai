---
status: accepted
date: 2026-11-26
---
# Single-server deploy with Docker Compose

## Context and problem

The app has four runtime parts (client static files, server, audio service, MongoDB) and must run in production cheaply.

## Decision outcome

One Linux server running `deploy/docker-compose.prod.yml`: Caddy (HTTPS, static client, reverse proxy to the API), server, audio service, MongoDB as a single-node replica set, and a backup job. The landing site deploys to Vercel. Images are built in CI.

### Consequences

- Good: one bill, one place to look, all parts on a private network.
- Bad: one machine is a single point of failure; backups and a restore runbook carry the risk.
