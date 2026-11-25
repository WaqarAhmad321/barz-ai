---
status: accepted
date: 2026-11-26
---
# MERN in TypeScript with a Python audio service

## Context and problem

BARZ AI needs accounts, songs, an AI co-writer and a studio UI, plus real audio work: analysis now, and enhancement, mixing and mastering, with deeper audio AI later. Mature audio and audio-ML tools exist in Python, not Node.

## Considered options

- MERN only, with audio analysis in JavaScript.
- MERN for the app, plus a Python audio service.
- Django and React.

## Decision outcome

MERN in TypeScript (MongoDB, Express 5, React 19, Node) for the app, and a separate internal Python service (FastAPI) for all audio analysis and DSP. The owner chose MERN; Python is added only where it is clearly better: audio.

### Consequences

- Good: one language across client, server and shared code; the audio service can grow into heavy models without touching the app.
- Bad: two runtimes to build, test and deploy; the server mirrors the audio service's request shapes.
