# Lyric engine: interlinking

- core → engine: `main.ts` reads the `shared/data/` packs, calls `createEngine(loadEngineData(files))` and passes it into `createApp(deps)` as `deps.engine`.
- ai → engine: `rhymeContract`, `checkRhymes` (including `flow_missed` for a target flow), `wordplayCandidates`, `findRhymes`, `languageMix` and `analyzeLyrics` on the server instance, for prompt hints, proposal checks, `/ai/rhymes` ranking and the song context block.
- ai → engine: every stored suggestion and rhyme response records `ENGINE_VERSION`.
- analysis → engine: `analyzeLyrics` (syllables per bar) for lyric alignment and expected syllables in `delivery_feedback` input.
- client foundation → lyric-tools: the studio slots in `client/src/shared/studio/slots.ts`, `BarDecor` (highlights per bar) and `FlowPane` (Flow and Rhymes tabs), wired by the router's `StudioSlotsProvider`; `useStudio()` gives the draft, caret word, BPM and `openPanel("flow", { tab?: "flow" | "rhymes", query? })`; the flow pane hosts the Rhymes tab, and the finder opens through `openPanel("flow", { tab: "rhymes", query })`. No feature imports another.
- client foundation → lyric-tools: shortcuts register through `shared/shortcuts` (`useShortcut`), which checks clashes.
- lyric-tools → songs draft: reads the draft through `useStudio()`; writes nothing except a finder insert, which goes through the studio's insert action and songs autosave.
- lyric-tools → beats data: the song's beat BPM arrives through `useStudio()` for pace.
- lyric-tools → ai: the finder's "More with AI" calls `POST /ai/rhymes` through the shared HTTP client with the `shared/src/contracts/ai.ts` schemas; it never imports `features/cowriter`.
- lyric-tools → ai flow tool: "Ask the co-writer about this flow" calls the studio's `openPanel("cowriter", { tool_request: { tool: "flow_feedback", target } })` for the section, which opens the `CowriterPane` and runs the tool.
- client foundation → lyric-tools: design tokens and the 12-colour colour-blind-safe palette with underline patterns from `client/src/shared/ui`.
- client foundation → credits: the public `/credits` page lists the data licences from `shared/data/NOTICE.md`: CMUdict (BSD-2-Clause, its notice ships), FrequencyWords, Dakshina, RUWV-NSR, the UCI Roman Urdu Data Set and the Roman Urdu lexicon (CC BY-SA 4.0, attribution required).
- shared contracts → engine: `DraftInput` mirrors the songs draft shape in `shared/src/contracts/songs.ts`; a type test fails if they drift.
- landing → engine: the live demo imports `@barz/shared/engine` (rules-only through `createEngine()`, then `createEngine(loadEngineData(bundleText))` once `engine-data.<hash8>.txt` arrives) in a Next.js client component and loads its own copy of the data bundle from `landing/public/`; rules-only until it arrives.
- Build-time only: `shared/data/build/` downloads the pinned sources listed in `manifest.json` (cmudict, FrequencyWords `en_50k`, Dakshina, RUWV-NSR, UCI Roman Urdu); nothing at runtime reaches the network.
