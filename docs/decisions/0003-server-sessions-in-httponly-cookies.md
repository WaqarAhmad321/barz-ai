---
status: accepted
date: 2026-11-26
---
# Server-side sessions in HttpOnly cookies

## Context and problem

The web client needs sign-in that survives reloads, can be revoked, and cannot be stolen by injected scripts.

## Considered options

- JWT access and refresh tokens.
- Opaque session tokens stored hashed in MongoDB, sent as an HttpOnly cookie.

## Decision outcome

Opaque random session tokens in an HttpOnly, Secure, SameSite=Lax cookie; MongoDB stores only a SHA-256 hash with a TTL index. State-changing requests must carry an allowed `Origin`. Passwords use argon2id.

### Consequences

- Good: log-out and "sign out everywhere" are instant; nothing secret reaches JavaScript.
- Bad: one database read per request (indexed, cheap).
