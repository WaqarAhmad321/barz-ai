# Lyric engine: flows

Each flow lists the calls in the order the client makes them. Engine journeys J-LYR-01 to 09 run in `shared/test/journeys/lyric-engine.test.ts` against the real packs (`pnpm --filter @barz/shared test`); browser steps are in E2E-06.

## Live writing with highlights — J-LYR-01, J-LYR-02, E2E-06 steps 1, 2, 6
1. Studio opens: the worker starts in rules-only mode and answers `analyzeLyrics(draft)` for the first paint of highlights.
2. After first paint the worker fetches the packs, `loadEngineData` checks the manifest, the rhyme index is built, and the draft is analysed again.
3. Each keystroke: the editor posts the changed bar; the worker re-analyses that bar, its neighbours and its section (`analyzeLyrics` with the cache), and returns families, scheme letters and notes for the section.
4. The highlights redraw; every existing family keeps its colour slot (`opts.previous`), a new family takes its vowel's home slot, and each scheme chip shows its end word's family letter.

## Word card and rhyme finder — J-LYR-04, E2E-06 step 3
1. Hover or focus a word: `analyzeBar` result already holds its sound, syllables, language and family.
2. Open the finder (`Mod+Alt+R`, the Rhymes tab of the flow pane, `openPanel("flow", { tab: "rhymes", query })`): `findRhymes(query, data, { filter, languages, syllables })`.
3. Change filters: `findRhymes` again with the new options. Multis that echo the ending lead (`bandagi` for `zindagi`, `mudi` for `kudi`, `marna` for `karna`); results never include `weak`, `identical` or `suffix_only` candidates, slips of the query or blocked words; rare words rank lower with a `rare` chip; a Punjabi query such as `kudi` returns `pa`-tagged candidates.
4. "More with AI": `POST /ai/rhymes` (ai module); the response's candidates show in their own group with the server's kinds.
5. Choose a result: the editor inserts it at the caret through its own action; autosave follows.

## Cross-language and Punjabi rhymes — J-LYR-03
1. Bars ending `street pe` / `jeet pe` and `bhai` / `high` are analysed.
2. `scoreRhyme` reports the radif `pe`, a perfect `street`/`jeet` and a slant `bhai`/`high`; they share families.

## Flow panel — J-LYR-05, E2E-06 step 4
1. Open the panel (`Mod+Alt+F`): it reads the section results from the latest `analyzeLyrics` (with `bpm` from the song's beat when there is one).
2. Notes render in severity order, including a scheme-break `tip` on a bar that breaks a couplets, alternate or monorhyme section; clicking one focuses its bar.
3. "Ask the co-writer about this flow" calls `openPanel("cowriter", { tool_request: { tool: "flow_feedback", target } })`, which hands the section to the cowriter's `flow_feedback` tool (ai module).

## Urdu-script bar — J-LYR-06, E2E-06 step 5
1. The artist pastes an Urdu-script bar; `detectScript` marks it `urdu`.
2. `analyzeLyrics` gives its end tail and estimated syllables and sets the lighter-analysis flag; the bar shows the chip.

## AI proposal check (server) — J-LYR-07
1. ai builds `analyzeLyrics(draft)` for the song and `rhymeContract(analysis, target)` for the tool's target.
2. The contract's partner end words and candidate rhymes go into the prompt.
3. After the model answers, `checkRhymes({ contract, lines })` scores every required pair, flags forced ones, fails a proposal with the wrong number of lines (`line_count`) and, for a target flow, flags `flow_missed`; ai repairs, drops or flags accordingly.

## Packs missing — J-LYR-08
1. Pack fetch fails: the worker stays on rules and the panel says results are approximate, with a retry.
2. Retry succeeds: the draft is re-analysed with the packs.

## Wordplay and register — J-LYR-09
1. `wordplayCandidates(analysis, data)` returns words such as `chain` and `sun` with bar id, offsets and both meanings; `main theek hoon` alone gives none.
2. A poetic section reports `formal_share` of at least 0.15; a conversational one reports less.
