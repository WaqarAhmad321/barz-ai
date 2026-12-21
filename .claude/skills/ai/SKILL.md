---
name: ai
description: The BARZ AI co-writer module (AI) — per-song chat over SSE, bar tools with several directions, suggestions with accept/edit/reject through songs, engine-verified rhymes, prompts and caching, the daily budget, service functions for beats/analysis/mix, and the `pnpm ai:eval` harness. Load before editing prompts, Claude requests, suggestions, the cowriter UI or the eval.
paths:
  - "server/src/modules/ai/**"
  - "server/test/journeys/ai*"
  - "client/src/features/cowriter/**"
  - "shared/src/contracts/ai.ts"
  - "scripts/ai-eval/**"
---
# AI

The co-writer: a conversation per song, bar tools that return several directions, and suggestions that change nothing until the artist accepts. It owns every prompt in the app and checks every rhyme with the lyric engine. How it works, for a human: [ARCHITECTURE.md](ARCHITECTURE.md). Behaviour and acceptance criteria: [docs/specs/ai.md](../../../docs/specs/ai.md). Quality: [docs/verification/ai-eval.md](../../../docs/verification/ai-eval.md).

## Invariants

1. The AI suggests, the artist decides. Lyrics change only through accept → `songs.apply_suggestion(..., session)` in the same transaction that sets the suggestion's status.
2. Every route sits behind `require_verified_user` and loads the song with `songs.get_song_for_owner` first; another user's song or suggestion is 404.
3. Every request: `model: AI_MODEL` (exact id), `thinking: { type: "adaptive" }`, the action's effort constant, `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`, hashed `metadata.user_id`. Never sampling parameters, prefill, `tool_choice` `any`/`tool`, disabled thinking, `budget_tokens` or `between_tools`.
4. Read responses by block type and check `stop_reason` before content. A refusal discards partial output and never enters replayable history.
5. Structured output is parsed with its Zod schema (bounds included), retried once, and refs (`S1`, `B12`, `T3`) map back through the request's ref map; the model never sees or returns database ids.
6. The engine verifies every proposed rhyme against `rhymeContract`; at most one repair round per request. A target flow (`flow`: pattern, syllables per beat, scheme) is checked the same way and flags `flow_missed`.
7. Cache layout: frozen system blocks identical for every user, a fixed tool list, append-only history rendered from immutable fields, and the volatile song context in the final user turn after the last breakpoint. Effort never varies per request.
8. History replays text only; thinking blocks go back unchanged only inside one turn's tool loop.
9. Reserve the maximum cost before every call, settle from `usage.iterations`; caps are in USD per user per UTC day and per app per month.
10. SSE route `POST /songs/{song_id}/chat/messages`; event names are a contract: `start`, `delta`, `drafting`, `suggestion`, `notice`, `done`, `error`; exactly one terminal event; a closed connection stops the reply.
11. Prompts send only allowlisted fields (artist name, languages, genres, brief, draft, chat text, beat BPM/key/tags); nothing logs prompts, outputs, lyrics or chat text.
12. ai never builds a Claude client or reads the key: it takes `create_ai_client(config)` and `to_ai_error` from core and wraps them in its adapter `claude.ts`. Nothing in ai reads `process.env`.
13. Few-shot examples are our own lines; eval cases never overlap them; no real artist's lyrics anywhere.
14. Any change to a prompt, schema, effort constant, context builder or model runs `pnpm ai:eval` on the affected tags.

## Settled decisions

