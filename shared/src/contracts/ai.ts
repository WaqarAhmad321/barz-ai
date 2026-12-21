import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { objectId, pageOf, paginationQuery, problemDetails, timestamp } from "./common.js";
import { aiProvider } from "./health.js";
import { created, endpoint, eventStream, noContent, ok } from "./http.js";
import {
  barText,
  draft,
  DRAFT_BARS_PER_SECTION_MAX,
  DRAFT_SECTIONS_MAX,
  draftId,
  revision,
  sectionLabel,
  sectionType,
  songLanguage,
  songMood,
  songParams,
  songTitle,
} from "./songs.js";
import { lineText, multiLineText, uniqueArray } from "./text.js";

export const AI_TOOLS = [
  "rewrite",
  "punchline",
  "metaphor",
  "continue",
  "hook",
  "chorus",
  "bridge",
  "verse",
  "titles",
  "concept",
  "structure",
  "feedback",
  "flow_feedback",
] as const;
export const aiTool = z.enum(AI_TOOLS).meta({ id: "AiTool" });
export type AiTool = z.infer<typeof aiTool>;

export const SUGGESTION_KINDS = [...AI_TOOLS, "chat"] as const;
export const suggestionKind = z.enum(SUGGESTION_KINDS).meta({ id: "SuggestionKind" });
export type SuggestionKind = z.infer<typeof suggestionKind>;

export const SUGGESTION_SOURCES = ["tool", "chat", "feedback"] as const;
export const SUGGESTION_STATUSES = ["pending", "accepted", "edited", "rejected", "info"] as const;
export const suggestionStatus = z.enum(SUGGESTION_STATUSES).meta({ id: "SuggestionStatus" });
export type SuggestionStatus = z.infer<typeof suggestionStatus>;

export const REJECT_REASONS = ["not_my_style", "forced_rhyme", "meaning_changed", "other"] as const;
export const LANGUAGE_MIX_OPTIONS = ["match", "more_urdu", "more_english"] as const;
export const FLOW_PATTERNS = ["double_time", "half_time", "triplet"] as const;
export const RHYME_SCHEMES = ["AABB", "ABAB", "ABBA", "monorhyme"] as const;
export const RHYME_KINDS = ["identical", "perfect", "slant", "assonance", "weak", "none"] as const;
export const rhymeKind = z.enum(RHYME_KINDS).meta({ id: "RhymeKind" });
export const RHYME_FILTERS = ["all", "perfect", "slant", "multi"] as const;
export const SCRIPTS = ["latin", "urdu", "mixed", "none"] as const;
export const DIRECTION_FLAGS = [
  "not_a_rhyme",
  "identical_rhyme",
  "suffix_only",
  "rare_word",
  "syllable_drift",
  "flow_missed",
  "mix_drift",
  "script_mismatch",
] as const;
export const REPORT_ITEM_KINDS = [
  "rhyme",
  "scheme",
  "syllables",
  "pace",
  "flow",
  "repetition",
  "wordplay",
  "imagery",
  "clarity",
  "consistency",
  "other",
] as const;
export const RHYME_DIALECTS = ["pa"] as const;
export const TOOL_SCOPES = ["section", "song"] as const;

export const MESSAGE_ROLES = ["user", "assistant"] as const;
export const MESSAGE_STATUSES = [
  "complete",
  "streaming",
  "stopped",
  "failed",
  "refused",
  "interrupted",
] as const;
export const NOTICE_CODES = [
  "summary_used",
  "history_trimmed",
  "rhyme_flagged",
  "budget_low",
  "tool_input_truncated",
] as const;
export const STREAM_ERROR_CODES = [
  "ai_refused",
  "ai_unavailable",
  "ai_invalid_output",
  "ai_budget_exceeded",
  "ai_paused",
  "server_restarting",
  "not_found",
  "internal_error",
] as const;

