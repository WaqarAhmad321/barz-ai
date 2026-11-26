# AI: how it works

## What it does and who uses it

The artist opens a song and talks to the co-writer ("I want something about fake friends who show up after success"), asks for hooks, selects a weak bar and asks for a rewrite, a punchline or a double meaning, or asks for feedback on the whole song. Every proposal arrives as a suggestion with several directions shown beside the original; the artist accepts one, edits it first or rejects it, and only an accept changes the lyrics. Other modules use the same module for AI text: beats (ranking beats for a song), analysis (delivery feedback on a take) and mix (engineer advice). Behaviour and acceptance criteria are in the [spec](../../../docs/specs/ai.md).

## How a chat turn flows

```mermaid
sequenceDiagram
  participant C as Client (cowriter)
  participant A as ai routes/service
  participant S as songs / profile / beats
  participant E as lyric engine
  participant L as core Claude port
  C->>A: POST /songs/{id}/chat/messages
  A->>S: get_song_for_owner, get_draft, get_profile, get_beat_for_owner
  A->>E: analyzeLyrics(draft)
  A->>A: reserve budget, lock song, build prompt
  A-->>C: event start
  A->>L: stream(system, history, context + message)
  L-->>A: text deltas / propose_lyrics
  A-->>C: event delta ...
  A->>E: checkRhymes(proposal)
  A-->>C: event suggestion
  A->>A: save reply, settle cost, maybe queue summary
  A-->>C: event done
```

## Walk-through

1. **Gate.** The route checks the session and verified email, then loads the song through songs (404 if it is not the artist's), checks rate limits and reserves the call's maximum cost on today's budget row.
2. **Context.** The context builder reads the brief, the draft, the profile's languages and genres and the beat's BPM, runs the engine over the draft, and writes a compact `<song_context>` block: every section and bar with short refs (`S2`, `B14`), syllables, end words, schemes, the measured English share, the artist's selection and how recent suggestions went.
3. **Prompt.** The request is the shared base system block (who the co-writer is, the code-switching style guide, the content policy, our own few-shot lines), the chat block, the conversation history (or its rolling summary plus recent messages), and the new turn: the context block, then the artist's words. The system and history are cached; the context changes as the artist writes, so it comes last.
4. **Stream.** Text streams to the client as `delta` events. When the model offers lines for the song it calls `propose_lyrics`; the server maps the refs to real ids, checks the rhymes with the engine, stores a pending suggestion and sends a `suggestion` event, then tells the model what happened so it can carry on.
5. **Finish.** The reply is saved, the reservation is replaced by the real cost, and if the conversation has grown long a summary job is queued. Stop, client disconnect, refusal, timeout and server restart each end the stream with a clear terminal event.

**Bar tools** follow the same gate and context, but ask for structured output: several directions, each with a label and lines. The engine's rhyme contract goes into the prompt in words ("B10 must rhyme with 'jeet'"), with candidate rhyme words in both languages; the answer is validated, checked, repaired once if a rhyme is forced or a target flow (`flow`: `double_time`, `half_time` or `triplet`, syllables per beat, scheme) is missed, and stored as one suggestion. `feedback` reports can carry `wordplay` notes built from the engine's `wordplayCandidates` on the artist's own bars. The context carries the engine's register estimate so directions keep the draft's register.

**Accept** runs in one MongoDB transaction: `songs.apply_suggestion` with the client's revision (songs refuses a stale revision, changed bars or a draft past its bounds, and keeps an `ai_accept` version of the draft before the change), then the suggestion's status.

## Data

Three collections: `chat_messages` (the conversation per song, including summaries), `suggestions` (every proposal with its original, directions, checks and status) and `ai_usage` (daily per-user and monthly app spend, with open reservations). Field lists and indexes are in [spec, Data](../../../docs/specs/ai.md#5-data) and the generated `SCHEMA.md`.

## Connections

Edges, one per line, are in [INTERLINKING.md](INTERLINKING.md). In short: songs, profile and beats feed the context; songs applies accepted changes; the engine builds rhyme contracts and checks proposals; core supplies the Claude port, jobs, rate limits and clock; beats, analysis and mix call the service functions; auth and songs call the delete functions; songs and dashboard read suggestion history.

## Key decisions

- **Sonnet by default, Opus by switch** ([ADR-0004](../../../docs/decisions/0004-claude-sonnet-by-default-with-an-opus-switch.md)): the live eval decides whether the switch is worth its cost.
- **Several directions per request**: variety comes from asking for distinct angles in one call, since current models reject sampling settings.
- **The engine verifies, the model proposes**: rhymes are never taken on the model's word.
- **Text-only history**: replaying only what the artist saw keeps the transcript append-only and cacheable, and lets the model change between turns.
- **Budget in dollars with reservations**: a hard cap that holds under parallel requests and across model switches.
- **Suggestions, not edits**: the model's only capability is creating pending suggestions, which also makes prompt injection in lyrics harmless.

## Rules and limits

- First streamed text within 1.5 s p50, 3 s p95 on Sonnet; Claude down or slow answers 503 `ai_unavailable` within 30 s.
- One streaming reply per song; per-user rate limits on chat, tools and rhymes; daily budget 1.00 USD by default; `AI_MONTHLY_BUDGET_USD` (default 100) is the app-wide ceiling and pauses all AI with 503 `ai_paused`; `AI_PROVIDER=stub` answers by the request's prompt kind (refused in production).
- Message 4,000 characters; instruction 300; up to 16 bars per tool; up to four directions (eight titles).
- Sent to Anthropic: only the song's material and the artist's chosen name, languages and genres. Never email, account ids, files or other songs.

## How it is tested

HTTP journeys `J-AI-01` to `J-AI-25` on the fake AI with a real MongoDB replica set ([FLOWS.md](FLOWS.md)); unit tests for prompt builders, context, schemas, cost and reservations, SSE encoding and error mapping; browser journeys E2E-07 and E2E-08 on the stub provider (`AI_PROVIDER=stub`); and the live evaluation (`pnpm ai:eval`), which scores Roman Urdu quality with the engine, an Opus judge (40 cases; criteria include register R and wordplay W) and two human reviewers and decides the model ([ai-eval.md](../../../docs/verification/ai-eval.md)).

## Where the code lives

- `server/src/modules/ai/`: `ai.routes.ts`, `chat.controller.ts`, `suggestions.controller.ts`, `rhymes.controller.ts`, `usage.controller.ts`, `chat.service.ts`, `suggestions.service.ts`, `ai.service.ts` (functions other modules call), `budget.service.ts`, `summary.job.ts`, `delivery-feedback.job.ts`, `claude.ts` (adapter over core's client), `sse.ts`, `pricing.ts`, `errors.ts`, repositories, models, DTOs.
- `server/src/modules/ai/prompts/`: `base.ts`, `chat.ts`, one file per tool, `services/`, `schemas.ts`, `context.ts`, `registry.ts`, `version.ts`.
- `shared/src/contracts/ai.ts`: request, response and SSE event schemas.
- `client/src/features/cowriter/`: panel, composer, stream reader, tool menu and options, suggestion tray and compare view, history, budget meter.
- `scripts/ai-eval/`: cases, runner, judge, scorer, reports.
