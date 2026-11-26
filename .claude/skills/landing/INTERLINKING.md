# Landing: edges to other modules

- landing → auth (link): main actions open `${NEXT_PUBLIC_APP_URL}/sign-up` with `service` (`write` | `record` | `mix`), `bars` (≤ 4 bars, ≤ 400 chars, `\n` between bars) and `bpm` (60–200, Record only). The app reads none of them yet; when it does, auth owns reading them and the landing owns sending them.
- landing → auth (link): "Log in" opens `${NEXT_PUBLIC_APP_URL}/sign-in`.
- landing → lyric-engine (import): `@barz/shared` engine functions for rhyme families, rhyme finder and syllable counts, used at build time and in a lazy browser chunk. A change to the engine's result shape breaks `src/lib/rhymes.ts` and the engine-truth test.
- landing → brand (assets): logo files from `docs/design/assets/` (`barz-wordmark.svg`, `barz-mark.svg`) copied into `landing/public/`; token values from `docs/design/brand.md` and `docs/design/app-ui.md`. The studio app (`client/`) uses the same files and values; a change to either is made in `docs/design/` first, then in both apps.
- landing → client: none. The landing never imports from `client/`.
- No module calls the landing.