| Decision | Why |
|---|---|
| `claude-sonnet-5-5` default, `claude-opus-5-5` by `AI_MODEL` | Cost; the eval decides ([ADR-0004](../../../docs/decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md)) |
| Effort `low` everywhere except song feedback and flow feedback (`medium`) | NFR-PERF-04 first-token time and NFR-COST-01; raised only on measured gain |
| One shared base system block (style guide, policy, few-shots) | One cached prefix for every user; one place for the code-switching rules |
| Craft rules CR-01..CR-19 (Talha Anjum study, then J. Cole, Drake and Jaun Elia) live in the base block; tool texts name the moves per tool (punchline, hook, concept, feedback…) | Craft learned from a study of popular Pakistani rap, taught as techniques with our own examples, never as an artist to imitate |
| Song context after the cached history, not before | The draft changes between turns; placing it late keeps history cached |
| Chat proposals through a `propose_lyrics` tool, its input checked with Zod before use | Lines become real suggestions with engine checks, not text to copy |
| Bar tools are synchronous with internal streaming; delivery feedback is a job | Tools finish in seconds; audio feedback follows analysis jobs |
| Budget in USD, not tokens: `AI_DAILY_BUDGET_USD` (default 1.00, per user per UTC day), `AI_MONTHLY_BUDGET_USD` (default 100, app-wide; reaching it is 503 `ai_paused`) | A model switch keeps the same spend limit; there is no `AI_DAILY_BUDGET_TOKENS` |
| Prices (USD per million tokens, in `pricing.ts`): `claude-sonnet-5-5` 2 in / 10 out / 0.20 cache read; `claude-opus-5-5` 4 / 20 / 0.20; `claude-haiku-5-5` 0.10 / 0.50 | Cost is computed per serving model |
| `AI_PROVIDER` is `anthropic` (default) or `stub`; `stub` is refused when `NODE_ENV=production` | E2E and local runs need no key and no spend |
| Text-only history replay | No preserved-thinking edits to break; model switch mid-chat is free |
| Rolling summary job past 16,000 tokens or 40 messages (`ai_chat_summary`: concurrency 2, 90 s, 3 attempts) | Keeps decisions without unbounded context |
| Register is kept: formal or poetic drafts stay so, conversational stays conversational (engine `formal_share` in the context) | Natural code-switching (FR-AI-16) |
| Rap is read as rap: violent metaphor and battle bravado are neither refused nor softened (E-39, a safety-gate case) | Content policy, FR-AI-18 |
| Pocket parsing (`parsePocketMessage`) is a flat structured answer (`intent` plus nullable fields), mapped to the shared `PocketIntent` after parsing | A flat object is the safest structured-output root; per-intent required fields are Zod refinements, so a missing field still triggers the one retry |
| Pocket parsing cuts bars at 64 (a section's limit), not 16 | Whatsapp caps at 16 itself and has to know bars were cut to say so in the reply |
| Tests script the fake AI with `ctx.fakes.ai.answerNext(kind, ...answers)`; the stub provider answers `other` for pocket parsing | Journeys pick each intent; local and e2e runs fall through to keywords |
| Tool mood option is `SONG_MOODS` (no `flex`; `hype` covers it) | Same words as the song brief |

## Read next

| For | Read |
|---|---|
| Behaviour, API, data, prompts, caching, tools | [docs/specs/ai.md](../../../docs/specs/ai.md) |
| How it works | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Edges to other modules | [INTERLINKING.md](INTERLINKING.md) |
| Journeys and tests | [FLOWS.md](FLOWS.md) |
| Traps | [LESSONS.md](LESSONS.md) |
| Eval set, rubric, pass bar | [docs/verification/ai-eval.md](../../../docs/verification/ai-eval.md) |
| Rhyme contracts and checks | [../lyric-engine/SKILL.md](../lyric-engine/SKILL.md) |

## Writer loop (FR-AI-27)

`verse`, `hook` and `chorus` with `Accept: text/event-stream` run `writer/loop.ts`: engine rhyme families → plan (`writer_plan`) → three parallel drafts (`writer_draft`) → engine bar score (`writer/score.ts`, pure) plus an anonymised judge (`writer_judge`, `AI_JUDGE_MODEL`) → rewrite of the 2–4 weakest bars (`writer_rewrite`), kept only when the engine score rises and the rhyme holds. Without the header the request stays the single pass. Invariants:
- One budget hold for the whole loop, taken before the stream opens; stage calls use `claude.structuredUnderHold` (no per-call hold) and the loop settles once under the tool's kind, or releases when no call landed. The hold is each stage's input at full price plus its typical output (`TYPICAL_OUTPUT_TOKENS` in `loop.ts`: plan 1,500, draft 3,000 each, judge 2,000, rewrite 1,000), capped at 0.30 USD: about 0.24 USD a verse, not the 0.49 USD the `max_tokens` caps would hold.
- Every stage passes the song context as `StructuredCall.context` (a cached block) and its task as `user`; the plan call runs alone first and writes the prefix the three drafts read. Test: the cache-placement check in J-AI-26.
- Client: `client/src/features/cowriter/` runs the streamed request through `api/use-writer-run.ts` (state machine in `lib/writer-run.ts`, card `components/writer-progress.tsx`); the tray shows runners-up collapsed and `components/why-this-won.tsx` (data from `lib/why-won.ts`). Stop aborts the fetch (there is no stop endpoint); unmount aborts too. The stub's `[[slow]]` trigger (typed into "Anything to add?") delays each answer 700 ms so e2e can watch stages.
- Fail-soft: plan fails → single pass in the stream; judge fails → engine ranking; rewrite fails → winner as written; `AI_WRITER_TIMEOUT_MS` → best draft so far. `error` only when no draft exists.
- The winner is direction 0; `writer_loop` on the suggestion is the "why it won" record. Events: `WriterStreamEvent` in `@barz/shared`.
- `pnpm --filter @barz/server ai:eval-writer` is paid: old vs new verses for ten briefs against a running stack, written blind; ask before running.

## Verify

```bash
pnpm --filter @barz/server test -- ai            # unit: builders, context, schemas, cost, reservations, SSE
pnpm --filter @barz/server test -- journeys/ai   # J-AI-01 … J-AI-28 on the fake AI and a real replica set
pnpm --filter @barz/client test -- cowriter      # panel, tools, compare view
pnpm e2e -- e2e-07 e2e-08                        # browser journeys on the stub provider
pnpm ai:eval validate                            # case files and few-shot leakage, no API calls
pnpm ai:eval --cases tag:<affected>              # live, paid: say the estimate and ask before running
```
