# Lyric engine

## 1. Purpose and scope

The lyric engine turns lyrics into sound. It reads a bar written in Roman Urdu, English, Punjabi in Roman script or a mix of them, works out how each word is pronounced, and from that finds rhymes by sound, counts syllables, labels rhyme schemes, measures flow and writes plain-language notes. It is our own deterministic TypeScript code in `shared/src/engine/` with data packs in `shared/data/` ([ADR-0008](../decisions/0008-own-phonetic-lyric-engine.md)): the browser runs it live as the artist types, and the server runs the same code on the same data to verify every rhyme the AI proposes. The client feature `client/src/features/lyric-tools/` shows its output: rhyme highlights, the rhyme finder and the flow panel.

PRD sections: §4.1A (multilingual writing), §4.1C (rhyme finder), §4.1D (wordplay openings), §4.1E (highlight rhyme patterns and inconsistencies), §4.3 (flow and structure analyzer), §7 (Roman Urdu variations, no forced rhymes). NFR-PERF-03, NFR-PERF-08, NFR-PERF-10, NFR-A11Y-05, NFR-A11Y-07, NFR-MNT-03.

Out of scope: audio (the analysis module times real takes), writing lyrics (the AI module), converting Urdu script to Roman script, tone in Punjabi, and stress-accurate Urdu prosody (`arooz`). Urdu-script lines get lighter handling ([ADR-0005](../decisions/0005-roman-urdu-and-english-first.md)).

## 2. Requirements

### FR-LYR-01 Script detection
Each bar and token is classed as Latin, Urdu (Perso-Arabic) or mixed. PRD §4.1A.
- Given `"Dil mein aag hai"`, when `detectScript` runs, then it answers `latin`.
- Given `"شہر کی روشنی"`, then `urdu`; given `"Neon signs ke neeche شہر"`, then `mixed`, with each token classed on its own.
- Given only punctuation, digits or whitespace, then `none`.

### FR-LYR-02 Tokenising
A bar splits into word tokens with character offsets, so highlights land on the right letters. PRD §4.1A.
- Curly and straight apostrophes are the same: `I’m` and `I'm` give one token `i'm`.
- Letters repeated three or more times for emphasis collapse to two before lookup: `pyaaaar` is looked up as `pyaar`, `nooo` as `noo`; the offsets still cover the original letters.
- The izafat link `-e-` attaches a syllable to the word before it: `dil-e-nadaan` gives `dil-e` (2 syllables) and `nadaan`. Other hyphenated compounds split into words.
- Numerals, emoji, hashtags and `@` handles are kept as non-word tokens with no sound.

### FR-LYR-03 Token language detection
Each word token is labelled English or Roman Urdu, with Punjabi marked as a dialect of Roman Urdu, using context, not dictionary membership alone. PRD §4.1A, §7.
- Given `"Main grind pe hoon, no days off"`, then `main pe hoon` are Roman Urdu and `grind no days off` are English.
- Given `"main road pe gaadi"`, then `main` is English (it sits in an English noun phrase); given `"main theek hoon"`, then `main` is Roman Urdu.
- Given `"Assi gall seedhi karde"`, then every token is Roman Urdu with dialect `pa`.
- On the labelled fixture of 2,000 tokens from 150 mixed bars, token accuracy is at least 95 percent.

### FR-LYR-04 Roman Urdu sound keys
Every Roman Urdu spelling variant of a word gets the same pronunciation, so variants rhyme as one word. PRD §4.1C, §7.
- Given `pyar`, `pyaar` and `piyar`, then all three have the sound key `pyAAr`.
- Given `nahi`, `nahin`, `nai`, `nhi` and `nahee`, then all resolve to one lexicon headword and share its sound key.
- Given `mein`, `main`, `mai` and `mei` used as "in" or "I", then the rule path alone scores every pair at least 0.8.
- On the committed sample of 3,000 Dakshina variant pairs, the rule path alone (no lexicon lookup) scores at least 0.95 on 70 percent of pairs and at least 0.72 on 95 percent; with the lexicon every known variant pair scores 1.0.
- Every row of the rule table in §7.1 has a unit test with its example.

### FR-LYR-05 English pronunciation in the same sound set
English words are pronounced from the CMU Pronouncing Dictionary, mapped into the same sound set as Roman Urdu, so cross-language rhymes score. PRD §4.1C.
- Given `street` and `jeet`, then they score as a perfect rhyme.
- Given `pain` and `chain` (Urdu: peace), then they score as at least a slant rhyme.
- Given a word missing from the English pack, such as `skrrt` or `drillin`, then letter-to-sound rules pronounce it and the result is marked `source: g2p`.

### FR-LYR-06 Syllables
The engine counts syllables per word and per bar for Roman Urdu, English and Urdu script. PRD §4.3.
- Given `zindagi`, then 3; `pyaar`, 1; `kiya`, 2; `koi`, 2; `gaye`, 2; `aaye`, 2; `dil-e`, 2; `money`, 2; `enough`, 2.
- Given a vowelless shorthand token known to the lexicon (`bht`), then the count comes from its headword (`bohat`, 2) and is not estimated.
- Given an unknown vowelless token (`xyzk`), then the count is estimated and marked `estimated: true`.
- On the syllable fixture (300 Roman Urdu and 300 English words), exact counts are at least 95 percent for Roman Urdu and 97 percent for English.

### FR-LYR-07 Rhyme scoring
`scoreRhyme` compares two words or phrases and returns a score from 0 to 1, a kind and the length of the matching syllable chain. PRD §4.1C, §7.
- Kinds are `identical`, `perfect`, `slant`, `assonance`, `weak` and `none`, decided by the rules in §7.3.
- Given `naam` and `kaam`, then `perfect`, 1 syllable. Given `zindagi` and `bandagi`, then `perfect` with a 2-syllable chain. Given `money` and `kahani`, then a 2-syllable chain: a perfect final `-ni` and a slant `mo`/`haa` before it.
- Given `karna` and `dekhna`, then `weak` with flag `suffix_only`, because only the grammatical ending matches.
- Given `dil` and `dil`, then `identical`, which never counts as a rhyme.
- Given `bhai` and `high`, then at least `slant` (Urdu vowel sequence against an English diphthong).
- On the labelled rhyme-pair fixture (at least 400 pairs labelled perfect, slant or none by the owner), "is a rhyme" has precision at least 0.90 and recall at least 0.85.

### FR-LYR-08 End-rhyme units and radif
The engine finds the rhyming unit at the end of each bar and strips a repeated refrain (radif) before comparing. PRD §4.1E, §4.3.
- Given bars ending `kisi zubaan pe naam tha?` and `bhai, kaam tha`, then the radif is `tha` and the rhyme is `naam` / `kaam`.
- Given four bars that all end in `hai` with different words before it, then the scheme is labelled on the words before `hai`, not `AAAA` on `hai` itself.
- A radif is at most three trailing tokens shared by two or more bars of the same section, with a word before it; tokens compare by headword, so chat spellings of one word (`hai`, `hay`, `he`, `hy`; `pyar`, `pyaar`) count as the same refrain.