export const CHAT_TEXT_MAX = 4000;
const ASSISTANT_TEXT_MAX = 16_000;
export const TARGET_BARS_MAX = 16;
export const MESSAGE_SUGGESTIONS_MAX = 6;
export const INSTRUCTION_MAX = 300;
export const DIRECTIONS_MAX = 4;
export const TITLE_DIRECTIONS_MIN = 3;
export const TITLE_DIRECTIONS_MAX = 8;
export const BAR_COUNT_MIN = 2;
export const BAR_COUNT_MAX = 16;
const SYLLABLES_PER_BEAT_MIN = 1;
const SYLLABLES_PER_BEAT_MAX = 6;
const SYLLABLES_PER_BEAT_STEP = 0.1;
const DIRECTION_LABEL_MAX = 60;
const EXPLANATION_MAX = 600;
const REPORT_SUMMARY_MAX = 1200;
const REPORT_ITEMS_MAX = 20;
const REPORT_ITEM_TEXT_MAX = 600;
const STORED_DIRECTIONS_MAX = 8;
const CONCEPT_FIELD_MAX = 400;
const STRUCTURE_NOTE_MAX = 200;
export const RHYME_QUERY_MAX = 40;
export const RHYME_COUNT_MIN = 5;
export const RHYME_COUNT_MAX = 30;
export const RHYME_COUNT_DEFAULT = 20;
export const RHYME_CHAIN_MAX = 4;
const DRAFTING_KIND_MAX = 32;
const NOTICE_DETAIL_MAX = 300;
const MODEL_NAME_MAX = 64;

export const LINE_TOOLS: ReadonlySet<AiTool> = new Set(["rewrite", "punchline", "metaphor"]);
const FLOW_TOOLS: ReadonlySet<AiTool> = new Set([
  "rewrite",
  "continue",
  "hook",
  "chorus",
  "bridge",
  "verse",
]);
export const SECTION_TOOLS: ReadonlySet<AiTool> = new Set(["continue", "flow_feedback"]);
export const TARGET_BAR_LIMITS: Partial<Record<AiTool, number>> = {
  rewrite: 8,
  punchline: 4,
  metaphor: 4,
};
const BAR_COUNT_RANGES: Partial<Record<AiTool, readonly [number, number]>> = {
  continue: [2, 8],
  hook: [2, 4],
  chorus: [4, 8],
  bridge: [2, 8],
  verse: [8, 16],
};
const CONTINUE_BAR_COUNTS: ReadonlySet<number> = new Set([2, 4, 8]);

const targetBarIds = uniqueArray(draftId, { min: 1, max: TARGET_BARS_MAX });

export const barSelection = z
  .strictObject({ section_id: draftId, bar_ids: targetBarIds })
  .meta({ id: "BarSelection" });

export const toolTarget = z
  .strictObject({
    section_id: draftId.optional(),
    bar_ids: targetBarIds.optional().meta({ description: "Contiguous bars of one section." }),
    insert_after_bar_id: draftId.optional(),
    scope: z.enum(TOOL_SCOPES).optional(),
  })
  .meta({ id: "ToolTarget" });
export type ToolTarget = z.infer<typeof toolTarget>;

export const targetFlow = z
  .strictObject({
    pattern: z.enum(FLOW_PATTERNS).optional(),
    syllables_per_beat: z
      .number()
      .min(SYLLABLES_PER_BEAT_MIN)
      .max(SYLLABLES_PER_BEAT_MAX)
      .multipleOf(SYLLABLES_PER_BEAT_STEP)
      .optional(),
    scheme: z.enum(RHYME_SCHEMES).optional(),
  })
  .meta({ id: "TargetFlow" });

export const toolOptions = z
  .strictObject({
    mood: songMood.optional().meta({ description: "Defaults to the brief's first mood." }),
    language_mix: z.enum(LANGUAGE_MIX_OPTIONS).default("match"),
    keep_end_rhyme: z.boolean().optional(),
    keep_syllables: z.boolean().optional(),
    flow: targetFlow.optional(),
    directions: z.number().int().min(1).max(TITLE_DIRECTIONS_MAX).optional().meta({
      description: "1–4 (default 3); titles 3–8 (default 6).",
    }),
    bar_count: z.number().int().min(BAR_COUNT_MIN).max(BAR_COUNT_MAX).optional(),
    instruction: lineText({ min: 1, max: INSTRUCTION_MAX }).optional(),
  })
  .meta({ id: "ToolOptions" });
