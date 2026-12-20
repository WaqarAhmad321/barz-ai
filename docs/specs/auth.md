# Auth

## 1. Purpose and scope

Auth lets an artist create an account, prove their email, sign in and out, see and end their sessions, reset or change their password, and delete their account with everything in it. It provides the session middleware every other module relies on, including the rule that the studio is open only to verified emails. It covers PRD §5 A and §8 (user accounts: registration and login), the overview's journey step 1 ("sign up, verify email, set up the artist profile"), and follows ADR 0003 (opaque server sessions in HttpOnly cookies, argon2id).

Out of scope: changing the account email, social sign-in, two-factor authentication and admin tools; none are in the PRD's MVP. The artist profile belongs to profile.

## 2. Requirements

**FR-AUTH-01 Sign up.** An artist creates an account with an email and password and is sent a verification link; the answer is the same whether or not the email already has an account. (PRD §5 A, §6 step 1)
- Given a new email and a valid password, then 202 `{ "status": "check_email" }`, an unverified account exists and a `verify_email` message is queued. No session is created; the client signs in next (FR-AUTH-04).
- Given an email that already has an active account (in any letter case), then the same 202 body and headers, the account is untouched, and an `account_exists` message (sign-in and reset links, no token) is queued, at most 3 per address per hour.
- Given an email whose account is being deleted, then the same 202 and nothing is queued.
- Given a password under 10 or over 128 characters, in the common-password list, or equal to the email or its local part, then 400 `validation_failed` with `errors.password`.
- Given two sign-ups with the same new email at the same moment, then one creates the account and the other is handled as an existing email (unique index), never 500.
- Given both paths, then both hash the password and queue at most one message, so their timing is comparable.
- Given 20 sign-ups from one IP within an hour, then the 21st is 429 `rate_limited`.

**FR-AUTH-02 Verify email.** Opening the link proves the artist owns the address. (PRD §5 A)
- Given a valid, unused, unexpired token, when posted, then 200 `{ "email_verified": true }`, the account's `email_verified_at` is set and the token is gone.
- Given the same token again, an expired token (24 h) or an unknown token, then 400 `token_invalid`; the response never says which.
- Given a token whose account is being deleted, then 400 `token_invalid`.
- Given the link is opened signed out, signed in, or on another device, then the result is the same: the token alone decides, and no session is created or changed.

**FR-AUTH-03 Resend verification.** A signed-in unverified artist asks for a new link, with a cooldown.
- Given an unverified user, then 202 with `resend_available_at`; earlier verify tokens stop working and a new `verify_email` is queued.
- Given a second request within 60 s, then 429 `rate_limited` with `Retry-After`; the sixth request in 24 h is 429.
- Given a verified user, then 409 `email_already_verified`.

**FR-AUTH-04 Sign in.** An artist signs in with email and password; failures say nothing about whether the account exists. (PRD §8)
- Given correct credentials, then 201 with the same body as `GET /me`, a new session cookie and `Location: /api/v1/auth/sessions/{id}`; a session cookie the browser already had is revoked.
- Given an unverified account with the right password, then 201 with `email_verified: false`; the studio then answers 403 `email_not_verified` (FR-AUTH-13).
- Given a wrong password, an unknown email or an account being deleted, then 401 `invalid_credentials` with the same body; the unknown-email path still runs a password hash check so timing matches.
- Given 10 failures for one email from one IP within 15 min, then the next attempt for that email from that IP is 429, even with the right password, until the window ends.
- Given 30 failures for one email within an hour (any IP), or 50 failures from one IP within 15 min (any email), then 429.
- Given a successful sign-in, then the email-and-IP failure count resets; successes never count toward any limit.
- Given a stored hash made with older argon2 parameters, when the password verifies, then the hash is replaced with one using the current parameters.

**FR-AUTH-05 Sign out.** The artist ends the current session.
- Given a signed-in user, then 204, the session is deleted and the cookie cleared; the old cookie value then gets 401.
- Given no session, then 204 and the cookie is cleared (idempotent).

