---
name: landing
description: The BARZ AI public landing site in landing/ (Next.js App Router, Tailwind v4, GSAP). Use when building, changing, testing or reviewing anything under landing/: the hero tabs and bar box, the rhyme demos, the copy, theming, motion, or the hand-off links to the app's sign-up.
paths: ["landing/**"]
---

# Landing (LAND)

The public front door. A visitor types their own bars, sees their rhymes light up, and hands off to the app's sign-up. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Spec: `docs/design/landing.md`.

Always load the `landing-page-design` skill too: its `RULES.md` applies in full, and the spec's project rules win on conflict.

## What the page holds

The hero (Write and Record tabs), the Write section's rhyme finder, the closing bar box, the footer and `/credits`. The finder renders only when the engine data bundle is in `public/engine/` (it needs the packs), and its nav link follows it. The co-writer, Record and Mix sections and the hero's Mix tab are built only once `src/content/demo/` holds the owner's real take, beat and a captured co-writer reply.

## Invariants

- Every rhyme mark, syllable count, pace and finder result comes from `@barz/shared/engine`. Nothing in `src/content/` places a mark by hand; when the engine disagrees with an example, change the example.
- Engine marks cover only the rhyming tail (`tail_start`, `tail_end`), as in the studio; the colour is the mark's engine `slot` (0–9) plus one, onto `rhyme-1..10`, and a mark without a slot isn't drawn (`markedBarsOf` in `src/lib/rhymes.ts`).
- Every action lands on `${NEXT_PUBLIC_APP_URL}/sign-up` (or `/sign-in` for "Log in"), built only by `src/lib/app-links.ts`, which throws when the variable is missing. `next.config.ts` calls it too, so `next build` and `next start` fail without it. The `dev` script defaults it to the local studio, `http://localhost:5173`, so the root `pnpm dev` runs on a fresh checkout.
- Forms are real `<form method="get">`; the bar box is a real `<textarea name="bars">`. With JavaScript, submit builds the URL in `app-links` (line breaks as `\n`); without it the browser submits (line breaks as `%0D%0A`).
- All copy, links and example bars live in `src/content/home.ts`. Components hold no strings.
- Kashi blue (`bg-kashi`) fills the main action only: the hero panel's button and the closing button. Rhyme colours appear only on rhyme marks; the `rec` red never appears; no glows.
- Content is visible by default; motion uses `gsap.from()` inside `matchMedia("(prefers-reduced-motion: no-preference)")` and plays once. The hero typing plays each example once and stops on the first.
- Never imports from `client/`, never edits `client/`, `server/` or `shared/`.

## Settled decisions

| Decision | Why |
|---|---|
| Separate Next.js app on Vercel (ADR 0010, ADR 0011) | Follows the kit as written; the studio stays a Vite SPA |
| Port 3100 for `dev` and `start` | The API owns 3000; the Vite client owns 5173 |
| Next resolves `@barz/shared/engine` through the package export's `default` (the compiled `shared/dist/engine/`), built by `pnpm prepare:shared` before dev and build | Turbopack ignores the `@barz/source` condition and does not map the engine's `.js` imports to `.ts` sources |
| The engine data bundle is copied into `public/engine/` by `scripts/copy-engine-data.mjs`; without one the page builds on the rules alone | The browser fetches its own copy after first paint, cached immutable by its hashed name |
| Hero tabs Write / Record in the owner's words; Mix waits for real audio | Kit P6, W4; spec "never mocked" |
| One question "Bars adhoore?", one song "Wohi Log" | Kit P1, P4 |
| Page language Roman Urdu, `lang="ur-Latn"` | The visitor's own language; studio words stay English |
| Marks in the bar box use a mirror layer behind the textarea, in one CSS grid cell, so the mirror also sizes the box | The CSS Highlight API cannot reach text inside a `<textarea>`; no JS measuring |
| The hero box reserves the tallest example's height by stacking invisible copies of every example in the same grid cell | No layout shift at any width (A7) |
| The Write and Record panels share one grid cell; the inactive one is `invisible` and `inert`, not `hidden` | The box keeps the taller panel's height, so a tab switch doesn't move the page |
| The rhyme tint is a `::before` layer behind the text (`isolation: isolate` on the mark) that fades in by opacity | Animating a colour-mix percentage needs `@property`, which older browsers skip |
| `pnpm test` copies the engine data bundle first | The engine-truth tests need the full data; on a clean checkout they would run on the rules alone |
| Pace word from the engine's `tempo_class` at the BPM: relaxed "aaram se", quick "tez", crowded "double-time", steady none | Spec: the word comes from the engine's pace rule, else only the numbers |
| The packs load and run in a module worker (`src/lib/engine.worker.ts`); the rules-only engine marks each keystroke on the main thread and the worker's answer replaces it bar by bar | Parsing the bundle blocks for about 250 ms on a fast machine (TBT over 1 s on a throttled phone) |
| Social card renders from static Archivo instances (`src/app/og/*.ttf`, width 72 / 850 and 100 / 500) | `next/og` cannot read variable or woff2 fonts |

## Read next

| File | When |
|---|---|
| `docs/design/landing.md` | Before any change: sections, copy, tokens, motion, data |
| `docs/design/brand.md` | Logo, colour roles, type, voice |
| `.claude/skills/landing-page-design/RULES.md` | Always; cite rule IDs |
| `.claude/skills/landing-page-design/GOTCHAS.md` | Before building, and when CSS, theme or motion misbehave |
| [INTERLINKING.md](INTERLINKING.md) | Touching links, the engine import or brand assets |
| [FLOWS.md](FLOWS.md) | Adding or changing a visitor journey |
| [LESSONS.md](LESSONS.md) | Before building; add a rule when a bug teaches one |

## Verify

```bash
pnpm --filter @barz/landing lint
pnpm --filter @barz/landing typecheck
pnpm --filter @barz/landing test        # J-LAND-12..14, typing, tap tempo
NEXT_PUBLIC_APP_URL=http://localhost:5173 pnpm --filter @barz/landing build
NEXT_PUBLIC_APP_URL=http://localhost:5173 pnpm --filter @barz/landing e2e   # starts next start on 3100
NEXT_PUBLIC_APP_URL=http://localhost:5173 pnpm --filter @barz/landing start &
CHROME_PATH=/usr/bin/chromium node .claude/skills/landing-page-design/patterns/test-like-a-user.mjs http://localhost:3100 \
  --widths 360,390,1440 --schemes light,dark \
  --sections "Bars adhoore|Spelling alag|Agla bar" --out landing/.shots
# again with --reduced-motion, then look at every screenshot
```

Then run the `design-reviewer` agent with the spec, the screenshots and the base commit.
