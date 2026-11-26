# Landing site: how it works

## What it is

The public marketing page for BARZ AI at its own domain. It has one job: show an independent rapper, in their own language, that the studio finishes their bars, and send them to sign up. It is a separate Next.js app (`landing/`), deployed on Vercel, apart from the studio app (ADR 0010, ADR 0011).

## Who uses it

Visitors, signed out: mostly Pakistani rappers on a phone, writing in Roman Urdu mixed with English. Nobody logs in here; the "Log in" link goes to the app.

## How it works

```
                    build time (server components)
 src/content/home.ts ──┐
 example bars, copy    ├──► @barz/shared engine ──► marks, syllables, finder results ──► static HTML
 src/content/demo/*  ──┘      (rhymes, syllables)                                          │
 real take analysis,                                                                       ▼
 suggestion, loudness                                                        Vercel (static, CDN)
                                                                                           │
                    in the browser                                                         ▼
 visitor types in the bar box ──► engine chunk (lazy) ──► live marks + syllable counts
 Record tab BPM / tap ─────────► syllables per beat for the typed bars
 Mix tab / Mix section ────────► before/after audio, level-matched
 any main button ──────────────► <form method="get"> ──► ${NEXT_PUBLIC_APP_URL}/sign-up?service=…&bars=…
```

Walk-through:

1. At build time, each section's server component reads its copy and example bars from `src/content/home.ts`, runs them through the lyric engine from `@barz/shared`, and renders the result as plain HTML: the headline's rhyme marks, the finder's results, the verse with its marks, the first hero example. A content test fails the build's checks if the engine's families differ from what the spec expects.
2. The page loads as static HTML and CSS. Everything is visible and every form submits without JavaScript.
3. Small client components hydrate: the hero tabs, the bar box, the tap-tempo field, the audio players and the theme switch. When the visitor first focuses the bar box (or the browser goes idle), the engine chunk loads and marks their typing live.
4. GSAP adds the six motion moments on top of the finished page, once each, and only when the visitor allows motion.
5. Every main button is a GET form to the app's sign-up, carrying what the visitor typed (`service`, `bars`, `bpm`).

## Data

No database, no API calls, no cookies. The only stored state is the theme choice in `localStorage`. The demo material is committed files: `src/content/demo/delivery.json` (the real take's analysis), `src/content/demo/suggestion.json` (a captured co-writer reply), and the before/after audio clips with their loudness measurements in `public/demo/`.

## Connections

- Links to the app's `/sign-up` and `/sign-in`; the app does not link back.
- Imports the lyric engine from `@barz/shared` (pure TypeScript, no I/O).
- Uses the brand's logo files and token values from `docs/design/`.

Details: [INTERLINKING.md](INTERLINKING.md). Journeys: [FLOWS.md](FLOWS.md).

## Key decisions

- **Separate app** so the studio stays a plain Vite SPA and the kit applies as written (ADR 0010).
- **Real engine output only.** A rhyme demo with hand-placed marks would be a mock (kit rule B14); importing the engine makes every mark true by construction.
- **No photos.** There are no real customer photos, and stock or generated images are banned; the working product is the picture.
- **Roman Urdu copy**, with studio words in English, because that is how the visitor writes.

## Rules and limits

- `NEXT_PUBLIC_APP_URL` is required; the build fails without it.
- `bars` carries at most 4 bars and 400 characters.
- The engine chunk is at most 250 KB gzipped and never blocks first paint.
- LCP under 2.5s on 4G, CLS under 0.05, no sideways scroll at 360px, no console errors.

## How it's tested

- **Unit (Vitest):** the engine-truth test runs every example, the headline and the verse through `@barz/shared` and asserts the families listed in the spec; `app-links` builds the right URLs and throws when the variable is unset.
- **Journeys (Playwright, `landing/e2e/`):** the visitor journeys in [FLOWS.md](FLOWS.md), against a production build, including JavaScript disabled and reduced motion.
- **Test like a user:** the kit's `test-like-a-user.mjs` at 360, 390 and 1440 in light and dark, then reduced motion; every screenshot is looked at.
- **Review:** the `design-reviewer` agent scores the build against the spec and the benchmark.

## Where the code lives

| Path | What |
|---|---|
| `landing/src/app/layout.tsx` | Fonts, theme script, `<html lang="ur-Latn">` |
| `landing/src/app/page.tsx` | The six sections in order |
| `landing/src/app/credits/` | Credits for the demo beat |
| `landing/src/components/` | One component per section, plus the bar box, tabs, A/B player, nav, footer |
| `landing/src/content/home.ts` | Every line of copy, link label and example bar |
| `landing/src/content/demo/` | Captured real demo data |
| `landing/src/lib/app-links.ts` | Builds hand-off URLs from `NEXT_PUBLIC_APP_URL` |
| `landing/src/lib/rhymes.ts` | Thin adapter from the engine's result to marks the components draw |
| `landing/src/lib/motion.ts`, `theme-script.ts` | From the kit's `patterns/` |
| `landing/e2e/` | Playwright journeys |