### FR-LYR-09 Internal rhymes
Rhymes inside a bar and between a bar and its neighbours are found and marked. PRD §4.1C, §4.3.
- Given `"Har roz naya hustle, har roz naya masla"`, then `naya`/`naya` is marked repetition, not rhyme.
- Given `"Seene mein aag, jeene ki aas"`, then `seene`/`jeene` is an internal rhyme.
- Function words (`ka, ki, ke, hai, the, and, to`) are ignored as internal rhymes unless they end the bar.
- Two words of two or more syllables that share only one open final syllable (`bana`/`mera`) are not marked unless the match is a chain of two syllables; one-syllable words are exempt, so `"Fly high in the sky"`, `"I got the flow, put on a show"` and `"Day by day I find my way"` show their internal rhymes.
- These examples, plus a cross-language pair (`"Street pe beat, jeet ki heat"`: `street`/`beat`/`jeet`/`heat`) and a Punjabi one (`"Kudi di gall, sohni di chaal"`: `gall`/`chaal` slant), are the named unit test area `internal-rhymes.test.ts`.

### FR-LYR-10 Rhyme families and colours
Rhyming words across the song are grouped into families, each with a stable colour and pattern. PRD §4.1E, NFR-A11Y-05.
- Given bars ending `pyaar`, `yaar`, `pyar`, then they share one family.
- There are ten colour slots (`--rhyme-1` to `--rhyme-10`, `docs/design/app-ui.md`). Each vowel class has a home slot, so the same rhyme sound has the same colour in every song: a new family takes its vowel's home slot, or the nearest free one when another family holds it.
- A family keeps its slot for as long as it exists anywhere in the song: inserting, editing or deleting other bars never moves it; a slot frees only when its family disappears.
- Given the artist inserts a new bar at the top, then every existing family keeps its colour.
- An eleventh simultaneous family gets `slot: null` and is shown by its letter alone.
- Every family has a letter (A, B, C…) in the order families first appear in the song and a text label such as `-aar ×4`; every mark carries `tail_start` and `tail_end`, character offsets into the bar text (start included, end excluded) of the rhyming part to underline. The part starts at the vowel of the rhyming syllable, so `khwaab` marks `aab` and `yaar` marks `aar`.

### FR-LYR-11 Rhyme scheme per section
Each section gets scheme letters per bar and a pattern name. PRD §4.3.
- Given couplets, then `AABB` and the pattern `couplets`; alternating gives `ABAB` and `alternate`; one family on every bar gives `monorhyme`; `ABBA` gives `enclosed`; anything else `free`.
- A bar's scheme letter is its end word's family letter, so the scheme chip and the colour always agree, also across sections and for a suffix-only pair the family joins (`dil ki roshni`). An end in no family repeats an identical earlier end's letter, else takes the next letter after the families'.

### FR-LYR-12 Flow metrics
Per bar and section the engine reports syllables, spread, rhyme density and, when the song's beat BPM is known, syllables per second. PRD §4.3.
- Syllables per bar, section median, standard deviation and coefficient of variation are reported.
- An outlier is a bar whose count differs from its section median by at least `max(4, 0.3 × median)`, in sections of four bars or more.
- Rhyme density is rhymed syllables over all syllables in the section.
- Each section reports `formal_share`: the share of word tokens with an izafat link or a lexicon `formal` tag (Persianised vocabulary such as `khwahish`, `aasmaan`, `junoon`). The co-writer uses it to keep the draft's register (ai FR-AI-16); `formal_share` ≥ 0.15 reads as poetic.
- Given a BPM, each bar gets its pace: syllables per beat (syllables over 4, one lyric bar to one 4/4 bar), shown with the subdivision it implies (about 2 is eighth notes, 3 triplets, 4 sixteenths), and its rate in syllables per second (pace × BPM / 60).
- Without a BPM, pace and rate are absent and the panel says "Pick a beat to see pace".

### FR-LYR-13 Hard-to-deliver detection
Bars that are hard to say cleanly are flagged with the reason. PRD §4.3.
- A bar whose rate at the song's BPM is above 8.5 syllables a second is flagged `crowded` ("Bar 6 packs 4.5 syllables a beat; at 118 BPM that is 8.9 a second, crowded for this tempo"); above 7 it gets a `quick` note. The same pace is fine at a slower tempo, so the flag always names the BPM.
- A junction of four or more consonants between two vowels across a word boundary is a `hard_junction` (`sakht shart`, `strict scripts`).
- Three or more words of four syllables or more in one bar is `dense`.

### FR-LYR-14 Repetition
Repeated end words, phrases and overused families are reported. PRD §4.1E, §4.3.
- The same end word on three or more bars of a non-hook section is reported.
- A sequence of three or more tokens repeated in a non-hook section is reported.
- One family on more than 75 percent of the ends of a section of eight bars or more is reported as a monorhyme note (style, not error).

### FR-LYR-15 Plain-language notes
The flow panel shows notes written from the metrics, in plain English with the artist's own words quoted. PRD §4.3 ("understandable feedback rather than technical measurements").
- Each note has a severity (`praise`, `info`, `tip`, `warn`), the bars it concerns and a sentence that quotes the lyric.
- At most eight notes per section, ordered by severity, then bar.
- Given verse 1 averages 12 syllables and bar 7 has 19, then a note reads like "Bar 7 runs 19 syllables while verse 1 sits around 12. Trim a few words, or plan a quick double-time run here."
- Notes are deterministic templates filled with real values; no note is shown without data behind it.
- Scheme breaks are inconsistencies the panel names: given a section of at least four bars whose scheme matches `couplets`, `alternate` or `monorhyme` on all but one or two bars, then each bar whose end breaks that pattern gets a `tip` note ("Bar 6 ends on 'raat', which rhymes with nothing in this couplet verse; bar 5 ends on 'dil'. Rhyme it with 'dil' or pair it with bar 7"). A `free` section gets no scheme-break note, since it has no pattern to break.

