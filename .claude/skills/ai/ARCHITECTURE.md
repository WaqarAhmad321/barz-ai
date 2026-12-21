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

## How the writer loop flows

A streamed verse, hook or chorus doesn't ask Claude once. The server first asks the lyric engine which words rhyme with the brief's key words and the draft's end words, and hands those families to a planning call (angle, turn, closing image, end words per couplet). Three drafts are written in parallel from the plan, each scored bar by bar by the engine (end rhyme, internal rhyme, syllable fit, repetition, narration filler) and by a judge model that sees them shuffled and unnamed. The best combined draft wins, and its weakest bars get one rewrite round that the engine must approve. Each stage streams an event; any failed stage falls back to the best result so far. The whole loop holds its budget once and settles once.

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

HTTP journeys on the stub AI client and a real MongoDB replica set ([FLOWS.md](FLOWS.md)): `server/test/journeys/ai.chat.test.ts` (streaming, proposals, refusal, failure and retry, the one-reply lock and stale takeover, stop, clear, the rolling summary) and `ai.tools.test.ts` (every tool, targets, error mapping, accept, edit, reject, title accept, rhymes, usage, the daily cap, parallel holds, song deletion). Unit tests cover the song context (refs, allowlist, escaping), pricing (cache TTLs, fallback iterations), proposal refs and rhyme filtering. The stub answers each request from its JSON schema, reads the limits the SDK moves into field descriptions, and honours trigger phrases (`[[tool]]` makes it call the request's first tool; `[[slow]]` delays each answer 700 ms so a browser can watch the writer stages; `[[fail:refusal]]`, `[[fail:overload]]`, `[[fail:invalid]]`, `[[usage:large]]`). The live evaluation (`pnpm ai:eval`) scores real Claude output ([ai-eval.md](../../../docs/verification/ai-eval.md)).

## Where the code lives

- `server/src/modules/ai/`: `ai.routes.ts` (routes, rate limits, registrations with songs, dashboard and auth), `ai.controller.ts` (parsing and the SSE writer), `index.ts` (`aiModule(core)`, one instance per app, plus the functions other modules call), `chat.service.ts`, `suggestions.service.ts`, `rhymes.service.ts`, `summary.job.ts`, `budget.ts`, `claude.ts` (adapter over core's client), `pricing.ts`, `verify.ts` (engine checks into direction checks), `proposals.ts` (chat refs to draft ids), `engine.ts` (the lyric engine with its data bundle, loaded once), `song-input.ts`, repositories and `ai.model.ts`.
- `server/src/modules/ai/prompts/`: `base.ts` (system, style guide, policy, few-shots, chat block), `context.ts` (the song context and its ref map), `tools.ts` (per-tool effort, limits and task text), `schemas.ts` (model output and tool input schemas).
- `shared/src/contracts/ai.ts`: request, response and SSE event schemas.
- `client/src/features/cowriter/`: `components/` (the panel, chat view and message bubbles, bar tools with their options form, suggestion cards, the compare tray, the suggestion list, the budget meter, and `bar-feedback-note.tsx`, the `BarNote` slot that pins the newest feedback report's items under the bars they name; the writer-loop progress card portals onto the Write page's `page_card_target` when the studio offers one), `api/` (calls, query keys, the event-stream reader over `fetch`, `use-chat` for the live reply, `use-suggestion-actions` for run, accept and reject), `lib/` (the SSE frame parser, the live-turn reducer, tool choices and bar refs, error copy, `bar-notes.ts` for which notes pin to which bar).
- `scripts/ai-eval/`: cases, runner, judge, scorer, reports.
