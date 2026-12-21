# Mix: how it works

The mix module is the studio engineer. A rapper records takes on whatever mic they have; this module cleans each vocal, sits it on the beat with doubles and ad-libs, masters the song to a streaming loudness, lets the artist hear before against after at equal loudness, and exports WAV or MP3 with plain notes on what was fixed. Requirements and numbers live in `docs/specs/mix.md`. This page explains the shape.

## Who uses it

The artist, in the mixer screen (`/songs/:song_id/mix`). Songs' history lists the ready full mixes and masters. Auth and songs call its delete hooks; recordings calls `remove_take_from_mix`.

## Signal flow

```mermaid
flowchart LR
  T[Take] --> C[conform 48 kHz] --> V["vocal chain: input, hum, denoise, high-pass, plosive, breath, gate, rider, then in the track's order EQ, compression, parallel, multiband, tone, de-ess, color, saturation; then double, limiter"] --> S[(stem)]
  S --> F[fader and pan] --> VB[vocal bus glue]
  F -- sends --> R[reverb return, optionally ducked] & D[delay return or slapback, ducked]
  B[Beat] --> BC[conform, gain] --> DK[duck under main vocal]
  VB --> SUM((mix sum)) 
  R --> SUM
  D --> SUM
  DK --> SUM
  SUM --> MW[(mix work file, float WAV)] --> M["master: subsonic, mono bass, tilt, glue, width, clipper, limiter search"] --> OUT[(WAV 24 / MP3 320)]
```

**Walk-through.** A take is resampled once, at full length, to the 48 kHz session rate. Its chain starts by bringing it to −20 LUFS, so every preset threshold means the same thing whatever the mic level. Noise reduction learns the room's noise from the take's own quiet frames, then high-pass, plosive and breath control clean up the low end and the gaps.

An optional vocal rider then evens loud and quiet phrases by riding the gain toward the take's active level, holding through the gaps so it never lifts the noise between phrases.

Corrective EQ cuts mud, boxiness or harshness that analysis measured against the standard speech spectrum. Two compressors in series control peaks and then level, an optional parallel compressor adds punch, an optional multiband compressor controls the low, mid and high bands on their own, and the tone EQ shapes warmth, presence and air. The de-esser then turns down only the sibilant band. Oversampled saturation adds weight without aliasing. These eight stages run in the track's `stage_order` (the order above by default), so an artist can, say, saturate before compressing. The doubler widens doubles, and a safety limiter holds the stem's peak.

In the mix, each stem is placed at its take's recorded offset (plus nudge and trim), levelled automatically against the beat by loudness during the vocal's active parts, panned, and sent to a shared reverb and a tempo-synced delay (or a short slapback echo). The delay ducks under the dry vocal so echoes land in the gaps, and the reverb can duck the same way. The beat can dip in its 1–5 kHz band while the main vocal is active, which makes room without losing the kick. The sum is written as float WAV, so nothing clips before mastering.

The master runs tone, glue and width, then searches for the gain that hits the loudness target through a true-peak limiter. It stops at a peak-reduction bound instead of crushing the song, and says so when the target can't be reached cleanly.

## The effects rack

The mixer shows every effect as a card the artist can switch and turn. In the Enhance tab, the selected track's vocal chain runs top to bottom in processing order, one card per stage, each with an on/off switch (the safety limiter is always on), its knobs, and an A, M or Override marker telling whether auto, a macro or the artist set the value. The EQ cards draw their frequency response and the compressor its transfer curve, computed from the settings. The Mix tab has cards for reverb, delay, beat ducking, stereo, master tone and the master limiter. The macros stay on the strips as the quick path; every card edit is the same PATCH as a macro move. The cards are data: `lib/stage-registry.ts` lists the chain stages and `lib/mix-effect-registry.ts` the mix cards, so a new server stage needs one entry.

## How a render happens

The client PATCHes settings. On every track change the server sends the track's preset, macros, overrides, bypass, role and stored analysis to the audio service's `POST /v1/dsp/plan`, which resolves the chain plan (preset < auto < macro < override), runs the auto engineer and returns the plan with its hash; the server stores them. A render request combines the stored plan hashes with the render's file ids, range, variant and format into its cache key and looks it up. A ready render with that hash is returned at once. Otherwise the server stores the render with its plan and queues a job (core jobs, [ADR 0007](../../../docs/decisions/0007-mongodb-backed-job-queue.md)).

The worker calls the audio service with storage keys and the plan. The service reads inputs from the shared volume ([ADR 0006](../../../docs/decisions/0006-local-disk-storage-on-a-shared-volume.md)), writes outputs atomically to the keys it was given, and returns measurements as JSON. The client polls `/renders/{id}` for status, progress and stage, then streams the files.

Previews render a 5–60 s range. Extra pre-roll and post-roll, grid-aligned starts and absolute-time chunking make a preview the same audio as the final render. Compare pairs are a processed render and a bypass render, played together and switched with a 20 ms crossfade at matched loudness.