### FR-LYR-16 Rhyme finder
The artist types a word or phrase and gets rhymes by sound across Roman Urdu, Punjabi and English, ranked and filtered. PRD §4.1C.
- Filters: all, perfect, slant (includes assonance), multi (chain of two or more syllables); languages: Urdu and Punjabi, English; syllable count: any, 1, 2, 3, 4+.
- Given `jeet`, then `street`, `beat`, `meet`, `geet`, `seat` rank above words with a different vowel.
- Ranking: by kind, then by how much of the query's ending the candidate echoes (sounds counted back from the end while they agree, vowels by class, consonants exactly; only for chains of two or more syllables, since a shared onset on one syllable is repetition), then chain length, then score, then frequency. So multis lead: at the default limit `zindagi` offers `bandagi`, `gandagi` and other `-agi` chains near the top, `kudi` offers `mudi`, `judi` and `moody`, and `karna` offers `marna`, `dharna`, `parna` before any one-syllable word.
- Given the Punjabi query `kudi`, then Punjabi and Roman Urdu candidates (`mudi`, `judi`) and English ones (`moody`, `goody`) appear, each with its language chip, the Punjabi ones tagged `pa`.
- A phrase rhymes on its last content word with the words before it, so trailing particles do not decide the rhyme (`street pe` rhymes on `street`); a word both packs know is read both ways (`sun` finds `fun` and `run` as well as Urdu `-un` words).
- Forced rhymes never show: candidates whose kind against the query is `weak`, `identical` or flagged `suffix_only` are left out of every filter, and the query word, its spelling variants and one-letter slips of it (`zidagi` for `zindagi`) never appear as results.
- Never suggested: function words, chat shorthand, vowelless spellings, generated fragments (four vowel letters in a row, an opening consonant pair no onset allows), spellings whose written coda is not the one said (`aad` for آڑ), and every form in `blocklist.tsv` (slurs and sexual insults in English, Roman Urdu and Punjabi with their inflected forms, matched whole after normalisation and through spelling variants; pending owner review). They stay pronounceable and scorable in the artist's own bars.
- Rare words rank down: a candidate past rank 10,000 in its frequency list (FrequencyWords for English, informal counts for the lexicon), a generated headword of three letters or fewer, or a `name` loses 0.05 of score for ranking and carries a `rare` chip.
- `findRhymes` returns `{ query, key, candidates, reason }`: `key` is the readable tail it rhymed on (`eet`), and `reason` is `too_long`, `no_word`, `no_data` or null.
- Choosing a result inserts it only when the artist acts (click or Enter); nothing changes on hover.

### FR-LYR-17 AI phrase expansion
"More with AI" asks the AI module (`POST /ai/rhymes`) for phrase and code-switched rhymes; the engine verifies and ranks them before they show. PRD §4.1C ("rhyming words and phrases", "natural combinations of Urdu and English").
- AI candidates appear in their own group with the engine's kind and score; candidates the engine scores below its slant threshold are not shown.
- If the AI call fails, local results stay and the group shows the reason (budget, unavailable).

### FR-LYR-18 Rhyme contracts and checks for AI proposals
The engine derives which rhymes a proposal must keep (the rhyme contract) and checks proposed lines against it. Used by the AI module on the server. PRD §4.1C, §7 ("avoid forced rhymes").
- Given a rewrite of bar B10 whose scheme partner is B9 ending `jeet`, then the contract requires the new end to score at least slant against `jeet`.
- Given a proposed line ending `deal` against `dil`, then the check reports the pair score and kind; a pair below the contract's threshold is flagged `not_a_rhyme`.
- Flags also include `identical_rhyme`, `suffix_only`, `rare_word` (end word unknown to both packs and absent from the song) and `syllable_drift` (more than two syllables off the original bar when the contract asks to keep syllables).
- A proposal with no lines, or with another line count than the contract's, never meets it and is flagged `line_count`; a required pair whose end word is missing or empty is `not_a_rhyme`.
- Given a contract with a target flow (ai FR-AI-10: `syllables_per_beat`, from a `pattern`, and `scheme`), then `checkRhymes` also measures each proposed line's syllables per beat at the song's BPM and the section's scheme letters with the proposal applied, and flags `flow_missed` when a line is more than 0.5 a beat off the target or the letters differ from the target scheme.

### FR-LYR-19 Live performance
Highlights and the flow panel keep up with typing. NFR-PERF-03.
- On a 64-bar song of distinct eight-word bars mixing Roman Urdu, Punjabi and English, re-analysing after a keystroke takes at most 8 ms p95 and a full recompute at most 50 ms p95; 400 bars take at most 200 ms with the engine's memo warm and at most 300 ms cold, both for the distinct eight-word bars and for 400 bars drawn from thousands of distinct pack words; the parsed packs plus a 400-bar analysis cache and the finder hold at most 40 MB of heap. Every figure is a plain p95; `pnpm --filter @barz/shared bench` prints them.
- Engine work runs in a Web Worker; the main thread is never blocked by it for more than 50 ms.

### FR-LYR-20 Data packs
Pronunciation data loads lazily, within a size budget, with licences honoured. NFR-PERF-08.
- The packs ship as one lazily loaded bundle (`engine-data.<hash>.txt`) of at most 250 KB gzipped (246.6 KB now): English pack 108.5 KB, Roman Urdu lexicon 99.9 KB, language model 15.5 KB, hand-written lists 19 KB, manifest 2.4 KB. `build:data` fits the English pack and the lexicon to 110 KB and 100 KB by frequency and fails above 250 KB.
- The bundle loads after first paint and is cached by its content hash. Until it arrives, the editor, the flow panel and the landing demo work on the rules alone and say results may sharpen.
- Each pack carries its source attribution and licence; the in-app credits list them (see Jobs and integrations).

### FR-LYR-21 Urdu-script lines
Urdu-script lines are analysed lightly, and the panel says so. ADR-0005, NFR-A11Y-07.
- End-rhyme tails and estimated syllables are computed from the letters (§7.6); internal rhymes, multis and hard-to-deliver checks are skipped.
- The bar shows a "Urdu script: lighter analysis" chip; its syllable count is marked estimated.

### FR-LYR-22 Runs in any JavaScript runtime
The engine runs unchanged in Node, a Web Worker and a Next.js client component.
- `shared/src/engine/` imports no Node built-in (`node:*`, `fs`, `path`, `Buffer`), no DOM API and nothing from `shared/src/contracts/`; it has no top-level side effects. A lint rule enforces the imports, and CI bundles `@barz/shared/engine` for the browser with no Node polyfills.
- It is published as the subpath export `@barz/shared/engine`, so importing it never pulls Zod or the API contracts.
- The engine code is at most 40 KB gzipped.

### FR-LYR-23 Same answer everywhere
The browser and the server produce identical results for the same input. 
- `ENGINE_VERSION` combines the rules version and the data manifest hash; the server reports it with every rhyme check, and the client shows a refresh prompt if its loaded version differs.
- A cross-environment test builds a determinism report (the length and sha256 of the output of every public call, with and without packs, on the 64- and 400-bar songs) in Node and in Chromium (Vitest browser mode with Playwright) and checks both against one golden file, so the outputs are byte for byte the same.

### FR-LYR-24 Wordplay candidates
The engine finds words in the artist's own bars that carry a second meaning in another of their languages, so the co-writer can point out wordplay openings. PRD §4.1D ("identify opportunities for wordplay").
- Given bars holding `chain`, `sun`, `door` and `main`, when `wordplayCandidates(analysis, data)` runs, then it returns each with its bar id, token offsets and both meanings (`chain`: English chain / Urdu "peace"; `sun`: English sun / Urdu "listen"; `door`: English door / Urdu "far"; `main`: English main / Urdu "I"), from the `homographs.tsv` pack.
- A candidate is returned only when both readings fit the word's detected language context (FR-LYR-03 gives a confidence below 0.9 for the chosen language, or the word is listed as `always`), so `main` in `"main theek hoon"` alone is not offered as a play on "main road".
- Words not in the list are never returned; the output is deterministic for the same draft.