export type ToolOptions = z.infer<typeof toolOptions>;

interface ToolRequestShape {
  tool: AiTool;
  target: ToolTarget;
  options: { directions?: number | undefined; bar_count?: number | undefined; flow?: unknown };
}

function issue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
  ctx.addIssue({ code: "custom", path, message });
}

function checkToolTarget({ tool, target }: ToolRequestShape, ctx: z.RefinementCtx): void {
  const barLimit = TARGET_BAR_LIMITS[tool];
  if (barLimit !== undefined) {
    if (target.section_id === undefined || target.bar_ids === undefined) {
      issue(ctx, ["target", "bar_ids"], "This tool needs a section and its bars.");
    } else if (target.bar_ids.length > barLimit) {
      issue(ctx, ["target", "bar_ids"], `At most ${barLimit} bars for ${tool}.`);
    }
  }
  if (SECTION_TOOLS.has(tool) && target.section_id === undefined) {
    issue(ctx, ["target", "section_id"], "This tool needs a section.");
  }
  if (tool === "feedback" && target.scope === "section" && target.section_id === undefined) {
    issue(ctx, ["target", "section_id"], "Section feedback needs a section.");
  }
  if (!LINE_TOOLS.has(tool) && target.bar_ids !== undefined) {
    issue(ctx, ["target", "bar_ids"], "This tool doesn't take bars.");
  }
}

function checkToolOptions({ tool, options }: ToolRequestShape, ctx: z.RefinementCtx): void {
  const { directions, bar_count } = options;
  if (directions !== undefined) {
    const [min, max] =
      tool === "titles" ? [TITLE_DIRECTIONS_MIN, TITLE_DIRECTIONS_MAX] : [1, DIRECTIONS_MAX];
    if (directions < min || directions > max) {
      issue(ctx, ["options", "directions"], `Must be ${min}–${max} for ${tool}.`);
    }
  }
  const range = BAR_COUNT_RANGES[tool];
  if (bar_count !== undefined && range !== undefined) {
    const fits =
      tool === "continue"
        ? CONTINUE_BAR_COUNTS.has(bar_count)
        : bar_count >= range[0] && bar_count <= range[1];
    if (!fits) {
      issue(
        ctx,
        ["options", "bar_count"],
        tool === "continue" ? "Must be 2, 4 or 8." : `Must be ${range[0]}–${range[1]}.`,
      );
    }
  }
  if (options.flow !== undefined && !FLOW_TOOLS.has(tool)) {
    issue(
      ctx,
      ["options", "flow"],
      "A target flow applies to rewrite, continue, hook, chorus and bridge.",
    );
  }
}

export const toolRunRequest = z
  .strictObject({
    tool: aiTool,
    target: toolTarget,
    options: toolOptions.default({ language_mix: "match" }),
    avoid_suggestion_id: objectId.optional(),
  })
  .superRefine((request, ctx) => {
    checkToolTarget(request, ctx);
    checkToolOptions(request, ctx);
  })
  .meta({ id: "ToolRunRequest" });
export type ToolRunRequest = z.infer<typeof toolRunRequest>;

const ratioPct = z.number().min(0).max(100);

export const languageMixMeasure = z
  .object({ en_pct: ratioPct, ru_pct: ratioPct, ur_pct: ratioPct })
  .meta({ id: "LanguageMixMeasure" });

export const rhymePair = z
  .object({
    line_index: z.number().int().min(0),
    word: z.string(),
    partner_word: z.string(),
    partner_bar_id: draftId.nullable(),
    partner_line_index: z.number().int().min(0).nullable(),
    kind: rhymeKind,
    score: z.number().min(0).max(1),
  })
  .meta({ id: "RhymePair" });