**FR-AUTH-06 Sessions.** The artist sees where they are signed in and can end any session or all of them.
- Given two signed-in devices, when listing, then both appear most recently used first with `device_label`, `created_at`, `last_used_at` and `current: true` on the requesting one.
- Given revoking the other device's session, then 204 and that device's next request is 401; revoking the current one also clears the cookie.
- Given another user's session id, then 404.
- Given "sign out everywhere", then 204 and every session of the user, including the current one, is gone.
- Given a 21st session, then the least recently used one is revoked.

**FR-AUTH-07 Session lifetime.** Sessions slide with use up to a hard limit.
- Given a session unused for 30 days, then it no longer works (401).
- Given a session used every day, then it still ends 90 days after sign-in.
- Given a request on a session touched under an hour ago, then no write happens; otherwise `last_used_at` and `expires_at` move forward.

**FR-AUTH-08 Request password reset.** An artist who forgot their password asks for a link. (PRD §8)
- Given any well-formed email, then 202 with the same body whether or not an account exists.
- Given an active account (verified or not), then earlier reset tokens stop working and a `reset_password` message with a 30-minute token is queued; given no account, nothing is queued.
- Given three requests for one email within an hour, or ten from one IP, then 429.

**FR-AUTH-09 Reset password.** The link lets the artist set a new password.
- Given a valid token and a valid new password, then 204; the password changes; every session of the account ends; every reset token of the account is deleted; the email counts as verified; a `password_changed` message is queued; no new session is created.
- Given a weak new password, then 400 `validation_failed` and the token stays usable.
- Given a used, expired or unknown token, then 400 `token_invalid`.

**FR-AUTH-10 Change password.** A signed-in artist changes their password by re-entering the current one.
- Given the right current password and a valid new one, then 204, every other session ends, this device gets a fresh session cookie and stays signed in, reset tokens are deleted and a `password_changed` message is queued.
- Given a wrong current password, then 400 `password_incorrect` with `errors.current_password`; after 5 failures in 15 min, then 429.
- Given a new password equal to the current one, then 400 `validation_failed` with `errors.new_password`.

**FR-AUTH-11 Delete account.** A signed-in artist deletes their account and everything in it. (PRD §5)
- Given the right password, then 202 `{ "status": "scheduled" }`, the cookie is cleared, every session and token is deleted, the account is marked `deleting`, and a `delete_account` job is queued to run 15 minutes later.
- Given a wrong password, then 400 `password_incorrect`; 5 failures in 15 min, then 429.
- Given the account is `deleting`, then sign-in answers 401 `invalid_credentials` and sign-up answers 202 without sending anything.
- Given the job runs, then it cancels the user's queued jobs and waits until none of their jobs is running; calls `delete_all_for_user` on profile, songs, ai, beats, recordings, analysis, mix, ideas and whatsapp, in that order; then core's file cleanup (records and disk files) and job cleanup; then queues `account_deleted` and deletes the user record. Another user's data is untouched.
- Given the job fails half-way, then a retry continues where it stopped (every step is idempotent).
- Given the job has finished, then the email can sign up as a new account.

**FR-AUTH-12 Current account.** `GET /me` returns the signed-in account and a short profile summary for the app shell and the client's route guard.
- Given a session, then 200 with `id`, `email`, `email_verified`, `created_at` and `profile` (`artist_name`, `avatar_url`, `onboarding_completed`), where `onboarding_completed` is true once the profile has an artist name (profile FR-PROF-05); the client's guard reads `email_verified` and `onboarding_completed`.
- Given no or an expired session, then 401 `unauthenticated` and a stale cookie is cleared.

**FR-AUTH-13 Verified studio.** The studio is open only to verified emails; unverified artists can manage their account and verify. (Overview journey step 1)
- Given an unverified user, when calling any route outside auth's own (profile, songs, dashboard, ai, beats, recordings, analysis, mix, files, jobs), then 403 `email_not_verified`. Core mounts `require_verified_user` in front of every router except health and auth.
- Given an unverified user, then `GET /me`, resend, verify, sessions, change password, sign out and delete account work.
- Given the same user after verifying, then the studio works without signing in again.
- Why: one rule for every module, identical on the server and in the client guard; the AI, uploads and audio jobs cost money, disk and CPU, so throwaway accounts can't spend them; every account in the studio has a recovery address; and no data piles up in accounts nobody can recover.

