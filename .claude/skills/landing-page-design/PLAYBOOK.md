# Playbook

The workflow from brief to launch. Each stage ends in a checkpoint: something a human approves or
a check that passes. Do not skip a checkpoint to save time; a skipped one comes back as a rework
round with the client.

| Stage | Output | Checkpoint |
|---|---|---|
| 1. Brief | Answers to the client questions | Client confirms the one question and the services |
| 2. Benchmark | Benchmark notes | Client agrees on the benchmark |
| 3. Copy | Sections table with final copy | Client signs off the words |
| 4. Design | Figma frames, desktop and phone, both modes | Independent review, then client review |
| 5. Build | A standalone repo that matches the frames | Lint, types, build pass |
| 6. Test like a user | Screenshots and a test report | No overflow, no console errors, both modes |
| 7. Review | Reviewer report | `VERDICT: PASS` |
| 8. Ship | Live URL, credits page, handoff note | Deploy verification list passes |

## 1. Brief

Ask the client these in one round, the most important first:

1. **What does the visitor come to do?** This becomes the page's one question (e.g. "Where are
   you driving?").
2. **What are your services, in your words?** These become hero tabs and nav labels. Use their
   names exactly.
3. **Where does each action land?** Which app URLs exist, and which query params they already
   prefill from.
4. **Which brand assets are fixed?** Logo (and a flat variant for light backgrounds), fonts,
   colours. Treat accepted fonts as fixed even if you would pick others.
5. **Which site do you admire in your market?** If they have none, propose one (stage 2).
6. **What real material do you have?** Photos you own, real customer data, real deals, real
   numbers. Real beats pretty.
7. **Who signs off,** and is there anyone above them who will see it later? Their taste wins.

Write the answers into the top of `docs/design.md` (from `SPEC-TEMPLATE.md`).

## 2. Benchmark research

Pick one best-in-class site in or near the market (the real project used a leading AI travel
planner's homepage) and two market leaders (e.g. Booking, Expedia for travel).

Study, and write down in "Benchmark notes" in the spec:

- **How it talks.** Word count of the hero and each section. The verbs it uses. Whether it explains
  the system or shows the result. Usually: very few words, in the language of using the product.
- **What the hero lets you do.** A real input? Tabs? What happens on submit?
- **What moves and why.** List each motion and whether it shows the product.
- **What it leaves out.** Badges, feature lists, eyebrow labels it does without.

Do not copy its look. Copy its restraint and how it talks.

## 3. Copy in market language

Write all copy before any design.

- Fill the sections table in the spec: section, headline, at most one line, the demo, the action.
- Read it aloud as the visitor. Any word only your team would use (rule B5) gets replaced.
- Count: one headline and at most one short line per section (P2).
- Every number has a public source (W6).
- Checkpoint: the client signs off the words. Changing copy after the build is cheap; changing
  the idea of a section is not.

## 4. Design in Figma

- Frames: desktop 1440, phone 390, and each open menu. Both colour modes.
- Tokens as Figma variables with light and dark modes, named by role (C1).
- Claude Code can draw and read Figma through the Figma MCP server. Give it the spec and the rules,
  have it build the frames, then screenshot them for review.
- Use real photos from the start (I1, I2). Placeholder images hide composition problems.
- Every section's demo is the product, not an illustration (P3).

## 5. Independent review: report first, then fix

A reviewer who did not make the design reads the spec, the rules and screenshots, and scores the
work against the benchmark (see `REVIEW-CHECKLIST.md`). In Claude Code this is the
`design-reviewer` subagent, read-only, on the strongest model.

1. The reviewer reports. Nobody fixes anything yet.
2. The human reads the report and decides which findings to act on. Some findings are taste calls
   the client has already made.
3. Then fix, and review again until `VERDICT: PASS`.
4. Show the client. Each rejection they make becomes a project rule in the spec, with the reason.
   When additions start to feel sloppy, the fix is usually cutting back to one idea per section.

## 6. Build

- A new standalone repo. Never the client's main app (H1).
- Next.js App Router, Tailwind CSS v4, GSAP with `@gsap/react`, deployed on Vercel.
- Start from `patterns/`: theme tokens, theme script and switch, motion helpers, sticky nav.
- `docs/design.md` is the spec; the Figma file is the visual source of truth. When they disagree,
  fix the spec.
- All copy in one content file (W7). One component per section. Motion lives inside its section.
- The app URL is a required environment variable (H2).
- Read `GOTCHAS.md` before starting; each one cost real time.
- Checkpoint: lint, type check and production build pass.

## 7. Test like a user

Unit tests do not tell you a landing page works. Look at it the way a visitor does.

```bash
node patterns/test-like-a-user.mjs http://localhost:3000 \
  --widths 360,390,1440 --schemes light,dark \
  --sections "Where are you|Watch your|Your turn" --out ./shots
```

The script drives headless Chromium: it scrolls the whole page so every scroll trigger fires,
checks for sideways overflow, collects console errors and screenshots each named section. Run it
again with `--reduced-motion`.

Then by hand:

- On a real phone: tap every tab, type in every field, open the menu, rotate the screen.
- With JavaScript disabled: all content visible, forms submit (A4).
- Against a production build (`next build && next start`), not only the dev server.
- Lighthouse on mobile: LCP, CLS (A6, A7).
- Every button lands in the app with the input prefilled.

## 8. Ship

- Deploy on Vercel. Set the app URL variable for Production and Preview.
- Verify after deploy: the hero's main action prefills the app, every tab submits, phone width has
  no sideways scroll, `/photo-credits` loads.
- Rollback: promote the previous deployment.
- Before public launch: every photo without a marketing licence is replaced (I2).
- Leave a short handoff note: what is live, open decisions, photos still to replace.

## Working with an AI assistant

- Give it `RULES.md` always, and the playbook stage you are on.
- Ask it to fill the spec before writing code. Review the spec, not the code, first.
- Keep the reviewer separate from the builder. A fresh context catches what the builder normalised.
- When it proposes something on the banned list, point at the rule ID instead of re-explaining.