export const directionChecks = z
  .object({
    contract_met: z.boolean(),
    rhyme_pairs: z.array(rhymePair),
    syllables: z.array(
      z.object({
        line_index: z.number().int().min(0),
        count: z.number().int().min(0),
        original: z.number().int().min(0).nullable(),
      }),
    ),
    language_mix: languageMixMeasure.nullable(),
    script: z.enum(SCRIPTS),
    flow_target: z
      .object({
        syllables_per_beat_target: z.number().nullable(),
        syllables_per_beat_measured: z.array(z.number()),
        scheme_target: z.enum(RHYME_SCHEMES).nullable(),
        scheme_measured: z.string().nullable(),
        met: z.boolean(),
      })
      .nullable(),
  })
  .meta({ id: "DirectionChecks" });

const conceptField = multiLineText({ max: CONCEPT_FIELD_MAX });

export const concept = z
  .object({
    logline: conceptField,
    angle: conceptField,
    emotional_arc: conceptField,
    point_of_view: conceptField,
    imagery: conceptField,
  })
  .meta({ id: "Concept" });

export const structurePlan = z
  .object({
    sections: z
      .array(
        z.object({
          type: sectionType,
          label: sectionLabel,
          bar_count: z.number().int().min(0).max(DRAFT_BARS_PER_SECTION_MAX),
          energy_note: lineText({ max: STRUCTURE_NOTE_MAX }),
        }),
      )
      .max(DRAFT_SECTIONS_MAX),
  })
  .meta({ id: "StructurePlan" });

export const direction = z
  .object({
    index: z.number().int().min(0),
    label: lineText({ max: DIRECTION_LABEL_MAX }),
    lines: z.array(barText).max(TARGET_BARS_MAX).nullable(),
    title: songTitle.nullable(),
    concept: concept.nullable(),
    structure: structurePlan.nullable(),
    explanation: multiLineText({ max: EXPLANATION_MAX }),
    checks: directionChecks.nullable(),
    flags: z.array(z.enum(DIRECTION_FLAGS)),
  })
  .meta({ id: "Direction" });
export type Direction = z.infer<typeof direction>;

export const suggestionOriginal = z
  .object({
    bars: z
      .array(z.object({ bar_id: draftId, text: barText }))
      .max(TARGET_BARS_MAX)
      .nullable(),
    title: z.string().nullable(),
    brief: z
      .object({
        theme: z.string().nullable(),
        story: z.string().nullable(),
        notes: z.string().nullable(),
      })
      .nullable(),
  })
  .meta({ id: "SuggestionOriginal" });

export const feedbackReport = z
  .object({
    summary: multiLineText({ max: REPORT_SUMMARY_MAX }),
    items: z
      .array(
        z.object({
          kind: z.enum(REPORT_ITEM_KINDS),
          bar_ids: z.array(draftId).max(TARGET_BARS_MAX),
          text: multiLineText({ min: 1, max: REPORT_ITEM_TEXT_MAX }),
          child_suggestion_id: objectId.nullable(),
        }),
      )
      .max(REPORT_ITEMS_MAX),
  })
  .meta({ id: "FeedbackReport" });

export const WRITER_TOOLS: ReadonlySet<AiTool> = new Set(["verse", "hook", "chorus"]);
export const WRITER_DRAFTS = 3;
export const WRITER_STAGES = ["plan", "write", "judge", "rewrite", "timeout"] as const;
const WRITER_NOTE_MAX = 300;
const WRITER_PLAN_FIELD_MAX = 300;

const unitScore = z.number().min(0).max(1);

export const writerBarScore = z
  .object({
    bar: z.number().int().min(1).meta({ description: "1-based bar number in the draft." }),
    engine: unitScore,
    judge: unitScore.nullable(),
    note: z.string().max(WRITER_NOTE_MAX).nullable(),
  })
  .meta({ id: "WriterBarScore" });