## Live mode

Waiting for a render after every knob move is slow, so the mixer also has an instant preview that runs in the browser (`client/src/features/mix/live/`). It decodes the beat's and each take's sync copy, rebuilds the vocal chain of §6.1 in Web Audio (one bypassable stage per chain stage, parameters moved with `setTargetAtTime`, so no graph rebuild and no clicks), and mixes over the beat with the fader, pan, mute, solo, glue, reverb, delay, ducking and a master section with width and a limiter. Four processors are our own JavaScript, in the AudioWorklet file `client/public/live-processors.js`: the gate (downward expander), the split-band de-esser, the ducker and the lookahead brickwall limiter. Denoise, plosive and breath need offline analysis, so live mode passes through them and the UI says they apply in the final render. Live sound approximates the render; every export and A/B render still comes from the audio service. An AnalyserNode on the output drives the spectrum view. The spec's §3 lists exactly what is live.

## The audio service as built

The mix module calls `POST /v1/dsp/plan` to resolve and hash plans and `GET /v1/dsp/presets` for the preset catalogue; job workers call `/v1/dsp/chain`, `/v1/dsp/mix` and `/v1/dsp/master` with storage keys, a resolved plan and its `plan_hash` (a mismatch is 422 `plan_hash_mismatch`); `GET /v1/dsp/version` gives the `dsp_version` that is part of every cache key. Outputs go only to `render` keys. Each call takes one of the worker's render slots (503 `busy` when they're taken), checks the caller's deadline between read, render, measure, write and encode, and writes its outputs atomically.

