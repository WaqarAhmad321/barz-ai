# BARZ AI

A personal recording studio and co-writer for independent rappers, built first for Pakistani artists who write in Roman Urdu mixed with English and Punjabi.

The artist writes. BARZ AI helps: every AI line is a suggestion the artist accepts, edits or rejects, and nothing replaces their words on its own.

BARZ AI is a semester project by Waqar Ahmad. Everything in it works for real: no mock screens and no static data.

## What it does

- **Song projects.** A brief (theme, mood, tone), lyrics in sections and bars, autosave, named versions, compare and restore, and a creative history.
- **Co-writer.** A conversation that knows the song: concept, title, hook, verses, review.
- **Bar tools.** Rewrite, punchline, continue, hook, titles, structure and feedback, each shown beside the original.
- **Our own lyric engine.** Rhymes by sound, not spelling, for Roman Urdu and English: live highlights, a rhyme finder, syllables per bar, rhyme scheme and flow notes.
- **Beat library.** Upload beats, tags, BPM and key detection, matching beats to a song.
- **Recording.** Record in the browser over a beat or upload takes, with latency calibration, waveforms and take comparison.
- **Delivery analysis.** Timing against the beat per bar, rushed and late spots, breaths and clarity, in plain language.
- **Studio engineering.** Vocal enhancement, a multi-track mix (beat, main, doubles, ad-libs), mastering, before and after comparison, and export.
- **Dashboard and profile.** Songs by status, progress, recent activity, search, and an artist profile.

## Stack

| Part | Technology |
|---|---|
| Studio app (`client/`) | React 19, Vite, TypeScript, TanStack Query, Tailwind v4, shadcn/ui, wavesurfer.js |
| API and job worker (`server/`) | Express 5, TypeScript, Mongoose, Zod, pino, MongoDB |
| Shared contracts and lyric engine (`shared/`) | TypeScript, Zod |
| Audio service (`audio/`) | Python 3.12, FastAPI, librosa, pedalboard, pyloudnorm |
| Landing site (`landing/`) | Next.js, Tailwind v4, GSAP |
| Browser tests (`e2e/`) | Playwright |
| AI | Claude through the official SDK |
| Run and deploy | pnpm workspace, uv, Docker Compose, Caddy, GitHub Actions; landing on Vercel |

## Quick start

You need Docker, and [mise](https://mise.jdx.dev) for Node 24 and Python 3.12.

```bash
mise install
pnpm install
(cd audio && uv sync)
cp .env.example .env      # then edit it
docker compose up -d      # MongoDB and the audio service
pnpm dev                  # server and client in watch mode
pnpm check                # lint, types, unit and API journey tests
```

The full guide, with seeding, every test layer and fixes for common problems, is in [docs/runbooks/local-dev.md](docs/runbooks/local-dev.md).

## Where to read next

- [docs/README.md](docs/README.md): the index of all docs.
- [CLAUDE.md](CLAUDE.md): how work is done in this repo.
- [docs/requirements/prd.md](docs/requirements/prd.md): the product vision.
- [docs/specs/README.md](docs/specs/README.md): one behaviour spec per module.
- [docs/verification/strategy.md](docs/verification/strategy.md): how everything is tested.
- [docs/guides/workflow.md](docs/guides/workflow.md): how a change reaches `main`.
- [docs/runbooks/deploy.md](docs/runbooks/deploy.md): production deploy, rollback and backups.

## Licence

The repository is private, all rights reserved. The audio service (`audio/`) uses [pedalboard](https://github.com/spotify/pedalboard), which is licensed under GPL-3.0, so if the code is ever open-sourced the audio service must be released under GPL-3.0 ([ADR 0009](docs/decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)). The lyric engine's data packs keep their own licences (CMUdict BSD-2-Clause; the Roman Urdu lexicon CC BY-SA 4.0), listed in `shared/data/NOTICE.md` and on the app's `/credits` page.