export const writerLoopReport = z
  .object({
    plan: z
      .object({
        angle: z.string().max(WRITER_PLAN_FIELD_MAX),
        turn: z.string().max(WRITER_PLAN_FIELD_MAX),
        closing_image: z.string().max(WRITER_PLAN_FIELD_MAX),
      })
      .nullable(),
    drafts: z
      .array(
        z.object({
          direction_index: z.number().int().min(0),
          seed: z.string().max(WRITER_PLAN_FIELD_MAX),
          engine_score: unitScore,
          judge_score: unitScore.nullable(),
          total: unitScore,
          bars: z.array(writerBarScore).max(TARGET_BARS_MAX),
        }),
      )
      .max(WRITER_DRAFTS),
    winner: z.number().int().min(0).meta({ description: "Direction index of the winning draft." }),
    rewritten: z
      .array(
        z.object({
          bar: z.number().int().min(1),
          before: z.string(),
          after: z.string(),
          kept: z.boolean(),
        }),
      )
      .max(TARGET_BARS_MAX),
    judge_model: z.string().max(MODEL_NAME_MAX).nullable(),
    stages_failed: z.array(z.enum(WRITER_STAGES)),
  })
  .meta({
    id: "WriterLoopReport",
    description: "How a streamed verse, hook or chorus was planned, judged and rewritten.",
  });
export type WriterLoopReport = z.infer<typeof writerLoopReport>;

