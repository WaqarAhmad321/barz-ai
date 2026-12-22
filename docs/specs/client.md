# Client foundation (UI)

## 1. Purpose and scope

The client foundation is everything the studio web app's features stand on: the route map, the app shell and navigation, the auth guard, the API layer, TanStack Query conventions, toasts and error boundaries, theming, the studio integration contract, code splitting, accessibility and browser support. It owns `client/src/app/`, `client/src/shared/`, `client/index.html` and the client build config. It covers PRD §6 ("simple, creative and intuitive … a personal music studio") and the non-functional side of every module.

Out of scope: each feature's own screens (their specs), the visual design system (`docs/design/app-ui.md`: tokens, fonts, components, look), the landing site (`docs/design/landing.md`).

## 2. Requirements

**FR-UI-01 Route map.** Every page of the app has one route, lazy-loaded, with a fixed access rule. (PRD §6)

| Path | Page | Feature | Access |
|---|---|---|---|
| `/sign-in` | Sign in | auth | guest only |
| `/sign-up` (`?service=&bars=&bpm=` from the landing site) | Sign up | auth | guest only |
| `/forgot-password` | Ask for a reset link | auth | guest only |
| `/reset-password#token=` | Set a new password | auth | public |
| `/verify-email` (`#token=`) | Check your email, or confirm the link | auth | public |
| `/onboarding` | First-time artist profile | profile | signed in, verified, onboarding not completed |
| `/` | Studio home | dashboard | app |
| `/songs/:songId` | Redirects to `write` | songs | app |
| `/songs/:songId/write` | Write tab | songs (studio) | app |
| `/songs/:songId/record` | Record step: the booth and the song's takes | recordings | app |
| `/songs/:songId/record/new` | Redirects to `/songs/:songId/record#booth` | recordings | app |
| `/songs/:songId/record/takes/:takeId` | Take detail | recordings | app |
| `/songs/:songId/record/takes/:takeId/edit` | Take editor | recordings | app |
| `/songs/:songId/record/takes/:takeId/analysis` | Take analysis | analysis | app |
| `/songs/:songId/record/ab?a=&b=` | A/B listening | recordings | app |
| `/songs/:songId/record/compare?a=&b=` | Bar-by-bar take comparison | analysis | app |
| `/songs/:songId/mix` | Mix tab | mix | app |
| `/songs/:songId/release` | Release step: listen to the master, master, export, finish, share | mix | app |
| `/songs/:songId/history` | History tab | songs | app |
| `/songs/:songId/history/versions/:versionId` | Version view | songs | app |
| `/songs/:songId/history/compare?from=&to=` | Compare | songs | app |
| `/beats` | Beat library | beats | app |
| `/beats/:beatId` | Beat detail | beats | app |
| `/profile` | Artist profile | profile | app |
| `/settings` | Redirects to `account` | client | app |
| `/settings/account` | Email, change password, delete account | auth | app |
| `/settings/sessions` | Signed-in devices, sign out others | auth | app |
| `/settings/whatsapp` | Connect WhatsApp: link code, linked number, unlink; in the nav only when the server has WhatsApp on | whatsapp | app |
| `/settings/appearance` | Theme, shortcuts and lyric display preferences | client | app |
| `/credits` | Data licences and attributions | client | public |
| `*` | Not found | client | public |

- "App" means signed in, email verified and onboarded (`profile.onboarding_completed` in `GET /me`).
- Given any path in the table, when it is opened directly (deep link or reload), then it renders after the guard, with no flash of another page.
- Given a path not in the table, then the not-found page shows with "Go to your studio" (signed in) or "Sign in" (signed out).

**FR-UI-02 App shell and navigation.** One shell frames every app page so moving around feels like walking between rooms of one studio. (PRD §6)
- Wide screens (≥ 1024 px): a left rail with Studio (home), Ideas, Beats, and the avatar menu (Profile, Settings, theme switch, Sign out); New song at the top of the rail. Inside a song the rail collapses to icons so the editor gets the room; it expands on hover or focus and with a toggle.
- Phones (< 768 px): a bottom bar with Studio, Ideas, Beats, New song, Profile. Inside a song the studio's own rail and transport bar replace it (`docs/specs/songs.md` FR-SONG-22).
- The current page is marked in the navigation with `aria-current="page"`.
- Each page sets `document.title` ("Write · Dhoka · BARZ AI"), and after navigation focus moves to the page's `h1` and a polite live region announces the title.

