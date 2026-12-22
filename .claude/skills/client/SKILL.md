---
name: client
description: BARZ AI client foundation. The route map and lazy routes, app shell and navigation, auth guard and redirects, session lifecycle, the one axios instance with problem+json errors and Zod-parsed responses, TanStack Query defaults, key roots and the invalidation map, job polling, toasts, error boundaries, theming, the studio context and slots contract, forms, shortcuts, code splitting, accessibility and browser support. Use when touching any file under the paths below.
paths:
  - "client/src/app/**"
  - "client/src/shared/**"
  - "client/index.html"
  - "client/public/**"
  - "client/vite.config.ts"
  - "client/tsconfig*.json"
  - "client/eslint.config.*"
  - "client/package.json"
  - "e2e/tests/e2e-ui-*.spec.ts"
---

# Client foundation

What it is, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: `docs/specs/client.md`.

## Invariants

- One axios instance (`shared/api/http.ts`, `withCredentials`); fetchers go through `request(schema, config)` in `shared/api/request.ts`, which Zod-parses every response and turns a mismatch into a `contract` error. Never `as`-cast network data. The only other transport is `shared/api/stream.ts` for SSE.
- Every failure is an `ApiError` (`kind`, `status`, `code`, `detail`, `fieldErrors`, `retryAfterSeconds`, `problem`); `messageForError` gives the spec's words per kind and `isRetryableError` drives query retries.
- A 401 outside `/auth/*` and the session probe clears the query cache and redirects to sign-in once, with `next`.
- The session probe turns 401 into `null`; any other error is a retryable error, never a sign-out.
- `next` is used only when `safeNextPath` accepts it (one leading `/`, same origin).
- Guard loaders `await queryClient.query(sessionQuery)` and return `redirectFrom(request, to)` (TanStack 5.108 deprecates `ensureQueryData`/`prefetchQuery`; lint forbids throwing a Response); the decision is the pure `decideAccess` in `shared/session/access.ts`. Every loader redirect goes through `redirectFrom`: `replace` when the browser already shows the requested URL or the request continues a chain that started with a replace (it remembers the targets; only the last hop's action is committed), a push on in-app navigation.
- Key roots live in `shared/api/query-keys.ts`; features build factories on their root; cross-feature invalidation uses roots only. Keys include every query input.
- Retries: queries twice for network, timeout and 5xx only; mutations never.
- Toasts: mutations unless `meta.errorsShownInline`; queries only when they already had data.
- Features import only `shared/` and themselves (lint-enforced); the one exception is `features/studio` → `features/songs`. `app/` may import any feature.
- The theme is applied by `public/theme-init.js` in `<head>` before first paint (`data-theme`, the `dark` class, `color-scheme`); no inline scripts. `startThemeSync` keeps it and `meta[name=theme-color]` in step after load. `data-theme` on any element makes a themed island.
- shadcn `--primary` = our `accent`; shadcn `--accent` is only a hover surface (`raised`).
- Studio panel intents: `openPanel("cowriter", { tool_request?: { tool, target } })` and `openPanel("flow", { tab?: "flow" | "rhymes", query? })`.
- Routes include `/songs/:songId/record/{new,takes/:takeId,takes/:takeId/analysis,ab,compare}`, public `/credits` and `/settings/{account,sessions,appearance}`; the `/sign-up` route loader keeps the valid landing intent (`service`, `bars`, `bpm`) in `sessionStorage` `barz:landing-intent`, strips it by replacing the history entry, and the first song is created after onboarding; another user signing in clears it.
- No MediaRecorder: in-app capture is an AudioWorklet writing WAV.
- Sign-out and user switch remove `barz:draft:*` copies of the other or signed-out user and call `queryClient.clear()`.
- Shortcuts register through `useShortcut` (`shared/shortcuts/shortcuts-context.ts`); keys without Ctrl/Cmd/Alt ignore text fields, `contenteditable`, dialogs and `isComposing`, and obey the per-device toggle; Space and Enter leave focused buttons alone.
- One Web Audio transport per studio (`shared/audio/`): `TransportProvider` (disposes the transport on unmount), `useTransport`, `useTransportFrame`; sources start on one context time and others schedule on `contextTimeAt`. Waveforms draw server peaks on canvas; no wavesurfer.js. The studio layout provides the song's transport; pages that still nest their own (`pageHasOwnPlayer`) hide the shell's play, stop, clock and Space and stop it on arrival. Mix plays on the shell transport; its console docks through `shared/studio/console-slot.ts` (the dock compacts beside it), meters tap the transport through the session's `meterTap`, and a page answers the Next button's "on this step" rows through the session's `setStepAction`.
- Inside a song the app rail is not rendered: the studio's top bar (back link, wordmark) and its progress rail (`<nav aria-label="Song">`) are the navigation. A rail step is named by its content (label, then `sr-only` state words, then the status line), never by an `aria-label`.
- The shell's New song navigates to `/` with `newSongLocationState` (`shared/shell/intents.ts`); the dashboard opens its dialog when `readsNewSongIntent(location.state)`.
- Appearance keys: `barz:theme`, `barz:shortcuts` (`on`/`off`), `barz:lyric-size` (`s`/`m`/`l`, applied as `html[data-lyric-size]`), `barz:rhyme-letters` (`always`/`auto`); `/credits` is public and built from `shared/data/NOTICE.md` through `virtual:barz-data-notice` (the production build fails without it), parsed by `parseNoticeMarkdown` into blocks that `NoticeDocument` renders as elements, never as raw HTML.
- Every device-storage read and write is wrapped in `try`/`catch`.

## Settled decisions

| Decision | Why |
|---|---|
| React Router v7 data mode, `createBrowserRouter`, `lazy` per route | Code splitting and guard loaders without framework mode |
| Guards in loaders with `queryClient.query(sessionQuery)`, not route middleware | Stable API, no future flag; same cached session as the UI |
| Studio context and lazy slots wired in `app/router.tsx` | Studio features cooperate without importing each other |
| Dark default, light and system, stored per device | Works before sign-in; no server field |
| sonner toasts, react-error-boundary for panels | shadcn's toast; panel crashes stay local |
| No remote client error logging | No third-party trackers; the server logs failed calls |
| Supported: Chrome/Edge 120+, Firefox 125+, Safari/iOS 17+ | `Intl.Segmenter` and `BroadcastChannel` are needed |
| Budgets: sign-in ≤ 224 KB gzip JS (library floor about 170 KB plus about 20 KB of forms; sonner is lazy), route chunk ≤ 250 KB, checked from the Vite manifest by `client/scripts/check-bundle-budgets.ts` in `pnpm build` | Globs can't tell which hashed chunks a route loads; the manifest's import graph can |
| Waveform drawn from peaks on canvas, not wavesurfer.js | One AudioContext clock drives every source; the server already makes the peaks |

## Read next

| Need | File |
|---|---|
| Requirements, route map, journeys | `docs/specs/client.md` |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys in client call order | [FLOWS.md](FLOWS.md) |
| Known traps | [LESSONS.md](LESSONS.md) |
| Tokens, fonts, components, look | `docs/design/app-ui.md` |
| Studio shell that provides the context | `.claude/skills/songs/SKILL.md` |
| Auth endpoints and `/me` | `docs/specs/auth.md`, `docs/specs/profile.md` |

## Verify

```bash
pnpm --filter @barz/client test               # unit: http errors, guard decisions, keys, theme, boundaries
pnpm lint                                     # eslint (jsx-a11y, import boundaries) and prettier
pnpm --filter @barz/client build              # vite build, then the gzip budgets from the manifest
pnpm e2e --grep "E2E-UI"                        # browser journeys E2E-UI-01 … 15 on the running stack
pnpm check                                    # everything, before done
```
