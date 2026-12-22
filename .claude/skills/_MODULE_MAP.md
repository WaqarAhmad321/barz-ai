# Module map

Sixteen modules. Each row says what the module does, which folders it owns, which collections it owns and which API paths it serves. A module writes only to its own collections; it reads another module's data only through that module's exported service functions.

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
| IDEA | ideas | The idea inbox: notes and links saved from WhatsApp or the studio, turned into songs | `docs/specs/ideas.md` |
| STEM | stems | Stem splits: split an upload or a take into vocals, drums, bass and other (Demucs in the audio service), instrumental to beat, clean my take, flow study on the vocal stem | `docs/specs/stems.md` |
| WA | whatsapp | The pocket inbox: phone linking, the token-authenticated integration endpoint for n8n, lead greeting, plain-language commands, beat import replies | `docs/specs/whatsapp.md` |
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
| beats | `server/src/modules/beats/` | `client/src/features/beats/` | `shared/src/contracts/beats.ts` `audio/app/importer/`, `audio/tests/import/` |
| recordings | `server/src/modules/recordings/` | `client/src/features/recordings/`, `client/src/features/take-editor/` | `shared/src/contracts/recordings.ts` | |
| analysis | `server/src/modules/analysis/` | `client/src/features/analysis/` | `shared/src/contracts/analysis.ts` | `audio/app/analysis/`, `audio/tests/analysis/`, `audio/eval/` |
| mix | `server/src/modules/mix/` | `client/src/features/mix/` | `shared/src/contracts/mix.ts` | `audio/app/dsp/`, `audio/tests/dsp/` |
| ideas | `server/src/modules/ideas/` | `client/src/features/ideas/` | `shared/src/contracts/ideas.ts` | |
| whatsapp | `server/src/modules/whatsapp/` | `client/src/features/whatsapp/` (the Settings card) | `shared/src/contracts/whatsapp.ts` | `n8n/` (workflow JSON) |
| stems | `server/src/modules/stems/` | `client/src/features/stems/` | `shared/src/contracts/stems.ts` | `audio/app/stems/`, `audio/modal_app/`, `audio/tests/stems/` |
| landing | — | — | — | `landing/` |

The scaffold creates every folder above, registers every module's router in `server/src/app.ts`, every page route in `client/src/app/router.tsx`, every contract export in `shared/src/index.ts`, and the audio service shell (`audio/app/main.py`, `audio/app/core/`), which core owns afterwards. After that, lanes touch only their own rows. Each lane adds its own migration files to `server/migrations/`, named `<timestamp>-<module>-<what>.ts` (TypeScript with erasable syntax only, run directly by Node's type stripping in production, and no relative imports, which lint enforces); core owns the runner and its config.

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
| `ai_usage` | ai | per-user daily and app-wide monthly spend, token and request counters, with open budget reservations |
| `beats` | beats | title, tags, bpm (detected and confirmed), key, file, analysis status |
| `takes` | recordings | song, lyric version, beat, file, capture timing and latency compensation (the beat offset is derived from them), role (main, double, ad-lib) |
| `analyses` | analysis | results for one beat or take, versioned by `analyzer_version` |
| `mixes` | mix | one mix per song: tracks, per-track chains and levels, master settings |
| `renders` | mix | rendered files: enhanced vocals, mix previews, masters, with settings hash, plan and loudness |
| `files` | core | every stored file: owner, kind (`avatar`, `beat`, `take`, `render`, `analysis`, `stem`), mime, bytes, duration, storage key |
| `ideas` | ideas | owner, text, links, source (`web`, `whatsapp`), song_id |
| `stem_splits` | stems | owner, title, status, source (upload file or take), the four stem and peaks file ids, flow summary, beat_id and cleaned_take_id made from it |
| `whatsapp_links` | whatsapp | user_id, phone (E.164, unique), linked_at |
| `whatsapp_link_codes` | whatsapp | hashed 6-digit link code per user, expires_at (TTL, 10 minutes) |
| `whatsapp_leads` | whatsapp | phone, first and last message time, message count, last greeting time |
| `whatsapp_conversations` | whatsapp | phone, pending "which song?" choice, expires_at (TTL, 10 minutes) |
| `whatsapp_processed_messages` | whatsapp | message ids already handled (TTL, 24 hours) |
| `jobs` | core | background jobs: type, status, lease, attempts, error |
| `rate_limits` | core | rate-limit counters (TTL) |
| `changelog` | core | migrate-mongo's applied migrations (its run lock is off, `lockTtl: 0`; migrations run from one place at a time) |

## API paths

All under `/api/v1`. Exact request and response shapes are the Zod contracts in `shared/src/contracts/`, and the generated `docs/api/openapi.yaml`.