**FR-UI-03 Auth guard and redirects.** Routes send the artist to the right place for their account state, and back to where they were going. (PRD §6.1)
- The guard reads the session from `GET /me` through the shared `sessionQuery` (a 401 resolves to "signed out", not an error). It needs two facts from `/me` (auth FR-AUTH-12): `email_verified` and `profile.onboarding_completed`.
- Signed out on an app or onboarding route → `/sign-in?next=<path and query>`.
- Signed in but unverified on an app or onboarding route → `/verify-email`.
- Verified with onboarding not completed on an app route → `/onboarding`; completed on `/onboarding` → `/`.
- Signed in on a guest-only route → `next` if valid, else `/`.
- `next` is used only if it is a path on this origin: it starts with one `/`, not `//` or `/\`, and parses to the same origin, both as given and after parsing (dot segments collapse, so `/..//evil.example` becomes `//evil.example`; an encoded `/%2f` or `/%5c` start counts too); anything else becomes `/`.
- Guard loaders `await queryClient.query(sessionQuery)` (TanStack 5.108 deprecates `ensureQueryData` and `prefetchQuery`) and return their redirect through `redirectFrom` in `app/guards.ts`: `replace` when the browser already shows the requested URL (a full load, Back or Forward), a push on an in-app navigation (history is not touched until it settles). A redirect chain keeps the first hop's choice: React Router commits only the last hop's history action and the address bar shows the first URL until the chain settles, so `redirectFrom` remembers the targets it replaced to and every later hop of that chain replaces too (`/sign-up?bars=…` signed in → `/sign-up` → `/` → `/verify-email`; `/sign-in?next=%2Fsettings` → `/settings` → `/settings/account`). So Back from sign-in reaches the page before, never the guarded URL that bounces again, and an in-app link that redirects keeps the page the artist came from. Page loaders only prefetch their main data with `query(...).catch(() => null)` (never throws), so code and data load together and pages draw their own states.
- `/verify-email#token=` and `/reset-password#token=` read the token from the URL fragment (fragments never reach the server or its logs), then replace the URL without it, so it never stays in history.

**FR-UI-04 Session lifecycle.** Ending a session, by sign-out, expiry or revocation, always lands on sign-in with the artist's work safe and nothing of theirs left in memory.
- Given any API call answers 401 (other than `/auth/*` and the session probe), then once (concurrent 401s make one redirect) the client clears the query cache, toasts "Your session ended. Sign in again.", and navigates to `/sign-in?next=<current path>`; unsaved lyrics stay in the device copy and are recovered after sign-in (`docs/specs/songs.md` FR-SONG-07).
- Given the artist signs out, then the client first flushes any studio save, then calls `DELETE /auth/sessions/current`, clears the query cache, removes this user's `barz:draft:*` device copies, and tells other tabs over `BroadcastChannel('barz:session')`, which go to sign-in too.
- Given a different user signs in on the same device, then device copies of other user ids are removed.
- Given the artist signs in, then the session query is set from the response and the client navigates to `next` or `/`.

