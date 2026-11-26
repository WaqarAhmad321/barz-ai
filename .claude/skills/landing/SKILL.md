---
name: landing
description: The BARZ AI public landing site in landing/ (Next.js App Router, Tailwind v4, GSAP). Use when building, changing, testing or reviewing anything under landing/: the hero tabs and bar box, the rhyme demos, the copy, theming, motion, or the hand-off links to the app's sign-up.
paths: ["landing/**"]
---

# Landing (LAND)

The public front door. A visitor types their own bars, sees their rhymes light up, and hands off to the app's sign-up. Human overview: [ARCHITECTURE.md](ARCHITECTURE.md). Spec: `docs/design/landing.md`.

Always load the `landing-page-design` skill too: its `RULES.md` applies in full, and the spec's project rules win on conflict.

## Invariants

- Every rhyme mark, syllable count and finder result comes from `@barz/shared` (the lyric engine). Nothing in `src/content/` places a mark by hand; when the engine disagrees with an example, change the example.
- Every action lands on `${NEXT_PUBLIC_APP_URL}/sign-up` (or `/sign-in` for "Log in"), built only by `src/lib/app-links.ts`, which throws at build time when the variable is missing.
- Forms are real `<form method="get">`; the bar box is a real `<textarea>`. The page works without JavaScript.
- All copy, links and example bars live in `src/content/home.ts`. Components hold no strings.
- The accent fills the main action only; rhyme colours appear only on rhyme marks; the `rec` red never appears.
- Content is visible by default; motion uses `gsap.from()` inside `matchMedia("(prefers-reduced-motion: no-preference)")` and plays once.
- Demos built on real audio (delivery map, before/after, the Mix tab) and the co-writer suggestion use captured real output in `src/content/demo/`. They are never mocked; without the material they are left out of the build.
- Audio never autoplays; before/after is level-matched from the stored loudness measurements.
- Never imports from `client/`, never edits `client/` or `server/`.

## Settled decisions

| Decision | Why |
|---|---|
| Separate Next.js app on Vercel (ADR 0010, ADR 0011) | Follows the kit as written; the studio stays a Vite SPA |
| Hero tabs Write / Record / Mix in the owner's words | Kit P6, W4 |
| One question "Bars adhoore?", one song "Wohi Log" through every demo | Kit P1, P4 |
| Page language Roman Urdu, `lang="ur-Latn"` | The visitor's own language; studio words stay English |
| No photos, no illustrations, no glows | No real photos exist; the product is the picture; light only from things that are on |
| Engine and lexicon load lazily after first paint (≤ 250 KB gzipped) | Keeps LCP on the headline text |
| Marks in the bar box use a mirror layer behind the textarea | The CSS Highlight API cannot reach text inside a `<textarea>` |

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
pnpm --filter @barz/landing exec tsc --noEmit
pnpm --filter @barz/landing test        # content and engine-truth tests, app-links
NEXT_PUBLIC_APP_URL=http://localhost:5173 pnpm --filter @barz/landing build
NEXT_PUBLIC_APP_URL=http://localhost:5173 pnpm --filter @barz/landing start &
node .claude/skills/landing-page-design/patterns/test-like-a-user.mjs http://localhost:3000 \
  --widths 360,390,1440 --schemes light,dark \
  --sections "Bars adhoore|Spelling alag|Co-writer|Beat pe bolo|Wohi take|Agla bar" --out landing/.shots
# again with --reduced-motion, then look at every screenshot
pnpm --filter @barz/landing e2e         # Playwright journeys J-LAND-*
```

Then run the `design-reviewer` agent with the spec, the screenshots and the base commit.
