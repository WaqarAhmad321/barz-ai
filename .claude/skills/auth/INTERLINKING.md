# Auth: edges to other modules

- core → auth: `server/src/app.ts` mounts `load_session` globally and `require_verified_user` in front of every router except health and auth.
- every module → auth: `get_request_user(req)` for the signed-in user (throws 401); no module reads `sessions` or `users`.
- auth → core email: `queue_email` with `verify_email`, `account_exists`, `reset_password`, `password_changed`, `account_deleted`.
- auth → core jobs: registers `delete_account` (owner `null`, `dedupe_key` `delete_account:<user_id>`); calls `jobs.cancel_all_for_user`, `jobs.count_running_for_user`, `jobs.delete_all_for_user`.
- auth → core files: `files.delete_all_for_user` after the module cascade.
- auth → core rate limits: the middleware for IP policies and `limits.check/hit/reset` for email and user policies (`rate_limits` keys `<policy>:<sha256>`).
- auth → profile: `get_profile(user_id)` for the `GET /me` summary (`artist_name`, `avatar_url`, `onboarding_completed`).
- auth → profile, songs, ai, beats, recordings, analysis, mix: `delete_all_for_user(user_id)`, called in that order by the `delete_account` job; each must be idempotent and delete only its own collections.
- client → auth: the route guard reads `email_verified` and `profile.onboarding_completed` from `GET /me`; the sign-in response has the same shape and seeds the session query.
- client → auth: sign-out is `DELETE /auth/sessions/current`; `/verify-email` and `/reset-password` read the token from the URL fragment.
- client → auth: `/sign-up` reads the landing hand-off (`service`, `bars`, `bpm`), keeps it in `sessionStorage` (`barz:landing-intent`) and removes it from the address; the landing site links to `/sign-up`.
- client → auth: a 401 from any non-auth call ends the session client-side (`docs/specs/client.md` FR-UI-04).
- e2e → auth: `E2E-AUTH-01` reads `verify_email` and `reset_password` links from `.data/mail-e2e/*.json` (newest match by template and address); API calls from the journeys send `Origin: http://localhost:5173`.
- seed → auth: the `auth` seeder makes `demo@barz.local` with a random password and writes it to `.data/demo-credentials.txt` (next to `STORAGE_DIR`); profile's seeder then fills the demo profile.
- client → auth: the session probe's schema is `currentAccount` from `@barz/shared` without `created_at`.
- shared contracts ← auth: `contracts/auth.ts` exports the request and response schemas and the password bounds used by the client forms.
