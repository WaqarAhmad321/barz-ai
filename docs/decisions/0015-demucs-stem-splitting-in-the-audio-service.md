---
status: accepted; the backend selection (`STEMS_BACKEND`) is superseded by ADR 0016
date: 2026-12-21
---
# Split stems with Demucs in the audio service, with a hosted backend later

## Context and problem

Artists want four stems (vocals, drums, bass, other) from any song: to turn an instrumental into a beat, to clean beat bleed out of a take, and to study a rapper's flow on an acapella. Separation needs a neural model. The project has no budget, the laptop is the dev and demo machine, and the production VM has 1 GB of RAM.

## Considered options

- Demucs `htdemucs` (4 stems) locally in the audio service on the CPU.
- A hosted model: a Hugging Face Space (free but queued and rate-limited), Modal with our own htdemucs container (free monthly credit), or a paid separation API.
- Spleeter: lighter, but older and audibly worse than htdemucs, and its TensorFlow stack would be a second ML runtime next to ONNX and torch.

## Decision outcome

Demucs `htdemucs` from PyPI (`demucs==4.0.1`) on CPU-only torch (`torch==2.9.1` from the PyTorch CPU wheel index), as the `local` stems backend. It runs inside the existing audio service, so it reuses the shared storage keys, token auth, the per-worker analysis slot and the host heavy-memory lock: a split always takes that lock, so only one split (and no other large call) runs on a host at a time. Settings: `shifts=0` (no random-shift averaging, deterministic and 1× cost), default segment, overlap 0.25, float32, one split per call. The weights (80 MB, hash-checked by `torch.hub`) are baked into the image under `TORCH_HOME=/models/torch`, so nothing is downloaded at run time. Torch is imported on the first split only, so workers that never split don't pay its memory.

The upstream repository is archived, but the PyPI 4.0.1 release installs and runs on Python 3.12 with torch 2.9.1, and we call only `demucs.pretrained.get_model` and `demucs.apply.apply_model` with our own tensors (no torchaudio I/O), so a maintained fork isn't needed. If a future torch breaks it, the fork is a drop-in for those two calls.

The server picks the backend with `STEMS_BACKEND=local|remote`. `remote` is reserved for a Modal-hosted htdemucs container behind the same two calls (`split`, `mixdown`); it isn't built, and selecting it makes every stems write answer 503 `stems_unavailable`. `STEMS_ENABLED=false` does the same, for hosts that can't run Demucs.

### Measured

One real run on the dev laptop (AMD Ryzen 5 3600, 6 cores, 32 GB), a generated 44.1 kHz stereo track (kick, hats, bass, pad, a harmonic "voice"), separation only (decode and writing are seconds):

| Track | Threads | Wall time | Peak RSS of the process |
|---|---|---|---|
| 60 s | 2 | 37.4 s (0.62× real time) | 1,308 MiB |
| 60 s | 4 | 26.4 s (0.44× real time) | 1,384 MiB |
| 300 s | 2 | 181.5 s (0.61× real time) | 2,301 MiB |

So a 6-minute song takes about 3.7 minutes with the default 2 threads per worker, and peak memory grows by about 4 MiB per second of audio over a 1.1 GiB base: about 2.5 GiB at the 360 s cap. The audio service's memory admission predicts 2,560 MiB of growth per split, above the 1,536 MiB per-call budget, so a split always holds the host memory lock. The audio image grows from 1.68 GB to 2.6 GB (torch CPU and the weights).

### Consequences

- Good: free, private (songs never leave the machine), deterministic, and explainable in a viva (one model, two calls).
- Good: the server, jobs and contracts don't change when the hosted backend arrives; only a new backend behind `STEMS_BACKEND`.
- Bad: the 1 GB production VM can't run it. Production sets `STEMS_ENABLED=false` until the VM grows to at least 4 GB or the Modal backend is built.
- Bad: CPU time is minutes per song, so splits are background jobs, one at a time per host; artists wait in a queue when several split at once.
- Bad: the audio image is larger and torch is a second ML runtime beside ONNX Runtime.
