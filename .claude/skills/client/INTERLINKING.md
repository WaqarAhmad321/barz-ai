# Client foundation: edges to other modules

## Endpoints called

- auth/profile `GET /me` → `sessionQuery` (needs `email_verified` and `profile.onboarding_completed`; the shell also shows `profile.artist_name` and `avatar_url`); 401 resolves to `null`.
- auth `DELETE /auth/sessions/current` → sign-out cleanup (after a studio flush).
- core `GET /jobs/{job_id}` → `jobQuery` polling for every feature.

## Shared code features consume (`client/src/shared/`)

- `api/http.ts` `request(schema, config)` → every feature's fetchers.
- `api/errors.ts` `ApiError`, `toApiError` → feature error branches (`revision_conflict`, `draft_target_changed`, `ai_budget_exceeded`, `song_limit_reached`, …).
- `api/stream.ts` → ai co-writer SSE.
- `api/query-keys.ts` roots `session`, `songs`, `dashboard`, `beats`, `takes`, `analysis`, `mix`, `ai`, `profile`, `jobs` → each feature's key factory.
- `api/jobs.ts` `jobQuery(job_id)` → beats, recordings, analysis, mix.
- `session/` `sessionQuery`, `useSession()` → dashboard greeting, profile avatar in the shell, auth pages after sign-in.
- `studio/studio-context.ts` `StudioContext`, `useStudio()` → provided by songs; read by ai, lyric-engine, recordings, mix, beats. `openPanel("cowriter", { tool_request?: { tool, target } })` and `openPanel("flow", { tab?, query? })` are the panel intents.
- `studio/slots.ts` slot props → implemented by ai (`CowriterPane`, `BarTools`), lyric-engine (`FlowPane`, `BarDecor`), beats (`BeatPicker`).
- `lib/text-diff.ts` `diffBarWords(a, b)` (jsdiff `diffWords`, `Intl.Segmenter('ur')` for Urdu script) → songs compare, ai suggestion view.
- `forms/apply-field-errors.ts` → every form.
- `shortcuts/` `useShortcut` → studio, dashboard, recordings, mix.
- `ui/` shadcn primitives and tokens → every feature (look defined in `docs/design/app-ui.md`); shadcn `--primary` is our `accent`, shadcn `--accent` a hover surface (`raised`).

## Routes wired in `client/src/app/router.tsx`

- auth: `/sign-in`, `/sign-up` (reads the landing hand-off `service`, `bars`, `bpm`), `/forgot-password`, `/reset-password`, `/verify-email`, `/settings/account`, `/settings/sessions`.
- profile: `/onboarding`, `/profile`.
- dashboard: `/`.
- songs: `/songs/:songId` layout, `write`, `history`, `history/versions/:versionId`, `history/compare`.
- recordings: `/songs/:songId/record`, `record/new`, `record/takes/:takeId` (children of the studio layout).
- analysis: `record/takes/:takeId/analysis`, `record/compare`; recordings owns `record/ab`.
- mix: `/songs/:songId/mix` (child of the studio layout).
- beats: `/beats`, `/beats/:beatId`.
- client: `/settings` layout, `/settings/appearance` (theme, single-key shortcuts, lyric text size, always show rhyme letters), `/credits` (public; data licences from `shared/data/NOTICE.md`), `*`.

## Cross-feature cache rules

- Sign-in → `setQueryData(session)`; sign-out or 401 → `queryClient.clear()`.
- Feature-to-feature invalidation by root only, per the map in `docs/specs/client.md` FR-UI-06.

## Device storage shared with features

- `barz:draft:<user_id>:<song_id>` (written by songs) → removed here on sign-out and user switch.
- `barz:studio-panel` (songs), `barz:theme`, `barz:shortcuts`, `barz:lyric-size`, `barz:rhyme-letters` (here; the lyric-engine highlight layer reads `barz:rhyme-letters`, the editor reads `--lyric-size`).
- `sessionStorage` `barz:landing-intent` (here; the first song is created from it after onboarding).
- `BroadcastChannel('barz:session')` → sign-out reaches every tab.

## Server and deploy expectations

- Same-origin API at `VITE_API_BASE_URL` (`/api/v1` in production behind Caddy), cookie `SameSite=Lax`.
- One origin `https://app.<domain>` (no `api.<domain>`). CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` (inline `style` attributes for Radix popovers; theme-init is a file); `Referrer-Policy: no-referrer`; `Permissions-Policy: microphone=(self)`.
- Recording uses an AudioWorklet on the beat's AudioContext (24-bit PCM WAV); no MediaRecorder.
- Lint boundary: features import `shared/` and themselves; `features/studio` → `features/songs` is the one allowed edge; `app/` imports any feature.
