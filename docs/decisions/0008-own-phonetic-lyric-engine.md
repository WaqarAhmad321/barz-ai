---
status: accepted
date: 2026-11-26
---
# Our own phonetic lyric engine

## Context and problem

Rhymes must be found by sound across Roman Urdu spelling variants and English, instantly as the artist types, and AI suggestions must be checked for real rhymes.

## Decision outcome

A deterministic TypeScript engine in `shared/src/engine/`: Roman Urdu spelling normalised to sound keys, English via the CMU pronouncing dictionary mapped to the same sound set, syllable counting, rhyme scoring (perfect, slant, multisyllabic), and flow analysis. Claude proposes; the engine verifies and ranks.

### Consequences

- Good: instant, free, explainable in a viva, and testable rule by rule.
- Bad: Roman Urdu spelling is irregular; the rules and lexicon need tuning against real lyrics.
