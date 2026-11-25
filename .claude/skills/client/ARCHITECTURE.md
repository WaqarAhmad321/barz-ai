# Client foundation: how it works

## What it does

The client foundation is the frame of the studio web app. It decides which page shows for which address and account state, draws the navigation around every page, talks to the API in one consistent way, keeps server data in one cache with shared rules, shows problems as friendly toasts or in-place errors, switches between dark and light, and gives the studio a common contract so its parts (editor, co-writer, lyric tools, recording, mixing) work together. Feature folders build the actual screens on top of it.

## Who uses it

- Every feature team (lane) in `client/src/features/*`, through `client/src/shared/`.
- The artist, indirectly: navigation, sign-in redirects, toasts, themes, shortcuts and accessibility all come from here.

## How a page loads

```mermaid
flowchart TD
  U[Artist opens /songs/42/write] --> R[Router matches route]
  R --> G{Guard loader: session query}
  G -->|401 → null| SI[/sign-in?next=/songs/42/write/]
  G -->|unverified| VE[/verify-email/]
  G -->|onboarding not done| OB[/onboarding/]
  G -->|ok| L[Lazy load page chunk + prefetch page data]
  L --> P[Page renders states from TanStack Query]
  P -->|any later 401| X[Clear cache, toast, go to sign-in with next]
```

Walk-through:
1. `client/src/app/router.tsx` holds the whole route map; every page is a lazy chunk.
2. Layout routes carry guards. Their loaders read the session (`GET /me`) from the query cache, fetching it once, and redirect by account state. Guest-only pages send signed-in artists home.
3. While the page's code downloads, its loader starts fetching the page's main data, so both arrive together.
4. The page reads data with `useQuery` and the same query options, and draws loading, empty, error and success itself.
5. Any later 401 means the session ended: the cache is cleared and the artist goes to sign-in, returning to the same page after. Unsaved lyrics stay on the device and are recovered.

## The API layer

One axios instance sends every request with the session cookie. Each fetcher names the Zod schema of its response; the response is parsed before any component sees it, so a contract drift shows up as one clear error instead of a crash deep in the UI. Every failure becomes an `ApiError` built from the server's problem+json, carrying the stable `code` features branch on (`revision_conflict`, `ai_budget_exceeded`) and the field errors forms show. The co-writer's streaming answers use a small `fetch` helper with the same errors.

## Server data rules

TanStack Query is the only place server data lives. Each feature has a key factory built on a root registered in `shared/api/query-keys.ts`; when one feature's change affects another's screens, it invalidates that root. The invalidation map in `docs/specs/client.md` FR-UI-06 says which change refreshes what. Queries retry only on network trouble and server errors; mutations never retry by themselves.

## The studio contract

Inside a song, several features share one screen. The songs studio shell provides a `StudioContext` (the song, the live draft, the selection, `flushDraft`, `adoptServerDraft`, `insertIntoBar`, panel control) and renders slots (co-writer pane, flow pane, per-bar highlights, bar tools, beat picker) that the router fills with lazy components from their features. Record and Mix are child routes reading the same context. So no feature imports another, and each still loads only when used.

## Data

No server data. Device storage holds the theme, the shortcuts toggle, the studio panel state and unsaved lyric copies; the table is in `docs/specs/client.md` §5.

## Connections

- auth: `GET /me`, sign-out, the session's account facts (`email_verified`, `profile.onboarding_completed`), auth pages in the route map.
- core: `GET /jobs/{id}` polling, the problem+json schema in `shared/src/contracts/common.ts`.
- songs: provides the studio context and renders the slots; uses `shared/lib/text-diff.ts`.
- ai, lyric-engine, recordings, mix, beats: plug into the studio through slots and child routes.
- Every edge: [INTERLINKING.md](INTERLINKING.md).

## Key decisions

- Guards run in route loaders using the cached session, not in components, so there is no flash of a page the artist cannot see.
- Toasts are for background problems and actions; first-load errors are drawn where the data would be.
- The theme is set by a tiny script file before the first paint, which avoids a flash and keeps the CSP free of inline scripts.
- A crash in a studio tab or panel is contained there; the editor and its autosave keep running.
- After a deploy, a stale chunk triggers one reload instead of a blank screen.

## Rules and limits

- WCAG 2.2 AA: landmarks, skip links, focus on navigation, visible focus, keyboard paths, 24 px targets, reduced motion, single-key shortcuts that can be turned off.
- Supported browsers: Chrome and Edge 120+, Firefox 125+, Safari and iOS 17+; older ones get a clear notice.
- Budgets: 150 KB gzip JavaScript for the sign-in route, 250 KB for any route chunk.
- No tokens in JavaScript, no raw HTML from user content, no third-party scripts.

## How it is tested

- Unit tests (Vitest, jsdom) for the pure parts: error normalisation, the 401 single-flight, `safeNextPath`, the guard decision, key factories, field-error mapping, theme init, boundaries, the shortcut matcher.
- Browser journeys `J-UI-01` to `J-UI-13` (Playwright on the running stack): guards, redirects, session end, sign-out cleanup, open redirect, not found, theme, server down, offline, keyboard and axe, phone layout, the shortcuts toggle. Order and steps: [FLOWS.md](FLOWS.md).
- `pnpm check` adds lint (a11y and import boundaries) and `size-limit`.

## Where the code lives

- `client/src/app/`: `router.tsx` (route map, guards, slots wiring), `providers.tsx` (QueryClient, Toaster, theme), shell layouts, root and not-found pages, settings layout and the Appearance pane.
- `client/src/shared/api/`: `http.ts`, `errors.ts`, `stream.ts`, `query-keys.ts`, `query-client.ts`, `jobs.ts`.
- `client/src/shared/session/`: `sessionQuery`, guard decision, sign-out cleanup.
- `client/src/shared/studio/`: `studio-context.ts`, `slots.ts`.
- `client/src/shared/ui/` (shadcn primitives), `shared/forms/`, `shared/shortcuts/`, `shared/lib/text-diff.ts`, `shared/config.ts`.
- `client/public/theme-init.js`, `client/index.html`, `client/vite.config.ts`.
- Related ADRs: 0002 (shared contracts), 0003 (cookie sessions).
