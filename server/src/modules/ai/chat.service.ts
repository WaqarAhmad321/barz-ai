import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  MESSAGE_SUGGESTIONS_MAX,
  STREAM_ERROR_CODES,
  type ChatMessage,
  type ChatMessagePage,
  type ChatRetryRequest,
  type ChatSendRequest,
  type ChatStreamEvent,
  type Direction,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError } from "../../core/http/errors.js";
import { toProblem } from "../../core/http/problem.js";
import { toAiError, type AiMessage, type AiRequest } from "../../core/integrations/ai.js";
import { songsModule } from "../songs/index.js";
import type { Budget, Reservation } from "./budget.js";
import type { ChatRepository, MessageRecord } from "./chat.repository.js";
import { GenerationInProgressError } from "./chat.repository.js";
import { hashedUser, NO_SPEND, systemBlocks, type Claude, type Spend } from "./claude.js";
import { decodeCursor, encodeCursor } from "./cursor.js";
import { actualCost, maxCostMicroUsd } from "./pricing.js";
import { CHAT_SYSTEM, BASE_SYSTEM } from "./prompts/base.js";
import { buildSongContext, type SongContext } from "./prompts/context.js";
import { proposeLyricsInput } from "./prompts/schemas.js";
import { CHAT_SPEC, PROMPT_VERSION } from "./prompts/tools.js";
import { resolveProposal } from "./proposals.js";
import type { SongInput } from "./song-input.js";
import type { SuggestionsRepository } from "./suggestions.repository.js";
import { toSuggestionDto } from "./suggestions.service.js";
import { verifyLines } from "./verify.js";

type MessageParam = AiRequest["messages"][number];
interface ToolResult {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}
type StreamErrorCode = (typeof STREAM_ERROR_CODES)[number];
type EventOf<Name extends ChatStreamEvent["event"]> = Extract<
  ChatStreamEvent,
  { event: Name }
>["data"];

export interface StreamSink {
  send<Name extends ChatStreamEvent["event"]>(event: Name, data: EventOf<Name>): void;
  comment(text: string): void;
}

const MAX_TOOL_CALLS = 3;
const PING_MS = 15_000;
const CHARACTERS_PER_TOKEN = 3;
const TRIM_TOKENS = 40_000;
const SUMMARY_AFTER_TOKENS = 16_000;
const SUMMARY_AFTER_MESSAGES = 40;
const KEEP_AFTER_SUMMARY = 12;
const RECENT_OUTCOMES = 5;
const BUDGET_LOW_PCT = 80;
const PROPOSE_TOOL = "propose_lyrics";
const DRAFTING_KIND = "lyrics";

const PROPOSE_SCHEMA = zodOutputFormat(proposeLyricsInput).schema;
const TOOLS: NonNullable<AiRequest["tools"]> = [
  {
    name: PROPOSE_TOOL,
    description:
      "Offer lines the artist can put into the song. Each call becomes one suggestion card with up to three directions; the artist accepts, edits or rejects it. Use the B and S numbers from the song context.",
    input_schema: { ...PROPOSE_SCHEMA, type: "object" },
    eager_input_streaming: true,
  },
];

function tokensOf(text: string): number {
  return Math.ceil(text.length / CHARACTERS_PER_TOKEN);
}

function apiStatus(status: MessageRecord["status"]): ChatMessage["status"] {
  return status === "superseded" ? "complete" : status;
}

export function toChatDto(message: MessageRecord): ChatMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    status: apiStatus(message.status),
    reply_to: message.reply_to,
    selection: message.selection,
    suggestion_ids: message.suggestion_ids,
    model: message.model,
    error_code: message.error_code,
    created_at: message.created_at.toISOString(),
  };
}

function streamCode(code: string): StreamErrorCode {
  return STREAM_ERROR_CODES.find((known) => known === code) ?? "internal_error";
}

// Replayed turns are text only and alternate; a user turn whose reply failed is dropped, since
// the artist moved on (Retry is how a failed reply comes back).
function replayMessages(
  history: readonly MessageRecord[],
): { role: "user" | "assistant"; text: string }[] {
  const turns: { role: "user" | "assistant"; text: string }[] = [];
  for (const message of history) {
    if (message.text.trim() === "") {
      continue;
    }
    const last = turns.at(-1);
    if (last?.role === message.role) {
      last.text = message.role === "user" ? message.text : `${last.text}\n\n${message.text}`;
    } else {
      turns.push({ role: message.role, text: message.text });
    }
  }
  while (turns[0]?.role === "assistant") {
    turns.shift();
  }
  if (turns.at(-1)?.role === "user") {
    turns.pop();
  }
  return turns;
}

