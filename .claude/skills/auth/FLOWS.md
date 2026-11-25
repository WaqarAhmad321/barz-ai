# Auth: journeys

Each flow lists the calls in the order the client makes them, and the journey test that proves it.

## Sign up and verify (J-AUTH-01)

1. `POST /auth/accounts` `{ email, password }` → 202 `check_email`.
2. `POST /auth/sessions` with the same credentials → 201 with the `/me` body and the cookie (`email_verified: false`). On 401 the page shows "Check your email" with a sign-in link.
3. `/verify-email` shows "Check your inbox"; `POST /auth/verification-emails` resends (202, `resend_available_at`).
4. The artist opens the link; the page posts `POST /auth/email-verifications` `{ token }` → 200.
5. `GET /me` → `email_verified: true`; the guard moves on to onboarding.

## Sign in and out (J-AUTH-02, J-AUTH-03, J-AUTH-11)

1. `POST /auth/sessions` → 201 with the cookie, or 401 `invalid_credentials`, or 429 with `Retry-After`.
2. Studio calls carry the cookie; `GET /me` on load seeds the guard.
3. `DELETE /auth/sessions/current` → 204 and the cookie cleared.

## Resend verification (J-AUTH-07)

1. `POST /auth/verification-emails` → 202 with `resend_available_at`.
2. Again too soon → 429; after the cooldown → 202; the older link → 400 `token_invalid`.

## Reach the studio unverified (J-AUTH-08)

1. Signed in, unverified: any studio call → 403 `email_not_verified`; the client shows the verify page.
2. After verifying, the same calls work without signing in again.

## Forgot and reset password (J-AUTH-05)

1. `POST /auth/password-reset-requests` `{ email }` → 202 (same for any email).
2. The artist opens `/reset-password#token=…`; `POST /auth/password-resets` `{ token, new_password }` → 204.
3. Every device is signed out; the client sends the artist to sign-in; `POST /auth/sessions` with the new password → 201.

## Change password (J-AUTH-06)

1. `PUT /me/password` `{ current_password, new_password }` → 204 with a fresh cookie.
2. Other devices' next call → 401.

## Manage sessions (J-AUTH-04)

1. `GET /auth/sessions` → items with `current` on this device.
2. `DELETE /auth/sessions/{session_id}` → 204 (another device signed out).
3. `DELETE /auth/sessions` → 204 (everywhere, including here).

## Session expiry (J-AUTH-10)

1. A session idle for 30 days, or 90 days after sign-in, answers 401 on the next call; the client goes to sign-in.

## Delete account (J-AUTH-09)

1. `POST /me/deletion` `{ password }` → 202 `scheduled` and the cookie cleared.
2. The client shows "Your account is being deleted"; sign-in now answers 401.
3. 15 minutes later the `delete_account` job removes every module's data and the files, sends `account_deleted`, and deletes the user.
4. The email can sign up again.
