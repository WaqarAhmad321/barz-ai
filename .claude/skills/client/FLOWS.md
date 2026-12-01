# Client foundation: flows

Each flow lists what the client does and calls, in order, and the test that proves it.

## Deep link while signed out

1. Open `/songs/42/history?x=1` → guard loader: `GET /me` → 401 → `null`.
2. `redirectFrom` → `replace('/sign-in?next=%2Fsongs%2F42%2Fhistory%3Fx%3D1')` (a full load replaces the guarded entry, so Back reaches the page before).
3. Sign in (`POST /auth/sessions`, auth) → `setQueryData(session)` → navigate to `next`.

Test: E2E-UI-01.

## Signed in on a guest page

1. Open `/sign-in?next=/beats` → `GET /me` (cached) → user → `redirect('/beats')`; no `next` → `/`.

Test: E2E-UI-02.

## Account states

1. `GET /me` → `email_verified: false` → `/verify-email` from any app route.
2. Verified, `profile.onboarding_completed: false` → `/onboarding`; after Finish (profile invalidates `session`) → `/`.

Test: E2E-UI-03.

## Session ends mid-work

1. Any request → 401 → interceptor (single flight): `queryClient.clear()`, toast, `navigate('/sign-in?next=<current>')`.
2. Sign in → back on the page → the studio recovers the device copy and saves it (`PUT /songs/{id}/draft`).

Test: E2E-UI-04.

## Sign out

1. Studio flush (`PUT draft` if dirty).
2. `DELETE /auth/sessions/current` → `queryClient.clear()` → remove this user's `barz:draft:*` → post `signed-out` on `BroadcastChannel('barz:session')` → `/sign-in`.
3. Other tabs receive it → clear and go to `/sign-in`.

Test: E2E-UI-05.

## Open redirect attempt

1. `/sign-in?next=//evil.example` (or an absolute URL, `/\evil.example`, a dot-segment form such as `/..//evil.example`, or an encoded backslash) → sign in, or already signed in → `safeNextPath` rejects → `/`.

Test: E2E-UI-06.

## Not found

1. Unknown path → `*` page; unknown song id → the songs feature's in-shell state after `GET /songs/{id}` → 404.

Test: E2E-UI-07.

## Theme

1. `/theme-init.js` reads `barz:theme` (missing → dark) and sets the `<html>` class before paint.
2. Settings → Appearance or the avatar menu writes `barz:theme` and updates the class and `theme-color`.

Test: E2E-UI-08.

## Session lost while in the shell

1. The session query refetches and answers 401 → `null` → the shell clears the cache, toasts "Your session ended. Sign in again." and replaces the page with `/sign-in?next=<current>`.

Test: E2E-UI-04.

## Server down and offline

1. API unreachable → the guard's session probe retries twice, then the root error shows "Can't reach the studio right now." with Retry (reset queries and revalidate); each view's inline error with Retry; background refetch failures toast.
2. Browser offline → `onlineManager` banner; online → "Back online" and paused work resumes.

Tests: E2E-UI-09, E2E-UI-10.

## Job progress (used by beats, recordings, analysis, mix)

1. A feature's POST answers 202 `{ job }` → `jobQuery(job.id)` polls `GET /jobs/{id}` (1 s, then 3 s, then 5 s; paused while hidden).
2. Terminal status → stop polling → invalidate the caller's root.

Test: each feature's job journey (for example the beats upload journey).

## Keyboard, accessibility and phones

1. Tab through every page from the skip link; open and close dialogs by keyboard; `?` lists shortcuts; turning single-key shortcuts off disables them.
2. axe on every page in both themes; 375 px viewport with no horizontal scroll.

Tests: E2E-UI-11, E2E-UI-12, E2E-UI-13.

## Landing hand-off

1. The landing site links to `/sign-up?service=write|record|mix&bars=…&bpm=…`; the page keeps the valid values (at most 4 lines and 400 characters of `bars`, `bpm` 60–200) in `sessionStorage` (`barz:landing-intent`) and strips them by replacing the history entry (`redirectFrom`), so no entry holds the bars and Back returns to the landing site.
2. Sign up, verify, onboard (profile Finish goes home, or here).
3. The client creates the first song (`POST /songs` with `bpm_min = bpm_max = bpm`, one verse holding the bars) and opens the studio tab named by `service`.

Tests: E2E-UI-15 (the address shows `/sign-up` only; an out-of-range `bpm` is not kept; another user signing in clears it) and the full hand-off E2E-18.

## Credits

1. Signed out, open `/credits` (public): the notice from `shared/data/NOTICE.md` rendered as headings, lists and a table with one row per source (licence, link), and the CMUdict notice verbatim.

Test: E2E-UI-14.

## Studio panel intents

1. A feature calls `openPanel("cowriter", { tool_request })` to open the co-writer with a tool ready on its target, or `openPanel("flow", { tab, query })` to open the flow pane on the Flow or Rhymes tab.
2. The flow pane's "Ask the co-writer about this flow" sends `flow_feedback` on the section through the co-writer intent.
