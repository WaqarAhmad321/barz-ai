---
name: auth
description: BARZ AI accounts and sessions. Sign up without account enumeration, email verification links and resend cooldown, sign in with brute-force limits, sign out, session list and revoke, sign out everywhere, sliding and absolute session expiry, password reset and change, account deletion with the cross-module cascade job, GET /me, and the session middleware (load_session, require_user, require_verified_user) that core mounts. Use when touching any file under the paths below.
paths:
  - "server/src/modules/auth/**"
  - "client/src/features/auth/**"
  - "shared/src/contracts/auth.ts"
  - "server/test/journeys/auth.*.test.ts"
  - "e2e/tests/e2e-auth-*.spec.ts"
---

# Auth

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/auth.md`.

## Invariants

- Only SHA-256 hashes of session, verify and reset tokens are stored; lookups are by hash. Raw tokens exist only in the cookie and the email link.
- A one-time token is consumed by one `findOneAndDelete` on hash, purpose and `expires_at > now`. Issuing a token deletes older ones of the same purpose.
- Sign-up, sign-in and reset requests answer the same for known and unknown emails and do comparable work: both sign-up paths hash the password; an unknown sign-in verifies a dummy hash.
- Sign-up never creates a session and never changes an existing account.
- Sign-in and password change always mint a new token; an existing cookie is never upgraded.
- Password change, reset and account deletion end sessions in the same transaction as the change.
- Cookie attributes come from one helper (`session_cookie_options(config)`) used for both setting and clearing.
- Email-keyed rate limits read the email from the Zod-parsed body and key on the SHA-256 of `email_normalized`.
- `load_session` resolves session and user in one aggregation; a `deleting` user's session is treated as absent.
- Every route outside auth and health sits behind `require_verified_user`, mounted once by core. Auth's own signed-in routes use `require_user`.
- Passwords are NFKC-normalised, never trimmed, 10–128 code points, checked against the common-password list.
- Account deletion runs as the `delete_account` job, 15 minutes after the request, waits for the user's running jobs, and calls the module cascades in a fixed order; every step is idempotent.
- No email address sits in a job payload; `account_deleted` reads the address from the user record before deleting it.
- `GET /me` returns `id, email, email_verified, created_at, profile { artist_name, avatar_url, onboarding_completed }`; sign-out is `DELETE /auth/sessions/current`; reset links last 30 minutes, verify links 24 hours.
- Logs carry `user_id` only: never emails, tokens, cookies, session ids or user agents.
- The demo account's password is random per seed run and lives only in `.data/demo-credentials.txt`; the seed refuses production.
- Client forms use react-hook-form with `zodResolver` on the shared contracts; server `errors` map onto inputs with `applyFieldErrors`, other failures show above the button. Mutations that show errors inline set `meta.errorsShownInline`.
- `/verify-email` and `/reset-password` read `#token=` into state, strip it with a replace navigation, and spend it once; a token page never creates a session.
- After sign-in the client calls `handleSignedIn` (sets the session query, clears other users' draft copies) and navigates to `safeNextPath(next)`; the guard decides onboarding or verify.
- Delete account, sign out everywhere and the current device's Sign out end with the local cache cleared and a replace navigation to `/sign-in` (a `notice` in location state shows "Your account is being deleted" or "Password changed").
- Journeys sign in through the real loader with `buildAuthTestApp()` (`buildTestApp({ sessions: "auth" })`); `createUser()` exists only with the harness loader.

## Settled decisions

| Decision | Why |
|---|---|
| Sign-up answers 202 for every email; the client then signs in | Each endpoint answers the same for known and unknown emails |
| `account_exists` notice for a registered email, at most 3 per hour | The real owner learns of the attempt; no mail bombing |
| Unverified artists can sign in, but the studio needs a verified email | One rule for server and client guard; paid and heavy work is never spent by throwaway accounts |
| Verifying never signs anyone in; reset never signs in | The token alone decides; sign-in stays one code path |
| Reset marks the email verified and signs everyone out | Inbox control is proven; a squatted address is recovered |
| argon2id m=19456 KiB, t=2, p=1, `needsRehash` on sign-in | OWASP baseline on a server shared with audio DSP; upgrades over time |
| Idle 30 days, absolute 90 days, touch at most hourly | Studio sessions last; one write per hour, not per request |
| At most 20 sessions per user | Bounded list and table |
| Login limits count failures only, high per-IP caps | Labs and carriers share IPs |
| Deletion delayed 15 minutes | Outlasts the 10-minute upload timeout, so nothing lands after the cascade |
| Cookie `__Host-barz_session` from `APP_ORIGIN` scheme | Strongest cookie scoping; can't be lost to proxy misconfiguration |
| `bowser` for device labels | MIT; `ua-parser-js` 2.x is AGPL |

## Read next

| Need | File |
|---|---|
| Requirements, API, limits, journeys | `docs/specs/auth.md` |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Pipeline, rate-limit store, email jobs | `docs/specs/core.md`, `.claude/skills/core/SKILL.md` |
| Client guard and session lifecycle | `docs/specs/client.md` FR-UI-03, FR-UI-04 |
| Decision | `docs/decisions/0003-server-sessions-in-httponly-cookies.md` |
| Generated API and schema | `CONTRACTS.md`, `SCHEMA.md` (`pnpm gen:docs`) |

## Verify

```bash
pnpm --filter @barz/server test auth          # J-AUTH-* journeys and auth unit tests
pnpm --filter @barz/client test features/auth # forms, verify page, session screens
pnpm e2e --grep E2E-AUTH                      # browser journey on the running stack
pnpm check                                    # everything, before done
```
