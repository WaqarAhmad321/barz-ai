# Auth: how it works

## What it does

Auth looks after accounts. An artist signs up with an email and password, proves the email by clicking a link, signs in, and stays signed in for weeks on each device. They can see every device they're signed in on and sign any of them out, reset a forgotten password, change it, and delete the account with everything in it. Auth also tells every other part of the server who is asking, and keeps the studio closed to emails that haven't been verified.

## Who uses it

Artists, through the sign-up, sign-in, verify, reset and settings pages. The landing site links to `/sign-up`, which can carry a landing hand-off (`service`, `bars`, `bpm`) that the client keeps in `sessionStorage` and uses after onboarding. Every other server module, through the middleware core mounts in front of their routes. The client's route guard, through `GET /me` (`id`, `email`, `email_verified`, `created_at` and a `profile` summary with `artist_name`, `avatar_url`, `onboarding_completed`; the last is true once the artist name is set).

## How it works

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Auth API
  participant J as Jobs (core)
  participant M as Mail
  B->>A: POST /auth/accounts (email, password)
  A->>J: queue verify_email (or account_exists)
  A-->>B: 202 check_email
  B->>A: POST /auth/sessions (same credentials)
  A-->>B: 201 + HttpOnly cookie, email_verified false
  J->>M: send link /verify-email#token=…
  B->>A: POST /auth/email-verifications (token from #token=)
  A-->>B: 200, studio unlocked
```

1. **Sign-up** answers the same way whether or not the email is taken. A new email gets an unverified account and a link; a registered email gets a short "you already have an account" note. Both paths hash the password, so their timing matches.
2. **Sign-in** checks the password with argon2id. A wrong password and an unknown email look identical, and unknown emails still run a hash check. Repeated failures for one email are slowed by rate limits that count failures only.
3. **Sessions** are random tokens sent as an HttpOnly, Secure, SameSite=Lax cookie. The database keeps only a SHA-256 of each token, so a leaked database can't sign anyone in. On each request `load_session` finds the session and its user in one query. A session slides forward with use (30 idle days) but never lives past 90 days.
4. **Verification** happens through a link whose token sits after the `#`, so it never reaches server logs. Until the email is verified, the artist can manage their account but the studio answers 403 `email_not_verified`.
5. **Password reset** sends a 30-minute link. Using it sets the new password, signs out every device, and marks the email verified. **Changing** the password needs the current one and signs out every other device.
6. **Account deletion** needs the password. The account is disabled and signed out at once; 15 minutes later a background job waits for the artist's running jobs, then asks each module to delete the artist's data, removes their files from disk, sends a goodbye email and deletes the user.

## Data it keeps

- `users`: email, its normalised form, the password hash, verification time and status.
- `sessions`: token hash, user, device label, last use and expiry.
- `auth_tokens`: hashed one-time tokens for verification and reset, with expiry.

Sessions and tokens expire through TTL indexes and are also checked against the clock on every read. Exact fields are in [SCHEMA.md](SCHEMA.md); bounds and indexes are in [the spec](../../../docs/specs/auth.md).

## Connections

See [INTERLINKING.md](INTERLINKING.md). In short: core mounts auth's middleware and sends its email and deletion jobs; auth reads the profile summary for `GET /me` and calls every module's `delete_all_for_user` when an account goes; the client guard routes on `email_verified` and the artist name from `GET /me`.

## Key decisions

- Opaque server sessions in HttpOnly cookies, not JWTs, so sign-out is instant ([ADR 0003](../../../docs/decisions/0003-server-sessions-in-httponly-cookies.md)).
- No endpoint reveals whether an email has an account. The one leftover probe (sign up, then sign in with the same password) either creates an account in that address or emails its owner, and is rate-limited.
- Unverified artists can sign in to verify and manage the account; the studio itself needs a verified email, so AI, uploads and audio jobs are never spent by throwaway accounts and every account has a recovery address.
- argon2id at the OWASP baseline instead of the library's 64 MiB default, because one server also runs audio processing; old hashes are upgraded at sign-in.
- Deletion runs as a delayed, resumable job instead of inside the request, because it touches every module and the disk.

## Rules and limits

- Passwords: 10–128 characters, not in the 10,000 most common, not the email.
- Sessions: 30 days idle, 90 days at most, 20 per artist.
- Links: verification 24 hours, reset 30 minutes, single use, only the newest works.
- Rate limits: 20 sign-ups per IP per hour; 10 failed sign-ins per email and IP per 15 minutes; resend once a minute and 5 a day; 3 reset requests per email per hour. The full table is in the spec.

## How it is tested

Journeys `J-AUTH-01` to `J-AUTH-12` call the real endpoints in the order the client does, against a real MongoDB replica set, with the fake mailer capturing message data and a fake clock moving time for expiry and limits. They cover anonymous, owner, a second user and an unverified user. Unit tests cover the password policy, normalisation, tokens, expiry maths and cookie options. Browser journey `E2E-AUTH-01` (Playwright) signs up, reads the links from `.data/mail-e2e/`, verifies, signs out and in, resets and deletes. See [FLOWS.md](FLOWS.md).

## Where the code lives

- `e2e/tests/e2e-auth-01-*.spec.ts`: the browser journey.
- `server/src/modules/auth/`: routes, controllers, services (accounts, sessions, tokens, passwords, deletion), repositories, models, DTOs, middleware, rate-limit policies, the common-password list.
- `client/src/features/auth/`: `routes/` (sign-in, sign-up, verify-email, forgot and reset password, account and sessions settings), `components/` (`AuthFrame`, `TextField` and `PasswordField`, the resend button with its countdown, the delete-account dialog), `api/` (fetchers and the `["session", "devices"]` key), `lib/` (field-error mapping, fragment token, notice state).
- `shared/src/contracts/auth.ts`: request and response schemas.
