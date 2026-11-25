---
status: accepted
date: 2026-11-26
---
# DSP with pedalboard, pyloudnorm and librosa

## Context and problem

The studio needs analysis (tempo, key, onsets, pitch, loudness) and processing (noise reduction, EQ, compression, de-essing, reverb, mixing, limiting) at good quality.

## Decision outcome

librosa for analysis, pedalboard for effects and rendering, pyloudnorm for loudness (ITU-R BS.1770), noisereduce for noise reduction, ffmpeg for decoding and encoding. All rendering happens on the server so the preview and the final file come from the same code.

### Consequences

- Good: studio-grade, fast offline rendering on CPU.
- Bad: pedalboard is GPL-3.0. Running it inside our own service is fine; distributing the audio service's code means GPL terms apply to it. Recorded here so the choice is conscious.