## 3. Screens and interactions

Pages live in `client/src/features/auth/routes/`; the client foundation's router maps them (`docs/specs/client.md` FR-UI-01).

- **Sign up** (`/sign-up`): email and password (show/hide toggle, hint "At least 10 characters"). Submit is disabled while sending. Arriving from the landing site (`/sign-up?service=…&bars=…&bpm=…`), the client's route loader has already kept the hand-off and cleaned the address (client FR-UI-21); the page's left panel shows the visitor's bars, rhyme-marked, under "Your bars are waiting". On 202 the client signs in with the same credentials: on 201 it goes to `/verify-email` with the session set; on 401 it shows "Check your email: we've sent a message to <email>." with a link to sign in. 429 shows the wait time.
- **Check your email / verify** (`/verify-email`): with a session and no token, it shows "Check your inbox" with the address, "Resend email" (counting down from `resend_available_at`), "Wrong email? Sign out and sign up again", and refetches `/me` on window focus so a link opened in another tab moves the artist on to onboarding. With `#token=…` it reads the token from the fragment, removes it from the address bar, posts it, and shows loading, then "Email verified" with Continue (signed in) or Sign in (signed out), or "This link has expired or was already used" with Resend (signed in) or Sign in.
- **Sign in** (`/sign-in`): email and password, "Forgot password?" link. `invalid_credentials` shows "Email or password is incorrect" above the form and focuses the password. 429 shows the wait time. Success follows the client guard (`next`, onboarding, or home).
- **Forgot password** (`/forgot-password`): email field; after submit always "If an account exists for that email, a reset link is on its way. It works for 30 minutes."
- **Reset password** (`/reset-password#token=…`): new password and confirm; success goes to sign-in with "Password changed. Sign in with your new password."; `token_invalid` offers a new link.
- **Account** (`/settings/account`): email with verified status; change password (current, new) with "Other devices were signed out" on success; danger zone "Delete account" dialog listing what is deleted (songs, lyrics, versions, beats, takes, mixes, AI history, profile), a password field and an "I understand this can't be undone" checkbox. Success goes to a signed-out "Your account is being deleted" page.
- **Sessions** (`/settings/sessions`): list with a "This device" tag, device, last active, Sign out per row, and "Sign out everywhere" with a confirm dialog.
- **Sign out** (account menu): ends the session, then the client clears its cache (`docs/specs/client.md` FR-UI-04).

Every form submits with Enter, shows field errors under the inputs (linked with `aria-describedby`), focuses the first invalid field, and handles loading and error states. Dialogs trap focus, close on Esc and return focus.

## 4. API

All under `/api/v1`. Shapes are in `shared/src/contracts/auth.ts`. Every state-changing call needs an allowed `Origin` (403 `origin_rejected`, core).

| Method | Path | Purpose | Who | Success | Errors |
|---|---|---|---|---|---|
| POST | `/auth/accounts` | Sign up | anyone | 202 | 400 `validation_failed`, 429 `rate_limited` |
| POST | `/auth/email-verifications` | Verify email with a token | anyone | 200 | 400 `validation_failed`, `token_invalid`, 429 `rate_limited` |
| POST | `/auth/verification-emails` | Resend the verification email | user | 202 | 401 `unauthenticated`, 409 `email_already_verified`, 429 `rate_limited` |
| POST | `/auth/sessions` | Sign in | anyone | 201 | 400 `validation_failed`, 401 `invalid_credentials`, 429 `rate_limited` |
| GET | `/auth/sessions` | List my sessions (cursor) | user | 200 | 400 `validation_failed`, 401 `unauthenticated` |
| DELETE | `/auth/sessions/current` | Sign out | anyone | 204 | — |
| DELETE | `/auth/sessions/{session_id}` | End one session | user | 204 | 401 `unauthenticated`, 404 `not_found` |
| DELETE | `/auth/sessions` | Sign out everywhere | user | 204 | 401 `unauthenticated` |
| POST | `/auth/password-reset-requests` | Ask for a reset link | anyone | 202 | 400 `validation_failed`, 429 `rate_limited` |
| POST | `/auth/password-resets` | Set a new password with a token | anyone | 204 | 400 `validation_failed`, `token_invalid`, 429 `rate_limited` |
| GET | `/me` | Current account and profile summary | user | 200 | 401 `unauthenticated` |
| PUT | `/me/password` | Change password | user | 204 | 400 `validation_failed`, `password_incorrect`, 401 `unauthenticated`, 429 `rate_limited` |
| POST | `/me/deletion` | Delete my account | user | 202 | 400 `validation_failed`, `password_incorrect`, 401 `unauthenticated`, 429 `rate_limited` |