export const suggestion = z
  .object({
    id: objectId,
    song_id: objectId,
    kind: suggestionKind,
    source: z.enum(SUGGESTION_SOURCES),
    chat_message_id: objectId.nullable(),
    parent_id: objectId.nullable(),
    target: toolTarget,
    original: suggestionOriginal,
    base_revision: revision,
    options: toolOptions.nullable(),
    directions: z.array(direction).max(STORED_DIRECTIONS_MAX),
    report: feedbackReport.nullable(),
    status: suggestionStatus,
    chosen_direction: z.number().int().min(0).nullable(),
    final_lines: z.array(barText).max(TARGET_BARS_MAX).nullable(),
    reject_reason: z.enum(REJECT_REASONS).nullable(),
    applied_revision: revision.nullable(),
    decided_at: timestamp.nullable(),
    is_stale: z
      .boolean()
      .meta({ description: "The target's text changed since the suggestion was made." }),
    model: z.string().max(MODEL_NAME_MAX),
    engine_version: z.string(),
    writer_loop: writerLoopReport.nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Suggestion" });
export type Suggestion = z.infer<typeof suggestion>;

export const suggestionPage = pageOf(suggestion).meta({ id: "SuggestionPage" });
export type SuggestionPage = z.infer<typeof suggestionPage>;

export const suggestionListQuery = paginationQuery.extend({
  status: suggestionStatus.optional(),
  kind: suggestionKind.optional(),
});

export const suggestionParams = z.object({ song_id: objectId, suggestion_id: objectId });

export const acceptRequest = z
  .strictObject({
    direction_index: z
      .number()
      .int()
      .min(0)
      .max(STORED_DIRECTIONS_MAX - 1),
    edited_lines: z.array(barText).min(1).max(TARGET_BARS_MAX).optional(),
    expected_revision: revision,
  })
  .meta({ id: "AcceptRequest" });
export type AcceptRequest = z.infer<typeof acceptRequest>;

export const acceptResult = z.object({ suggestion, draft, revision }).meta({ id: "AcceptResult" });
export type AcceptResult = z.infer<typeof acceptResult>;

export const rejectRequest = z
  .strictObject({ reason: z.enum(REJECT_REASONS).optional() })
  .meta({ id: "RejectRequest" });
export type RejectRequest = z.infer<typeof rejectRequest>;

export const chatMessage = z
  .object({
    id: objectId,
    role: z.enum(MESSAGE_ROLES),
    text: z.string().max(ASSISTANT_TEXT_MAX),
    status: z.enum(MESSAGE_STATUSES),
    reply_to: objectId.nullable(),
    selection: barSelection.nullable(),
    suggestion_ids: z.array(objectId).max(MESSAGE_SUGGESTIONS_MAX),
    model: z.string().max(MODEL_NAME_MAX).nullable(),
    error_code: z.string().nullable(),
    created_at: timestamp,
  })
  .meta({ id: "ChatMessage" });
export type ChatMessage = z.infer<typeof chatMessage>;

export const chatMessagePage = pageOf(chatMessage).meta({ id: "ChatMessagePage" });
export type ChatMessagePage = z.infer<typeof chatMessagePage>;

export const chatSendRequest = z
  .strictObject({
    text: multiLineText({ min: 1, max: CHAT_TEXT_MAX }),
    selection: barSelection.optional(),
  })
  .meta({ id: "ChatSendRequest" });
export type ChatSendRequest = z.infer<typeof chatSendRequest>;

export const chatRetryRequest = z
  .strictObject({ message_id: objectId })
  .meta({ id: "ChatRetryRequest" });
export type ChatRetryRequest = z.infer<typeof chatRetryRequest>;

export const budgetState = z
  .object({ used_pct: ratioPct, resets_at: timestamp })
  .meta({ id: "BudgetState" });

export const SSE_EVENTS = [
  "start",
  "delta",
  "drafting",
  "suggestion",
  "notice",
  "done",
  "error",
] as const;

const sseId = z
  .number()
  .int()
  .min(0)
  .meta({ description: "The SSE `id:` field, incrementing per stream." });

export const streamErrorData = problemDetails
  .extend({ code: z.enum(STREAM_ERROR_CODES), assistant_message: chatMessage.nullable() })
  .meta({ id: "ChatStreamError" });

export const chatStreamEvent = z
  .discriminatedUnion("event", [
    z.object({
      event: z.literal("start"),
      id: sseId,
      data: z.object({
        user_message: chatMessage,
        assistant_message_id: objectId,
        model: z.string().max(MODEL_NAME_MAX),
        provider: aiProvider,
      }),
    }),
    z.object({ event: z.literal("delta"), id: sseId, data: z.object({ text: z.string().min(1) }) }),
    z.object({
      event: z.literal("drafting"),
      id: sseId,
      data: z.object({ kind: z.string().max(DRAFTING_KIND_MAX) }),
    }),
    z.object({ event: z.literal("suggestion"), id: sseId, data: z.object({ suggestion }) }),
    z.object({
      event: z.literal("notice"),
      id: sseId,
      data: z.object({ code: z.enum(NOTICE_CODES), detail: z.string().max(NOTICE_DETAIL_MAX) }),
    }),
    z.object({
      event: z.literal("done"),
      id: sseId,
      data: z.object({ assistant_message: chatMessage, budget: budgetState }),
    }),
    z.object({ event: z.literal("error"), id: sseId, data: streamErrorData }),
  ])
  .meta({
    id: "ChatStreamEvent",
    description:
      "One SSE frame (`event:` name, `id:`, JSON `data:`). Order: `start`, any `delta`/`drafting`/`suggestion`/`notice`, then one `done` or `error`. A `: ping` comment every 15 s.",
  });
export type ChatStreamEvent = z.infer<typeof chatStreamEvent>;

export const writerStreamErrorData = problemDetails
  .extend({ code: z.enum(STREAM_ERROR_CODES) })
  .meta({ id: "WriterStreamError" });

export const writerStreamEvent = z
  .discriminatedUnion("event", [
    z.object({ event: z.literal("planning"), id: sseId, data: z.object({}) }),
    z.object({
      event: z.literal("writing"),
      id: sseId,
      data: z.object({
        done: z.number().int().min(0).max(WRITER_DRAFTS),
        total: z.number().int().min(1).max(WRITER_DRAFTS),
      }),
    }),
    z.object({ event: z.literal("judging"), id: sseId, data: z.object({}) }),
    z.object({
      event: z.literal("rewriting"),
      id: sseId,
      data: z.object({ bars: z.array(z.number().int().min(1)).max(TARGET_BARS_MAX) }),
    }),
    z.object({ event: z.literal("done"), id: sseId, data: z.object({ suggestion }) }),
    z.object({ event: z.literal("error"), id: sseId, data: writerStreamErrorData }),
  ])
  .meta({
    id: "WriterStreamEvent",
    description:
      "One SSE frame of a streamed verse, hook or chorus (`Accept: text/event-stream`). Order: `planning`, `writing` (0 to 3 done), `judging`, `rewriting`, then one `done` or `error`; a skipped stage sends no event. A `: ping` comment every 15 s.",
  });
export type WriterStreamEvent = z.infer<typeof writerStreamEvent>;

export const rhymeRequest = z
  .strictObject({
    query: lineText({ min: 1, max: RHYME_QUERY_MAX }),
    song_id: objectId.optional().meta({ description: "Uses the song's mood and language mix." }),
    filter: z.enum(RHYME_FILTERS).default("all"),
    languages: uniqueArray(songLanguage, { min: 1, max: 4 }).optional(),
    count: z.number().int().min(RHYME_COUNT_MIN).max(RHYME_COUNT_MAX).default(RHYME_COUNT_DEFAULT),
  })
  .meta({ id: "RhymeRequest" });
export type RhymeRequest = z.infer<typeof rhymeRequest>;

export const rhymeCandidate = z
  .object({
    text: lineText({ min: 1, max: RHYME_QUERY_MAX }),
    lang: z.enum(["ru", "en", "ur", "mixed"]),
    dialect: z
      .enum(RHYME_DIALECTS)
      .nullable()
      .meta({ description: "`pa` for Punjabi, a dialect of Roman Urdu." }),
    kind: rhymeKind,
    score: z.number().min(0).max(1),
    chain: z
      .number()
      .int()
      .min(1)
      .max(RHYME_CHAIN_MAX)
      .meta({ description: "Matching syllables from the end." }),
    syllables: z.number().int().min(0),
  })
  .meta({ id: "RhymeCandidate" });

export const rhymeResult = z
  .object({ items: z.array(rhymeCandidate).max(RHYME_COUNT_MAX) })
  .meta({ id: "RhymeResult", description: "Engine-verified, best first; nothing below slant." });
export type RhymeResult = z.infer<typeof rhymeResult>;

export const aiUsage = z
  .object({
    available: z.boolean(),
    provider: aiProvider,
    used_pct: ratioPct,
    resets_at: timestamp,
    paused: z.boolean(),
  })
  .meta({ id: "AiUsage" });
export type AiUsage = z.infer<typeof aiUsage>;

export const aiChatSummaryJobPayload = z.strictObject({
  song_id: objectId,
  upto_message_id: objectId,
});
export type AiChatSummaryJobPayload = z.infer<typeof aiChatSummaryJobPayload>;

export const deliveryFeedbackJobPayload = z.strictObject({ analysis_id: objectId });
export type DeliveryFeedbackJobPayload = z.infer<typeof deliveryFeedbackJobPayload>;

const BODY_LIMIT_NOTE = "The body limit for AI routes is 32 KB.";
const CLAUDE_ERRORS = {
  429: ["ai_budget_exceeded"],
  503: ["ai_unavailable", "ai_paused"],
} as const;
const CLAUDE_NOTES = {
  413: BODY_LIMIT_NOTE,
  429: "`ai_budget_exceeded` carries `Retry-After` until 00:00 UTC.",
};

export const aiEndpoints: RouteConfig[] = [
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/chat/messages",
    operationId: "sendChatMessage",
    summary: "Send a message and stream the reply",
    description:
      "Errors found before the stream opens are normal problem responses; later ones are an `error` event.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: chatSendRequest },
    success: { 200: eventStream("The reply as Server-Sent Events.", chatStreamEvent) },
    errors: { 409: ["generation_in_progress"], ...CLAUDE_ERRORS },
    error_notes: CLAUDE_NOTES,
  }),
  endpoint({
    module: "ai",
    method: "get",
    path: "/songs/{song_id}/chat/messages",
    operationId: "listChatMessages",
    summary: "Conversation history, newest first",
    description: "Superseded replies are not listed.",
    access: "verified",
    params: songParams,
    query: paginationQuery,
    success: { 200: ok("A page of messages.", chatMessagePage) },
  }),
  endpoint({
    module: "ai",
    method: "delete",
    path: "/songs/{song_id}/chat/messages",
    operationId: "clearChat",
    summary: "Clear the conversation",
    description: "Removes the messages and their summary; suggestions stay in history.",
    access: "verified",
    params: songParams,
    success: { 204: noContent("The conversation is cleared.") },
    errors: { 409: ["generation_in_progress"] },
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/chat/retry",
    operationId: "retryChatReply",
    summary: "Regenerate the latest reply, streamed",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: chatRetryRequest },
    success: { 200: eventStream("The new reply as Server-Sent Events.", chatStreamEvent) },
    errors: {
      409: ["not_latest_message", "not_retryable", "generation_in_progress"],
      ...CLAUDE_ERRORS,
    },
    error_notes: CLAUDE_NOTES,
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/chat/stop",
    operationId: "stopChatReply",
    summary: "Stop the running reply",
    description:
      "The stream ends with `done` (status `stopped`); with nothing running it changes nothing.",
    access: "verified",
    params: songParams,
    success: { 204: noContent("Stopped, or nothing was running.") },
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/suggestions",
    operationId: "runTool",
    summary: "Run a bar tool",
    description:
      "Reads the stored draft, so flush the autosave first. Creative tools return 1 to the requested number of directions. For `verse`, `hook` and `chorus`, `Accept: text/event-stream` runs the writer loop (plan, three drafts, judge, rewrite) and streams its stages; the final `done` event carries the suggestion.",
    access: "verified",
    params: songParams,
    body: { kind: "json", schema: toolRunRequest },
    success: {
      201: created("The suggestion.", suggestion),
      200: eventStream(
        "The writer loop's stages as Server-Sent Events (verse, hook and chorus with `Accept: text/event-stream`).",
        writerStreamEvent,
      ),
    },
    errors: {
      409: ["target_not_found"],
      422: ["ai_refused"],
      502: ["ai_invalid_output"],
      ...CLAUDE_ERRORS,
    },
    error_notes: CLAUDE_NOTES,
  }),
  endpoint({
    module: "ai",
    method: "get",
    path: "/songs/{song_id}/suggestions",
    operationId: "listSuggestions",
    summary: "List suggestions",
    access: "verified",
    params: songParams,
    query: suggestionListQuery,
    success: { 200: ok("A page of suggestions, newest first.", suggestionPage) },
  }),
  endpoint({
    module: "ai",
    method: "get",
    path: "/songs/{song_id}/suggestions/{suggestion_id}",
    operationId: "getSuggestion",
    summary: "One suggestion with its original and `is_stale`",
    access: "verified",
    params: suggestionParams,
    success: { 200: ok("The suggestion.", suggestion) },
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/suggestions/{suggestion_id}/accept",
    operationId: "acceptSuggestion",
    summary: "Accept a direction, optionally edited",
    description:
      "Applies the change through songs in one transaction, after an `ai_accept` version of the draft.",
    access: "verified",
    params: suggestionParams,
    body: { kind: "json", schema: acceptRequest },
    success: { 200: ok("The decided suggestion and the new draft.", acceptResult) },
    errors: {
      409: [
        "revision_conflict",
        "draft_target_changed",
        "draft_limit_reached",
        "suggestion_resolved",
      ],
    },
    problem_extensions: { 409: { current: z.object({ revision }).optional() } },
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/songs/{song_id}/suggestions/{suggestion_id}/reject",
    operationId: "rejectSuggestion",
    summary: "Reject a suggestion",
    description: "Rejecting a rejected suggestion answers 200.",
    access: "verified",
    params: suggestionParams,
    body: { kind: "json", schema: rejectRequest },
    success: { 200: ok("The rejected suggestion.", suggestion) },
    errors: { 409: ["suggestion_resolved"] },
  }),
  endpoint({
    module: "ai",
    method: "post",
    path: "/ai/rhymes",
    operationId: "findAiRhymes",
    summary: "Phrase rhymes for a word or phrase",
    access: "verified",
    body: { kind: "json", schema: rhymeRequest },
    success: { 200: ok("Engine-verified candidates.", rhymeResult) },
    errors: {
      404: ["not_found"],
      422: ["ai_refused"],
      502: ["ai_invalid_output"],
      ...CLAUDE_ERRORS,
    },
    error_notes: { ...CLAUDE_NOTES, 404: "`not_found`: `song_id` isn't the artist's." },
  }),
  endpoint({
    module: "ai",
    method: "get",
    path: "/ai/usage",
    operationId: "getAiUsage",
    summary: "Today's budget and pause state",
    access: "verified",
    success: { 200: ok("The artist's AI budget.", aiUsage) },
  }),
];
