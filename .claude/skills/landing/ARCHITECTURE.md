# Landing site: how it works

## What it is

The public marketing page for BARZ AI at its own domain. It has one job: show an independent rapper, in their own language, that the studio finishes their bars, and send them to sign up. It is a separate Next.js app (`landing/`), deployed on Vercel, apart from the studio app (ADR 0010, ADR 0011).

## Who uses it

Visitors, signed out: mostly Pakistani rappers on a phone, writing in Roman Urdu mixed with English. Nobody logs in here; "Log in" and every main button go to the app.

## How it works

```
                    build time (server components, src/lib/page-data.ts)
 src/content/home.ts ──┐
 headline, examples,   ├──► @barz/shared engine ──► marks, syllables, finder results ──► static HTML
 the "yaar" query    ──┘    (rules, plus the data bundle in public/engine/ when present)     │
                                                                                            ▼
                    in the browser                                              Vercel (static, CDN)
 idle, or first focus on a bar box ──► engine chunk (lazy) ──► rules-only engine ──► marks on each keystroke
                                     └► web worker: fetch public/engine/engine-data.<hash>.txt,
                                        parse the packs, answer each edit ──► sharper marks, bar by bar
 Record tab BPM field / Tap ──────────► pace per bar for the bars typed in Write
 any main button ─────────────────────► <form method="get"> ──► ${NEXT_PUBLIC_APP_URL}/sign-up?service=…&bars=…&bpm=…
```

Walk-through:

1. `pnpm build` first builds `@barz/shared` (so the compiled engine exists in `shared/dist/`) and copies the engine data bundle from `shared/data/dist/` into `public/engine/`, if there is one.
2. `page.tsx` calls `pageData()`, which runs the engine on the headline, on every prefix of each hero example (one step per finished word, so a mark appears exactly when the engine would mark it while typing) and on the finder query. The result is plain data handed to the section components, so the HTML already holds every mark.
3. The page loads as static HTML and CSS. Everything is visible and both bar box forms submit without JavaScript; the hero shows the first example with its marks while the box is empty.
4. Client components hydrate: the hero tabs, the bar boxes, the BPM field, the nav and the theme switch. On idle (or the first focus), the engine chunk loads and marks the visitor's typing on the rules alone. A web worker fetches and parses the data bundle off the main thread; from then on its answer for each edit replaces the rules' marks, bar by bar.
5. GSAP adds the moments the spec lists (finder answers, section headlines), once each, only when motion is allowed. The hero typing is a small timer state machine (`src/lib/typing.ts`) that plays each example once.
6. Every main button builds its hand-off URL with `app-links` and opens the app's sign-up.

## The bar box

A real `<textarea>` sits in one CSS grid cell with a mirror layer behind it. The mirror draws the same text in transparent ink with the rhyme marks (tint plus a 3px underline) and each bar's syllable count in a right gutter; because it shares the cell, it also sets the box's height as the visitor types. In the hero, invisible copies of every example share the cell too, so the box always reserves the tallest example's height. Urdu script switches the box to Noto Nastaliq (loaded only by `unicode-range`) and each line sets its own direction.

## Data

No database, no API calls, no cookies. The only stored state is the theme choice in `localStorage`. Build-time inputs: `src/content/home.ts` and the engine data bundle. The demos built on real audio (delivery map, before/after) and the captured co-writer reply will live in `src/content/demo/` and `public/demo/`; until they exist those sections are not on the page.

## Connections

- Links to the app's `/sign-up` and `/sign-in`; the app does not link back.
- Imports the lyric engine from `@barz/shared` and the tokens from `shared/styles/tokens.css`.
- Uses the brand's logo files from `docs/design/assets/` (copied into `public/` and `src/app/icon.svg`).

Details: [INTERLINKING.md](INTERLINKING.md). Journeys: [FLOWS.md](FLOWS.md).

## Key decisions

- **Separate app** so the studio stays a plain Vite SPA and the kit applies as written (ADR 0010).
- **Real engine output only.** A rhyme demo with hand-placed marks would be a mock (kit rule B14); importing the engine makes every mark true by construction, including the moment each one appears while the examples type.
- **No photos, no glows.** The working product is the picture; light comes only from rhyme marks and the one button.
- **Roman Urdu copy**, with studio words in English, because that is how the visitor writes.

## Rules and limits

- `NEXT_PUBLIC_APP_URL` is required; build and start fail without it. The `dev` script defaults it to `http://localhost:5173`.
- `bars` carries at most 4 bars and 400 characters; a longer paste is cut in the box, which says so.
- The engine chunk (about 27 KB gzipped) loads after first paint; the data bundle (250 KB gzipped budget) is fetched and parsed in a worker, never on the main thread.
- LCP under 2.5 s on 4G, CLS under 0.05, no sideways scroll at 360 px, no console errors.

## How it's tested

- **Unit (Vitest, `test/`):** engine truth for the verse, the examples and the headline (J-LAND-13), hand-off URLs and the required app URL (J-LAND-14), the bars limit, tap tempo and the typing loop.
- **Journeys (Playwright, `e2e/`):** the visitor journeys in [FLOWS.md](FLOWS.md) against `next start` on port 3100, catching the hand-off at the app's origin, including JavaScript disabled, reduced motion, axe and metadata.
- **Test like a user:** the kit's `test-like-a-user.mjs` at 360, 390 and 1440 in light and dark, then reduced motion; every screenshot is looked at. Lighthouse on mobile.
- **Review:** the `design-reviewer` agent scores the build against the spec and the benchmark.

## Where the code lives

| Path | What |
|---|---|
| `landing/src/app/layout.tsx`, `fonts.ts`, `globals.css` | Fonts, theme script, `<html lang="ur-Latn">`, metadata, tokens and type styles |
| `landing/src/app/page.tsx` | The sections in order, fed by `pageData()` |
| `landing/src/app/credits/` | Fonts, engine data sources and their notice |
| `landing/src/app/og/`, `opengraph-image.tsx`, `twitter-image.tsx`, `apple-icon.tsx`, `sitemap.ts`, `robots.ts` | Social card, icons, crawl files |
| `landing/src/components/` | One component per section, plus the bar box, hero tabs, record panel, nav, footer |
| `landing/src/content/home.ts` | Every line of copy, label and example bar |
| `landing/src/lib/app-links.ts` | Builds hand-off URLs from `NEXT_PUBLIC_APP_URL` |
| `landing/src/lib/rhymes.ts`, `examples.ts`, `page-data.ts` | Engine results turned into marks, typing steps and finder groups |
| `landing/src/lib/live-engine.ts`, `live-engine-store.ts`, `engine.worker.ts`, `engine-messages.ts` | The lazy rules engine, the packs worker and `useBarAnalysis`, shared by every bar input |
| `landing/scripts/copy-engine-data.mjs` | Copies the engine data bundle into `public/engine/` |
| `landing/e2e/`, `landing/test/` | Playwright journeys and Vitest checks |