## 3. Screens and interactions

Lyric tools render through the studio slots in `client/src/shared/studio/slots.ts`: `BarDecor` (the highlights on each bar) and `FlowPane` (one side pane with Flow and Rhymes tabs). The router's `StudioSlotsProvider` wires them; `useStudio().openPanel("flow")` opens the pane. Lyric-tools never imports the studio, cowriter or any other feature. Key bindings are defaults registered through `shared/shortcuts` (`useShortcut`); the registry checks them for browser, OS and screen-reader clashes (NFR-A11Y-02).

**Rhyme highlights (in the editor).** The rhyming part of each word in a family (`tail_start` to `tail_end`) gets its family colour (`docs/design/app-ui.md`, Rhyme families): end rhymes a solid underline, internal rhymes a dotted one, multis an underline across the chained words; the scheme chip shows the family letter. A legend row above the editor lists families (`-aar ×6`, `-ee ×4`). Toggle with the "Rhymes" switch or `Mod+Alt+U`; the choice is remembered per browser. Hover or focus a word to see a card: its sound (`pyaar → py·aar`), syllables, language (Roman Urdu, Punjabi, English, Urdu script), family, and a "Find rhymes" button. States: while packs load, highlights come from rules alone and a small "Loading rhyme dictionary" note shows; an empty draft shows no legend.

**Rhyme finder (the Rhymes tab of `FlowPane`).** Opens with `Mod+Alt+R` on the word at the caret, or from a word card. Input prefilled; filter tabs (All, Perfect, Slant, Multi); language toggles; syllable selector. Results are grouped (Perfect, Slant, Multisyllabic, AI phrases), each row showing the word, language chip, syllables, kind and a hover reason ("matches -eet"). `↑`/`↓` move, `Enter` inserts at the caret, `Esc` closes. "More with AI" (`Mod+Enter`) calls `/ai/rhymes`; the AI group shows a spinner, then verified phrases, or its own error line ("AI phrases unavailable: today's AI budget is used up, resets 05:00") while local results stay. Empty: "No rhymes by sound for 'xyz'. Try the word's stem or switch filters."

**Flow panel (the Flow tab of `FlowPane`).** `Mod+Alt+F`, or `useStudio().openPanel("flow", { tab: "flow" })`; `openPanel("flow", { tab: "rhymes", query })` opens the Rhymes tab on a word. Per section: scheme letters beside each bar, the pattern name, a syllables-per-bar bar chart with a table alternative for screen readers, spread, rhyme density, pace (syllables per beat and per second) when the song has a beat with a BPM, and the notes list. Clicking a note focuses its bar. "Ask the co-writer about this flow" calls `openPanel("cowriter", { tool_request: { tool: "flow_feedback", target: { section_id } } })`, which opens the co-writer and runs the tool on the section. States: no bars ("Write a few bars to see the flow"), packs loading (rules-only results with a note), Urdu-script bars (chip), error never (the engine is local and cannot fail on valid text; a thrown error is a bug and is reported to the console and the error boundary).

## 4. API

The engine has no endpoints; it runs in the browser worker and inside the server process. The finder's AI expansion uses `POST /ai/rhymes`, specified in [ai.md](ai.md#4-api).

Public functions (`shared/src/engine/index.ts`). All are pure: no I/O, no clock, no randomness. `data` is the parsed packs; without it the rules alone run.

| Function | Returns |
|---|---|
| `loadEngineData(files)` | `EngineData` parsed from the pack texts; throws on a manifest hash mismatch |
| `createEngine(data?)` | An `Engine` with every function below bound to `data` |
| `detectScript(text)` | `'latin' \| 'urdu' \| 'mixed' \| 'none'` |
| `tokenize(bar)` | `Token[]`: text, normalised form, start and end offsets, kind (word, number, emoji, tag, punct), izafat flag |
| `detectLanguage(tokens, data?)` | Per token `{ lang: 'ru' \| 'en' \| 'ur' \| 'none', dialect?: 'pa', confidence }` |
| `pronounce(word, lang?, data?)` | Up to two `Pronunciation`s, best first (format below); `lang` is detected when absent |
| `soundKey(word, opts?)` | The pronunciation as a compact string (§7.2), e.g. `pyAAr`, `zIn.dA.gII` |
| `syllables(text, data?)` | `{ count, estimated, parts }` for a word or a bar |
| `scoreRhyme(a, b, data?)` | `{ score, kind, chain, final, flags, explain }` |
| `findRhymes(query, data, opts?)` | `{ query, key, candidates, reason }`: ranked `RhymeCandidate[]` (text, lang, dialect, score, kind, chain, syllables, frequency rank, `rare`, plain-words reason), the tail it rhymed on, and `too_long`, `no_word`, `no_data` or null |
| `analyzeBar(text, data?)` | Tokens with language and pronunciation, syllables, end unit, radif candidate, internal pairs |
| `analyzeLyrics(draft, data?, opts?)` | `LyricsAnalysis`: per bar and section results, families (letter, slot), schemes, metrics, notes; marks carry `tail_start`/`tail_end`; with a BPM each bar's pace has `tempo_class` (`relaxed`, `steady`, `quick`, `crowded`); `opts.bpm`, `opts.cache`, `opts.previous` (colour slots) |
| `rhymeContract(analysis, target)` | The rhymes a proposal for `target` (bars to replace, insert point, new section) must keep, with candidate words |
| `checkRhymes(input, data?)` | Per line: end word, pairs with scores, flags; per proposal: `contract_met`, `line_count` when the line count is off |
| `languageMix(analysisOrBars)` | `{ en_pct, ru_pct, ur_pct }` over word tokens |
| `wordplayCandidates(analysis, data)` | Words in the bars with a second meaning across languages: bar id, offsets, word, meanings (FR-LYR-24) |
| `ENGINE_VERSION` | Rules semver plus the first 8 hex characters of the data manifest hash |

`Pronunciation`, the format `pronounce` returns and every token in `analyzeBar` carries (the analysis module uses it for lyric alignment):
- `word`: the normalised form; `lang`: `ru`, `en` or `ur`; `dialect`: `pa` or absent.
- `syllables`: in order, each `{ onset: Phone[], nucleus: Vowel, coda: Phone[], stress: 0 | 1, nasal: boolean }`. `stress` is 1 on an English primary-stressed syllable and 0 everywhere else (Roman Urdu stress is not modelled).
- `phones`: the same sounds as one flat sequence.
- `key`: the sound key (§7.2). `source`: `shorthand`, `curated`, `lexicon`, `cmudict`, `override`, `rules`, `g2p` or `script`. `estimated`: true for vowelless guesses and Urdu-script lines.
- `Phone` and `Vowel` are the codes in §7.2; `PHONE_IPA` maps each code to IPA for display and for aligners that expect IPA.

