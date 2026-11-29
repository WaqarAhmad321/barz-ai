---
name: landing-page-design
description: Design, write and build a marketing landing page that does not look AI-made. Use when planning, designing (including in Figma), writing copy for, building, reviewing or fixing the BARZ AI landing site in landing/, or any homepage, product page or launch page. Loads the anti-slop rules, the brief-to-ship workflow, the review checklist, the technical gotchas and copy-paste code patterns (theme tokens, theme switch, neon, GSAP motion, sticky nav, headless user test).
---

# Landing page design

This skill packages a workflow and a rulebook that came out of a real homepage built through
several rounds of client review. Every rule was either rejected or kept by a reviewer.

## In this repo

The kit files below are copied unchanged from Waqar's design kit. Where they name a generic path
or setup, read it as:

| The kit says | In BARZ AI |
|---|---|
| `docs/design.md` (the spec) | `docs/design/landing.md` |
| The brand | `docs/design/brand.md`; logo files in `docs/design/assets/` |
| The app URL variable | `NEXT_PUBLIC_APP_URL` (required at build; every action lands on `${NEXT_PUBLIC_APP_URL}/sign-up`) |
| "Its own repo", "a standalone repo" (H1) | The `landing/` app in the monorepo (ADR 0010). It never imports from `client/`; it may import the lyric engine from `@barz/shared`. |
| The content file (W7) | `landing/src/content/home.ts` |
| `patterns/...` | `.claude/skills/landing-page-design/patterns/...` |

The module skill for the code is `.claude/skills/landing/SKILL.md`.

## Files in this skill

| File | Read it when |
|---|---|
| `RULES.md` | Always, before any design, copy or code. Cite rule IDs (P1, B3...) in plans and reviews. |
| `PLAYBOOK.md` | At the start, to find the current stage and its checkpoint. |
| `REVIEW-CHECKLIST.md` | Before asking for a review, and to know what the reviewer will fail. |
| `GOTCHAS.md` | Before building, and when CSS, theming, images or motion behave oddly. |
| `patterns/` | When building: copy a pattern in, then adapt names and values. |

The project's spec lives at `docs/design/landing.md`. Its "Project rules" add to `RULES.md` and
win on conflict.

## How to work

1. **Find the stage.** Read `docs/design/landing.md`. If it has no brief, start at playbook stage
   1. If it has copy but no frames, stage 4. And so on.
2. **Ask before designing.** At stage 1, ask the client questions from the playbook in one round,
   most important first. Do not guess the services, their names, the hand-off URLs or the brand
   fonts; use the client's words.
3. **Benchmark first.** Study one best-in-class site for how it talks and what it leaves out. Write
   benchmark notes into the spec.
4. **Copy before pixels.** Fill the sections table: one headline and at most one line per section.
   Read it as the visitor; replace any team jargon.
5. **Design.** If the Figma MCP server is connected, draw desktop 1440 and phone 390 frames in
   both modes, with role-named variables. Use real, licensed photos.
6. **Review independently.** Run the `design-reviewer` agent (or ask the human for a fresh
   reviewer). Show the report to the human before fixing anything.
7. **Build** in `landing/` with the patterns. Copy goes in one content file.
8. **Test like a user** with `patterns/test-like-a-user.mjs` at 360, 390 and 1440 in light and
   dark, then with `--reduced-motion`, against a production build. Look at every screenshot.
9. **Review again,** then ship per playbook stage 8.

## Hard lines

- Nothing from the banned list (B1 to B14), even when it seems to help. If the client asks for
  one, say which rule it breaks and why, then do what they decide and record it in project rules.
- One idea per section. When a section feels busy, cut, do not decorate.
- Accent on the main action only; motif colour on the core metaphor only.
- Content visible without JavaScript; motion plays once; reduced motion shows the final state.
- Never edit the product app (`client/`, `server/`) for landing page work.
- Never call a page done from code alone: the screenshots and the test script output are the evidence.

## Reporting

Report in product terms: what the visitor now sees and can do, which rules or findings it closes,
what was verified (command and its summary line, screenshots looked at) and what was not.
