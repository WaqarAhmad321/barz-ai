# Client foundation: edges to other modules

## Endpoints called

- auth/profile `GET /me` → `sessionQuery` (needs `email_verified` and `profile.onboarding_completed`; the shell also shows `profile.artist_name` and `avatar_url`); 401 resolves to `null`.
- auth `DELETE /auth/sessions/current` → sign-out cleanup (after a studio flush).
- core `GET /jobs/{job_id}` → `jobQuery` polling for every feature.

## Shared code features consume (`client/src/shared/`)

- `api/http.ts` `request(schema, config)` → every feature's fetchers.
- `api/errors.ts` `ApiError`, `toApiError` → feature error branches (`revision_conflict`, `draft_target_changed`, `ai_budget_exceeded`, `song_limit_reached`, …).
- `api/request.ts` `request(schema, config)`, `api/error-message.ts` `messageForError` → every feature's fetchers and error states.
- `api/stream.ts` → ai co-writer SSE (not built yet).
- `api/query-keys.ts` roots `session`, `songs`, `dashboard`, `beats`, `takes`, `analysis`, `mix`, `stems`, `ai`, `profile`, `jobs` → each feature's key factory; the studio shell reads takes, beats and stem splits under their owners' roots, so their invalidations refresh the rail and timeline.
- `api/jobs.ts` `jobQuery(job_id)` → beats, recordings, analysis, mix (waits on core's job contract); `ui/job-progress.tsx` `JobProgress` draws it.
- `audio/` `TransportProvider`, `useTransport`, `useTransportState`, `useTransportFrame`, `PeaksWaveform`, `PeaksCanvas` (a still clip waveform), `decodedFileQuery`, `peaksDocument`, `TimelineRuler`, `Playhead`, musical time → beats, recordings, analysis, mix, the studio shell.
- `ui/` `Knob`, `LevelMeter` (+ `holdPeak`), `AbToggle`, `EmptyState`, `ErrorState`, `LoadingBlock`, `notifySuccess`/`notifyError` → every feature.
- `studio/studio-frame.tsx` `StudioFrame` (title, meta, status, saveState, rail, rightPanel, dock, transport) and `studio/step-rail.tsx` `StepRail` (the Studio v2 progress rail; with `statuses: null`, the frame's own rail while the song opens or fails, it still navigates) → songs' `SongStudio`, filled by `features/studio` through `StudioChrome`. `studio/studio-steps.ts` holds the seven steps, `stepAtPath`, `pageHasOwnPlayer` and `studioPath`; the frame registers 1 to 6 and Ctrl/Cmd+1 to 6.
- `shell/intents.ts` `readsNewSongIntent(location.state)` → dashboard opens its New song dialog when the shell's New song sends the artist home, then clears that location state with `navigate(".", { replace: true, state: null })`, so Back, a reload or closing the dialog never reopens it.
- `preferences/preferences.ts` `lyricSizePreference`, `rhymeLettersPreference` → songs editor and lyric-tools.
- `session/sign-out.ts` `registerBeforeSignOut(task)` → the studio registers `flushDraft`; `handleSignedIn(queryClient, user)` → auth after sign-in.
- `session/` `sessionQuery`, `useSession()` → dashboard greeting, profile avatar in the shell, auth pages after sign-in. Its schema is local until `shared/src/contracts/auth.ts` exports the `/me` response.
- `studio/studio-context.ts` `StudioContext`, `useStudio()` (waits on `shared/src/contracts/songs.ts`) → provided by songs; read by ai, lyric-engine, recordings, mix, beats. `openPanel("cowriter", { tool_request?: { tool, target } })` and `openPanel("flow", { tab?, query? })` are the panel intents.
- `studio/slots.ts` slot props → implemented by ai (`CowriterPane`, props `{ tool_request, suggestion_request }`; `BarNote`), lyric-engine (`FlowPane`, `BarDecor`, `BarMeta`, `EditorLegend`), beats (`BeatPicker`).
- `lib/text-diff.ts` `diffBarWords(a, b)` (jsdiff `diffWords`, `Intl.Segmenter('ur')` for Urdu script) → songs compare, ai suggestion view.
- `forms/apply-field-errors.ts` → every form.
- `shortcuts/shortcuts-context.ts` `useShortcut({ keys, scope, description, handler, enabled })` → studio, dashboard, recordings, mix.
- `ui/` shadcn primitives and tokens → every feature (look defined in `docs/design/app-ui.md`); shadcn `--primary` is our `accent`, shadcn `--accent` a hover surface (`raised`).

## Routes wired in `client/src/app/router.tsx`

- auth: `/sign-in`, `/sign-up` (reads the landing hand-off `service`, `bars`, `bpm`), `/forgot-password`, `/reset-password`, `/verify-email`, `/settings/account`, `/settings/sessions`.
- profile: `/onboarding`, `/profile`.
- dashboard: `/`.
- songs: `/songs/:songId` layout (`features/studio`), `write`, `stems` (`features/stems`, the stems tray), `history`, `history/versions/:versionId`, `history/compare`.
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
- `barz:studio-panel` (songs), `barz:timeline` (studio dock open state and height), `barz:theme`, `barz:shortcuts`, `barz:lyric-size`, `barz:rhyme-letters` (here; the lyric-engine highlight layer reads `barz:rhyme-letters`, the editor reads `--lyric-size`).
- `sessionStorage` `barz:landing-intent` (here; `readLandingIntent()`/`clearLandingIntent()`; the first song is created from it after onboarding).
- Credits: `virtual:barz-data-notice` reads `shared/data/NOTICE.md` (engine) at build time, and `vite build` fails without it. The page renders the Markdown subset the engine writes (headings, paragraphs, lists, bold, inline code, `https` links, one table row per source, the CMU notice in a fenced block); anything outside it shows as text.
- e2e: `e2e/tests/support/session.ts` `openArtistSession(context, request, state)` → any journey that needs an artist in an account state; it uses the auth API (`createArtist`, `signInByApi` in `support/stack.ts`) once `GET /me` answers 401 signed out, and until then stubs `GET /me` and `DELETE /auth/sessions/current` in the browser.
- `BroadcastChannel('barz:session')` → sign-out reaches every tab.

## Server and deploy expectations

- Same-origin API at `VITE_API_BASE_URL` (`/api/v1` in production behind Caddy), cookie `SameSite=Lax`.
- One origin `https://app.<domain>` (no `api.<domain>`). CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` (inline `style` attributes for Radix popovers; theme-init is a file); `Referrer-Policy: no-referrer`; `Permissions-Policy: microphone=(self)`.
- Recording uses an AudioWorklet on the beat's AudioContext (24-bit PCM WAV); no MediaRecorder.
- Lint boundary: features import `shared/` and themselves; `features/studio` → `features/songs` is the one allowed edge; `app/` imports any feature.