| File in `audio/app/dsp/` | Does |
|---|---|
| `models.py` | Request and response models, the chain plan with every bound, `STAGE_ORDER` |
| `routes.py`, `service.py` | Thin endpoints; file reads, conform, writes, MP3 encode-and-check |
| `audio_io.py` | FLAC/WAV-only reads, soxr conform to 48 kHz, float WAV work files |
| `chain.py` | The 18 stages (the reorderable ones in the plan's `stage_order`), the stage report, the safety limiter |
| `dynamic_band.py` | De-ess, plosive, beat ducking, ducked echoes and reverb, the multiband compressor |
| `rider.py` | The vocal rider: whole-take target, held through gaps |
| `denoise.py` | Quiet-frame profile, noisereduce on absolute 2^19-sample chunks |
| `saturation.py`, `double.py` | 4x oversampled asymmetric tanh; two LFO-modulated voices |
| `mix.py` | Placement, gain staging by 400 ms blocks, pan, linked glue, streamed reverb and delay (or slapback) returns, ducking, reusable staging; stems read in chunks into float32 window buses |
| `master.py` | Subsonic, mono bass, tilt, shelves, linked glue, width, clipper (residual only), gain search from where limiting starts, true-peak correction |
| `meters.py`, `range.py`, `filters.py`, `timeline.py` | Loudness and true peak, render windows, filters (with the LR4 crossover), sample maths |
| `presets.py`, `auto.py`, `resolve.py`, `hashing.py`, `plan.py` | The only implementation of presets, macros, auto rules, plan resolution (with stage order and opt-in stages) and the settings hash, served by `/v1/dsp/plan` and `/v1/dsp/presets`; the hash leaves out fields at their default, so plans stored before a new field keep their hash |
| `version.py`, `errors.py` | `dsp_version`; the DSP-only problem codes `invalid_range`, `mix_too_long`, `silent_input`, `plan_hash_mismatch` (422) |

A range preview renders a window that starts on the 4096-sample grid, 3–10 s before the range, and ends 1 s after it, then trims to the range. Input gain, the noise profile, auto gains and the bus detector levels are computed from the full-length inputs, or taken from stored `staging` whose `basis` (a hash of every plan input staging depends on) matches the plan, so the preview nulls against the full render (−60 dB or better, usually bit-identical). With staging, a mix preview reads only its window from each stem; a basis mismatch is 422 `staging_stale`.

Memory: a call stays within 1.5 GB at 10 minutes. Loudness is measured from K-weighted energy summed per sub-block while filtering in chunks; zero-phase filters, oversampled stages, the doubler and `dynamic_band`'s gain work block by block; the chain runs one stage at a time; the mix reads stems in chunks into float32 buses that cover only the window, one bus at a time, and streams the reverb and delay returns through pedalboard with `reset=False` (bit-identical to one call).

Measured on one core: a 3-minute stem renders in about 7.5 s (9.2 s with the doubler), a 15 s preview in 1.2 s, a full mix of six cached stems in 6.4 s, six stems from scratch, three at a time, plus the mix in 37 s, and a 3-minute master in 9.3 s.

## Data

Three collections: `mixes` (one per song: tracks with macros, overrides, bypass and stage order, buses, master, feedback, revision; `mix_feedback` jobs are owned by mix), `renders` (plan, hash, status, files, measurements) and `mix_user_presets` (an artist's saved presets: name, preset, macros, overrides, stage order; 50 each). Fields and indexes are in [SCHEMA.md](SCHEMA.md), and the API shapes in [CONTRACTS.md](CONTRACTS.md); both are generated.

## Connections

It reads songs, takes, beats and analyses through their services, asks ai for the engineer notes, and uses core storage, files, jobs and the audio-service client. The full list, one edge per line, is in [INTERLINKING.md](INTERLINKING.md).

## Key decisions

- DSP uses pedalboard, noisereduce, pyloudnorm and soxr in the audio service; all rendering happens server-side ([ADR 0009](../../../docs/decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)).
- The de-esser, plosive control, ducking and ducked echoes share one split-band dynamic helper (`dsp/dynamic_band.py`), because pedalboard has no sidechain or de-esser.
- The auto engineer is a pure server function over stored analysis. Every automatic change is recorded with the measurement that caused it, and the artist can override anything.
- Masters render full-length only. Stems and mixes preview by range.
- The rest, with reasons, is in `SKILL.md` → Settled decisions.

## Rules and limits

- 24 tracks per mix, 50 saved presets per artist, 10-minute songs, ranges of 5–60 s, 30 render requests per minute per user (429 `rate_limited`), at most 2 running renders per user. Render jobs (`render_chain`, `render_mix`, `render_master`) run 15 minutes at most, 3 attempts with core's backoff, in the `render` concurrency group capped by `MIX_RENDER_CONCURRENCY` (default 2); a full quota is 413 `quota_exceeded`.
- Previews live 24 hours (40 per song); stems and mixes live 14 days after last use; the five newest masters and any marked Keep are kept.
- A finished 3-minute song uses about 250 MB.
- Reference speed: a 3-minute vocal stem renders in under 10 s on one core, and a master in under 20 s.
- Traps that shaped these rules are in [LESSONS.md](LESSONS.md).

## Tests

- Audio: known-answer pytest on generated signals (levels, spectra, de-ess band energy, LUFS ±0.5 LU, true-peak ceilings, range-against-full nulls, determinism) and performance tests.
- Server: unit tests for the auto engineer, plan resolution and hashing; HTTP journeys J-MIX-01..18 with fakes only at the audio-service and AI edges (J-MIX-17 and J-MIX-18, the vocal tools and saved presets, in `mix.vocal-tools.test.ts`).
- Browser: E2E-MIX-01 (`e2e-mix-01-mix-and-master.spec.ts`, on the real audio service: create → style → preview → before and after → full mix → master → WAV and MP3 export, then the main steps by keyboard) E2E-MIX-04 (`e2e-mix-04-vocal-tools.spec.ts`: rider, effect order, saved presets, live sound) and E2E-MIX-03 (`e2e-mix-03-effects-rack.spec.ts`: a stage switched off and a knob turned in the effects rack persist over a reload). E2E-MIX-02 (playback formats in three engines) is not written yet: only Chromium is installed for the browser tests.
- Client: Vitest runs the live worklet file itself on generated tones (gate depth, de-esser band only, ducking depth, limiter never over the ceiling) and the pure live maths (mix to parameters, placement, impulse, saturation curve, spectrum axis).
- Client: the filter and compressor curve maths, the rack's value, marker and patch rules, and the rack and mix cards (Vitest and Testing Library).
- A human listening checklist on real recordings (spec §9).
- Journeys in client order are in [FLOWS.md](FLOWS.md).

## Where the code lives

| Part | Path |
|---|---|
| API, services, jobs, presets, auto engineer, plan and hash, saved presets (`user-presets.*`) | `server/src/modules/mix/` |
| Mixer UI (`routes/mix-tab-page.tsx`), the Release page (`routes/release-page.tsx`, `components/release-panels.tsx`, rules in `lib/release.ts`), strips, the effects rack and mix cards, notes drawer, export dialog (`components/`), editing with If-Match and 300 ms batching (`api/use-mix-editor.ts`), before-and-after player (`api/use-compare-player.ts`), preview pairs (`api/use-previews.ts`) | `client/src/features/mix/` |
| Live mode: engine, Web Audio graph, mapping, `useLiveEngine`, `SpectrumView` (`live/`); worklet processors | `client/src/features/mix/live/`, `client/public/live-processors.js` |
| The effects rack's stage list and mix card list, value and marker rules, response curves | `client/src/features/mix/lib/` (`stage-registry.ts`, `mix-effect-registry.ts`, `rack-state.ts`, `eq-response.ts`) |
| Request and response contracts with parameter bounds | `shared/src/contracts/mix.ts` |
| DSP: conform, chain stages, mix, master, meters, range, API (see the table above) | `audio/app/dsp/` |
| Tests | `audio/tests/dsp/`, `server/test/journeys/mix.test.ts`, `server/test/journeys/mix.vocal-tools.test.ts`, `e2e/tests/e2e-mix-*.spec.ts` |