`DraftInput` mirrors the songs draft shape: sections (id, type, label) with bars (id, text). The engine never sees ownership or database ids beyond these.

## 5. Data

The engine owns no collections. It owns these files in `shared/data/`:

| File | What | Source and licence | Gzip budget in the bundle |
|---|---|---|---|
| `en-pron.tsv` | 15,750 English words in frequency order (the line number is the rank): word, up to two pronunciations in our one-character phone codes with stress, none where letter-to-sound already gives the CMU reading | CMU Pronouncing Dictionary (BSD-2-Clause), ranked and filtered by the FrequencyWords `en_50k` list (CC BY-SA 4.0) | 110 KB (108.5 KB now) |
| `en-overrides.tsv` | Hand-written: rap and Pakistani-English words CMU lacks or mispronounces for our users (`skrrt`, `finna`, `desi`, `bro`, `lyf`, `u`, `ur`) | Ours | 21 KB together with the five files below that say "(with overrides)" (20.6 KB now: curated 12.3, homographs 3.8, shorthand 2.0, blocklist 1.0, overrides 0.9, stopwords 0.6) |
| `ru-lexicon.tsv` | 11,750 Roman Urdu and Punjabi headwords in informal-frequency order: spelling, phones where they differ from the rules, tags (`pa`, `slang`, `formal`, `name`, `en_loan`), and only those attested variant spellings the rules do not already turn into the headword's sound key | Generated from the Dakshina Urdu and Punjabi romanization lexicons (CC BY-SA 4.0), RUWV-NSR variant groups (CC BY 4.0), UCI Roman Urdu Data Set frequencies (CC BY 4.0) and our curated lists; the file as a whole is CC BY-SA 4.0 | 100 KB (99.9 KB now) |
| `ru-curated.tsv` | Hand-written rap vocabulary, Punjabi words and spelling variants, with phone overrides where rules misread (1,923 rows; target about 2,000) | Ours, reviewed by the owner | (with overrides) |
| `ru-shorthand.tsv` | Hand-written shorthand and chat spellings mapped to a word and its language (`bht`, `nhi`, `mjhe`, `he` and `hay` for hai, `mei` for mein, `plz`; 345 rows, target about 400) | Ours | (with overrides) |
| `stopwords.tsv` | Function words in both languages, ignored as internal rhymes | Ours | (with overrides) |
| `homographs.tsv` | Hand-written cross-language homographs and near-homophones with both meanings (`chain`, `sun`, `door`, `main`, `bat`/`baat`, `bars`/`baaz`, `luck`/`lakh`; 274 rows, target about 300), with an `always` flag for strong content words | Ours, reviewed by the owner | (with overrides) |
| `blocklist.tsv` | Slurs and sexual insults in English, Roman Urdu and Punjabi with their inflected forms, never suggested by the finder (46 headwords) | Ours, pending owner review | (with overrides) |
| `langid.json` | Character trigram log-probabilities for English and Roman Urdu, plus closed-class priors | Trained at build time from the two packs | 20 KB (15.5 KB now) |
| `dist/engine-data.<hash>.txt` | All of the above in one file with section markers, the only file browsers, the server and the landing demo load | Generated | 250 KB total |
| `manifest.json` | Engine data version, sha256 of each pack file, and each source's URL, version, licence link and every downloaded file with its sha256 | Generated | — |
| `NOTICE.md` | Attribution and licence text for every source, including the CMU copyright notice | — | — |

How the data is built: `pnpm --filter @barz/shared build:data` runs `shared/data/build/`. It downloads each pinned source into the git-ignored `shared/data/.cache/`, checks its sha256, and writes the generated files, each starting with a `# GENERATED by pnpm --filter @barz/shared build:data` line. Generated files are committed so builds and CI never download. Headwords with no evidence in informal text (RUWV-NSR, UCI) and too little in the Dakshina sentences are left out, and the 11,750 most frequent that fit 100 KB are kept. For each kept Dakshina Urdu word the build takes as its headword the spelling people write most in informal text among those at least half as many annotators gave as the top one (`parna`, not `padna`); a group whose headword is a curated word folds into that word (its spellings become variants, its frequency ranks it); English pack words never become headwords. It takes consonants, vowel length and final nasalisation from the Urdu-script form (`ں` marks a nasal vowel, `ا` `و` `ی` mark long vowels, `ڑ` the flap), and ships only the attested romanizations the rules do not already map to the headword's key. It runs the rule path on every attested variant (shipped or not) without the lexicon and prints the agreement figures that FR-LYR-04 gates. It then writes `dist/engine-data.<hash>.txt` and fails if the bundle exceeds 250 KB gzipped.

Retention and deletion: nothing user-related is stored. Analysis results live only in memory in the browser worker and the server request.

## 6. Jobs and integrations

No background jobs and no runtime network calls. The build script reaches five sources at build time only: the cmusphinx `cmudict` repository, the FrequencyWords `en_50k` list, the Dakshina release tarball, the RUWV-NSR Mendeley record and the UCI Roman Urdu Data Set, each pinned by URL and sha256 in `manifest.json`.

Runtime integrations:
- **Browser.** `client/src/features/lyric-tools/engine.worker.ts` fetches the bundle (a Vite hashed asset URL) after first paint, builds the rhyme index and answers analysis, finder and score requests. Requests are coalesced per bar: the latest edit wins.
- **Landing.** The landing site's live demo imports `@barz/shared/engine` in a Next.js client component, starts on rules alone and fetches its own copy of the bundle (copied into `landing/public/` at build) after first paint, so NFR-PERF-10 holds.
- **Server.** Core's `main.ts` reads the bundle file at startup and passes `createEngine(loadEngineData(files))` into `createApp(deps)` as `deps.engine`. The ai module uses it to build rhyme contracts and check proposals; the analysis module uses it for expected syllables per bar.
- **Licences.** The CMU notice must travel with the data (BSD-2-Clause, clause 2): `en-pron.tsv` carries it in its header and `NOTICE.md`. CC BY-SA 4.0 requires attribution and that our adapted lexicon stays CC BY-SA 4.0: the client's public credits page (`/credits`, client FR-UI-20) lists CMUdict (with its BSD notice), Dakshina, RUWV-NSR, the UCI Roman Urdu Data Set, FrequencyWords and our Roman Urdu lexicon (CC BY-SA 4.0, with attribution to its sources) with their licences and links, from `NOTICE.md`. The engine code is our own and is not an adaptation of the data.

## 7. Rules and edge cases

### 7.1 Roman Urdu spelling to sound

The rule path runs only when a word is not in the lexicon, the curated list or the shorthand map; lookups always win. Rules apply left to right, longest match first, after normalising (NFKC, lowercase without locale, curly quotes straightened, diacritics removed, zero-width characters dropped, three or more repeated letters collapsed to two).

