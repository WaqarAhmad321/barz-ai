# Development workflow

How work moves from an idea to `main` in this repo. The conventions every change follows are in [`_CODING_RULES.md`](../../.claude/skills/_CODING_RULES.md); the folder ownership is in [`_MODULE_MAP.md`](../../.claude/skills/_MODULE_MAP.md).

## The path of a change

1. **Spec first.** Behaviour is written in `docs/specs/<module>.md` with `FR-<CODE>-NN` requirements and acceptance criteria, then agreed. A change to behaviour edits the spec in the same change. See [`docs/specs/README.md`](../specs/README.md).
2. **Lane.** Work runs in a lane: its own git worktree at `.claude/worktrees/<lane>/` on branch `lane/<lane>`.
   ```bash
   git worktree add .claude/worktrees/<lane> -b lane/<lane> main
   ```
   A lane owns only the folders in `_MODULE_MAP.md` → Ownership.
3. **Build.** Code to the spec's acceptance criteria. Commit as you go in small commits.
4. **Unit tests and API journeys.** Pure logic gets unit tests. Every changed endpoint gets API journeys `J-<CODE>-NN` for anonymous, unverified, owner and another user, and its error statuses. See [strategy](../verification/strategy.md).
5. **Browser journey.** If the change touches a user flow, the matching `E2E-NN` in [journeys](../verification/journeys.md) passes against the running stack.
6. **Module skill files.** Update `SKILL.md`, `ARCHITECTURE.md`, `INTERLINKING.md`, `FLOWS.md` and `LESSONS.md` for the module; regenerate `CONTRACTS.md` and `SCHEMA.md` with `pnpm gen:docs`. A lesson learned that applies to more than one module goes in [`_LESSONS.md`](../../.claude/skills/_LESSONS.md).
7. **Checks.** `pnpm check`, and `cd audio && uv run pytest -q` for audio changes. Run [`_QA_CHECKLIST.md`](../../.claude/skills/_QA_CHECKLIST.md) items for what changed.
8. **Critical re-read.** Re-read the changed files as they are now, plus callers and copies of the same logic: divergence between paths that must agree, shown versus accepted, owner scoping, and the edge cases a real user hits.
9. **Light review.** BARZ AI is a lab project, not a product (see `CLAUDE.md` → Depth), so the re-read above plus green tests is the review. A separate reviewer runs only when Waqar asks for one. Testing is never skipped.
10. **Merge.** After the checks and journeys pass, merge the lane into `main` with a fast-forward (rebase the lane on `main` first) or a merge commit when the lane has several commits worth keeping. Then push `main`. Remove the worktree and delete the lane branch.

## How lanes avoid conflicts

- The scaffold creates every folder and registers every module once: its router in `server/src/app.ts`, its page routes in `client/src/app/router.tsx`, its contract export in `shared/src/index.ts`, and the audio service shell. After that no lane needs to touch those files.
- Shared files (`server/src/app.ts`, `client/src/app/router.tsx`, `shared/src/index.ts`, `docker-compose.yml`, `deploy/`, `.github/`, root config) change only in the integration step, by the core lane, after the owner of the change asks for it.
- A lane that needs a change in a folder it does not own stops and reports it. It never edits the file.
- Lanes depend on each other only through contracts in `shared/src/contracts/` and exported service functions, as `_MODULE_MAP.md` → Main edges lists. A lane that needs another module's behaviour before it exists uses the contract and the fake at the process edge, not a copy.
- Rebase on `main` before review so the diff shows only the lane's work.

## Add a module

1. Write `docs/specs/<module>.md` in the spec format and add it to the spec index and the module map (code, owned folders, collections, API paths).
2. Add the module's skill folder `.claude/skills/<module>/` with `SKILL.md`, `ARCHITECTURE.md`, `INTERLINKING.md`, `FLOWS.md`, `LESSONS.md`.
3. In one integration change, register the module: server router in `app.ts`, client routes in `router.tsx`, contracts export in `shared/src/index.ts`, and any new collection indexes in the core migrations.
4. Add its journeys: `J-<CODE>-NN` in the spec, an `E2E-NN` in [journeys](../verification/journeys.md) and its index row, and its rows in the QA checklist.
5. Build it in a lane as above.

## Commits and branches

- Conventional Commits, lowercase subject, 72 characters at most, for example `feat(songs): save named versions`. The body says why.
- One concern per commit; about 600 changed lines is the soft cap, lockfiles and migrations aside.
- A `fix:` commit includes the regression test that proves the fix.
- No AI attribution of any kind in commit messages or pull request text: no `Co-Authored-By`, no "generated with" lines.
- Never commit `.env*` (except `.env.example`), storage data, `.data/`, or anything holding a token.
- Branches: `lane/<lane>` for lane work, short-lived. `main` is always green: CI must pass before a merge.

## Definition of done

See [`_CODING_RULES.md`](../../.claude/skills/_CODING_RULES.md) → Tests and definition of done. The report states what was verified with the command and its summary line, and what was not; see [strategy](../verification/strategy.md#what-verified-means-in-a-report).

## Docs that change with code

| Change | Update in the same change |
|---|---|
| Endpoint or contract | The Zod contract, `pnpm gen:docs`, the spec's API table |
| Environment variable | `.env.example` and `docs/specs/core.md` |
| Module behaviour, data, permission or connection | The spec, the module's `ARCHITECTURE.md` and `INTERLINKING.md` |
| User flow | `FLOWS.md`, the matching `E2E-NN`, the QA checklist |
| Big new dependency or integration | An ADR in `docs/decisions/` |
| Deploy change | [deploy runbook](../runbooks/deploy.md) |
| Local setup change | [local-dev runbook](../runbooks/local-dev.md) |
