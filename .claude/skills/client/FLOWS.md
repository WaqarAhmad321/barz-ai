# Client foundation: flows

Each flow lists what the client does and calls, in order, and the test that proves it.

## Deep link while signed out

1. Open `/songs/42/history?x=1` → guard loader: `GET /me` → 401 → `null`.
2. `redirect('/sign-in?next=%2Fsongs%2F42%2Fhistory%3Fx%3D1')`.
3. Sign in (`POST /auth/sessions`, auth) → `setQueryData(session)` → navigate to `next`.

Test: J-UI-01.

## Signed in on a guest page

1. Open `/sign-in?next=/beats` → `GET /me` (cached) → user → `redirect('/beats')`; no `next` → `/`.

Test: J-UI-02.

## Account states

1. `GET /me` → `email_verified: false` → `/verify-email` from any app route.
2. Verified, `profile.onboarding_completed: false` → `/onboarding`; after Finish (profile invalidates `session`) → `/`.

Test: J-UI-03.

## Session ends mid-work

1. Any request → 401 → interceptor (single flight): `queryClient.clear()`, toast, `navigate('/sign-in?next=<current>')`.
2. Sign in → back on the page → the studio recovers the device copy and saves it (`PUT /songs/{id}/draft`).

Test: J-UI-04.

## Sign out

1. Studio flush (`PUT draft` if dirty).
2. `DELETE /auth/sessions/current` → `queryClient.clear()` → remove this user's `barz:draft:*` → post `signed-out` on `BroadcastChannel('barz:session')` → `/sign-in`.
3. Other tabs receive it → clear and go to `/sign-in`.

Test: J-UI-05.

## Open redirect attempt

1. `/sign-in?next=//evil.example` (or an absolute URL, or `/\evil.example`) → sign in → `safeNextPath` rejects → `/`.

Test: J-UI-06.

## Not found

1. Unknown path → `*` page; unknown song id → the songs feature's in-shell state after `GET /songs/{id}` → 404.

Test: J-UI-07.

## Theme

1. `/theme-init.js` reads `barz:theme` (missing → dark) and sets the `<html>` class before paint.
2. Settings → Appearance or the avatar menu writes `barz:theme` and updates the class and `theme-color`.

Test: J-UI-08.

## Server down and offline

1. API unreachable → each view's inline error with Retry; background refetch failures toast.
2. Browser offline → `onlineManager` banner; online → "Back online" and paused work resumes.

Tests: J-UI-09, J-UI-10.

## Job progress (used by beats, recordings, analysis, mix)

1. A feature's POST answers 202 `{ job }` → `jobQuery(job.id)` polls `GET /jobs/{id}` (1 s, then 3 s, then 5 s; paused while hidden).
2. Terminal status → stop polling → invalidate the caller's root.

Test: each feature's job journey (for example the beats upload journey).

## Keyboard, accessibility and phones

1. Tab through every page from the skip link; open and close dialogs by keyboard; `?` lists shortcuts; turning single-key shortcuts off disables them.
2. axe on every page in both themes; 375 px viewport with no horizontal scroll.

Tests: J-UI-11, J-UI-12, J-UI-13.
