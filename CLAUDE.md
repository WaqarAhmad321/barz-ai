# BARZ AI

An AI songwriting and recording studio for Pakistani Urdu-English rappers: write lyrics with a co-writer that understands Roman Urdu, find rhymes by sound, analyse flow, record takes over a beat, clean up, mix and master the vocal, and get delivery feedback. The product source is `docs/requirements/prd.md`.

Owner: Waqar Ahmad. It is his semester project and a portfolio piece: everything works for real (no mock screens, no static data), and every part must be explainable in a viva.

**Depth: a lab web project, not a product.** Every feature must work, and testing is mandatory: unit tests, API journeys and browser journeys for each flow you touch, all green before a merge. Reviews are light (a self re-read of the diff plus those tests), with no separate reviewer agent unless Waqar asks for one. Don't hunt deep edge cases or harden security past the specs: fix what breaks a real flow, and leave rare-input and tuning work (memory predictions, unusual sample rates) out unless it does.

## Layout

| Folder | What | Stack |
|---|---|---|
| `client/` | The studio web app | React 19, Vite, TypeScript, TanStack Query, Tailwind v4, shadcn/ui, Web Audio (one shared transport, canvas waveforms) |
| `server/` | The API (`/api/v1`) and background job worker | Express 5, TypeScript, Mongoose, Zod, pino |
| `shared/` | `@barz/shared`: API contracts (Zod), the lyric engine, constants | TypeScript |
| `audio/` | Internal audio service: analysis and DSP (enhance, mix, master) | Python 3.12, FastAPI, librosa, pedalboard, pyloudnorm |
| `landing/` | Public marketing site | Next.js App Router, Tailwind v4, GSAP |
| `e2e/` | Browser journeys against the running stack | Playwright |
| `deploy/` | Production compose file, Caddyfile, backup scripts | Docker |

## Read before you code

1. `.claude/skills/_CODING_RULES.md`: conventions every module follows.
2. `.claude/skills/_PROJECT_OVERVIEW.md` and `.claude/skills/_MODULE_MAP.md`: what owns what.
3. The module's `.claude/skills/<module>/SKILL.md`, then its `INTERLINKING.md` and `LESSONS.md`.
4. The module's behaviour spec: `docs/specs/<module>.md` (requirements with acceptance criteria).
5. `.claude/skills/_LESSONS.md`: rules learned across modules.
6. For any screen: `docs/design/brand.md` and `docs/design/app-ui.md` (tokens, components, layouts).

The code wins over any doc. When they disagree, fix the doc in the same change.

## How work is done

- Every module has a spec (`docs/specs/<module>.md`) before code. Build against its acceptance criteria.
- Work runs in parallel lanes. Each lane owns its folders (see `_MODULE_MAP.md` → Ownership) and edits nothing outside them. Shared files (`server/src/app.ts`, `client/src/app/router.tsx`, `shared/src/index.ts`) are created once by the scaffold with every module already registered, so lanes never need to touch them.
- A lane that needs a change in a folder it doesn't own stops and reports it instead of editing.
- After code: real HTTP journeys first, then update the module skill files, then docs, then report. See `_CODING_RULES.md` → Definition of done.
- Commits: Conventional Commits, lowercase subject, at most 72 characters, body says why. No AI attribution lines of any kind.

## Commands

```bash
mise install                      # Node and Python versions from .mise.toml
pnpm install                      # all JS workspaces
docker compose up -d              # dev MongoDB (single-node replica set) and the audio service
pnpm dev                          # server + client (and landing) in watch mode
pnpm check                        # lint, type check, unit and journey tests for every workspace
pnpm --filter @barz/server test   # one workspace
pnpm e2e                          # Playwright journeys against the running stack
cd audio && uv run pytest -q      # audio service tests
pnpm gen:docs                     # regenerate OpenAPI, CONTRACTS.md and SCHEMA.md files
```

## Secrets

`.env` holds `ANTHROPIC_API_KEY` and other secrets. It is never read by tools, printed, or committed; `.env.example` lists every variable. Tests never call Claude or any paid service; they use fakes at the process edge. Live AI checks run only through `pnpm ai:eval`.

## AI

Claude through the official SDK. The default model is `claude-sonnet-5-5`; `AI_MODEL=claude-opus-5-5` switches the whole app. Prompts live in `server/src/modules/ai/prompts/`. The AI suggests and the artist decides: nothing the AI writes replaces lyrics until the artist accepts it.

## Landing site

`landing/` follows `.claude/skills/landing-page-design/` (Waqar's design kit). Its spec is `docs/design/landing.md`. It never imports from `client/`; from `@barz/shared` it uses only the lyric engine (the live demo) and the design tokens.