// Without a summary, a very long history keeps only its newest turns that fit.
function trimmed(turns: { role: "user" | "assistant"; text: string }[]) {
  let total = turns.reduce((sum, turn) => sum + tokensOf(turn.text), 0);
  const kept = [...turns];
  let dropped = false;
  while (total > TRIM_TOKENS && kept.length > 0) {
    total -= tokensOf(kept.shift()?.text ?? "");
    dropped = true;
  }
  while (kept[0]?.role === "assistant") {
    kept.shift();
  }
  return { kept, dropped };
}

function summaryBlock(summary: {
  summary_text: string;
  decisions: string[];
  rejected: string[];
  open_threads: string[];
}) {
  const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
  return `<conversation_summary>
${summary.summary_text}
Decisions:
${list(summary.decisions)}
Rejected:
${list(summary.rejected)}
Open threads:
${list(summary.open_threads)}
</conversation_summary>`;
}

interface PreparedTurn {
  readonly userMessage: MessageRecord;
  readonly assistantId: string;
  readonly reservation: Reservation;
  readonly input: SongInput;
  readonly context: SongContext;
  readonly request: AiRequest;
  readonly notices: EventOf<"notice">[];
  readonly historyCount: number;
  readonly historyTokens: number;
}

export function createChatService(deps: {
  core: CoreServices;
  claude: Claude;
  budget: Budget;
  chat: ChatRepository;
  suggestions: SuggestionsRepository;
  loadSong: (userId: string, songId: string) => Promise<SongInput>;
}) {
  const { core, claude, budget, chat, suggestions, loadSong } = deps;
  const songs = songsModule(core);
  const running = new Map<string, AbortController>();

  function selectionIn(input: SongInput, selection: ChatSendRequest["selection"]) {
    if (selection === undefined) {
      return null;
    }
    const section = input.draft.sections.find((candidate) => candidate.id === selection.section_id);
    const ids = new Set(section?.bars.map((bar) => bar.id));
    return selection.bar_ids.every((id) => ids.has(id)) ? selection : null;
  }

  async function recentOutcomes(userId: string, songId: string): Promise<string[]> {
    const decided = await suggestions.decidedPage(userId, songId, null, RECENT_OUTCOMES);
    return decided.map((record) => {
      const reason =
        record.reject_reason === null ? "" : ` (${record.reject_reason.replace("_", " ")})`;
      return `${record.kind} ${record.status}${reason}`;
    });
  }

  // Everything before the Claude call: song, history, context, budget and the song's one reply slot.
  async function prepare(
    userId: string,
    songId: string,
    input: SongInput,
    turn: { text: string; selection: ChatMessage["selection"]; existing: MessageRecord | null },
    supersede: string | null,
  ): Promise<PreparedTurn> {
    if (!claude.available) {
      throw new AppError("ai_unavailable", "AI isn't set up on this server. Writing still works.");
    }
    const now = core.clock.now();
    const summary = await chat.latestSummary(userId, songId);
    const history = await chat.replayable(userId, songId, summary?.covers_until_id ?? null);
    const before =
      turn.existing === null
        ? history
        : history.filter((message) => message.id < (turn.existing?.id ?? ""));
    const notices: EventOf<"notice">[] = [];
    let turns = replayMessages(before);
    if (summary === null) {
      const fit = trimmed(turns);
      turns = fit.kept;
      if (fit.dropped) {
        notices.push({
          code: "history_trimmed",
          detail: "The oldest messages were left out to fit.",
        });
      }
    } else {
      notices.push({ code: "summary_used", detail: "Earlier messages are carried as a summary." });
    }
    const context = buildSongContext({
      artist: input.artist,
      song: {
        title: input.song.title,
        status: input.song.status,
        brief: input.song.brief,
        beat: input.song.beat,
      },
      draft: input.draft,
      analysis: input.analysis,
      selection: turn.selection,
      recent_outcomes: await recentOutcomes(userId, songId),
    });
    const latest = `${context.text}\n\n<artist_message>\n${turn.text.replaceAll("<", "‹").replaceAll(">", "›")}\n</artist_message>`;
    const messages: MessageParam[] = turns.map((entry, index) =>
      index === turns.length - 1
        ? {
            role: entry.role,
            content: [{ type: "text", text: entry.text, cache_control: { type: "ephemeral" } }],
          }
        : { role: entry.role, content: entry.text },
    );
    messages.push({ role: "user", content: latest });
    const system = [CHAT_SYSTEM, ...(summary === null ? [] : [summaryBlock(summary)])];
    const request: AiRequest = {
      max_tokens: CHAT_SPEC.max_tokens,
      system: systemBlocks(system),
      messages,
      tools: TOOLS,
      thinking: { type: "adaptive" },
      output_config: { effort: CHAT_SPEC.effort },
      metadata: { user_id: hashedUser(userId) },
    };
    const inputCharacters =
      BASE_SYSTEM.length + system.join("").length + JSON.stringify(messages).length;
    const calls = MAX_TOOL_CALLS + 1;
    const reservation = await budget.reserve(
      userId,
      maxCostMicroUsd(claude.model, inputCharacters * calls, CHAT_SPEC.max_tokens * calls),
      now,
    );
    const userMessageId = turn.existing?.id ?? chat.newId();
    let assistantId: string;
    try {
      assistantId = await chat.claimReply(userId, songId, userMessageId, claude.model, now);
    } catch (error) {
      await budget.release(reservation);
      if (error instanceof GenerationInProgressError) {
        throw new ConflictError(
          "generation_in_progress",
          "A reply is still being written for this song. Wait for it or stop it first.",
        );
      }
      throw error;
    }
    if (supersede !== null) {
      await chat.supersede(supersede, now);
    }
    const userMessage =
      turn.existing ??
      (await chat.insertUser(userId, songId, userMessageId, turn.text, turn.selection, now));
    return {
      userMessage,
      assistantId,
      reservation,
      input,
      context,
      request,
      notices,
      historyCount: before.length + 2,
      historyTokens:
        before.reduce((sum, message) => sum + tokensOf(message.text), 0) + tokensOf(turn.text),
    };
  }

  async function propose(
    userId: string,
    songId: string,
    prepared: PreparedTurn,
    block: { id: string; input: unknown },
    sink: StreamSink,
    stored: string[],
  ): Promise<ToolResult> {
    const fail = (content: string): ToolResult => ({
      type: "tool_result",
      tool_use_id: block.id,
      content,
      is_error: true,
    });
    if (stored.length >= Math.min(MAX_TOOL_CALLS, MESSAGE_SUGGESTIONS_MAX)) {
      return fail("Three proposals per reply is the limit. Finish the reply in text.");
    }
    const parsed = proposeLyricsInput.safeParse(block.input);
    if (!parsed.success) {
      return fail("The proposal didn't match the tool's schema. Check kind, refs and directions.");
    }
    const { input } = prepared;
    const resolved = resolveProposal(parsed.data, input.draft, prepared.context.refs);
    if ("error" in resolved) {
      return fail(resolved.error);
    }
    const contract = input.engine.rhymeContract(input.analysis, resolved.contract);
    const flagged: string[] = [];
    const directions: Direction[] = parsed.data.directions.map((direction, index) => {
      const verified = verifyLines(
        input.engine,
        contract,
        direction.lines,
        input.analysis.language_mix,
      );
      if (!verified.passed) {
        flagged.push(`direction ${String(index + 1)} (${verified.flags.join(", ") || "rhyme"})`);
      }
      return {
        index,
        label: direction.label,
        lines: direction.lines,
        title: null,
        concept: null,
        structure: null,
        explanation: direction.explanation,
        checks: verified.checks,
        flags: verified.flags,
      };
    });
    const record = await suggestions.insert(userId, songId, {
      kind: parsed.data.kind,
      source: "chat",
      chat_message_id: prepared.assistantId,
      parent_id: null,
      target: resolved.target,
      original: resolved.original,
      base_revision: input.revision,
      options: null,
      directions,
      report: null,
      status: "pending",
      model: claude.model,
      engine_version: input.engine.version,
      repair_rounds: 0,
      usage: null,
      cost_micro_usd: 0,
      now: core.clock.now(),
    });
    stored.push(record.id);
    sink.send("suggestion", { suggestion: toSuggestionDto(record, input.draft) });
    if (flagged.length > 0) {
      sink.send("notice", {
        code: "rhyme_flagged",
        detail: `The rhyme check flagged ${flagged.join("; ")}.`,
      });
      return {
        type: "tool_result",
        tool_use_id: block.id,
        content: `Stored as a suggestion card. The rhyme check flagged ${flagged.join("; ")}; mention it briefly.`,
      };
    }
    return {
      type: "tool_result",
      tool_use_id: block.id,
      content: "Stored as a suggestion card the artist can accept.",
    };
  }

  async function maybeSummarise(
    userId: string,
    songId: string,
    prepared: PreparedTurn,
    assistantText: string,
  ) {
    const tokens = prepared.historyTokens + tokensOf(assistantText);
    if (prepared.historyCount <= SUMMARY_AFTER_MESSAGES && tokens <= SUMMARY_AFTER_TOKENS) {
      return;
    }
    const summary = await chat.latestSummary(userId, songId);
    const replayable = await chat.replayable(userId, songId, summary?.covers_until_id ?? null);
    const upto = replayable.at(-(KEEP_AFTER_SUMMARY + 1));
    if (upto === undefined) {
      return;
    }
    await core.jobs.enqueue(
      "ai_chat_summary",
      { song_id: songId, upto_message_id: upto.id },
      userId,
      {
        dedupe_key: `ai_chat_summary:${songId}`,
      },
    );
  }

  // Streams one reply: text deltas, proposals as suggestions, then exactly one done or error.
  async function run(
    userId: string,
    songId: string,
    prepared: PreparedTurn,
    sink: StreamSink,
    requestId: string,
    closed: AbortSignal,
  ) {
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
    };
    closed.addEventListener("abort", abort, { once: true });
    running.set(songId, controller);
    sink.send("start", {
      user_message: toChatDto(prepared.userMessage),
      assistant_message_id: prepared.assistantId,
      model: claude.model,
      provider: claude.provider,
    });
    for (const notice of prepared.notices) {
      sink.send("notice", notice);
    }
    const ping = setInterval(() => {
      sink.comment("ping");
      chat.heartbeat(prepared.assistantId, core.clock.now()).catch((error: unknown) => {
        core.logger.warn({ err: error }, "chat heartbeat failed");
      });
    }, PING_MS);

    let text = "";
    let spend: Spend = NO_SPEND;
    let model: string = claude.model;
    let status: "complete" | "stopped" | "failed" | "refused" = "complete";
    let failure: unknown = null;
    const stored: string[] = [];
    const messages = [...prepared.request.messages];
    try {
      for (let round = 0; round <= MAX_TOOL_CALLS; round += 1) {
        const stream = claude.open(
          {
            ...prepared.request,
            messages,
            ...(stored.length >= MAX_TOOL_CALLS ? { tool_choice: { type: "none" } } : {}),
          },
          "chat",
          CHAT_SPEC.timeout_ms,
          controller.signal,
        );
        let roundText = "";
        stream.on("text", (delta) => {
          roundText += delta;
          sink.send("delta", { text: delta });
        });
        stream.on("streamEvent", (event) => {
          if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
            sink.send("drafting", { kind: DRAFTING_KIND });
          }
        });
        let final: AiMessage;
        try {
          final = await stream.finalMessage();
        } catch (error) {
          text += roundText;
          if (controller.signal.aborted) {
            const partial = stream.currentMessage;
            if (partial !== undefined) {
              const output = Math.max(partial.usage.output_tokens, tokensOf(roundText));
              spend = {
                ...spend,
                micro_usd:
                  spend.micro_usd +
                  actualCost({ ...partial, usage: { ...partial.usage, output_tokens: output } })
                    .micro_usd,
              };
            }
            status = "stopped";
            break;
          }
          throw toAiError(error);
        }
        text += roundText;
        const cost = actualCost(final);
        spend = {
          micro_usd: spend.micro_usd + cost.micro_usd,
          usage: {
            input: spend.usage.input + cost.usage.input,
            output: spend.usage.output + cost.usage.output,
            cache_read: spend.usage.cache_read + cost.usage.cache_read,
            cache_write: spend.usage.cache_write + cost.usage.cache_write,
          },
        };
        model = final.model;
        if (final.stop_reason === "refusal") {
          status = "refused";
          break;
        }
        const calls = final.content.flatMap((block) =>
          block.type === "tool_use" && block.name === PROPOSE_TOOL ? [block] : [],
        );
        if (final.stop_reason !== "tool_use" || calls.length === 0) {
          break;
        }
        const results: ToolResult[] = [];
        for (const call of calls) {
          results.push(await propose(userId, songId, prepared, call, sink, stored));
        }
        messages.push(
          { role: "assistant", content: final.content },
          { role: "user", content: results },
        );
        if (text !== "" && !text.endsWith("\n")) {
          text += "\n\n";
        }
      }
    } catch (error) {
      status = "failed";
      failure = error;
    } finally {
      clearInterval(ping);
      closed.removeEventListener("abort", abort);
      if (running.get(songId) === controller) {
        running.delete(songId);
      }
    }

    const problem = failure === null ? null : toProblem(failure, requestId);
    if (problem !== null && problem.status >= 500 && problem.body.code === "internal_error") {
      core.logger.error({ err: failure, song_id: songId }, "chat reply failed");
    }
    const errorCode = status === "refused" ? "ai_refused" : (problem?.body.code ?? null);
    if (status === "refused") {
      await chat.exclude(prepared.userMessage.id);
    }
    const now = core.clock.now();
    const finished = await chat.finish(userId, songId, prepared.assistantId, {
      text: text.trim(),
      status,
      model,
      error_code: errorCode,
      suggestion_ids: stored,
      usage: spend.usage,
      cost_micro_usd: spend.micro_usd,
      prompt_version: PROMPT_VERSION,
      now,
    });
    await budget.settle(prepared.reservation, "chat", spend.micro_usd);
    const assistant = finished === null ? null : toChatDto(finished);

    if (status === "refused" || problem !== null) {
      const refusal = toProblem(
        new AppError(
          "ai_refused",
          "I can't write that one. Rephrase it and I'll try a different angle.",
        ),
        requestId,
      );
      const body = (problem ?? refusal).body;
      sink.send("error", { ...body, code: streamCode(body.code), assistant_message: assistant });
      return;
    }
    const usage = await budget.state(userId, now);
    if (usage.used_pct >= BUDGET_LOW_PCT) {
      sink.send("notice", {
        code: "budget_low",
        detail: `${String(usage.used_pct)}% of today's AI budget is used.`,
      });
    }
    if (assistant !== null) {
      sink.send("done", {
        assistant_message: assistant,
        budget: { used_pct: usage.used_pct, resets_at: usage.resets_at },
      });
    }
    if (status === "complete") {
      await maybeSummarise(userId, songId, prepared, text);
    }
  }

  return {
    async send(userId: string, songId: string, request: ChatSendRequest) {
      const input = await loadSong(userId, songId);
      const prepared = await prepare(
        userId,
        songId,
        input,
        { text: request.text, selection: selectionIn(input, request.selection), existing: null },
        null,
      );
      return (sink: StreamSink, requestId: string, closed: AbortSignal) =>
        run(userId, songId, prepared, sink, requestId, closed);
    },

    async retry(userId: string, songId: string, request: ChatRetryRequest) {
      const input = await loadSong(userId, songId);
      const target = await chat.find(userId, songId, request.message_id);
      if (target?.role !== "assistant" || target.status === "superseded") {
        throw new NotFoundError();
      }
      const latest = await chat.latestAssistant(userId, songId);
      if (latest?.id !== target.id) {
        throw new ConflictError("not_latest_message", "Only the latest reply can be retried.");
      }
      if (target.status === "streaming") {
        throw new ConflictError(
          "generation_in_progress",
          "This reply is still being written. Stop it first.",
        );
      }
      if (target.status === "refused") {
        throw new ConflictError(
          "not_retryable",
          "A declined message can't be retried. Rephrase it instead.",
        );
      }
      const userMessage =
        target.reply_to === null ? null : await chat.find(userId, songId, target.reply_to);
      if (userMessage === null) {
        throw new ConflictError(
          "not_retryable",
          "This reply has no message to answer. Send a new one.",
        );
      }
      const prepared = await prepare(
        userId,
        songId,
        input,
        {
          text: userMessage.text,
          selection: selectionIn(input, userMessage.selection ?? undefined),
          existing: userMessage,
        },
        target.id,
      );
      return (sink: StreamSink, requestId: string, closed: AbortSignal) =>
        run(userId, songId, prepared, sink, requestId, closed);
    },

    async stop(userId: string, songId: string): Promise<void> {
      await songs.getSongForOwner(userId, songId);
      running.get(songId)?.abort();
    },

    async list(
      userId: string,
      songId: string,
      query: { limit: number; cursor?: string | undefined },
    ): Promise<ChatMessagePage> {
      await songs.getSongForOwner(userId, songId);
      const rows = await chat.page(userId, songId, query.limit + 1, decodeCursor(query.cursor));
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map(toChatDto),
        next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      };
    },

    async clear(userId: string, songId: string): Promise<void> {
      await songs.getSongForOwner(userId, songId);
      if (await chat.isStreaming(userId, songId)) {
        throw new ConflictError(
          "generation_in_progress",
          "A reply is still being written. Stop it first.",
        );
      }
      await chat.clear(userId, songId);
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
