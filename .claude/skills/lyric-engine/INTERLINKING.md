# Lyric engine: interlinking

- core → engine: `main.ts` reads the `shared/data/` packs, calls `createEngine(loadEngineData(files))` and passes it into `createApp(deps)` as `engine`.
- ai → engine: `rhymeContract`, `checkRhymes`, `findRhymes`, `languageMix` and `analyzeLyrics` on the server instance, for prompt hints, proposal checks, `/ai/rhymes` ranking and the song context block.
- ai → engine: every stored suggestion and rhyme response records `ENGINE_VERSION`.
- analysis → engine: `analyzeLyrics` (syllables per bar) for lyric alignment and expected syllables in `delivery_feedback` input.
- client foundation → lyric-tools: the studio slots in `client/src/shared/studio/slots.ts`, `BarDecor` (highlights per bar) and `FlowPane` (Flow and Rhymes tabs), wired by the router's `StudioSlotsProvider`; `useStudio()` gives the draft, caret word, BPM and `openPanel("flow")`. No feature imports another.
- client foundation → lyric-tools: shortcuts register through `shared/shortcuts` (`useShortcut`), which checks clashes.
- lyric-tools → songs draft: reads the draft through `useStudio()`; writes nothing except a finder insert, which goes through the studio's insert action and songs autosave.
- lyric-tools → beats data: the song's beat BPM arrives through `useStudio()` for pace.
- lyric-tools → ai: the finder's "More with AI" calls `POST /ai/rhymes` through the shared HTTP client with the `shared/src/contracts/ai.ts` schemas; it never imports `features/cowriter`.
- lyric-tools → ai flow tool: "Ask the co-writer about this flow" calls the studio's `openPanel("cowriter")` with a `flow_feedback` request for the section, which the `CowriterPane` runs.
- client foundation → lyric-tools: design tokens and the 12-colour colour-blind-safe palette with underline patterns from `client/src/shared/ui`.
- client foundation → credits: the credits page lists the pack sources and licences from `shared/data/NOTICE.md`.
- shared contracts → engine: `DraftInput` mirrors the songs draft shape in `shared/src/contracts/songs.ts`; a type test fails if they drift.
- landing → engine: the live demo imports `@barz/shared/engine` in a Next.js client component and loads its own copy of the data bundle from `landing/public/`; rules-only until it arrives.
- Build-time only: `shared/data/build/` downloads the pinned sources listed in `manifest.json` (cmudict, FrequencyWords `en_50k`, Dakshina, RUWV-NSR, UCI Roman Urdu); nothing at runtime reaches the network.
