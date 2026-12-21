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
1. `client/src/app/router.tsx` holds the whole route map; every page is a lazy chunk. The studio (Studio v2: a progress rail of Idea, Write, Record, Stems, Mix, Release with a Next button, a timeline dock and a transport bar) has the pages `write`, `record`, `stems`, `mix`, `release`, `history`; Record (the booth, on the shell transport) adds child routes `record/new` (a redirect to `record#booth`), `record/takes/:takeId`, `record/takes/:takeId/analysis`, `record/ab` and `record/compare`. `/credits` (public) lists the data licences from `shared/data/NOTICE.md`; settings has `/settings/account`, `/settings/sessions` and `/settings/appearance` (theme, single-key shortcuts, lyric text size, always show rhyme letters).
2. Layout routes carry guards. Their loaders read the session (`GET /me`) from the query cache, fetching it once, and redirect by account state. Guest-only pages send signed-in artists home.
3. While the page's code downloads, its loader starts fetching the page's main data, so both arrive together.
4. The page reads data with `useQuery` and the same query options, and draws loading, empty, error and success itself.
5. Any later 401 means the session ended: the cache is cleared and the artist goes to sign-in, returning to the same page after. Unsaved lyrics stay on the device and are recovered.

## The API layer

One axios instance sends every request with the session cookie. Each fetcher names the Zod schema of its response; the response is parsed before any component sees it, so a contract drift shows up as one clear error instead of a crash deep in the UI. Every failure becomes an `ApiError` built from the server's problem+json, carrying the stable `code` features branch on (`revision_conflict`, `ai_budget_exceeded`) and the field errors forms show. The co-writer's streaming answers use a small `fetch` helper with the same errors.

## Server data rules

TanStack Query is the only place server data lives. Each feature has a key factory built on a root registered in `shared/api/query-keys.ts`; when one feature's change affects another's screens, it invalidates that root. The invalidation map in `docs/specs/client.md` FR-UI-06 says which change refreshes what. Queries retry only on network trouble and server errors; mutations never retry by themselves.

## The studio contract

Inside a song, several features share one screen. The songs studio shell provides a `StudioContext` (the song, the live draft, the selection, `flushDraft`, `adoptServerDraft`, `insertIntoBar`, `openPanel`) and renders slots (co-writer pane with its bar tools, flow pane, per-bar highlights, beat picker) that the router fills with lazy components from their features. Record and Mix are child routes reading the same context. Panel intents: `openPanel("cowriter", { tool_request?: { tool, target } })` opens the co-writer with that tool's options ready on the target bars (the flow pane's "Ask the co-writer about this flow" sends `flow_feedback` on the section); `openPanel("flow", { tab?: "flow" | "rhymes", query? })` opens the flow pane, which hosts the Rhymes tab. So no feature imports another, and each still loads only when used.

## Data

No server data. Device storage holds the theme, the shortcuts toggle, `barz:lyric-size`, `barz:rhyme-letters`, the studio panel state and unsaved lyric copies; `sessionStorage` `barz:landing-intent` holds the landing hand-off; the table is in `docs/specs/client.md` §5.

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
- shadcn's `--primary` maps to our `accent`; shadcn's own `--accent` is only a hover surface (`raised`).
- `/sign-up` reads the landing hand-off (`service`, `bars`, `bpm`), keeps the valid values in `sessionStorage` (`barz:landing-intent`) and removes them from the address by replacing the history entry; after onboarding the client creates the first song from them and opens the studio tab named by `service`.
- A crash in a studio tab or panel is contained there; the editor and its autosave keep running.
- After a deploy, a stale chunk triggers one reload instead of a blank screen.

## Rules and limits

- WCAG 2.2 AA: landmarks, skip links, focus on navigation, visible focus, keyboard paths, 24 px targets, reduced motion, single-key shortcuts that can be turned off.
- Supported browsers: Chrome and Edge 120+, Firefox 125+, Safari and iOS 17+; older ones get a clear notice.
- Budgets: 220 KB gzip JavaScript for the sign-in route, 250 KB for any route chunk; the toaster loads after first paint.
- No tokens in JavaScript, no raw HTML from user content, no third-party scripts.
- The app runs under the CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` and `Permissions-Policy: microphone=(self)`; one origin `https://app.<domain>` serves the client and `/api/v1`.
- In-app capture is an AudioWorklet writing 24-bit PCM WAV; the client never uses MediaRecorder.

## How it is tested

- Unit tests (Vitest, jsdom) for the pure parts: error normalisation, the 401 single-flight, `safeNextPath`, the guard decision, key factories, field-error mapping, theme init, boundaries, the shortcut matcher.
- Browser journeys `E2E-UI-01` to `E2E-UI-15` (Playwright on the running stack): guards, redirects, session end, sign-out cleanup, open redirect, not found, theme, server down, offline, keyboard and axe, phone layout, the shortcuts toggle, credits, landing intent (the full hand-off is E2E-18). Until the auth API answers `GET /me`, they stub the session in the browser and switch to the real API on their own. Order and steps: [FLOWS.md](FLOWS.md).
- `pnpm check` adds lint with the import boundaries; `pnpm build` checks the bundle budgets.

## Where the code lives

- `client/src/app/`: `router.tsx` (route map), `guards.ts` (guard, landing intent and not-found loaders), `query-client.ts` (the one QueryClient, retries and toasts), `providers.tsx`, `shell/` (rail, phone bars, offline banner, shortcuts dialog), `routes/` (root layout, root, page and tab errors, not found, settings layout, Appearance), `credits/`.
- `client/src/shared/api/`: `http.ts` (axios and the 401 handler), `api-error.ts`, `request.ts`, `error-message.ts`, `query-keys.ts`, `query-meta.ts`.
- `client/src/shared/session/`: `sessionQuery`, `decideAccess`, `safeNextPath`, landing intent, sign-out and draft-copy cleanup.
- `client/src/shared/audio/`: the transport (clock maths in `transport-clock.ts`, musical time, peaks, waveform, ruler, playhead).
- `client/src/shared/studio/`: `StudioFrame` (top bar, rail, page, side panel, dock, transport), `StepRail` (the progress rail and its phone sheet), `studio-steps.ts` (the steps and their routes), `lane-mix.ts` (one mute/solo/volume state for the timeline lanes and the stems tray), `split-layout.ts` (where an open split's stems lie and which lanes it quiets), `draft-bars.ts` with `bar-clock-context.ts` (bar placement from the beat's first downbeat). `studio-context.ts` (what the song studio gives every page) and `slots.ts` (what features fill without the studio importing them).
- `client/src/shared/ui/` (primitives, state blocks, knob, level meter, A/B toggle, job progress), `shared/shortcuts/`, `shared/theme/`, `shared/preferences/`, `shared/a11y/`, `shared/shell/`, `shared/config.ts`.
- `client/public/theme-init.js`, `client/index.html`, `client/vite.config.ts`, `client/scripts/check-bundle-budgets.ts`.
- Related ADRs: 0002 (shared contracts), 0003 (cookie sessions).
