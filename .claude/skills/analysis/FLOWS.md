# Analysis: journeys in client call order

HTTP journeys live in `server/test/journeys/beats.test.ts` (J-ANA-01) and `server/test/journeys/analysis.takes.test.ts` (take journeys); browser journeys `E2E-ANA-01` and `E2E-ANA-02` in `e2e/tests/e2e-ana-<nn>-<slug>.spec.ts`; audio service tests in `audio/tests/`.

## J-ANA-01 Beat analysis lifecycle

1. (beats) upload → ingest job → `analyze_beat` job.
2. `GET /beats/{beat_id}/analysis` → `status`, `progress`, then `analysis` with tempo, grid, key, loudness, energy, sections; `outdated: false`.
3. `POST /beats/{beat_id}/analysis` → 202 `job` (the active one when queued).

## J-ANA-02 Take analysis with progress

1. (recordings) take ready → `analyze_take` queued.
2. `GET /jobs/{job_id}` → percent; `GET /takes/{take_id}/analysis` → stage `signal`, `align`, `delivery`.
3. `GET /takes/{take_id}/analysis` → bars, words, pauses, breaths, summary, quality, pitch.

## J-ANA-03 Waiting for the beat

1. Take on a beat still analysing → stage `waiting_for_beat` → continues when the beat lands; a failed beat analysis → results without timing and a reason.

## J-ANA-04 Alignment fallback

1. Lyrics that don't match, no lyrics, or an ad-lib take → `alignment.method: "onset_fallback"` with the reason; bars are measures.

## J-ANA-05 Stale results re-time

1. (recordings) `PATCH /takes/{take_id}` `{ "nudge_ms": … }` → `stale_reasons: ["offset_changed"]`, delivery-only job.
2. (beats) `PATCH /beats/{beat_id}` `{ "bpm_confirmed": … }` → beat re-analysed → every take on it re-times.
3. `GET /takes/{take_id}/analysis` → fresh result, previous one shown dimmed meanwhile.

## J-ANA-06 Compare two takes

1. `GET /takes/{a}/analysis/comparison?with={b}` → basis `bars`, `measures` or `summary`, per-unit rows, guidance lines; 400 `different_songs`; 409 `analysis_not_ready`.

## J-ANA-07 AI feedback

1. `POST /takes/{take_id}/feedback` → 202 `job` (409 `analysis_not_ready` before analysis, 429 `rate_limited` past the hourly limit); the job is `delivery_feedback` (owned by ai), payload `{ analysis_id }`.
2. `GET /jobs/{job_id}` until done.
3. `GET /takes/{take_id}/feedback` → items linked to bars, or `failed` with `ai_budget_exceeded` / `ai_unavailable`.

## J-ANA-08 Upload that contains the beat

1. (recordings) upload with `timing_hint: "contains_beat"` → signal stage measures the offset → anchor applied when confidence ≥ 0.8 → alignment and delivery use it.

## J-ANA-09 Deletion mid-job

1. Delete the take while analysing → job ends `cancelled`, data file removed; song and account deletion remove analyses.

## J-ANA-10 Audio service failures

1. Fake service answers 503 busy (deferred, no attempt used; J-ANA-03), 504 and connection refused (retried, then a clear failure code), 422 (permanent: the take's analysis is `failed`, the page answers 200, and Re-analyse runs it again); the client never sees a 5xx.

## J-ANA-11 Delivery profile for beat matching

1. Three lyric-aligned main takes analysed (ad-libs and re-timed copies of one take don't add to the count) → `takes.deliveryProfile` gives the median delivered rate and pocket → `GET /songs/{song_id}/beat-matches` scores flow fit against that rate ± 1.

## Audio service tests (`cd audio && uv run pytest -q`)

- Platform `tests/test_platform.py`: token on every non-health route, required request id, request id on a 500, busy per slot group, deadline, keys escaping `STORAGE_DIR`, atomic outputs, ready and meta. Memory admission `tests/test_memory_admission.py`: a call within the budget ignores the lock, an over-budget call waits for another process's lock and answers 503 `busy` before its deadline. Block-wise readers `tests/test_audio_files.py`.
- Ingest `tests/analysis/test_ingest.py`, tempo and grid `test_tempo.py`, key `test_key.py`, loudness `test_loudness.py` (ffmpeg `ebur128` oracle), sections `test_sections.py`, take signal `test_take_signal.py`, trellis `test_trellis.py`, alignment `test_align.py` (planted-emission model), real model `test_real_alignment.py` (`-m models`: LibriSpeech dev-clean against MFA word timings, int8 against fp32; data from `uv run --script scripts/fetch_librispeech.py`, cached in `~/.cache/barz-audio/librispeech`), delivery `test_delivery.py`, goldens `tests/test_golden.py`, licences `tests/test_licences.py`, evaluation metrics `tests/test_eval_metrics.py`, block-wise spectral features `test_spectral.py` (bit-equal to librosa and scipy), speed `tests/bench/test_speed.py`, memory `tests/bench/test_memory.py` (every endpoint at 3 and 10 minutes, each call in a fresh worker with models loaded via `tests/memory.py`; fails if a call grows past its admission prediction) (`-m bench`).

## E2E-ANA-01 Browser: the delivery map

`e2e-ana-01-take-analysis.spec.ts`, on the real audio service: upload a take with lyrics over a ready beat → wait for the analysis → take page → Analysis → the map names each bar's timing → arrow keys move between bars → Enter opens the drawer with word timing, syllables and Play bar → Esc closes it → List view shows the table → a card's Limits opens → Get feedback writes guidance (stub AI) → Regenerate is offered. An item selecting its bar is covered by the feedback panel component test, since the stub names no real bar.

## E2E-ANA-02 Browser: comparison

`e2e-ana-02-compare.spec.ts`, on the real audio service: two analysed takes over one beat → takes list → tick both → Compare delivery → What stands out and the Overall table → Play a bar from Take 1, then from Take 2 (the other take muted) → Pause.
