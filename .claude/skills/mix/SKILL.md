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
- All audio processing runs in the audio service (`/v1/dsp/*`): renders are called only by mix job workers; `/v1/dsp/plan` and `/v1/dsp/presets` by the mix module. The browser plays files and applies the A/B level-match gain; its one processing path is live mode (`client/src/features/mix/live/`), an instant preview that approximates the render and never writes a file.
- A render runs the `plan` it was hashed from. Queued jobs never read the current mix.
- Plans resolve in one place, the audio service's `POST /v1/dsp/plan` (`audio/app/dsp/plan.py` over `presets.py`, `auto.py`, `resolve.py`): override > macro > auto > preset, then bypass. The server stores the plan, `plan_hash` and actions it returns and never re-implements presets, macros, auto rules or hashing; the client shows resolved values and never computes DSP parameters.
- A plan's hash comes only from `audio/app/dsp/hashing.py` (canonical JSON, decimal half-up rounding; `audio/tests/golden/dsp_settings_hash.json` pins the half-way cases). Render calls carry `plan` and `plan_hash` and are refused with 422 `plan_hash_mismatch` when they disagree. The server's cache identity is `settings_hash` = the plan hash combined with the render kind, input file ids, range, variant and format, plus the current `dsp_version`; any change to any of them gives a new hash.
- A range render equals the same range of the full render within −60 dB. To keep that: power-of-two hops, starts on a 4096-sample grid, pre-roll ≥ effect decay, a 1 s post-roll, noise reduction on absolute chunks (`dsp/denoise.py`), and LFO phase taken from the absolute sample index. Whole-song values (input gain, noise profile, auto gains, master gain) always come from full-length inputs.
- Every A/B is loudness-matched by integrated LUFS, turning the louder side down (`levelMatchGainDb` in `client/src/features/mix/lib/level-match.ts`, on the loudness as played: the measurement plus a listen copy's `playback_gain_db`). A null (silent) LUFS means no match, labelled as such.
- Stereo buses (the vocal glue and the master glue) compress with one linked detector (`dynamic_band` keyed on max(|L|, |R|)); oversampled nonlinear stages (saturation, the master clipper) add back only what they change, `x + downsample(f(u) − u)`.
- A DSP call stays within 1.5 GB at 10 minutes: inputs are read in chunks, buses are float32 over the window only, stages run one at a time, and nothing keeps a full-length copy it doesn't need (`tests/dsp/perf/test_memory.py`).
- Ceilings use `BrickwallLimiter`, then our own 4x true-peak meter (`dsp/meters.py::true_peak_dbtp`), with up to two ceiling corrections. pedalboard's `Limiter` is never used.
- Mix work files are 32-bit float WAV, because integer formats clip silently. Stems end in the safety limiter, which can't be bypassed.
- Every mutation checks `If-Match` against `mixes.revision`. Every query filters by `owner_id`, and someone else's record is 404. Saved presets (`mix_user_presets`) are the artist's own: 50 at most, applied to a track under the mix's `If-Match`, deleted with the account.
- Plan fields added after launch (the rider, the multiband compressor, `stage_order`, the reverb's `duck_db`, the delay's `slap_ms`) default to the old behaviour, and the plan hash leaves out fields at their default (`plan.hashed_json`). A stored plan without them still validates, keeps its hash and renders bit-identical (`tests/dsp/test_determinism.py` pins the samples). A new plan field follows the same rule.
- The rider and the multiband compressor are opt-in: they stay bypassed until the track's bypass for them is `false`, and the DTO shows them as bypassed until then. Only `eq_corrective, compressor, parallel, multiband, eq_tone, de_ess, color, saturation` reorder; the plan carries `stage_order`, so the order is in the plan hash.
- Render files (audio, listen copy, peaks) are core file kind `render`; the role is the slot in the render's `files`. A full quota is 413 `quota_exceeded`, rate limits 429 `rate_limited`, a bad body 400 `invalid_request`, a bad storage key `invalid_storage_key`.
- Render jobs (`render_chain`, `render_mix`, `render_master`) run 15 minutes, 3 attempts with core's backoff, in the `render` concurrency group (`MIX_RENDER_CONCURRENCY`, default 2). `mix_feedback` (2 attempts) and `render_sweep` (hourly) are mix's too.
- Track auto values carry `analyzer_version` (analysis's spelling).
- A mix never changes sound on its own: new analysis applies only on "Re-run auto".
- Pure DSP helpers have one home each: `dsp/dynamic_band.py` (de-ess, plosive, ducking, ducked echoes and reverb, the multiband compressor), `dsp/filters.py::crossover_bands` (the LR4 crossover), `dsp/rider.py` (the vocal rider), `dsp/meters.py` (LUFS, true peak, momentary loudness), `dsp/range.py` (pre-roll, post-roll, alignment), `dsp/master.py::search_gain`. The audio service's I/O lives in `dsp/service.py` (routes stay thin in `dsp/routes.py`); everything else in `audio/app/dsp/` is pure numpy.

## Settled decisions

| Decision | Why |
|---|---|
| Session rate 48 kHz; the master is resampled to its output rate (44.1 kHz default) before the master chain | Browser takes are 48 kHz; the true-peak ceiling must hold at the delivered rate |
| De-esser is split-band dynamic EQ with a zero-phase band (`filters.zero_phase`) and a relative detector | pedalboard has no de-esser or sidechain; offline rendering allows zero-phase filtering; g = 1 is exactly transparent |
| Noise reduction: noisereduce, stationary, profile from the take's quiet frames, `prop_decrease ≤ 0.9` | The profile is the room's own noise; full gating sounds "underwater" |
| Chain input normalised to −20 LUFS; preset thresholds are relative to it | Presets behave the same for any mic level |
| Presets, macros, the auto engineer and the settings hash have one implementation, in Python behind `POST /v1/dsp/plan` | Two implementations drifted (rounding, auto deviations); the plan call answers in milliseconds, so knob values still appear at once |
| Plosive control fires 4 dB above the neighbouring frames' own low-band-to-200 Hz–2 kHz ratio (median 40–140 ms either side, the higher side) | A close-mic deep voice's fundamental sits as high above 200 Hz–2 kHz as a pop does (+12.7 dB against +13 to +17 dB), so no fixed threshold separates them; a pop is a short burst above what the voice around it shares |
| A mix returns its `staging` (gains, bus levels and a `basis` hash of their inputs); a range plan may carry it back, a full plan never; a basis mismatch is 422 `staging_stale` | A preview reads only its window instead of every stem in full, and still nulls against the full render; stale staging (a new trim, mute, solo or pan) shifted glue and ducking thresholds and broke the null by up to 50 dB |
| The Clean macro scales denoise by m/50 up to 50, then moves from the preset's amount toward 0.9 at 100 | A linear × m/50 would pass 0.9 for presets above 0.45 |
| Master gain is a bracketed Illinois search bounded by peak reduction (8 dB, or 10 dB with the clipper) | Loudness against gain through a limiter is non-linear and non-monotonic |
| Loudness targets: Streaming −14 / −1.0 dBTP (default), Apple −16 / −1.0, Loud −11 / −2.0, Club −9 / −2.0 | Spotify's guidance: −14 at −1 dBTP, and −2 dBTP for louder masters |
| Masters are full-length only; stems and mixes also preview by range | The loudness target is a whole-song property |
| No `Chorus`, `Phaser`, `PitchShift` or `Distortion` | Phase restarts with every render, so previews wouldn't match; `Distortion` has no oversampling |
| pedalboard pinned to 0.9.26 | `BrickwallLimiter(true_peak=)` and every parameter used were verified against it |
| High-pass, subsonic and band filters are our own Butterworth sections (`dsp/filters.py`), denormal-flushed in 64k blocks | pedalboard's `HighpassFilter`/`LowpassFilter` are first order; 24 dB/oct needs real 4th-order sections |
| The master search falls back to a golden-section search for the loudest point when the target isn't bracketed | Loudness through the limiter peaks inside the 8/10 dB bound on dense material, so the bound isn't the loudest point |
| Auto turns on a ratio-3 expander 2 dB above the measured floor whenever it turns denoise on | Without it, makeup gain and the tone shelves lift the denoised room back up; with it the matched-loudness floor drops ≥ 10 dB |
| De-esser baseline: 5–10 kHz, threshold −16 dB relative, ratio 5, depth 10 dB | The smallest setting that cuts a sibilant band ≥ 6 dB while 300 Hz–3 kHz stays within 0.5 dB |
| Live mode's own DSP (gate, de-esser, ducker, limiter) is one same-origin AudioWorklet file, `client/public/live-processors.js`, and its tests run that exact file through fake worklet globals | The CSP (`script-src 'self'`) refuses blob: worklets, and one file means the tested code is the shipped code |
| Live dry paths around a `DynamicsCompressorNode` get its 6 ms pre-delay, and the beat gets the vocal chain's total latency (`graph.vocalLatencySeconds` plus the glue) | Browser compressors delay their output 6 ms; without matching, parallel blends comb-filter and vocals land late against the beat |
| Multiband crossovers are zero-phase Linkwitz-Riley 4th order: a 2nd-order Butterworth low-pass forward and backward, the high-pass as its complement | LR4 magnitude without phase shift, and the three bands sum back to the input exactly, so with no reduction the stage is transparent; offline rendering allows zero-phase filtering, like the de-esser |
| The rider rides toward the whole take's active level (after input gain) and holds level and gain on frames 20 dB under that target | A whole-take target keeps previews equal to the final (L-MIX-20); holding through gaps stops it riding noise between phrases up by its full range |
| Slapback is a delay note (`slap`) with its own `slap_ms`, feedback held at 0.2 or less; reverb ducking reuses the delay's ducking settings with a dB depth | The delay already chooses its time from the note; one ducking curve for both returns |
| Saved presets hold the preset id, macros, overrides and stage order, not bypass or levels | A preset is a sound, not a track's mix position |
| Range pre-roll covers an 80 dB decay of the echoes and the reverb (3–10 s) | A 60 dB decay leaves the truncated tail right at the −60 dB null limit |
| The effects rack is the mixer's main view and is data-driven: one `StageEntry` per chain stage in `client/src/features/mix/lib/stage-registry.ts`, one `MixEffectEntry` per mix card in `mix-effect-registry.ts`, knob bounds from `CHAIN_BOUNDS`/`MIX_BOUNDS` | A new stage is one entry; the knobs can never offer a value the server refuses |
| A card switches a stage off with `bypass`, and on by clearing the bypass and setting the stage's `enabled` override | The bypass map can only turn a stage off, so stages a preset leaves off (gate, hum, breath, colour, doubler) need `enabled` |
| The Mix step has one player, the shell transport, and the live engine sounds on its clock (`LiveEngine.follow`): the page registers a `LivePlayer` with the session, which silences the transport on those lanes; strips come from `consoleStrips`, M and S on the studio's one lane state, meters from `LiveEngine.meterNode`. Final render keeps its own file player, exclusive with the transport | What the artist hears is what the console does; one clock for the playhead, loop and seek; the lane trims on the transport are only the fallback when the live mix can't start |
| Original against Mixed is one set of sources into two buses, the original delayed by `mixLatencySeconds`; loudness matching moves only the original (`live/compare.ts`) | Switching is a crossfade at the same sample, and a fader is always heard for what it does |
| Controls hold their own value while in the hand (`shared/ui/use-held-value.ts`); an edit updates the engine first, and the page follows in a transition | A page render or a save landing never stalls or moves a control being held |
| The Release step (`/release`) is a page with its own player: the master against the newest full processed mix on the compare player; the shell transport stops there. Row 6b of the Next button runs its "Master the song" through the session's step action | A master is one rendered file and its compare is the loudness-matched A/B, not the session's lanes; one master button, reached from the page and the rail alike |
| Render mix renders the full song bypass and processed as one compare pair; the processed render is the song's mix (`fullMixId`), and the Next button's row 5b runs it through the session's step action (`useStepAction`); row 5a runs the page's create the same way before a mix exists | "Before and after" works straight after a render, and the rail and the console run the same action |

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
cd audio && uv run pytest -q -m perf tests/dsp/perf            # render-time targets and 10-minute peak memory (skipped without -m perf)
cd audio && uv run python -m tests.dsp.golden_plans            # regenerate the /v1/dsp/plan and hash goldens after an intended change
cd audio && uv run python -m tests.dsp.listening "$LISTENING_SET_DIR" ./listening-out --style trap --beat <beat>  # human A/B set
pnpm --filter @barz/server test -- mix                         # unit tests and J-MIX-01..18
pnpm --filter @barz/client test -- mix                         # level match, curves, rack state and cards, live DSP and mapping
pnpm e2e -g "MIX"                                              # E2E-MIX-01..04 (E2E_APP_PORT/E2E_API_PORT for a worktree's own stack)
pnpm check                                                     # the full gate
```
