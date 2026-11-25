# BARZ AI docs

The index of every doc, grouped by who reads it. The code wins over any doc; when they disagree, the doc is fixed in the same change.

## Product owner

| Doc | What it tells you |
|---|---|
| [requirements/prd.md](requirements/prd.md) | The product vision and MVP scope, as written by the owner |
| [requirements/non-functional.md](requirements/non-functional.md) | How well it must work: security, privacy, speed, reliability, capacity, accessibility, cost |
| [specs/README.md](specs/README.md) | One behaviour spec per module, with acceptance criteria |
| [design/brand.md](design/brand.md) | Name, voice, colours, type and logo rules |
| [design/landing.md](design/landing.md) | The public marketing site |
| [design/app-ui.md](design/app-ui.md) | Screens, layout and interaction patterns of the studio |
| [decisions/](decisions/) | Why the big technical choices were made (ADRs) |

## Developer

| Doc | What it tells you |
|---|---|
| [../CLAUDE.md](../CLAUDE.md) | Layout, commands and rules for working in the repo |
| [architecture/overview.md](architecture/overview.md) | Context, containers, flows, deployment, risks |
| [decisions/](decisions/) | The accepted ADRs, numbered |
| [specs/](specs/README.md) | Module specs (see list below) |
| [api/README.md](api/README.md) | How the API works: conventions, errors, pagination, auth |
| [api/openapi.yaml](api/openapi.yaml) | The generated OpenAPI file (do not edit by hand) |
| [verification/strategy.md](verification/strategy.md) | How the project is tested and what counts as done |
| [verification/journeys.md](verification/journeys.md) | The list of HTTP and browser journeys |
| [verification/ai-eval.md](verification/ai-eval.md) | How AI quality is measured with the Roman Urdu eval set |
| [guides/workflow.md](guides/workflow.md) | How lanes, worktrees, reviews and commits work |
| [runbooks/local-dev.md](runbooks/local-dev.md) | Run the stack on your machine |
| [../.claude/skills/](../.claude/skills/) | Module skills (below) |

### Specs, one per module

| Module | Spec |
|---|---|
| core | [specs/core.md](specs/core.md) |
| auth | [specs/auth.md](specs/auth.md) |
| profile | [specs/profile.md](specs/profile.md) |
| songs | [specs/songs.md](specs/songs.md) |
| dashboard | [specs/dashboard.md](specs/dashboard.md) |
| client foundation | [specs/client.md](specs/client.md) |
| lyric engine | [specs/lyric-engine.md](specs/lyric-engine.md) |
| ai | [specs/ai.md](specs/ai.md) |
| beats | [specs/beats.md](specs/beats.md) |
| recordings | [specs/recordings.md](specs/recordings.md) |
| analysis | [specs/analysis.md](specs/analysis.md) |
| mix | [specs/mix.md](specs/mix.md) |
| landing | [design/landing.md](design/landing.md) |

### Module skills

Shared files in `.claude/skills/`: [_PROJECT_OVERVIEW.md](../.claude/skills/_PROJECT_OVERVIEW.md), [_MODULE_MAP.md](../.claude/skills/_MODULE_MAP.md), [_CODING_RULES.md](../.claude/skills/_CODING_RULES.md), and `_LESSONS.md` for rules learned across modules.

Each module folder `.claude/skills/<module>/` holds `SKILL.md` (invariants), `ARCHITECTURE.md` (how it works), `INTERLINKING.md` (what it connects to), `FLOWS.md`, `LESSONS.md`, and the generated `CONTRACTS.md` and `SCHEMA.md`. Modules: core, auth, profile, songs, dashboard, client, lyric-engine, ai, beats, recordings, analysis, mix. The landing site follows `.claude/skills/landing-page-design/`.

## Operator

| Doc | What it tells you |
|---|---|
| [runbooks/deploy.md](runbooks/deploy.md) | Deploy, verify, roll back, back up and restore |
| [runbooks/local-dev.md](runbooks/local-dev.md) | Run the stack locally |
| [architecture/overview.md](architecture/overview.md) | Deployment view, networks, volumes, Caddy routes, risks |
| [requirements/non-functional.md](requirements/non-functional.md) | Targets for availability, backups, capacity, alerts and cost |
| [verification/strategy.md](verification/strategy.md) | The checks that run before a release |

## Rules for these docs

- One topic per file, named by its subject. Present tense. Dates only in ADRs.
- Accepted ADRs do not change; a new ADR supersedes the old one.
- Generated files (`api/openapi.yaml`, `CONTRACTS.md`, `SCHEMA.md`) start with a GENERATED header and are never edited by hand: run `pnpm gen:docs`.
- Plans, status lists and task reports belong in commits and the PM board, not in this folder.