| # | Spelling | Sound | Examples (same sound key) | Note |
|---|---|---|---|---|
| R1 | `aa`; word-final `a` | `AA` (aː) | `baat`, `yaar`; `mera`, `tha`, `kya` | final `a` is always long |
| R2 | `a` elsewhere | `A` (ə) | `kar`, `jab`, `dard` | the lexicon lengthens `bat` → `baat`, `rat` → `raat`; scoring treats `A`/`AA` as near (0.75) |
| R3 | `ee`, `ii`; word-final `i`, `y` after a consonant | `II` (iː) | `jeet`, `teri`, `zindagi`, `nahi` | |
| R4 | `i` elsewhere | `I` (ɪ) | `dil`, `kis`, `jism` | lexicon lengthens `jit` → `jeet`, `git` → `geet` |
| R5 | `oo`, `uu`; word-final `u` | `UU` (uː) | `khoon`, `dhoop`, `tu`, `hu` | `khun`, `dhup` lengthened by the lexicon |
| R6 | `u` elsewhere | `U` (ʊ) | `dukh`, `sun`, `kuch` | |
| R7 | `e`, `ey`, `ei` (not before `h`+consonant) | `E` (eː) | `mere`, `se`, `dekh`; `karey`; `mein` | `kay`, `say` as postpositions map to `ke`, `se` via shorthand |
| R8 | `ai`; `ay` before a consonant or at the end; `ae` before a consonant; `a`/`e` before `h`+consonant | `AE` (ɛː) | `hai`/`hay`; `kaisa`/`kesa`; `pehla`/`pahla`; `shehar`/`shahar` | `kesa`, `jese`, `pesa` are common informal spellings of `ɛː`; word-final `ae` is R11 (`gae`), and `hae` reaches `hai` through the shorthand map |
| R9 | `o` | `O` (oː) | `do`, `jo`, `log`, `dosti` | |
| R10 | `au`, `aw` before a consonant or at the end | `AU` (ɔː) | `aur`/`or`, `kaun`/`kon`, `mausam`/`mosam` | `O`/`AU` score 0.85, so `or` and `aur` still rhyme |
| R11 | vowel pairs not listed above | two syllables (hiatus) | `koi` (ko.ii), `hua` (hu.aa), `jao` (jaa.o), `gaye`/`gae` (ga.e), `kiya` (ki.yaa), `hui` (hu.ii) | `iya` keeps `y` as a glide |
| R12 | word-final `aa`+`ii`, `aa`+`o`, `o`+`ii` | scored as the diphthongs `AY`, `AW`, `OY` at 0.85 to 0.9 | `bhai`~`high`, `jao`~`now`, `koi`~`boy` | applied in scoring, not in the key |
| R13 | final `ain`, `ein`, `en` (two syllables or more), `on` (two syllables or more), `in` after `h`, closed list `hun/hoon`, `kyun/kyon`, `yun/yoon` | nasal vowel `~` | `main`, `hain`; `mein`, `karein`, `baaten`; `doston`, `yaaron`; `nahin`, `kahin`; `hoon` | nasal vowel ≈ vowel + `n` (0.92) ≈ plain vowel (0.9), so a wrong guess barely moves a score |
| R14 | long vowel + `n` + consonant at the end | nasal vowel + consonant | `saans`, `aankh` | after a short vowel `n` is a consonant: `rang`, `band`, `jung` |
| R15 | `aan`, `an` at the end of other words | vowel + `N` | `jaan`, `aasmaan`, `kahaan` | `kahaan` nasality comes from the lexicon's Urdu-script hint |
| R16 | `kh` | `X` (x or kʰ) | `khwab`, `khel`, `sakht`, `rakh` | `X`~`K` 0.8 as codas |
| R17 | `khw` | `X` (w silent) | `khwab` = `khaab`, `khwahish` | |
| R18 | `gh` | `GH` (ɣ or gʱ) | `ghar`, `dimagh`/`dimaag`, `daagh`/`daag` | `GH`~`G` 0.8 |
| R19 | `th`, `ph`, `bh`, `dh`, `jh`, `chh`, `rh` | the plain consonant (aspiration dropped) | `tha`, `saath`/`sath`; `phir`/`fir`; `bhai`; `dhoop`; `kuchh`/`kuch`; `parhna` | never English θ or f: `saath` is not `sath` as in "bath" |
| R20 | `ch` | `CH` (tʃ) | `chal`, `acha`/`achha`/`accha` | |
| R21 | `sh` | `SH` | `shaam`, `khwahish` | |
| R22 | `q` | `K` | `ishq`/`ishk`, `waqt`/`wakt`, `qadam`/`kadam` | Pakistani speech merges `q` and `k` |
| R23 | `w`, `v` | `V` (ʋ) | `wafa`/`vafa`, `wo`/`vo`, `dawa` | English `W` maps to `V` too, so `wo` rhymes as `vo` |
| R24 | `z`, `zh` | `Z`, `ZH` | `zindagi`, `mizhgan` | `Z`~`ZH` 0.8 |
| R25 | `ng` at the end; `ng` + vowel | `NG`; `NG` + `G` | `rang`; `rangeen` | |
| R26 | doubled consonant | one coda + one onset (geminate) | `pakka` (pak.kaa), `gall` (gal), `sadda` | Punjabi gemination counts as one consonant for rhyme |
| R27 | final `h` after a vowel; `ah` at the end | dropped; `AA` | `yeh`/`ye`, `woh`/`wo`; `tarah`, `jagah`, `wajah` | `rooh` keeps a weak `H` coda (≈ open, 0.85) |
| R28 | `-e-` izafat | an `E` syllable on the word before | `gham-e-ishq`, `dil-e-nadaan` | |
| R29 | `c` alone, `x` | `K`; `KS` | rare in Roman Urdu; mostly English loans | |
| R30 | no vowel letter in a word of two or more letters | shorthand map, else schwa between consonant pairs, `estimated` | `bht` → `bohat`; `mjhe` → `mujhe`; `tm` → `tum` | |

Punjabi in Roman script follows the same rules; its vocabulary (`assi`, `tusi`, `kithe`, `munda`, `kudi`/`kuri`, `gall`, `vekh`, `sanu`, `tenu`, `kiddan`, `sohna`) lives in the curated list with the `pa` tag. Punjabi tone is ignored: it sits on onsets, which rhyme does not use.

Known limits the lexicon resolves, not the rules: `d`/`r` for the flap (`ladka`/`larka`, `padhna`/`parhna`), `o` written for ʊ (`bohat`, `mohabbat`), and short vowels written long or the reverse.

### 7.2 One sound set for both languages

Vowels: `I` ɪ, `II` iː, `U` ʊ, `UU` uː, `E` eː, `AE` ɛː/ɛ/æ, `A` ə/ʌ, `AA` aː/ɑ, `O` oː, `AU` ɔː, and the English diphthongs `AY`, `AW`, `OY`; `~` marks nasal. Consonants: `P B T D K G X GH F V S Z SH ZH CH JH M N NG L R Y H` (and English `TH`, `DH`). ARPAbet maps in directly (`IH`→`I`, `IY`→`II`, `UH`→`U`, `UW`→`UU`, `EY`→`E`, `EH`/`AE`→`AE`, `AH`→`A`, `AA`→`AA`, `OW`→`O`, `AO`→`AU`, `ER`→`A`+`R`, `HH`→`H`, `W`→`V`); English keeps primary stress (`'`).

