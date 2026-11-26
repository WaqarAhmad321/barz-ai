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

- One axios instance (`shared/api/http.ts`, `withCredentials`); fetchers go through `request(schema, config)`, which Zod-parses every response. Never `as`-cast network data. The only other transport is `shared/api/stream.ts` for SSE.
- Every failure is an `ApiError` (`kind`, `status`, `code`, `detail`, `field_errors`, `retry_after_seconds`, `problem`).
- A 401 outside `/auth/*` and the session probe clears the query cache and redirects to sign-in once, with `next`.
- The session probe turns 401 into `null`; any other error is a retryable error, never a sign-out.
- `next` is used only when `safeNextPath` accepts it (one leading `/`, same origin).
- Guard loaders `await ensureQueryData(sessionQuery)` and throw `redirect`; page loaders only `prefetchQuery`.
- Key roots live in `shared/api/query-keys.ts`; features build factories on their root; cross-feature invalidation uses roots only. Keys include every query input.
- Retries: queries twice for network, timeout and 5xx only; mutations never.
- Toasts: mutations unless `meta.errorsShownInline`; queries only when they already had data.
- Features import only `shared/` and themselves (lint-enforced); the one exception is `features/studio` → `features/songs`. `app/` may import any feature.
- The theme is applied by `/theme-init.js` in `<head>` before first paint; no inline scripts (CSP `script-src 'self'`; inline `style` attributes allowed for Radix).
- shadcn `--primary` = our `accent`; shadcn `--accent` is only a hover surface (`raised`).
- Studio panel intents: `openPanel("cowriter", { tool_request?: { tool, target } })` and `openPanel("flow", { tab?: "flow" | "rhymes", query? })`.
- Routes include `/songs/:songId/record/{new,takes/:takeId,takes/:takeId/analysis,ab,compare}`, public `/credits` and `/settings/{account,sessions,appearance}`; the `/sign-up` route loader keeps the valid landing intent (`service`, `bars`, `bpm`) in `sessionStorage` `barz:landing-intent`, strips it with `history.replaceState`, and the first song is created after onboarding; another user signing in clears it.
- No MediaRecorder: in-app capture is an AudioWorklet writing WAV.
- Sign-out and user switch remove `barz:draft:*` copies of the other or signed-out user and call `queryClient.clear()`.
- Single-key shortcuts ignore text fields and `isComposing`, and obey the per-device toggle.
- Appearance keys: `barz:theme`, `barz:shortcuts`, `barz:lyric-size`, `barz:rhyme-letters`; `/credits` is public and built from `shared/data/NOTICE.md`.
- Every device-storage read and write is wrapped in `try`/`catch`.

## Settled decisions

| Decision | Why |
|---|---|
| React Router v7 data mode, `createBrowserRouter`, `lazy` per route | Code splitting and guard loaders without framework mode |
| Guards in loaders with `ensureQueryData`, not route middleware | Stable API, no future flag; same cached session as the UI |
| Studio context and lazy slots wired in `app/router.tsx` | Studio features cooperate without importing each other |
| Dark default, light and system, stored per device | Works before sign-in; no server field |
| sonner toasts, react-error-boundary for panels | shadcn's toast; panel crashes stay local |
| No remote client error logging | No third-party trackers; the server logs failed calls |
| Supported: Chrome/Edge 120+, Firefox 125+, Safari/iOS 17+ | `Intl.Segmenter` and `BroadcastChannel` are needed |
| Budgets: sign-in ≤ 150 KB gzip JS, route chunk ≤ 250 KB, checked by `size-limit` | Fast first load on a mid phone |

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
pnpm --filter @barz/client lint               # jsx-a11y and import boundaries
pnpm --filter @barz/client build              # chunk sizes; size-limit runs in pnpm check
pnpm e2e --grep "E2E-UI"                        # browser journeys E2E-UI-01 … 15 on the running stack
pnpm check                                    # everything, before done
```