**FR-UI-05 API layer.** All HTTP goes through one axios instance and typed helpers; every response is parsed by its contract.
- `shared/api/http.ts` exports one axios instance: `baseURL` from config, `withCredentials: true`, `timeout` 20 s (uploads pass `timeout: 0` with `onUploadProgress` and an `AbortSignal`), `Accept: application/json`.
- Fetchers call `request(schema, config)`, which parses `response.data` with the contract's Zod schema and returns the typed value; components never import axios or build URLs.
- Every failure becomes an `ApiError` with `kind` (`http`, `network`, `timeout`, `contract`, `cancelled`), `status`, `code`, `title`, `detail`, `fieldErrors` (from the problem's `errors`), `retryAfterSeconds` (from `Retry-After`) and `problem`. `ApiError` is a client-side class, so its own fields are camelCase; the wire fields it reads stay snake_case (`errors`, `request_id`) and `problem` keeps them as sent (the parsed problem, so a feature can read its extensions, such as `current` on `revision_conflict`). The problem body is parsed with `problemSchema` from `shared/src/contracts/common.ts`.
- A response that fails its schema is a `contract` error: logged to the console in development, shown to the artist as "Something went wrong on our side".
- Query functions pass TanStack's `signal` to axios, so leaving a page cancels its requests.
- Streaming (the co-writer's Server-Sent Events) uses `shared/api/stream.ts`: `fetch` with `credentials: "include"`, an event parser, the same `ApiError` for non-2xx answers and the same 401 handling. It is the one exception to "only axios", because axios cannot stream in browsers.

**FR-UI-06 TanStack Query conventions.** Server state lives only in TanStack Query, with keys and invalidation that every feature follows. (L-GLOBAL-21)
- Defaults: queries `staleTime` 30 s, `gcTime` 5 min, `refetchOnWindowFocus` on, retry at most twice and only for `network`, `timeout` and 5xx errors (never 4xx), with exponential backoff; mutations `retry` 0.
- Key roots are registered once in `shared/api/query-keys.ts` (`session`, `songs`, `dashboard`, `beats`, `takes`, `analysis`, `mix`, `ai`, `profile`, `jobs`). Each feature builds its own key factory on its root, and every key includes every input of its query function. A feature invalidates another feature's data by root only, never by guessing its key shape.
- Each query is exported as `queryOptions(...)` from the feature's `api/`; hooks are thin wrappers; route loaders and prefetches use the same options.
- `onSuccess` returns the `invalidateQueries` promise, so a mutation settles only after its lists are fresh.
- Invalidation map: song create, copy, delete, archive, status, brief or beat change → `songs`, `dashboard`; draft save → set the draft cache to the confirmed draft, mark `dashboard` stale without refetch (`refetchType: "none"`); version save, rename, delete or restore → `songs`, `dashboard` (stale only); suggestion accept or reject → `ai`, `songs`, `dashboard` (stale only); take created, deleted or role changed → `takes`, `songs`, `dashboard`; render finished or deleted → `mix`, `songs`, `dashboard`; beat change or delete → `beats`, `songs`; profile change → `profile`, `session`; sign-in → set `session`; sign-out or 401 → `queryClient.clear()`.
- Optimistic updates only for small reversible toggles (status, archive, take role), with rollback on error; never for drafts or for anything that creates a record.
- Lists use `useInfiniteQuery` with `initialPageParam: null` and `getNextPageParam: (page) => page.next_cursor ?? undefined`; views keep showing old data while refetching.

**FR-UI-07 Job progress.** Long work (ingest, analysis, renders) is followed through one shared helper.
- `shared/api/jobs.ts` exports `jobQuery(job_id)` on `GET /jobs/{job_id}`, refetching every 1 s for the first 10 s, then every 3 s, then every 5 s after a minute, and stopping when the status is terminal; on success it invalidates the root the caller names.
- Polling pauses while the tab is hidden and resumes on return.

**FR-UI-08 Toasts and global errors.** Problems surface once, in plain words, where the artist can act on them.
- One `<Toaster />` (sonner, through shadcn) at the root, loaded with `React.lazy` after first paint (`notifySuccess`/`notifyError` import sonner on demand; sonner replays toasts sent before the Toaster mounts): bottom right on wide screens, top centre on phones, at most three visible; success 4 s, errors 8 s with an action where one exists (Retry, Undo).
- `MutationCache.onError` toasts `error.detail` (or the kind's message) unless the mutation sets `meta: { errorsShownInline: true }` (forms with field errors, autosave).
- `QueryCache.onError` toasts only when the query already had data ("Couldn't refresh your songs"); a first-load error is drawn inline by the view with Retry.
- Kind messages: network "Can't reach BARZ AI. Check your connection."; timeout "That took too long. Try again."; 429 "Slow down a little, try again in N seconds."; 5xx and contract "Something went wrong on our side. Try again."
- Raw server text other than `detail` is never shown; `detail` is written for artists by the server.

**FR-UI-09 Error boundaries.** A crash in one part never blanks the studio.
- The root route's `ErrorBoundary` shows a full-page "Something broke" with Reload and Go to your studio. The app shell's outlet has its own, so the navigation survives a page crash.
- Each studio tab route has its own, so the header, tabs and autosave keep working if a tab crashes; side-panel panes and studio slots are wrapped in `react-error-boundary` with "This panel hit a problem" and Retry (reset with `QueryErrorResetBoundary`).
- Boundaries reset when the route changes.
- A failed lazy chunk after a deploy (`vite:preloadError`, or a dynamic import failing in a route) reloads the page once (a `sessionStorage` marker stops loops), then shows "BARZ AI was updated. Reload to get the new version."
- Queries keep `throwOnError` off: a query with data never throws to a boundary.

**FR-UI-10 Not found.** Unknown routes and unknown records both say so plainly with a way back.
- Unknown route → the not-found page (FR-UI-01). A record the API answers 404 for (a song, beat or version) → the feature's own "isn't in your studio" state inside the shell, never the root boundary.

**FR-UI-11 Theming.** Dark by default, light as an option, and System to follow the device.
- The choice is stored per device in `localStorage` (`barz:theme`: `dark`, `light`, `system`; missing or unreadable means `dark`).
- `/theme-init.js`, loaded as a blocking script in `<head>` (a file, not inline, so the CSP needs no `unsafe-inline` for scripts), sets the `dark` class and `color-scheme` on `<html>` before first paint. With System, it follows `prefers-color-scheme` and updates when the device switches.
- Tailwind v4 uses `@custom-variant dark (&:where(.dark, .dark *))`; components use only the design tokens from `docs/design/app-ui.md`. shadcn's `--primary` maps to our `accent` (the one main action, `bg-primary` in code); shadcn's own `--accent` is only a hover surface and maps to `raised`.
- The theme is switched from the avatar menu and Settings → Appearance; `meta[name="theme-color"]` follows it.

**FR-UI-12 Studio integration contract.** Features that live inside a song (studio shell, co-writer, lyric tools, recordings, mix, beats picker) work together without importing each other.
- `shared/studio/studio-context.ts` defines `StudioContext` and `useStudio()` (throws outside a studio). The songs studio shell provides it with: `song_id`; `song` (detail); `draft` (live editor draft, read-only) and `deferred_draft` (`useDeferredValue` of it, for heavy analysis); `revision`; `save_state`; `flushDraft()` (resolves `{ revision }` once everything typed so far is saved, rejects with `ApiError` when it cannot be); `selection` (`{ section_id, bar_ids, texts } | null`) and `setSelection`; `adoptServerDraft({ draft, revision }, { label })` (merges a draft the server produced into the editor as one undo step); `insertIntoBar(bar_id, text, at)` (an ordinary, undoable, autosaved edit); `focusBar(bar_id)`; `openBrief()` and `openBeatPicker()` (the studio shell's sheets, used by the Next button); `openPanel(pane, options)`: `openPanel("cowriter", { tool_request?: { tool, target } })` opens the co-writer and, with a `tool_request`, selects its target bars and opens that tool's options ready to run (ai §3; the flow pane's "Ask the co-writer about this flow" sends `flow_feedback` on its section), and `openPanel("flow", { tab?: "flow" | "rhymes", query? })` opens the flow pane on its Flow or Rhymes tab (lyric-engine §3; Find rhymes passes the bar's last word).
- `shared/studio/slots.ts` defines the slot props, and `StudioSlotsProvider` passes the components, filled once in `client/src/app/studio-slots.ts` and provided in `client/src/app/app.tsx`: `LyricAnalyzer` (lyric-engine: analyses the draft beside the studio, never around the editor), `BarDecor` (lyric-engine: the highlight layer under one bar, props `{ section_id, bar_id, text }`), `BarMeta` (lyric-engine: syllables and scheme letter after the bar), `BarNote` (ai: the co-writer's latest feedback notes pinned under the bar they name), `EditorLegend` (lyric-engine: the flow strip and the rhyme legend at the head of the sheet), `FlowPane` (lyric-engine, props `{ tab, query, onTabChange }`), `CowriterPane` (ai, props `{ tool_request, suggestion_request }`: the tool or the suggestion another feature asked for, each with a `request_key` that changes per request), and later `BeatPicker` (beats, props `{ value, onChange, onClose }`). Every slot is `React.lazy`, so its code loads when first shown. The context also offers `caret()`, the last caret position in the editor, for tools that insert at it, and `page_card_target`, the element on the Write page where the co-writer's writer-loop card renders (null below 1280 px, where the co-writer is a sheet over the page).
- The Record and Mix tabs are child routes of the studio layout, owned by recordings and mix, and read the same context.
- A feature that changes the draft on the server (ai accept) must pass the result to `adoptServerDraft`; one that needs the lyrics as the artist sees them (recordings before a take) must `await flushDraft()` first.

**FR-UI-13 Forms.** Every form behaves the same way.
- react-hook-form with `zodResolver` on the shared contract schema and complete `defaultValues`; submit wired as `onSubmit={(event) => void form.handleSubmit(submit)(event)}`, and `submit` calls `mutate`.
- Server field errors (`ApiError.fieldErrors`, from the problem's `errors`) map onto inputs through `shared/forms/apply-field-errors.ts` (`setError` per field; unknown fields become a form-level message); the first invalid field takes focus.
- The submit button is disabled and shows progress while pending, so a double press sends once.
- Every input has a label; errors are text linked with `aria-describedby`; required fields are marked in text, not only by colour.

**FR-UI-14 Code splitting and performance.** The app opens fast on a mid-range phone and typing never lags.
- Every route is `lazy`; studio steps and slots load on demand; heavy libraries (jsdiff) live only in the chunks that use them. Waveforms draw the server's peaks files on canvas (`shared/audio/peaks-waveform.tsx`) on the shared transport's clock.
- Focusing or hovering a song card prefetches the studio chunk and the song's detail and draft queries.
- Budgets, gzip: the sign-in route's initial JavaScript ≤ 220 KB (the library floor, react-dom, TanStack Query with axios, zod and react-router, is about 170 KB, and react-hook-form with its zod resolver adds about 20 KB; sonner loads after first paint, so toasts stay out of it); any route chunk ≤ 250 KB; checked after `vite build` by `client/scripts/check-bundle-budgets.ts`, which follows each route's static imports in the Vite manifest.
- Targets: home LCP ≤ 2.5 s on a mid phone over 4G; typing in a 400-bar song keeps INP ≤ 200 ms (analysis reads `deferred_draft`).

**FR-UI-15 Accessibility baseline.** WCAG 2.2 AA across the app.
- Landmarks (`header`, `nav`, `main`), one `h1` per page, a skip link to main content (in the studio, "Skip to editor").
- Everything works by keyboard with a visible `:focus-visible` ring; dialogs (Radix through shadcn) have a title, trap focus, close on Esc and return focus.
- Single-key shortcuts (`n`, `/`, `1`–`4`, `?`, …) fire only outside text fields and during no IME composition, and can be turned off in Settings → Appearance (WCAG 2.1.4). The `?` dialog lists every shortcut registered through `shared/shortcuts` (`useShortcut({ keys, scope, description, handler })`).
- Colour is never the only signal; targets are at least 24 × 24 px (44 px on touch); motion follows `prefers-reduced-motion`.
- Urdu-script lyric bars carry `lang="ur"` and `dir="rtl"`, so screen readers pronounce them.
- Live regions: toasts, route titles, save problems; streaming AI text is announced by its feature.

**FR-UI-16 Browser support.** Current Chrome and Edge (120+), Firefox (125+), Safari and iOS Safari (17+), Android Chrome; nothing older.
- Vite builds to `es2022` with that browserslist. At start the app checks `Intl.Segmenter`, `BroadcastChannel`, `crypto.getRandomValues` and `structuredClone`; if any is missing, a full-page notice names the supported browsers instead of a broken app.
- Recording and audio features check their own APIs in their specs (recordings needs `getUserMedia` and `AudioWorklet`; in-app takes never use `MediaRecorder`); without them the record screen explains why recording is off and upload still works.

**FR-UI-17 Offline and online.** The app says when it is offline and what is safe.
- TanStack's `onlineManager` drives a slim banner: "You're offline. Lyrics you type are kept on this device." Coming back shows "Back online" and paused work resumes.

**FR-UI-18 Configuration.** `shared/config.ts` parses `import.meta.env` once with Zod: `VITE_API_BASE_URL` (required; `/api/v1` in `.env.example`, the same-origin production path). A missing or invalid value shows a full-page configuration error, never a blank screen. Only `VITE_` public values exist in the bundle (L-GLOBAL-20).

**FR-UI-19 Settings → Appearance.** The client's own settings pane: theme (Dark, Light, System), single-key shortcuts on or off, lyric text size (S, M, L: the `--lyric-size` variable the editor reads) and "Always show rhyme letters" (the lyric-engine highlight layer reads it); all per device, applied at once.

**FR-UI-20 Credits.** `/credits` lists every data source the lyric engine ships with its licence and link, so the CC BY-SA and BSD terms are met. (lyric-engine FR-LYR-20)
- Given the page, then it shows CMUdict (BSD-2-Clause, with its copyright notice), FrequencyWords `en_50k` (CC BY-SA 4.0), Dakshina (CC BY-SA 4.0), RUWV-NSR (CC BY 4.0), the UCI Roman Urdu Data Set (CC BY 4.0), and our Roman Urdu lexicon (CC BY-SA 4.0, adapted from those sources, with attribution), generated from `shared/data/NOTICE.md` at build time so it never drifts from the shipped data.
- The notice is rendered as a document, never as raw Markdown and never through raw HTML: headings (one level under the page's `h1`), paragraphs, lists, bold, inline code, `https` links (bare or `[text](url)`, opening in a new tab with `rel="noopener noreferrer"`) and the table of sources (one row per source) become elements; the CMUdict notice in its fenced block is shown verbatim (line breaks kept, wrapped only to fit the screen). Anything else, HTML included, shows as text.
- `vite build` fails when `shared/data/NOTICE.md` is missing; the dev server warns and shows a placeholder.
- It is public (reachable signed out), linked from the avatar menu, Settings and the sign-in page footer.

**FR-UI-21 Landing hand-off.** A visitor who types bars on the landing site and signs up finds them waiting in their first song. (landing FR-LAND-04, PRD §6 steps 1–3)
- Given `/sign-up?service=write&bars=<text>&bpm=92`, when the route loader runs, then it validates the three values (`service` one of `write`, `record`, `mix`; `bars` at most 4 lines and 400 characters, line breaks as `\n`; `bpm` an integer 60–200), keeps the valid ones in `sessionStorage` under `barz:landing-intent`, and removes all three from the address by replacing the history entry (`redirectFrom`, FR-UI-03) before the page renders, also when a signed-in artist's guard sends them on, so they never stay in history or reach another request; invalid values are dropped silently.
- Given the intent survives sign-up, verification (in this tab) and onboarding, when `onboarding_completed` becomes true, then the client creates the first song (`POST /songs` with `brief.bpm_min` and `brief.bpm_max` set to `bpm` when given), saves the bars as one verse (`PUT /songs/{id}/draft` with `base_revision: 0`), removes the intent and opens the studio on the tab `service` names (Write, Record or Mix); without an intent, onboarding ends on the studio home.
- Given the create fails, then the intent stays, the home shows "Your bars from the landing page are saved here" with Retry, and nothing is lost.
- Given another user signs in on the device, then the intent is removed.

## 3. Screens and interactions

Visual design is in `docs/design/app-ui.md`; this section is behaviour only.

- **Shell.** Rail or bottom bar (FR-UI-02); the offline banner sits above the content; toasts float above everything; the shortcuts dialog opens on `?`.
- **Not found.** Short message in the studio's voice ("This page isn't in the studio"), one primary way back.
- **Root error.** "Something broke. Your saved lyrics are safe." Reload, Go to your studio.
- **Unsupported browser.** Names the supported browsers; no app loads behind it.
- **Appearance.** Three theme choices shown as previews; a shortcuts switch with one line explaining it.
- **Every data view** handles loading (skeleton matching the final layout), empty (real next action), error (message with Retry) and success, and keeps stale data on screen while refetching.

## 4. API

The client foundation serves no endpoints. It calls `GET /me` (session, from the auth and profile contracts), `DELETE /auth/sessions/current` on sign-out, and `GET /jobs/{job_id}` (core) for job progress. Every other call belongs to a feature.

## 5. Data

No server collections. Device storage, each read and written inside `try`/`catch` so a blocked or full storage never breaks the app:

| Key | Holds | Cleared |
|---|---|---|
| `barz:theme` | `dark`, `light` or `system` | never |
| `barz:shortcuts` | single-key shortcuts on or off | never |
| `barz:draft:<user_id>:<song_id>` | unsaved lyrics (songs, FR-SONG-07) | on confirmed save, sign-out, or another user signing in |
| `barz:studio-panel` | side panel open state and pane (songs) | never |
| `barz:timeline` | studio timeline dock open state and height (Studio v2) | never |
| `barz:lyric-size`, `barz:rhyme-letters` | lyric display preferences (FR-UI-19) | never |
| `sessionStorage` `barz:chunk-reload` | one-reload marker for chunk errors | per tab |
| `sessionStorage` `barz:landing-intent` | the landing hand-off (FR-UI-21) | when the first song is made, or another user signs in |

No tokens, emails or personal data beyond the artist's own lyrics (unsaved drafts and landing bars) are stored on the device.

## 6. Jobs and integrations

No jobs. External code is limited to the stack in `CLAUDE.md` plus sonner, react-error-boundary, cmdk (Command) and jsdiff (songs and ai word diffs through `shared/lib/text-diff.ts`). No analytics, trackers or third-party scripts load in the app.

## 7. Rules and edge cases

1. A guard redirect never loops: sign-in is guest-only, the app is app-only, onboarding is reachable only while `onboarding_completed` is false, and `/verify-email` is public.
2. Several tabs: sign-out in one signs out all (BroadcastChannel); sign-in in one is picked up by the others on focus (session refetch).
3. A 401 during a studio save keeps the device copy and redirects; after sign-in the studio recovers and saves it.
4. Leaving a page cancels its in-flight queries; mutations already sent are not cancelled.
5. A route chunk that fails to load reloads once, then shows the update message; it never loops.
6. Single-key shortcuts ignore events with `isComposing` set, so an Urdu or other IME never triggers them mid-word.
7. `localStorage` full or blocked (private mode): theme falls back to dark, device draft copies are skipped, and the studio says "Can't keep an offline copy on this device".
8. The session query resolves 401 to `null`; any other error on the session probe shows the root error with Retry, never a sign-in redirect, so a server outage does not look like a sign-out.
9. Cross-feature imports are refused by lint (`import/no-restricted-paths`): a feature may import `shared/` and itself only. The one allowed edge is `features/studio` → `features/songs` (one lane, one module). `app/` may import any feature.

## 8. Security and limits

- Auth is the HttpOnly session cookie only; JavaScript never sees a token (ADR 0003).
- User content is rendered as text, and no component uses `dangerouslySetInnerHTML` (the credits render the data notice as elements). Lint makes it an error once the shared ESLint config carries a rule against it.
- External links use `rel="noopener noreferrer"`.
- The app runs under core's CSP (core §8: `script-src 'self'` with no inline scripts, `style-src 'self' 'unsafe-inline'` because Radix positions popovers with inline `style` attributes, `connect-src 'self'`, `media-src 'self' blob:`, `worker-src 'self'`); the theme script is the file `/theme-init.js`, and the lyric engine worker, the recorder's AudioWorklet and its WAV encoder load from the app's own origin.
- Tokens from email links are removed from the URL on arrival (FR-UI-03).
- Nothing is logged to a remote service from the client.

## 9. Verification

Browser journeys (`e2e/tests/e2e-ui-NN-<slug>.spec.ts`, Playwright against the running stack with the AI stub), indexed in `docs/verification/journeys.md`. Journeys get their artist from `openArtistSession` (`e2e/tests/support/session.ts`): the real auth API once `GET /me` answers 401 signed out, and until then a browser stub of `GET /me` and sign-out, so guards, redirects and the shell run either way. Steps that need the auth pages' forms (signing in through the form, a second artist clearing the landing intent) wait for the auth API.
- **E2E-UI-01 Guard, signed out.** From `/credits`, open `/songs/<id>/history?x=1` → sign-in with `next`; Back → `/credits`, Forward → sign-in; sign in → lands on that exact URL. Two-hop chains: `/settings` → `/sign-in?next=%2Fsettings%2Faccount` and `/songs/<id>` → `/sign-in?next=%2Fsongs%2F<id>%2Fwrite`, Back → `/credits`.
- **E2E-UI-02 Guard, signed in.** Open `/sign-in` and `/sign-up` → `/`; open `/sign-in?next=/beats` → `/beats`. Two-hop chains from `/credits`: `/sign-in?next=%2Fsettings` → `/settings/account` and `/sign-in?next=%2Fsongs%2F<id>` → `/songs/<id>/write`, Back → `/credits`.
- **E2E-UI-03 Account states.** Unverified user → `/verify-email` from any app route; verified with onboarding not completed → `/onboarding`; after Finish, `/onboarding` → `/`; sign-up lands on `/verify-email` (auth signs the new account in).
- **E2E-UI-04 Session ends.** Sign out everywhere from a second context; the first context's next API call (a profile save through the app's own HTTP client, until a screen makes one) → the 401 handler's toast and sign-in with `next`, no reload; sign in → back on the page; unsaved lyrics typed before are recovered.
- **E2E-UI-05 Sign-out cleanup.** Sign out → other tab goes to sign-in; `localStorage` holds no `barz:draft:` key for the user; the back button shows no cached data.
- **E2E-UI-06 Open redirect.** `/sign-in?next=//evil.example`, `?next=https://evil.example`, `?next=/\evil.example`, dot-segment forms (`/..//evil.example`, `/%2e%2e//evil.example`, `/.//evil.example`) and encoded backslashes (`/%5C%5Cevil.example`) → signed in, and after sign-in, lands on `/`.
- **E2E-UI-07 Not found.** Unknown path → not-found page with the right way back, signed in and out; unknown song id → the in-shell "isn't in your studio" state.
- **E2E-UI-08 Theme.** First visit is dark; switch to light, reload → light with no dark flash (the `<html>` class is set before the first paint); System follows an emulated `prefers-color-scheme`.
- **E2E-UI-09 Server down.** Stop the API → each main page shows its retryable error, no blank screen; start it → Retry works.
- **E2E-UI-10 Offline.** `context.setOffline(true)` → banner; back online → banner gone, "Back online".
- **E2E-UI-11 Keyboard and axe.** Tab through shell, home, studio, beats, profile and settings: skip link works, focus visible, dialogs trap and return focus; axe reports no serious or critical issue on each page in both themes.
- **E2E-UI-16 Studio axe.** At 1440 and 390, light and dark, on a song with a beat, lyrics, a take and a mix: Write (with the co-writer panel and the timeline dock open on desktop; the steps sheet and the timeline sheet on a phone, the sheet with one "Timeline" heading), Record, Stems, Mix and Release report no axe violation at any impact.
- **E2E-STUDIO-01 Idea to master.** At 1440, from the home page's idea line to a finished master, led by the Next button: the brief opens with the idea (Idea done), Next is "Write with the co-writer" (2b) and the writer loop's verse is accepted, the rest of sixteen bars are typed (Write done), "Pick a beat" (3) opens the picker, "Next: Record" (4) then "Record a take" (4b) lead to the booth where a fake-mic take is kept (Record "Main take kept"), the take is split on Stems and its flow studied (Stems "4 stems", no axe violation), "Next: Mix" (5), "Create the mix" (5a) then "Render the mix" (5b) create and render it (Mix done), "Next: Master" (6) then "Master the song" (6b) master it (Release "Mastered"), the WAV downloads (no axe violation), "Mark as finished" (7) finishes it and Next becomes "Listen to the master" (8).
- **E2E-UI-12 Phone.** At 375 × 812: bottom bar, the studio's own rail, no horizontal scroll on any page.
- **E2E-UI-13 Shortcuts toggle.** Turn off single-key shortcuts → `n` on home types into nothing and opens nothing; Ctrl/Cmd shortcuts still work.
- **E2E-UI-14 Credits.** Signed out, open `/credits` → one table row per source in FR-UI-20 with its licence, the source links with `rel="noopener noreferrer"`; the CMUdict notice equals the fenced block in `shared/data/NOTICE.md`; no raw Markdown shows; the page passes axe.
- **E2E-UI-15 Landing intent.** From a landing page, follow `/sign-up?service=record&bars=a%5Cnb&bpm=300` → the address bar shows `/sign-up` only, the hand-off adds one history entry (`/sign-up`) and Back returns to the landing page; a signed-in unverified artist following the same link lands on `/verify-email` with one entry added and Back returns to the landing page; `sessionStorage` holds `service` and `bars` but not the out-of-range `bpm`; a second user signing in on the device clears it. The full hand-off from the landing site is E2E-18.

Unit tests (Vitest, jsdom): landing-intent parsing and bounds; `toApiError` for problem, network, timeout, cancelled and contract cases; 401 single-flight; `safeNextPath`; guard decision function for every account state; retry predicate; key factories include every input; `apply-field-errors`; theme-init logic; error boundary fallback with a throwing child; chunk-reload marker; shortcut matcher with `isComposing`.

Build checks: `pnpm check` runs the type check, lint (jsx-a11y and the import boundaries, and no `dangerouslySetInnerHTML` once that rule is in the shared config) and unit tests; `pnpm build` checks the bundle budgets and fails without `shared/data/NOTICE.md`.

## 10. Open questions

None. Decisions taken here, with reasons: React Router data mode with loaders (`queryClient.query(sessionQuery)`) rather than middleware (stable, no future flag, and the guard reads the same cached session every page uses); theme stored per device (no server field, works before sign-in); single-key shortcuts can be turned off (WCAG 2.1.4); no remote client error logging (no third-party trackers, and the server already logs every failed API call).