A sound key writes syllables joined by `.`, each as onset, nucleus (upper case, `~` if nasal, `'` before a stressed English nucleus) and coda: `pyAAr`, `zIn.dA.gII`, `str'IIt`, `mAE~`.

English words missing from the pack are pronounced by the US Naval Research Laboratory letter-to-sound rules (NRL Report 7948, a US Government work), then syllabified by maximal onset.

### 7.3 Scoring

1. Each side takes its best pronunciation pair (up to two each).
2. Syllables align from the end. For English, the rhyme starts at the last stressed vowel: an unstressed final syllable alone (`water`/`brother` on `-er`) is at most `weak`.
3. Final syllable similarity = 0.65 × nucleus + 0.35 × coda. Onsets are ignored.
4. The chain extends backwards while a syllable's similarity (0.85 × nucleus + 0.15 × coda) stays at or above 0.75; chain length is capped at 4.
5. Score = final for a 1-syllable chain; otherwise 0.7 × final + 0.3 × mean of the chained syllables.
6. Kind: `identical` if both are the same word or the same lexicon headword (the score still reports sound similarity, usually 1.0, but an identical pair never counts as a rhyme); `perfect` if final ≥ 0.95 and the rhyme tails are identical (same final vowel and coda, a nasal vowel against `n` counts); `slant` if final ≥ 0.72; `assonance` if nucleus ≥ 0.85 and coda below; `weak` if 0.55 ≤ final < 0.72 or a suffix-only match; else `none`. `perfect`, `slant` and `assonance` in a chain of two or more count as rhymes.
7. Suffix-only: when the match is one open syllable from the grammatical list (`na ne ni ta te ti ga ge gi ka ke ki ya ye`) and the syllables before it differ (below 0.7), the kind is `weak` with flag `suffix_only` (`karna`/`dekhna` weak; `karna`/`marna` perfect chain).

Vowel similarity (symmetric; unlisted pairs 0.2): same 1.0; `I/II`, `U/UU`, `A/AA` 0.75; `E/AE`, `O/AU` 0.85; `A/U` 0.6; `AW/AU`, `AW/O` 0.6; `E/II`, `AA/AU`, `O/UU`, `AY/AA`, `OY/O` 0.55; `I/E`, `AE/A`, `U/O`, `AY/AE`, `AW/AA`, `OY/AU` 0.5; `AE/AA` 0.45; `AY/II` 0.4. Nasal against oral, same vowel: 0.9.

Coda similarity: same 1.0; both open 1.0; open against `H` 0.85; nasal vowel against `N` coda 0.92; voicing pairs (`P/B T/D K/G F/V S/Z CH/JH SH/ZH`) and `K/X`, `G/GH`, `N/NG` 0.8; other nasals 0.7; plosives of different place 0.65; `S/SH` 0.7; `T/TH`, `D/DH` 0.6; `P/F` 0.55; `L/R` 0.5; open against closed 0.15; others 0.1. Clusters align right to left; each unmatched consonant multiplies by 0.85. The last two are below the first draft (0.35 and 0.2): at those values `deal`/`jeet` sat exactly on the slant line and every open `-aa` word joined every `-aar` family.

Every weight and threshold is a named constant in `shared/src/engine/weights.ts`, tuned against the labelled pair fixture; a change must keep FR-LYR-07's precision and recall.

### 7.4 Language detection

A Viterbi pass over each bar: emission scores from lexicon and pack membership (log frequency), the trigram model for unknown words, and closed-class priors (`hai ka ki ke ko se mein nahi tu tum hum ye wo jo bhi` for Roman Urdu; `the and of you my i'm is are` for English); a switch penalty of log 0.15 between adjacent tokens. Homographs (`main`, `to`, `is`, `us`, `par`, `door`, `bat`, `jab`, `sun`, `he` and `hay` for `hai`, `mei` for `mein`, `me`) are decided by their neighbours. Capitalised unknown words mid-bar are names: Roman Urdu rules if their letters fit, else English rules. Urdu-script tokens are `ur`. A Roman Urdu token is tagged `pa` when it is a Punjabi-only word (marker list or a `pa` lexicon tag), and a bar is Punjabi throughout when such words make up half its Roman Urdu tokens, or at least two of them make up 15 percent.

### 7.5 Families, schemes and notes

- Families are connected groups of end units and internal rhymes whose pair score is at least 0.72 (or assonance inside a chain), excluding identical pairs. A family's id is its canonical tail key (last nucleus class plus coda class).
- Colour slots: `analyzeLyrics` takes the previous analysis's slot map (`opts.previous`). A family whose id is in the map keeps its slot; a new family takes its vowel class's home slot (`aa`, `ee`, `oo`, `e`, `o`, `ay`, `ow`, `oy` each have one of the ten), or the free slot nearest to it; slots of families no longer in the song are freed; an eleventh simultaneous family gets `slot: null`. With no previous map, families are placed in order of first appearance. The output is deterministic for the same draft and previous map.
- Scheme letters: after radif stripping, each bar takes its end word's family letter (families are lettered in order of first appearance in the song); an end in no family repeats an identical earlier end's letter in its section, else takes the next letter after the families'.
- Notes come from these templates, in this order: outlier length, crowded or quick pace at the BPM, dense or hard junction, repetition, monorhyme, scheme summary, multis worth praising, radif explanation, estimated syllables (`'bht' is read as 'bohat', 2 syllables`), Urdu-script lighter analysis.

### 7.6 Urdu-script lines

Letters map to phones (`ب` B, `پ` P, `ت ط ٹ` T, `ث س ص` S, `ج` JH, `چ` CH, `ح ہ` H, `خ` X, `د ڈ` D, `ذ ز ض ظ` Z, `ر ڑ` R, `ژ` ZH, `ش` SH, `غ` GH, `ف` F, `ق ک` K, `گ` G, `ل` L, `م` M, `ن` N, `ں` nasalises the vowel before it, `ھ` drops (aspiration), `ع` drops). `ا` is `AA` after a consonant, `و` is `O`/`UU`/`V` by position, `ی` is `II`/`Y`, final `ے` is `E`. Short vowels, unwritten, are guessed as `A` between consonants; diacritics, when present, are used. Results are end tails and estimated syllables only.

### 7.7 Edge cases

