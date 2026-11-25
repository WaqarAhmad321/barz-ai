---
status: accepted
date: 2026-11-26
---
# Roman Urdu and English first

## Context and problem

Pakistani rappers write mostly in Roman Urdu mixed with English. Full Urdu-script support needs right-to-left editing and script conversion.

## Decision outcome

The editor, rhyme engine and flow analysis are built for Roman Urdu and English (with Punjabi vocabulary in Roman script). Urdu-script lines are stored, displayed right-to-left and sent to the AI, but get lighter engine analysis.

### Consequences

- Good: one alphabet for sound keys and syllables; matches how the audience writes.
- Bad: Urdu-script writers get less engine help until a converter is added.
