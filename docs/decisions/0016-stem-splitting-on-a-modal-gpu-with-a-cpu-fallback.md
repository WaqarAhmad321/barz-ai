---
status: accepted
date: 2026-12-22
---
# Split stems on a Modal GPU, with the CPU as the fallback

Supersedes the backend selection in ADR 0015 (`STEMS_BACKEND` and the plan for a second backend behind `split` and `mixdown`). The model, its settings and the CPU path of ADR 0015 stay.

## Context and problem

A 3-minute song takes about 4 minutes to split on the 2-vCPU server, and the split holds the host's heavy-memory lock for all of it. A GPU should do the same work in well under a minute. There is no budget, so it has to fit a free tier, and a split must still work when the GPU doesn't.

## Considered options

- Modal, running our own Demucs code on a T4. The Starter plan has no monthly fee and includes $30 of compute a month; containers scale to zero and are billed by the second.
- A Hugging Face Space: free, but queued, rate-limited and not ours to keep running.
- A paid separation API: another model, another price and nothing to explain in a viva.
- Stay on the CPU.

For the remote part, where to cut:

- Only the model call goes remote (chosen). Decoding, resampling, FLAC and peaks writing stay in the audio service, so jobs, storage and the API contract don't change, and the fallback is the same function call on the same input.
- The whole split goes remote: Modal would need access to the storage volume or signed URLs, and a fallback would start over.

For the transport:

- A Modal web function behind a proxy token, called with `httpx` (chosen). The audio service needs no Modal SDK and no account token that could deploy or delete apps, and a test can run the real endpoint on a local port.
- The Modal SDK (`Cls.from_name(...).remote()`): it handles long calls itself, but puts an account token on the server and adds the SDK to the image.

## Decision outcome

`audio/modal_app/stems.py` deploys the audio service's own `DemucsSeparator` to a T4, with the versions in `uv.lock` (a test checks they match) and the weights baked into the image. Same normalisation, `shifts=0`, same overlap.

- **On when configured.** The audio service uses the GPU when `STEMS_REMOTE_URL`, `STEMS_REMOTE_TOKEN_ID` and `STEMS_REMOTE_TOKEN_SECRET` are all set. None set means CPU only; some but not all stops the service at startup. The server's `STEMS_BACKEND` is gone: the server only knows whether stems are on (`STEMS_ENABLED`).
- **Fallback.** A timeout, a refused token, used-up credit, any other HTTP error, an unreachable host or an answer of the wrong shape logs `stems_remote_failed` (a warning with the reason and the HTTP status) and the CPU does the split. The request log says `separated_on: gpu` or `cpu`.
- **Memory.** The GPU call takes no heavy-memory lock. A fallback takes it as before, and answers `busy` (the job is deferred) when it can't get it.
- **Time.** The server gives a split 18 minutes. The GPU gets at most 240 s, less when a CPU split (1.5 s per second of audio plus 60 s) would no longer fit in what is left, and never less than 60 s. Modal answers 303 to a result URL when a request passes 150 s; the client follows it on the same host only, so the token never goes elsewhere.
- **Wire.** 16-bit FLAC each way, scaled to full range with the scale in a header; the four stems come back as one 8-channel file. The stored stems are 16-bit anyway, and a 3-minute song is tens of megabytes instead of about 300. Modal accepts bodies up to 4 GiB.
- **Cost guards.** One container at most, no warm containers, a 30 s idle window, a 180 s limit per split and no retries. Modal checks the proxy token before a container starts, so a stranger can't spend the credit. The workspace budget is set to $30, the size of the credit (runbook, section 16).

At the December 2026 prices (T4 $0.000150/s, two CPU cores and 4 GiB of memory $0.000035/s) $30 buys about 45 hours of container time a month. A split that keeps the container for a minute and a half, cold start and idle window included, costs under 2 cents.

### Measured

Audio service and Demucs over real HTTP on the dev laptop, 3-minute generated song. The "GPU" end ran the same service code on the CPU, on 8 threads against the worker's 2, so this shows that the path works and what it costs the worker, not the GPU's speed:

| Path | Whole call | Decode and write | Peak memory growth of the audio worker |
|---|---|---|---|
| Remote | 93.9 s | 4.6 s | about 0.6 GiB |
| Remote refused (401), then CPU | 104.2 s | 4.1 s | about 1.5 GiB |
| CPU only | 104.1 s | 3.9 s | about 1.4 GiB |

The refused call cost 0.4 s before the CPU took over.

On the real T4, called from the dev laptop: a 180 s song took 51.5 s twice in a row on a warm container, most of it upload and download. The very first request after a deploy took 175 s to answer. Not measured: the exact answer Modal gives when the credit is used up.

### Consequences

- Good: splits no longer hold the server's CPU and memory lock, and a Modal outage only makes them slower.
- Good: one Demucs implementation for both paths.
- Bad: with the GPU on, songs leave the server for a third party (Modal) while they are split. The endpoint stores nothing and logs no audio. ADR 0015's "songs never leave the machine" holds only with the GPU off.
- Bad: without a payment method Modal gives $1 of credit a month, not $30. The T4 works either way.
- Bad: the first split after a quiet period waits for a cold start, and a fallback after a full timeout takes up to 4 minutes longer than a CPU split alone.
- The 1 GB production VM keeps `STEMS_ENABLED=false`: the GPU could split for it, but it can't run the fallback.