"User" here means any signed-in user, verified or not. Session list items: `id`, `device_label`, `created_at`, `last_used_at`, `current`. The session id is the record id, never the token.

## 5. Data

**users**
- `email` string ≤ 254, as typed after trimming. `email_normalized` string ≤ 254: trimmed, NFKC, lower-cased. `password_hash` string (argon2 PHC), `select: false`. `email_verified_at` Date or null. `status` enum `active | deleting`. `password_changed_at` Date. `last_login_at` Date or null. `deletion_requested_at` Date or null. `created_at`, `updated_at`.
- Indexes: `{ email_normalized: 1 }` unique (sign-in, sign-up, reset request).

**sessions**
- `user_id` ObjectId. `token_hash` 64-hex (SHA-256 of the cookie token). `user_agent` string ≤ 256. `device_label` string ≤ 64. `created_at`, `last_used_at`, `expires_at` (sliding, idle 30 days), `absolute_expires_at` (sign-in + 90 days).
- Indexes: `{ token_hash: 1 }` unique (resolve on every request); `{ user_id: 1, last_used_at: -1, _id: -1 }` (list, cap, sign out everywhere); `{ expires_at: 1 }` TTL `expireAfterSeconds: 0`.

**auth_tokens**
- `user_id` ObjectId. `purpose` enum `verify_email | reset_password`. `token_hash` 64-hex. `expires_at` Date (verify 24 h, reset 30 min). `created_at`.
- Indexes: `{ token_hash: 1 }` unique (consume); `{ user_id: 1, purpose: 1 }` (invalidate earlier tokens); `{ expires_at: 1 }` TTL.

Retention: sessions and tokens expire by TTL and are deleted on use, sign-out, password change and account deletion. Users are deleted by the `delete_account` job. TTL removal is lazy, so every read also checks `expires_at > now`.

## 6. Jobs and integrations

- **`delete_account`** (owner `null`, payload `{ user_id }`, `dedupe_key` `delete_account:<user_id>`, `run_at` now + 15 min). The 15 minutes outlast the longest request (the 10-minute upload timeout), so no in-flight write lands after the cascade. Concurrency 1, timeout 10 min, 10 attempts. It defers itself every 30 s while any of the user's jobs is running.
- **Email** through core's `queue_email`: `verify_email` (sign-up, resend), `account_exists` (sign-up with a registered email), `reset_password`, `password_changed` (reset, change), `account_deleted` (end of the cascade; the address is read from the user record before it is deleted, so no address sits in a job payload).
- **Calls out:** `profile.get_profile(user_id)` for `GET /me`; `delete_all_for_user(user_id)` on profile, songs, ai, beats, recordings, analysis, mix, ideas, whatsapp; core `jobs.cancel_all_for_user`, `jobs.count_running_for_user`, `files.delete_all_for_user`, `jobs.delete_all_for_user`.
- **Provided to others:** `resolve_session(token)`; middleware `load_session` (core mounts it globally), `require_user`, `require_verified_user` (core mounts it in front of every non-auth router); `get_request_user(req)` (throws 401).

## 7. Rules and edge cases