| Prefix | Owner |
|---|---|
| `/health`, `/health/ready` | core |
| `/files/{file_id}` (owner-only streaming with Range) | core |
| `/jobs/{job_id}` | core |
| `/test/audio-faults` (only with `AUDIO_FAULT_INJECTION=true`, never in production) | core |
| `/auth/*` | auth |
| `/me`, `/me/password`, `/me/deletion` | auth |
| `/me/profile`, `/me/avatar` | profile |
| `/songs`, `/songs/{song_id}`, `/songs/{song_id}/versions/*`, `/songs/{song_id}/history` | songs |
| `/dashboard` | dashboard |
| `/ideas`, `/ideas/{idea_id}`, `/ideas/{idea_id}/song` | ideas |
| `/me/whatsapp`, `/me/whatsapp/link-codes` | whatsapp |
| `/integrations/whatsapp/messages` (integration token, not a session) | whatsapp |
| `/songs/{song_id}/chat/*` (`messages`, `retry`, `stop`), `/songs/{song_id}/suggestions/*`, `/ai/usage`, `/ai/rhymes` | ai |
| `/beats/*`, `/songs/{song_id}/beat-matches` | beats |
| `/songs/{song_id}/takes/*`, `/takes/{take_id}` | recordings |
| `/takes/{take_id}/analysis` (and `/analysis/comparison`), `/beats/{beat_id}/analysis`, `/takes/{take_id}/feedback` | analysis |
| `/songs/{song_id}/mix/*`, `/renders/{render_id}`, `/mix/presets` | mix |
| `/stem-splits`, `/stem-splits/from-take`, `/stem-splits/{split_id}` (and `/beat`, `/cleaned-take`) | stems |

## Job types

The owner registers the handler. Concurrency, timeouts and attempts are in core §6.3, which matches each owner's spec.

| Job type | Owner | Does |
|---|---|---|
| `ingest_audio` | analysis | decode an upload into the processing, sync and stream copies and waveform peaks |
| `analyze_beat`, `analyze_take` | analysis | run the audio analysis and store an `analyses` record |
| `delivery_feedback` | ai (enqueued by analysis when the artist asks) | turn a take's analysis into plain feedback |
| `ai_chat_summary` | ai | fold a long co-writer conversation into a rolling summary |
| `render_chain`, `render_mix`, `render_master` | mix | render an enhanced stem, a mix, a master (one concurrency group, `MIX_RENDER_CONCURRENCY`) |
| `mix_feedback` | mix (calls `ai.mix_advice`) | engineer-style notes on a mix |
| `render_sweep` | mix | hourly clean-up of expired renders |
| `purge_song` | songs | remove a deleted song's data across modules |
| `send_email` | core | deliver one queued email with retries |
| `send_integration_event` | core | post one event (beat imported or failed) to n8n with retries |
| `import_beat` | beats | download a WhatsApp attachment, a direct audio link or a YouTube audio track and create the beat, then queue the event |
| `split_stems` | stems | split an upload or a take into four stems, then the flow study on the vocal stem |
| `stems_to_beat` | stems (calls beats' store path) | sum drums, bass and other into a new beat with `import_source: "stems"` |
| `clean_take` | stems (calls recordings) | save a split take's vocal stem as a new take with `cleaned_from` |
| `cleanup_storage` | core | daily removal of orphaned and temp files, and the `ops_summary` log line |
| `delete_account` | auth | run the account-deletion cascade, then remove the user's files |

## Audio service (internal)

`audio/` is reachable only from the server on the internal network, authenticated by the shared token header `X-Audio-Token` (`AUDIO_SERVICE_TOKEN`). It is stateless: the server and the audio service share the storage volume, the server sends storage keys for inputs and output locations, and the audio service returns JSON. Server job workers call it; browsers never do. Endpoints are versioned under `/v1/` and grouped by owner: `/v1/ingest/*` and `/v1/analyze/*` (analysis), `/v1/dsp/*` (mix), `/v1/import/youtube` (beats), `/v1/stems/*` (stems).

## Main edges

- songs → profile: none. songs → beats: a song may point at one beat; deleting a beat unlinks it from songs (`clear_beat_references`), while takes and mixes made on it block the delete.
- landing → shared: the landing site imports the lyric engine from `@barz/shared` for its live demo and `shared/styles/tokens.css` for the brand; nothing else.
- ai reads songs (brief, draft, versions) and the lyric engine; accepting a suggestion asks songs to apply the change.
- recordings reads songs (to snapshot and pin the lyric version, and to report milestones) and beats; every new take queues ingest and analysis jobs; deleting a take asks mix first (`count_mixes_using_take`, then `remove_take_from_mix`).
- analysis reads takes, beats, the song's lyrics (for alignment) and the lyric engine (syllables per bar); ai writes the plain-language feedback.
- mix reads takes, beats, analyses and the profile's artist name (export tags); renders run through the audio service; mix reports `has_mix` and `has_master` to songs.
- dashboard reads songs, takes, suggestions and renders through their services; songs' history reads suggestions, takes and renders through the shared history-source contract.
- whatsapp calls ideas (`createIdea`, `listRecent`), songs (`createSong`, `findSongsByTitle`, `appendSection`), beats (`enqueueImport`) and ai (`parsePocketMessage`); it never writes their collections. beats' `import_beat` sends its result through core's `send_integration_event`, and whatsapp supplies the phone and text.
- ideas calls songs to start a song from an idea; dashboard reads ideas through `countForUser` and `listRecent`.
- n8n and WAHA are outside the server: n8n calls whatsapp's integration endpoint with `INTEGRATION_TOKEN` and receives core's events with `N8N_EVENTS_TOKEN`. BARZ never calls WAHA except to fetch an attachment from `WHATSAPP_MEDIA_ORIGIN`.
- stems reads takes (recordings) and calls beats' `importFromStorage` (instrumental, through `storeReceived`) and recordings' `createCleanedTake` (clean my take), and the analysis endpoints of the audio service for the flow study; it never writes beats or takes directly. Song purge asks stems to delete the song's take splits.
- Account deletion (auth) calls each module's `delete_all_for_user` and core storage cleanup.
