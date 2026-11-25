---
status: accepted
date: 2026-11-26
---
# pnpm monorepo with shared Zod contracts

## Context and problem

Client and server must agree on every request and response shape, and parallel lanes must not collide.

## Decision outcome

One pnpm workspace: `client/`, `server/`, `shared/`, `landing/`, `e2e/`, plus `audio/` (uv). `shared/src/contracts/` holds every API shape as Zod schemas; the server validates with them, the client parses responses with them, and `docs/api/openapi.yaml` is generated from them.

### Consequences

- Good: one source for every contract; a shape change breaks the type check on both sides.
- Bad: `shared` must stay free of Node-only and browser-only code.
