# Landing: edges to other modules

- landing → auth (link): main actions open `${NEXT_PUBLIC_APP_URL}/sign-up` with `service` (`write` | `record` | `mix`), `bars` (≤ 4 bars, ≤ 400 chars, `\n` between bars) and `bpm` (integer 60–200, Record only), built by `createAppLinks().handOff`. Without JavaScript the browser submits the same form and sends line breaks as `\r\n`, which the app must read as `\n`. The app reads the values on `/sign-up` (client FR-UI-21).
- landing → auth (link): "Log in" opens `${NEXT_PUBLIC_APP_URL}/sign-in`.
- landing → lyric-engine (import): `createEngine`, `loadEngineData`, `analyzeLyrics` and `findRhymes` from `@barz/shared/engine`, which Next resolves through the package export's `default` to the compiled `shared/dist/engine/index.js`, while TypeScript (the `@barz/source` condition) and `vitest.config.ts` read the TypeScript source. Used at build time in `src/lib/page-data.ts` and in the lazy browser chunk `src/lib/live-engine.ts`. A change to `LyricsAnalysis`, `RhymeMark`, `Family.colour`, `Pace.tempo_class` or `RhymeCandidate` breaks `src/lib/rhymes.ts` and the engine-truth test.
- landing → lyric-engine (data): `scripts/copy-engine-data.mjs` copies `shared/data/dist/engine-data.<hash>.txt` into `landing/public/engine/`; `/credits` lists `EngineData.sources` from that bundle and prints `shared/data/NOTICE.md`.
- landing → brand (assets): logo files from `docs/design/assets/` (`barz-wordmark.svg`, `barz-mark.svg`) copied into `landing/public/` and `src/app/icon.svg`; tokens from `shared/styles/tokens.css` (imported by `src/app/globals.css`). The studio app uses the same files and values; a change to either is made in `docs/design/` and `shared/styles/` first.
- landing → shared (build): `pnpm --filter @barz/landing build` runs `pnpm --filter @barz/shared build` first.
- landing → client: none. The landing never imports from `client/`.
- No module calls the landing.