1. Empty bar: no tokens, 0 syllables, no end unit; it does not break a scheme (skipped).
2. A bar of only a repeated word (`yeah yeah yeah`): repetition, not rhymes.
3. Very long bar (up to the songs bar maximum): analysed fully; notes flag it.
4. Numbers (`100`, `2`): no sound and no syllables, with a note "numbers are not counted; write them as words to include them".
5. Brand and English slang spelled the desi way (`lyf`, `luv`, `gud`, `ryt`): shorthand or override maps them to English pronunciations.
6. Same word in two languages (`sun`): both pronunciations are close (`A`/`U` 0.6); the detected language decides which is used.
7. A query longer than 40 characters, or with no word token, returns no results with the reason.
8. Mixed-script bar: each token handled by its script; Urdu-script tokens join end rhyme only.
9. Pack load failure in the browser: the engine stays on rules, the panel says "Rhyme dictionary didn't load; results are approximate" with a retry.
10. Data version mismatch between browser and server: the server check is the one stored; the client shows a refresh prompt.
11. Unicode tricks (right-to-left marks, zero-width joiners, homoglyph letters): normalised away before lookup; offsets still map to the original text.

## 8. Security and limits

- The engine executes no user-supplied patterns; every rule is a fixed table walked in linear time, so no input can cause catastrophic regex backtracking.
- Input bounds: a bar up to the songs bar maximum, a finder query up to 40 characters, a draft up to the songs section and bar maximum. Larger input is cut at the bound with an `input_truncated` flag, never an error.
- The worker holds at most 40 MB: the parsed packs take about 17 MB (syllables are shared objects) and a 400-bar analysis cache with the finder about 3 MB more; packs are parsed once.
- Pack integrity: `loadEngineData` checks each file against `manifest.json` and refuses a mismatch.
- No lyrics leave the browser through the engine; only the AI expansion sends the query word to our server.
- Nothing is logged by the engine.

## 9. Verification

Unit tests (`shared/test/engine/`, Vitest), one file per area, each rule and template with a real Roman Urdu or English example:
- Normalising and tokenising (R-table rows, emphasis collapse, apostrophes, izafat, offsets).
- Every row R1 to R30, Punjabi spellings, shorthand map.
- ARPAbet mapping, overrides, NRL fallback.
- Syllables: fixture `shared/test/fixtures/syllables.tsv` (FR-LYR-06 thresholds).
- Language detection: fixture `lang-id.tsv` (FR-LYR-03 threshold), at least 15 percent of its tokens Punjabi (`pa`), with the 95 percent accuracy holding on the Punjabi share alone; a Punjabi token counts as correct only when tagged `pa`.
- Scoring: fixture `rhyme-pairs.tsv` (FR-LYR-07 precision and recall), at least 15 percent of its pairs with a Punjabi word, each kind, suffix-only, English stress anchor, diphthong-hiatus rule.
- Variant agreement: fixture `variant-pairs.sample.tsv` (FR-LYR-04 thresholds).
- Radif, schemes, families, colour stability, metrics, hard-to-deliver, repetition, notes (golden outputs, including a couplet verse with one orphan end and an alternate verse with one broken pair, each yielding its scheme-break note, and a `free` section with none).
- Urdu-script mapping.
- Rhyme contracts and checks: each flag, including `flow_missed` for a pace and a scheme target.
- Internal rhymes: `internal-rhymes.test.ts`, the FR-LYR-09 examples (repetition, `seene`/`jeene`, function words, the cross-language and Punjabi pairs, `bana`/`mera`, and the open one-syllable rhymes).
- Finder: ranking at the default limit (`zindagi`, `kudi`, `karna`), phrases and both-language words, and a scan of finder output for a broad sample of queries against `blocklist.tsv` (`blocklist.test.ts`).
- Wordplay candidates: each `homographs.tsv` row on a bar in each of its languages, the context rule for `main`, words outside the list.
- Register: `formal_share` on a poetic, a conversational and a mixed section.
- Determinism: same input twice, and Node against Chromium (Vitest browser mode with Playwright), both checked against one golden report (`test/fixtures/determinism.txt`).
- Portability: lint for forbidden imports; a browser bundle of `@barz/shared/engine` with no Node polyfills; a size check on the engine code (40 KB gzip) and the data bundle (250 KB gzip).
- Benchmarks (`pnpm --filter @barz/shared bench`, the `perf` Vitest project, run after the other tests): keystroke and full recompute on 64 distinct bars, 400 distinct bars and 400 bars of thousands of distinct pack words (each with a warm and a cold memo), `findRhymes` under 30 ms p95 for a word, and the heap of the packs and a 400-bar cache; plain p95, printed.
- Coverage of `shared/src/engine/` at least 90 percent lines (NFR-MNT-03): `pnpm --filter @barz/shared coverage` (96 percent now).

Fixtures are original lines written by the owner and the engine lane, never lines from released songs. The labelled pair, language and syllable fixtures were drafted by the engine lane and await the owner's review, as does `blocklist.tsv`.

Engine journeys (`shared/test/journeys/`, Vitest with the real packs, in client order):
- **J-LYR-01 Live write.** Load packs; analyse an 8-bar verse; type a bar character by character through the incremental path; families, scheme and notes match a full recompute after every keystroke.
- **J-LYR-02 Variants rhyme as one.** `pyaar`, `yaar` and `pyar` form one family; bars ending `pyar`, `yaar`, `intezaar`, `dildaar` form one family with one colour; inserting a bar above, adding a new family and deleting another keep every surviving family's slot.
- **J-LYR-03 Cross-language multi.** `street pe` / `jeet pe` and `bhai` / `high` are recognised; the radif `pe` is reported.
- **J-LYR-04 Rhyme finder.** Query `jeet`, then `zindagi`, then the Punjabi `kudi`, then a phrase; ranking, filters, language toggles and syllable filter behave as FR-LYR-16 says; Punjabi candidates carry `pa`; no `weak`, `identical` or `suffix_only` candidate appears under any filter (`karna` never offers `dekhna`); a rare word ranks below a common one of the same kind and shows `rare`; the query's own variants are absent.
- **J-LYR-05 Flow panel.** A section with an outlier, a bar of 4.5 syllables a beat (crowded at 118 BPM, not at 92) and a hard junction yields the matching notes; a couplet verse with one orphan end yields the scheme-break note on that bar; without a BPM the pace note is absent and the panel asks for a beat.
- **J-LYR-09 Wordplay and register.** A verse holding `chain` and `sun` gives both as wordplay candidates with their meanings; `main theek hoon` alone gives none; a poetic section reports `formal_share` ≥ 0.15 and a conversational one below it.
- **J-LYR-06 Urdu script.** A mixed section with one Urdu-script bar: end tail and estimated syllables present, internal analysis absent, lighter-analysis flag set.
- **J-LYR-07 Proposal check.** A rewrite contract for a bar with partner `jeet`; proposals ending `street`, `deal`, `jeet` produce pass, `not_a_rhyme` and `identical_rhyme`.
- **J-LYR-08 Rules-only fallback.** Without packs every function still answers; with packs the same text scores at least as well on the pair fixture.

Browser journey: [E2E-06](../verification/journeys.md#e2e-06-lyric-tools-highlights-rhyme-finder-flow-panel), plus the rhyme and flow steps of E2E-01. The typing step records long tasks (NFR-PERF-03).

## 10. Open questions

1. Should the flow panel's notes also be offered in Roman Urdu? They are English now, quoting the artist's words, because the app's interface is English.