1. Emails compare by `email_normalized`; the address is not otherwise rewritten (dots and `+tags` are kept).
2. Passwords are NFKC-normalised, never trimmed, 10–128 characters (code points), checked against the bundled list of the 10,000 most common passwords (case-insensitive) and against the email and its local part.
3. Tokens (session, verify, reset) are 32 random bytes in base64url (43 characters); only their SHA-256 is stored; a malformed token is treated as unknown without a database call.
4. One-time tokens are consumed by a single `findOneAndDelete` on hash, purpose and `expires_at > now`, so two clicks can't both succeed.
5. Issuing a token deletes earlier tokens of the same purpose for that user; only the newest link works.
6. Sign-in and password change always create a new session token; an existing cookie is never upgraded (no session fixation).
7. `load_session` resolves the session and its user in one aggregation; a missing, expired or `deleting` user's session is treated as absent and the stale cookie is cleared.
8. Password change, reset and account deletion end sessions in the same transaction as the change.
9. Sign-up writes the user, the verify token and the email job in one transaction; the argon2 hash runs before it, on both paths.
10. Reset completion marks the email verified (the link proved inbox control). It also lets the real owner take back an address someone else signed up with: the reset signs everyone else out.
11. A sign-up never changes an existing account, verified or not; a forgotten password goes through reset.
12. The probe "sign up, then sign in with the same password" still tells an attacker whether an address was free, but each probe either creates an account in that address or emails its owner, and it is limited to 20 per IP per hour; see Open questions.
13. A sign-in for a `deleting` account answers like a wrong password.
14. `GET /me` for a user without a profile document returns `artist_name: null`, `avatar_url: null` and `onboarding_completed: false`.

## 8. Security and limits

- **Cookie:** `__Host-barz_session` when `APP_ORIGIN` is https, `barz_session` on `http://localhost` in development; `HttpOnly`, `Secure` (https), `SameSite=Lax`, `Path=/`, no `Domain`, `Max-Age` 90 days. The `Secure` flag and name come from `APP_ORIGIN` (production must be https), so a proxy misconfiguration can't drop them. Clearing uses the same name and attributes.
- **Passwords:** argon2id with `memoryCost` 19456 KiB, `timeCost` 2, `parallelism` 1 (the OWASP baseline; chosen over the library default of 64 MiB because the one server also runs audio DSP). `needsRehash` upgrades old hashes at sign-in. A dummy hash made at startup with the same parameters is verified for unknown emails.
- **Rate limits** (core store; emails keyed by SHA-256 of the normalised email, never stored in clear):

| Policy | Key | Limit | Window | Counts |
|---|---|---|---|---|
| `signup_ip` | IP | 20 | 1 h | every attempt |
| `signup_email_notice` | email | 3 | 1 h | `account_exists` messages (silently skipped beyond) |
| `login_ip` | IP | 50 | 15 min | failures |
| `login_email_ip` | email + IP | 10 | 15 min | failures |
| `login_email` | email | 30 | 1 h | failures |
| `verify_token_ip` | IP | 20 | 15 min | every attempt |
| `verify_resend_cooldown` | user | 1 | 60 s | every send |
| `verify_resend_daily` | user | 5 | 24 h | every send |
| `reset_request_ip` | IP | 10 | 1 h | every attempt |
| `reset_request_email` | email | 3 | 1 h | every attempt |
| `reset_confirm_ip` | IP | 10 | 15 min | every attempt |
| `password_recheck` | user | 5 | 15 min | failures (change password, delete account) |

  Per-IP limits count only failures (sign-in) or sit high (sign-up), because a university lab or a mobile carrier puts many artists behind one IP.
- **Enumeration:** sign-up, sign-in and reset requests answer the same for known and unknown emails, with comparable work.
- **Ownership:** sessions are listed and revoked by `{ _id, user_id }`; another user's id is 404.
- **Never logged:** passwords, tokens, cookie values, session ids, email addresses, user agents. Logs carry `user_id`.
- **Device labels** come from the user agent through `bowser` (MIT); the raw user agent is stored, bounded, and shown only to its owner.

## 9. Verification

Journeys (`server/test/journeys/auth.*.test.ts`), each with an allowed `Origin` unless it tests the Origin check:

- **J-AUTH-01 Sign up and verify.** Anonymous sign-up → 202, no cookie; sign-up with a registered email (other case) → byte-identical status, headers (except `X-Request-Id`) and body, and `account_exists` queued; the fourth such attempt in an hour queues nothing. New account: sign in → 201 with `email_verified: false`; `run_until_idle` → fake mailer holds `verify_email`; POST the token → 200; GET `/me` → verified; the same token again → 400 `token_invalid`. Two parallel sign-ups with one new email → both 202, one account, no 5xx. Weak and common passwords → 400; 21st sign-up from one IP → 429.
- **J-AUTH-02 Sign in and out.** Wrong password and unknown email → identical 401 bodies; correct → 201 whose body equals GET `/me`; the database holds no raw cookie value; sign out → 204; old cookie → 401; sign out again → 204.
- **J-AUTH-03 Sign-in limits.** 10 failures for one email and IP → the 11th is 429 even with the right password; clock past 15 min → correct password 201; failures across many emails on one IP → 429 at the 51st; successes never trip a limit; another user on another IP is not limited.
- **J-AUTH-04 Sessions.** Sign in on agents A and B; A lists both with `current` on A; A revokes B → 204, B → 401; user C revokes A's session id → 404; A signs out everywhere → A → 401. 21 sign-ins → 20 sessions remain.
- **J-AUTH-05 Password reset.** Request for a known email → 202 and `reset_password` queued; unknown email → identical 202, nothing queued; weak new password → 400 and the token still works; valid reset → 204; existing sessions → 401; old password → 401; new password → 201; token reuse → 400; a token past 30 min (fake clock) → 400; an unverified account becomes verified. Fourth request in an hour → 429.
- **J-AUTH-06 Change password.** Wrong current → 400 `password_incorrect`; same as current → 400; success → 204 with a new cookie that works; the old cookie and another device → 401; `password_changed` queued; six wrong attempts → 429.
- **J-AUTH-07 Resend verification.** Unverified resend → 202; again at once → 429 with `Retry-After`; clock +61 s → 202; the first token → 400, the newest → 200; verified user → 409; anonymous → 401.
- **J-AUTH-08 Verified studio.** As an unverified user: GET `/me/profile`, `/songs`, `/dashboard`, `/beats`, a `/jobs/{id}` and a `/files/{id}` → 403 `email_not_verified`; GET `/me`, GET `/auth/sessions` and resend → work. After verifying, the same studio calls pass the guard. Anonymous → 401.
- **J-AUTH-09 Delete account.** Two users with data in every module and files on disk. User A: wrong password → 400; right password → 202 and cookie cleared; GET `/me` → 401; sign-in → 401; sign-up with A's email → 202 and nothing queued. Clock +15 min with a running job of A's → the job defers; the running job ends → `run_until_idle` → A's documents in every collection and A's files on disk are gone, `account_deleted` queued, user B's data and files intact; sign-up with A's email → 202 with `verify_email` queued.
- **J-AUTH-10 Session lifetime.** Clock +31 days idle → 401. Daily use for 91 days (fake clock) → 401 after day 90. Two requests within an hour → one session write.
- **J-AUTH-11 Origin and cookie.** Sign-in without `Origin` → 403; `Set-Cookie` carries `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` with the `__Host-` name when `APP_ORIGIN` is https.
- **J-AUTH-12 Operator injection.** Sign-in with `{ "email": { "$ne": null }, "password": "x" }` → 400 `validation_failed`; a repository lookup given an object value matches nothing (sanitizeFilter). No 5xx.

Unit tests: password policy, email normalisation, token generation and hashing, session expiry maths, cookie options, device labels.

Browser journey **E2E-AUTH-01** (`e2e/tests/e2e-auth-01-account.spec.ts`): sign up → read the link from `MAIL_DIR` → verify → onboarding; sign out → sign in; forgot password → reset → sign in; change password; delete account.

## 10. Open questions

- **Signing in before verifying.** Default: a new artist gets a session at once, lands on "Check your inbox", and enters the studio after clicking the link. This leaves the probe in rule 12 (noisy and rate-limited). The strict alternative refuses sign-in until the email is verified, which closes the probe but makes "wrong password" and "not verified yet" look the same to a real artist. The default keeps the clearer experience; say if you want the strict one.
