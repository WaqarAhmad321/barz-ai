---
status: accepted
date: 2026-11-26
---
# Lyric alignment with a wav2vec2 phoneme model on ONNX Runtime

## Context and problem

Delivery feedback needs to know when each written word was actually said, so timing can be judged against the beat per word and per bar. Rap in Roman Urdu has no ready-made aligner, and several candidate models carry non-commercial or copyleft licences.

## Considered options

- MMS forced aligner or ctc-forced-aligner weights (CC-BY-NC-4.0).
- torchaudio `forced_align` with any CTC model.
- whisperX alignment (its Urdu model outputs Urdu script, not Roman Urdu).
- `facebook/wav2vec2-xlsr-53-espeak-cv-ft` (Apache-2.0, language-independent phonemes) on ONNX Runtime, with our own Viterbi.

## Decision outcome

The Apache-2.0 phoneme model, exported to ONNX and run on CPU in 20-second windows. The lyric engine's `pronounce` gives the expected phones; our own numpy Viterbi adds arcs for skipped bars, repeated sections, ad-libs and optional words. Silero VAD (MIT) finds voiced regions. When alignment coverage is low, timing falls back to onsets only, and the result says so.

### Consequences

- Good: commercial-safe licences, no PyTorch at runtime, and an aligner that copes with how rappers actually deviate from the page.
- Bad: we own the Viterbi and its tuning; models add a few hundred MB to the audio image and are SHA-checked at build.
