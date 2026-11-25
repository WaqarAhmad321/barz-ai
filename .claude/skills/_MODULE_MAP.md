# Module map

Thirteen modules. Each row says what the module does, which folders it owns, which collections it owns and which API paths it serves. A module writes only to its own collections; it reads another module's data only through that module's exported service functions.

## Modules

| Code | Module | Does | Spec |
|---|---|---|---|
| CORE | core | Config, logging, errors, database, sessions middleware, rate limits, file storage, email, background jobs, the Claude and audio-service clients, health | `docs/specs/core.md` |
| AUTH | auth | Sign up, email verification, log in and out, sessions, password reset and change, account deletion | `docs/specs/auth.md` |
| PROF | profile | Artist profile: name, bio, picture, genres, languages | `docs/specs/profile.md` |
| SONG | songs | Song projects: brief (theme, mood, tone, notes), lyric draft with sections and bars, status, autosave, versions, compare, restore, creative history | `docs/specs/songs.md` |
| DASH | dashboard | The workspace home: songs by status, progress, recent activity, search | `docs/specs/dashboard.md` |
| UI | client | The client foundation: app shell, routing, design system, API layer, auth guard, error handling, theming | `docs/specs/client.md` |
| LYR | lyric-engine | Our own code: Roman Urdu and English sound keys, syllables, rhyme scoring, rhyme finder, flow and structure analysis | `docs/specs/lyric-engine.md` |
| AI | ai | Co-writer chat, bar tools (rewrite, punchline, continue, hook, titles, structure, feedback), suggestions with accept, reject and edit, usage budget | `docs/specs/ai.md` |
| BEAT | beats | Beat library: upload, tags, BPM and key, filters, matching beats to a song | `docs/specs/beats.md` |
| REC | recordings | Takes: record in the browser over a beat, upload, latency calibration, waveforms, playback, compare | `docs/specs/recordings.md` |
| ANA | analysis | Audio analysis of beats and takes: tempo, key, loudness, timing against the beat, lyric alignment, pauses, clarity, pitch; plain-language delivery feedback | `docs/specs/analysis.md` |
| MIX | mix | Studio engineering: vocal enhancement chains, multi-track mix (beat, main, doubles, ad-libs), mastering, before and after, export, engineer feedback | `docs/specs/mix.md` |
| LAND | landing | The public marketing site | `docs/design/landing.md` |

## Ownership (what each lane may edit)

| Module | Server | Client | Shared | Other |
|---|---|---|---|---|
| core | `server/src/core/`, `server/src/main.ts`, `server/src/app.ts`, `server/src/config.ts`, the migration runner, `server/test/support/`, `server/test/fakes/` | — | `shared/src/contracts/common.ts` | `docker-compose*.yml`, `deploy/`, `.github/` |
| auth | `server/src/modules/auth/` | `client/src/features/auth/` | `shared/src/contracts/auth.ts` | |
| profile | `server/src/modules/profile/` | `client/src/features/profile/` | `shared/src/contracts/profile.ts` | |
| songs | `server/src/modules/songs/` | `client/src/features/songs/`, `client/src/features/studio/` (editor shell) | `shared/src/contracts/songs.ts` | |
| dashboard | `server/src/modules/dashboard/` | `client/src/features/dashboard/` | `shared/src/contracts/dashboard.ts` | |
| client | — | `client/src/app/`, `client/src/shared/` (including the shared Web Audio transport and peaks waveform in `shared/audio/` that beats, recordings, analysis and mix use), `client/index.html`, client config | `shared/styles/tokens.css` (design tokens; landing imports it too) | |
| lyric-engine | — | `client/src/features/lyric-tools/` (highlights, rhyme finder, flow panel) | `shared/src/engine/` (published as `@barz/shared/engine`), `shared/data/` (sources and the built `dist/` bundle), `shared/test/{engine,journeys,fixtures}/` | the copy of the engine data bundle in `landing/public/` is produced by the landing build from `shared/data/dist/` |
| ai | `server/src/modules/ai/` | `client/src/features/cowriter/` | `shared/src/contracts/ai.ts` | `scripts/ai-eval/` |
| beats | `server/src/modules/beats/` | `client/src/features/beats/` | `shared/src/contracts/beats.ts` | |
| recordings | `server/src/modules/recordings/` | `client/src/features/recordings/` | `shared/src/contracts/recordings.ts` | |
| analysis | `server/src/modules/analysis/` | `client/src/features/analysis/` | `shared/src/contracts/analysis.ts` | `audio/app/analysis/`, `audio/tests/analysis/`, `audio/eval/` |
| mix | `server/src/modules/mix/` | `client/src/features/mix/` | `shared/src/contracts/mix.ts` | `audio/app/dsp/`, `audio/tests/dsp/` |
| landing | — | — | — | `landing/` |

The scaffold creates every folder above, registers every module's router in `server/src/app.ts`, every page route in `client/src/app/router.tsx`, every contract export in `shared/src/index.ts`, and the audio service shell (`audio/app/main.py`, `audio/app/core/`), which core owns afterwards. After that, lanes touch only their own rows. Each lane adds its own migration files to `server/migrations/`, named `<timestamp>-<module>-<what>.cjs`; core owns the runner and its config.

