---
name: lyric-engine
description: The BARZ AI lyric engine (LYR) — Roman Urdu, Punjabi and English sound keys, syllables, rhyme scoring, the rhyme finder, flow and structure analysis, and the lyric-tools UI (highlights, finder, flow panel). Load before editing the engine, its data packs or lyric-tools, or when the server checks AI rhymes.
paths:
  - "shared/src/engine/**"
  - "shared/data/**"
  - "shared/test/engine/**"
  - "shared/test/journeys/**"
  - "shared/test/fixtures/**"
  - "client/src/features/lyric-tools/**"
---
# Lyric engine

Deterministic TypeScript that turns lyrics into sound: pronunciations in one sound set for Roman Urdu, Punjabi and English, then rhymes, syllables, schemes, flow metrics and plain notes. The browser runs it live in a worker; the server runs the same code on the same packs to verify AI rhymes. How it works, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: [docs/specs/lyric-engine.md](../../../docs/specs/lyric-engine.md).

## Invariants

1. Pure: no I/O, clock, randomness or globals in `shared/src/engine/`. Data comes in as `EngineData`; without it the rule path still answers.
2. Same input, same output, in Node and in the browser worker. `ENGINE_VERSION` (rules semver + manifest hash) travels with every server rhyme check.
3. Lookup before rules: shorthand map, curated list, lexicon, English pack, overrides, then rules (Roman Urdu) or NRL letter-to-sound (English). Roman Urdu tokens never go through English rules.
4. Scoring is tolerant exactly where spelling is ambiguous (`a`/`aa`, `e`/`ai`, `o`/`au`, nasal `n`), so a wrong guess moves a score a little, not a kind.
5. Onsets never count toward end rhyme; the rhyme starts at the last nucleus (English: last stressed vowel).
6. Radif is stripped before scheme labelling; identical words are repetition, never rhymes; suffix-only matches are `weak`, and the finder never shows `weak`, `identical` or `suffix_only` candidates.
7. A family keeps its colour slot while it exists in the song; new families take the free slot nearest their vowel class's colour (`opts.previous` carries the slot map), so nothing reshuffles as the artist types. There are 10 slots (`--rhyme-1` to `--rhyme-10`); an eleventh live family gets `slot: null` and shows by its letter only. Every family has a letter in order of first appearance, and every mark carries `tail_start`/`tail_end`, the rhyming letters to highlight.
8. Every weight and threshold is a named constant in `weights.ts`; changing one must keep the pair-fixture precision and recall.
9. Every rule and note template has a unit test with a real Roman Urdu or English example (internal rhymes in `internal-rhymes.test.ts`). Fixtures are original lines, never released lyrics, with at least 15 percent Punjabi.
10. The main thread never parses packs or runs full analysis; the worker does, coalescing edits per bar.
11. Packs ship with their attribution: the CMU notice in `en-pron.tsv` and `NOTICE.md`; the generated lexicon is CC BY-SA 4.0. The public credits page `/credits` lists the licences from `shared/data/NOTICE.md`: CMUdict (BSD-2-Clause), FrequencyWords, Dakshina, RUWV-NSR, the UCI Roman Urdu Data Set and the Roman Urdu lexicon (CC BY-SA 4.0, attribution required).
12. Lyric-tools renders into the studio shell's slots (`FlowPane` hosts the Flow and Rhymes tabs); it never imports `features/studio` or `features/cowriter`.
13. `shared/src/engine/` imports no Node built-in, DOM API or contract, and has no top-level side effects; it ships as `@barz/shared/engine` for the client worker, the server and the landing demo.

## Settled decisions

| Decision | Why |
|---|---|
| Own engine, not a library | Nothing handles Roman Urdu by sound; explainable rule by rule ([ADR-0008](../../../docs/decisions/0008-own-phonetic-lyric-engine.md)) |
| One sound set; English `W` → `V`, `ER` → `A`+`R` | Lets Urdu and English rhyme on one scale; matches Pakistani pronunciation |
| One lazy data bundle, at most 250 KB gzipped (240 KB now): the 15,750 most frequent CMUdict words (no code where letter-to-sound already agrees), 11,250 Roman Urdu headwords storing only variants the rules miss, each pack fitted to its gzip share by `build:data` | Fits the studio and the landing demo; rare words fall back to rules; 30,000 / 20,000 words do not fit 250 KB |
| Roman Urdu lexicon built from Dakshina, RUWV-NSR, UCI plus curated lists | Attested spelling variants and real informal frequency; Urdu-script hints fix vowel length and nasals at build time |
| Viterbi language detection with a switch penalty | Homographs (`main`, `to`, `is`, `par`) need context |
| Rules-only mode until packs load | The studio never waits on data |
| Urdu script gets tails and estimated syllables only | ADR-0005: Roman Urdu first |
| Notes are English templates quoting the artist | Deterministic, testable, no AI cost |
| Two coda weights are lower than the spec draft (`CODA_UNRELATED` 0.1, `CODA_OPEN_VS_CLOSED` 0.15) and an internal rhyme on one open syllable needs a 2-syllable chain | At the drafted values `deal`/`jeet` sat on the slant line and every `-aa` word joined every `-aar` family |
| English pack words never enter the Roman Urdu lexicon; curated rows and the homograph list carry the true homographs (`main`, `log`, `sun`) | Dakshina romanizes English loans (`road`, `street`, `heat`), which made English bars read as Urdu |
| Wordplay comes from the hand-written `homographs.tsv` pack (`wordplayCandidates`) | Deterministic; words outside the list are never offered |
| `formal_share` per section estimates register | The co-writer keeps the draft's register; at least 0.15 reads as poetic |

## Read next

| For | Read |
|---|---|
| What the engine must do | [docs/specs/lyric-engine.md](../../../docs/specs/lyric-engine.md) |
| How it is built | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Who calls it | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and their tests | [FLOWS.md](FLOWS.md) |
| Traps | [LESSONS.md](LESSONS.md) |
| How the AI uses contracts and checks | [../ai/SKILL.md](../ai/SKILL.md) |

## Verify

```bash
pnpm --filter @barz/shared test                  # rules, fixtures, golden outputs, engine journeys J-LYR-*
pnpm --filter @barz/shared bench                 # NFR-PERF-03 and finder budgets (test/engine/perf.test.ts)
pnpm --filter @barz/client test -- lyric-tools   # highlights, finder, flow panel components
pnpm e2e -- e2e-06                               # browser journey
pnpm --filter @barz/shared build:data            # only when sources or rules change; prints variant agreement
```
