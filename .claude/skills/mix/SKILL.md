---
name: mix
description: The studio engineer of BARZ AI. Vocal enhancement chains (denoise, de-ess, plosive, hum and breath control, compression, saturation, doubling), the multi-track mix over the beat, loudness-targeted mastering, loudness-matched before and after, export, and engineer feedback. Load before touching the mix server module, the mixer UI, the mix contract or the DSP code in the audio service.
paths:
  - "server/src/modules/mix/**"
  - "client/src/features/mix/**"
  - "shared/src/contracts/mix.ts"
  - "audio/app/dsp/**"
  - "docs/specs/mix.md"
---

# Mix

Behaviour and acceptance criteria: `docs/specs/mix.md`. Explained for a human: [ARCHITECTURE.md](ARCHITECTURE.md).

## Invariants

- Originals never change: takes, beats and analyses are read-only here, and every render writes new files.
- All audio processing runs in the audio service (`/v1/dsp/*`), called only by mix job workers. The browser plays files and applies the A/B level-match gain; it never processes audio.
- A render runs the `plan` it was hashed from. Queued jobs never read the current mix.
- Settings resolve in one place, `resolve_plan` (`server/src/modules/mix/resolve-plan.ts`): override > macro > auto > preset. The client shows resolved values and never computes DSP parameters.
- Cache identity is `settings_hash` (`settings-hash.ts`, canonical JSON of the plan) plus the current `dsp_version`. Any input, parameter, range, variant, solo set or format change gives a new hash.
- A range render equals the same range of the full render within −60 dB. To keep that: power-of-two hops, starts on a 4096-sample grid, pre-roll ≥ effect decay, a 1 s post-roll, noise reduction on absolute chunks (`dsp/denoise.py`), and LFO phase taken from the absolute sample index. Whole-song values (input gain, noise profile, auto gains, master gain) always come from full-length inputs.
- Every A/B is loudness-matched by integrated LUFS, turning the louder side down (`level_match_gain_db` in `client/src/features/mix/hooks/`). A null (silent) LUFS means no match, labelled as such.
- Ceilings use `BrickwallLimiter`, then our own 4x true-peak meter (`dsp/meters.py::true_peak_dbtp`), with up to two ceiling corrections. pedalboard's `Limiter` is never used.
- Mix work files are 32-bit float WAV, because integer formats clip silently. Stems end in the safety limiter, which can't be bypassed.
- Every mutation checks `If-Match` against `mixes.revision`. Every query filters by `owner_id`, and someone else's record is 404.
- Render files (audio, listen copy, peaks) are core file kind `render`; the role is the slot in the render's `files`. A full quota is 413 `quota_exceeded`, rate limits 429 `rate_limited`, a bad body 400 `invalid_request`, a bad storage key `invalid_storage_key`.
- Render jobs (`render_chain`, `render_mix`, `render_master`) run 15 minutes, 3 attempts with core's backoff, in the `render` concurrency group (`MIX_RENDER_CONCURRENCY`, default 2). `mix_feedback` (2 attempts) and `render_sweep` (hourly) are mix's too.
- Track auto values carry `analyzer_version` (analysis's spelling).
- A mix never changes sound on its own: new analysis applies only on "Re-run auto".
- Pure DSP helpers have one home each: `dsp/dynamic_band.py` (de-ess, plosive, ducking, ducked echoes), `dsp/meters.py` (LUFS, true peak, momentary loudness), `dsp/range.py` (pre-roll, post-roll, alignment), `dsp/master.py::search_gain`. The audio service's I/O lives in `dsp/service.py` (routes stay thin in `dsp/routes.py`); everything else in `audio/app/dsp/` is pure numpy.

## Settled decisions

| Decision | Why |
|---|---|
| Session rate 48 kHz; the master is resampled to its output rate (44.1 kHz default) before the master chain | Browser takes are 48 kHz; the true-peak ceiling must hold at the delivered rate |
| De-esser is split-band dynamic EQ with a zero-phase band (`sosfiltfilt`) and a relative detector | pedalboard has no de-esser or sidechain; offline rendering allows zero-phase filtering; g = 1 is exactly transparent |
| Noise reduction: noisereduce, stationary, profile from the take's quiet frames, `prop_decrease ≤ 0.9` | The profile is the room's own noise; full gating sounds "underwater" |
| Chain input normalised to −20 LUFS; preset thresholds are relative to it | Presets behave the same for any mic level |
| Auto engineer is a pure TS function on stored analysis | Knob values appear instantly; only workers call the audio service |
| Master gain is a bracketed Illinois search bounded by peak reduction (8 dB, or 10 dB with the clipper) | Loudness against gain through a limiter is non-linear and non-monotonic |
| Loudness targets: Streaming −14 / −1.0 dBTP (default), Apple −16 / −1.0, Loud −11 / −2.0, Club −9 / −2.0 | Spotify's guidance: −14 at −1 dBTP, and −2 dBTP for louder masters |
| Masters are full-length only; stems and mixes also preview by range | The loudness target is a whole-song property |
| No `Chorus`, `Phaser`, `PitchShift` or `Distortion` | Phase restarts with every render, so previews wouldn't match; `Distortion` has no oversampling |
| pedalboard pinned to 0.9.26 | `BrickwallLimiter(true_peak=)` and every parameter used were verified against it |
| High-pass, subsonic and band filters are our own Butterworth sections (`dsp/filters.py`), denormal-flushed in 64k blocks | pedalboard's `HighpassFilter`/`LowpassFilter` are first order; 24 dB/oct needs real 4th-order sections |
| The master search falls back to a golden-section search for the loudest point when the target isn't bracketed | Loudness through the limiter peaks inside the 8/10 dB bound on dense material, so the bound isn't the loudest point |
| Auto turns on a ratio-3 expander 2 dB above the measured floor whenever it turns denoise on | Without it, makeup gain and the tone shelves lift the denoised room back up; with it the matched-loudness floor drops ≥ 10 dB |
| De-esser baseline: 5–10 kHz, threshold −16 dB relative, ratio 5, depth 10 dB | The smallest setting that cuts a sibilant band ≥ 6 dB while 300 Hz–3 kHz stays within 0.5 dB |
| Range pre-roll covers an 80 dB decay of the echoes and the reverb (3–10 s) | A 60 dB decay leaves the truncated tail right at the −60 dB null limit |

## Read next

| When | Read |
|---|---|
| Every change | `INTERLINKING.md`, `LESSONS.md` |
| Changing a journey or endpoint | `FLOWS.md`, `docs/specs/mix.md` §4 |
| Changing a chain stage, preset, macro or auto rule | `docs/specs/mix.md` §6.1–§6.5 |
| Changing the mix, mastering or jobs | `docs/specs/mix.md` §6.6–§6.8 |
| Schema and contract | `SCHEMA.md`, `CONTRACTS.md` (generated: `pnpm gen:docs`) |
| Why this stack | `docs/decisions/0006`, `0007`, `0009` |

## Verify

```bash
cd audio && uv run pytest -q tests/dsp                         # known-answer DSP tests and the /v1/dsp API
cd audio && uv run pytest -q -m perf tests/dsp/perf            # render-time targets (skipped without -m perf)
cd audio && uv run python -m tests.dsp.listening "$LISTENING_SET_DIR" ./listening-out --style trap --beat <beat>  # human A/B set
pnpm --filter @barz/server test -- mix                         # unit tests and J-MIX-01..15
pnpm --filter @barz/client test -- mix                         # level match, knobs, shortcuts
pnpm e2e -- mix                                                # E2E-MIX-01, E2E-MIX-02
pnpm check                                                     # the full gate
```