## Collections

| Collection | Owner | Holds |
|---|---|---|
| `users` | auth | email, password hash, email_verified_at, status |
| `sessions` | auth | hashed session token, user_id, expires_at (TTL), user agent |
| `auth_tokens` | auth | hashed one-time tokens for email verification and password reset (TTL) |
| `profiles` | profile | one per user: artist name, bio, avatar file, genres, languages |
| `songs` | songs | brief, status, lyric draft (sections and bars, bounded), draft revision, beat_id |
| `song_versions` | songs | named and automatic snapshots of a song's lyrics |
| `chat_messages` | ai | the co-writer conversation per song |
| `suggestions` | ai | every AI suggestion: kind, target bars, original, proposal, status (pending, accepted, rejected, edited) |
| `ai_usage` | ai | per-user daily token and request counters |
| `beats` | beats | title, tags, bpm (detected and confirmed), key, file, analysis status |
| `takes` | recordings | song, lyric version, beat, file, capture timing and latency compensation (the beat offset is derived from them), role (main, double, ad-lib) |
| `analyses` | analysis | results for one beat or take, versioned by analyser version |
| `mixes` | mix | one mix per song: tracks, per-track chains and levels, master settings |
| `renders` | mix | rendered files: enhanced vocals, mix previews, masters, with settings hash and loudness |
| `files` | core | every stored file: owner, kind, mime, bytes, duration, storage key |
| `jobs` | core | background jobs: type, status, lease, attempts, error |
| `rate_limits` | core | rate-limit counters (TTL) |
| `changelog`, `changelog_lock` | core | migrate-mongo's applied migrations and its run lock |

## API paths

All under `/api/v1`. Exact request and response shapes are the Zod contracts in `shared/src/contracts/`, and the generated `docs/api/openapi.yaml`.

| Prefix | Owner |
|---|---|
| `/health`, `/health/ready` | core |
| `/files/{file_id}` (owner-only streaming with Range) | core |
| `/jobs/{job_id}` | core |
| `/auth/*` | auth |
| `/me`, `/me/password`, `/me/deletion` | auth |
| `/me/profile`, `/me/avatar` | profile |
| `/songs`, `/songs/{song_id}`, `/songs/{song_id}/versions/*`, `/songs/{song_id}/history` | songs |
| `/dashboard` | dashboard |
| `/songs/{song_id}/chat`, `/songs/{song_id}/suggestions/*`, `/ai/usage`, `/ai/rhymes` | ai |
| `/beats/*`, `/songs/{song_id}/beat-matches` | beats |
| `/songs/{song_id}/takes/*`, `/takes/{take_id}` | recordings |
| `/takes/{take_id}/analysis`, `/beats/{beat_id}/analysis`, `/takes/{take_id}/feedback` | analysis |
| `/songs/{song_id}/mix/*`, `/renders/{render_id}`, `/mix/presets` | mix |

## Job types

| Job type | Owner | Does |
|---|---|---|
| `ingest_audio` | analysis | decode an upload into a working file, a streaming copy and waveform peaks |
| `analyze_beat`, `analyze_take` | analysis | run the audio analysis and store an `analyses` record |
| `delivery_feedback` | ai | turn a take's analysis into plain feedback |
| `render_chain`, `render_mix`, `render_master` | mix | render an enhanced stem, a mix, a master |
| `mix_feedback` | ai (called by mix) | engineer-style notes on a mix |
| `render_sweep` | mix | recurring clean-up of expired renders |
| `purge_song` | songs | remove a deleted song's data across modules |
| `send_email` | core | deliver one queued email with retries |
| `cleanup_storage` | core | remove orphaned files and expired data |
| `delete_account` | auth | run the account-deletion cascade, then remove the user's files |

## Audio service (internal)

`audio/` is reachable only from the server on the internal network, authenticated by a shared token header. It is stateless: the server and the audio service share the storage volume, the server sends storage keys for inputs and output locations, and the audio service returns JSON. Server job workers call it; browsers never do. Endpoints are versioned under `/v1/` and grouped by owner: `/v1/ingest/*` and `/v1/analyze/*` (analysis), `/v1/dsp/*` (mix).

## Main edges

- songs → profile: none. songs → beats: a song may point at one beat.
- landing → shared: the landing site imports the lyric engine from `@barz/shared` for its live demo and `shared/styles/tokens.css` for the brand; nothing else.
- ai reads songs (brief, draft, versions) and the lyric engine; accepting a suggestion asks songs to apply the change.
- recordings reads songs (to snapshot the lyric version) and beats; every new take queues ingest and analysis jobs.
- analysis reads takes, beats, the song's lyrics (for alignment) and the lyric engine (syllables per bar); ai writes the plain-language feedback.
- mix reads takes, beats and analyses; renders run through the audio service.
- dashboard reads songs, takes and suggestions through their services.
- Account deletion (auth) calls each module's `delete_all_for_user` and core storage cleanup.
