---
status: accepted
date: 2026-11-26
---
# Claude Sonnet 5.5 by default, with an Opus 5.5 switch

## Context and problem

The co-writer must write natural Roman Urdu and English, follow tone and keep song context, at a cost a student project can carry.

## Decision outcome

The official Anthropic Node SDK. `AI_MODEL` selects the model for the whole app: `claude-sonnet-5-5` by default, `claude-opus-5-5` when quality needs it. Chat streams over SSE; tools use structured outputs; the system prompt and song context are prompt-cached; a per-user daily budget caps spend. Quality is measured with a fixed Roman Urdu eval set (`pnpm ai:eval`).

### Consequences

- Good: switching model is one setting; the eval set shows whether a switch is worth it.
- Bad: answers depend on a paid external API; the app degrades to a clear error when it is unavailable.
