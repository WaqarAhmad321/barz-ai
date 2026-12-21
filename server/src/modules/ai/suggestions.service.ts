import {
  LINE_TOOLS,
  type AcceptRequest,
  type AcceptResult,
  type AiTool,
  type Direction,
  type Draft,
  type RejectRequest,
  type Section,
  type Suggestion,
  type SuggestionKind,
  type SuggestionPage,
  type SuggestionStatus,
  type ToolRunRequest,
  type ToolTarget,
} from "@barz/shared";
import type { ContractTarget, RhymeContract } from "@barz/shared/engine";
import type { z } from "zod";
import type { CoreServices } from "../../app.js";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { songsModule, type SuggestionChange } from "../songs/index.js";
import type { Claude, Spend } from "./claude.js";
import { buildSongContext, type RefMap } from "./prompts/context.js";
import {
  conceptOutput,
  feedbackOutput,
  linesOutput,
  structureOutput,
  titlesOutput,
  type LinesOutput,
} from "./prompts/schemas.js";
import { TOOL_SPECS, taskText } from "./prompts/tools.js";
import type { SongInput } from "./song-input.js";
import type { WriterLoop, WriterRun } from "./writer/loop.js";
import type {
  NewSuggestion,
  ReportItem,
  SuggestionOriginal,
  SuggestionRecord,
  SuggestionsRepository,
} from "./suggestions.repository.js";
import { encodeCursor, decodeCursor } from "./cursor.js";
import {
  NEW_SECTION_RHYMED_SHARE,
  VERSE_RHYMED_SHARE,
  repairNotes,
  verifyLines,
  type VerifiedLines,
} from "./verify.js";

const NEW_SECTION_TOOLS: ReadonlySet<AiTool> = new Set(["hook", "chorus", "bridge", "verse"]);
const DEFAULT_BAR_COUNTS: Partial<Record<AiTool, number>> = {
  continue: 4,
  hook: 4,
  chorus: 8,
  bridge: 4,
  verse: 16,
};

function targetNotFound(): ConflictError {
  return new ConflictError(
    "target_not_found",
    "Those bars aren't in the saved draft any more. Save, select them again and retry.",
  );
}

function sectionOf(draft: Draft, sectionId: string | undefined): Section | null {
  return draft.sections.find((section) => section.id === sectionId) ?? null;
}

// The target must exist in the stored draft, and bars must be contiguous in one section.
function resolveTarget(
  request: ToolRunRequest,
  draft: Draft,
): { target: ToolTarget; section: Section | null } {
  const { tool, target } = request;
  if (LINE_TOOLS.has(tool)) {
    const section = sectionOf(draft, target.section_id);
    const ids = target.bar_ids ?? [];
    const start = section?.bars.findIndex((bar) => bar.id === ids[0]) ?? -1;
    const run = section?.bars.slice(start, start + ids.length).map((bar) => bar.id) ?? [];
    if (section === null || start < 0 || run.join("|") !== ids.join("|")) {
      throw targetNotFound();
    }
    return { target, section };
  }
  if (
    tool === "continue" ||
    tool === "flow_feedback" ||
    (tool === "feedback" && target.scope === "section")
  ) {
    const section = sectionOf(draft, target.section_id);
    if (section === null) {
      throw targetNotFound();
    }
    if (tool === "continue") {
      const after = target.insert_after_bar_id ?? section.bars.at(-1)?.id;
      if (after !== undefined && !section.bars.some((bar) => bar.id === after)) {
        throw targetNotFound();
      }
      return {
        target: { ...target, ...(after === undefined ? {} : { insert_after_bar_id: after }) },
        section,
      };
    }
    return { target, section };
  }
  if (target.section_id !== undefined && sectionOf(draft, target.section_id) === null) {
    throw targetNotFound();
  }
  return { target, section: sectionOf(draft, target.section_id) };
}

function contractTarget(
  request: ToolRunRequest,
  target: ToolTarget,
  barCount: number | null,
): ContractTarget | null {
  const { tool, options } = request;
  const flow =
    options.flow === undefined
      ? {}
      : {
          flow: {
            ...(options.flow.syllables_per_beat === undefined
              ? {}
              : { syllables_per_beat: options.flow.syllables_per_beat }),
            ...(options.flow.scheme === undefined ? {} : { scheme: options.flow.scheme }),
          },
        };
  if (LINE_TOOLS.has(tool) && target.section_id !== undefined && target.bar_ids !== undefined) {
    return {
      kind: "replace",
      section_id: target.section_id,
      bar_ids: target.bar_ids,
      keep_end_rhyme: options.keep_end_rhyme ?? true,
      keep_syllables: options.keep_syllables ?? true,
      ...flow,
    };
  }
  if (tool === "continue" && target.section_id !== undefined) {
    return {
      kind: "insert",
      section_id: target.section_id,
      after_bar_id: target.insert_after_bar_id ?? null,
      bar_count: barCount ?? 4,
      ...flow,
    };
  }
  if (NEW_SECTION_TOOLS.has(tool)) {
    return {
      kind: "new_section",
      section_type: tool,
      bar_count: barCount ?? 4,
      min_rhymed_share: tool === "verse" ? VERSE_RHYMED_SHARE : NEW_SECTION_RHYMED_SHARE,
      ...flow,
    };
  }
  return null;
}

function emptyDirection(index: number, label: string, explanation: string): Direction {
  return {
    index,
    label,
    lines: null,
    title: null,
    concept: null,
    structure: null,
    explanation,
    checks: null,
    flags: [],
  };
}

type Call = <Schema extends z.ZodType>(
  schema: Schema,
  repair?: { assistant: string; repair: string },
) => Promise<{ value: { output: z.output<Schema>; text: string; model: string }; spend: Spend }>;

async function creativeDirections(tool: "titles" | "concept" | "structure", call: Call) {
  if (tool === "titles") {
    const result = await call(titlesOutput);
    return {
      directions: result.value.output.directions.map((d, index) => ({
        ...emptyDirection(index, d.label, d.explanation),
        title: d.title,
      })),
      model: result.value.model,
      spend: result.spend,
    };
  }
  if (tool === "concept") {
    const result = await call(conceptOutput);
    return {
      directions: result.value.output.directions.map((d, index) => ({
        ...emptyDirection(index, d.label, d.explanation),
        concept: d.concept,
      })),
      model: result.value.model,
      spend: result.spend,
    };
  }
  const result = await call(structureOutput);
  return {
    directions: result.value.output.directions.map((d, index) => ({
      ...emptyDirection(index, d.label, d.explanation),
      structure: { sections: d.sections },
    })),
    model: result.value.model,
    spend: result.spend,
  };
}

export function isStale(record: SuggestionRecord, draft: Draft): boolean {
  if (record.original.bars === null) {
    return false;
  }
  const current = new Map(
    draft.sections.flatMap((section) => section.bars.map((bar) => [bar.id, bar.text] as const)),
  );
  return record.original.bars.some((bar) => current.get(bar.bar_id) !== bar.text);
}

export function toSuggestionDto(record: SuggestionRecord, draft: Draft | null): Suggestion {
  return {
    id: record.id,
    song_id: record.song_id,
    kind: record.kind,
    source: record.source,
    chat_message_id: record.chat_message_id,
    parent_id: record.parent_id,
    target: record.target,
    original: record.original,
    base_revision: record.base_revision,
    options: record.options,
    directions: record.directions,
    report: record.report,
    status: record.status,
    chosen_direction: record.chosen_direction,
    final_lines: record.final_lines,
    reject_reason: record.reject_reason,
    applied_revision: record.applied_revision,
    decided_at: record.decided_at?.toISOString() ?? null,
    is_stale: draft === null ? false : isStale(record, draft),
    model: record.model,
    engine_version: record.engine_version,
    writer_loop: record.writer_loop,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

// The change songs applies for a direction (or the artist's edited lines) of a suggestion.
export function changeFor(
  record: SuggestionRecord,
  direction: Direction,
  lines: readonly string[] | null,
): SuggestionChange {
  const { target } = record;
  const newBars = (lines ?? []).map((text) => ({ text }));
  if (direction.title !== null) {
    return { kind: "set_title", title: direction.title };
  }
  if (direction.concept !== null) {
    const { concept } = direction;
    return {
      kind: "update_brief",
      theme: concept.logline,
      story: concept.emotional_arc,
      notes_append: `Angle: ${concept.angle}\nPoint of view: ${concept.point_of_view}\nImagery: ${concept.imagery}`,
    };
  }
  if (direction.structure !== null) {
    return {
      kind: "insert_sections",
      after_section_id: null,
      sections: direction.structure.sections.map((section) => ({
        type: section.type,
        label: section.label,
        bars: [],
      })),
    };
  }
  if (
    target.bar_ids !== undefined &&
    target.section_id !== undefined &&
    record.original.bars !== null
  ) {
    return {
      kind: "replace_bars",
      section_id: target.section_id,
      bar_ids: target.bar_ids,
      original_texts: record.original.bars.map((bar) => bar.text),
      new_bars: newBars,
    };
  }
  if (
    target.section_id !== undefined &&
    record.kind !== "hook" &&
    record.kind !== "chorus" &&
    record.kind !== "bridge" &&
    record.kind !== "verse"
  ) {
    return {
      kind: "insert_bars",
      section_id: target.section_id,
      after_bar_id: target.insert_after_bar_id ?? null,
      new_bars: newBars,
    };
  }
  const type =
    record.kind === "hook" ||
    record.kind === "chorus" ||
    record.kind === "bridge" ||
    record.kind === "verse"
      ? record.kind
      : "hook";
  return {
    kind: "insert_sections",
    after_section_id: target.section_id ?? null,
    sections: [{ type, label: "", bars: newBars }],
  };
}

export function createSuggestionsService(deps: {
  core: CoreServices;
  claude: Claude;
  repo: SuggestionsRepository;
  writer: WriterLoop;
  loadSong: (userId: string, songId: string) => Promise<SongInput>;
}) {
  const { core, claude, repo, writer, loadSong } = deps;
  const songs = songsModule(core);

  function verifyDirections(input: SongInput, contract: RhymeContract | null, output: LinesOutput) {
    return output.directions.map((direction) =>
      contract === null
        ? null
        : verifyLines(input.engine, contract, direction.lines, input.analysis.language_mix),
    );
  }

  function linesDirections(
    output: LinesOutput,
    verified: readonly (VerifiedLines | null)[],
  ): Direction[] {
    return output.directions.map((direction, index) => ({
      ...emptyDirection(index, direction.label, direction.explanation),
      lines: direction.lines,
      checks: verified[index]?.checks ?? null,
      flags: verified[index]?.flags ?? [],
    }));
  }

  // Drops failing directions when enough pass; otherwise keeps them with their flags.
  function keepPassing(
    directions: Direction[],
    verified: readonly (VerifiedLines | null)[],
    requested: number,
  ): Direction[] {
    const passing = directions.filter((_, index) => verified[index]?.passed !== false);
    const enough = Math.min(requested, 2);
    const kept = passing.length >= enough ? passing : directions;
    return kept.map((direction, index) => ({ ...direction, index }));
  }

  // One engine check, then at most one repair round for the directions that failed it.
  async function runLines(
    input: SongInput,
    call: Call,
    contract: RhymeContract | null,
    requested: number,
  ) {
    const first = await call(linesOutput);
    const output = first.value.output;
    let verified = verifyDirections(input, contract, output);
    let directions = linesDirections(output, verified);
    let spend = first.spend;
    let repairRounds = 0;
    const failing = verified.flatMap((check, index) =>
      check !== null && !check.passed ? [index] : [],
    );
    if (failing.length > 0 && contract !== null) {
      const notes = failing.flatMap((index) => {
        const check = verified[index];
        return check === undefined || check === null
          ? []
          : repairNotes(index, check, output.directions[index]?.lines ?? []);
      });
      try {
        const repaired = await call(linesOutput, {
          assistant: first.value.text,
          repair: `${notes.join("\n")}\nRewrite only the failing directions, keeping the same number of lines. Return every direction again, in the same order.`,
        });
        spend = { micro_usd: spend.micro_usd + repaired.spend.micro_usd, usage: spend.usage };
        repairRounds = 1;
        const fixed = repaired.value.output;
        const fixedVerified = verifyDirections(input, contract, fixed);
        const merged = output.directions.map((direction, index) =>
          failing.includes(index) ? (fixed.directions[index] ?? direction) : direction,
        );
        verified = merged.map((_, index) =>
          failing.includes(index)
            ? (fixedVerified[index] ?? verified[index] ?? null)
            : (verified[index] ?? null),
        );
        directions = linesDirections({ directions: merged }, verified);
      } catch (error) {
        // A failed repair keeps the first round's directions with their flags.
        if (!(error instanceof AppError)) {
          throw error;
        }
        core.logger.warn({ code: error.code }, "rhyme repair round failed");
      }
    }
    return {
      directions: keepPassing(directions, verified, requested),
      model: first.value.model,
      spend,
      repairRounds,
    };
  }

  function mapRefs(refs: readonly string[], map: RefMap): string[] | null {
    const ids = refs.map((ref) => map.bars.get(ref.trim().toUpperCase())?.bar_id);
    return ids.every((id): id is string => id !== undefined) ? ids : null;
  }

  // Everything a tool run needs before its first call: the song, target, contract and prompt.
  async function prepareRun(userId: string, songId: string, request: ToolRunRequest) {
    const input = await loadSong(userId, songId);
    const { target, section } = resolveTarget(request, input.draft);
    const spec = TOOL_SPECS[request.tool];
    const requested = request.options.directions ?? spec.default_directions;
    const barCount = request.options.bar_count ?? DEFAULT_BAR_COUNTS[request.tool] ?? null;
    const contractFor = contractTarget(request, target, barCount);
    const contract =
      contractFor === null ? null : input.engine.rhymeContract(input.analysis, contractFor);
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
      focus_section_id: section?.id ?? null,
      selection:
        target.bar_ids === undefined || target.section_id === undefined
          ? null
          : { section_id: target.section_id, bar_ids: target.bar_ids },
    });
    const avoid: string[] = [];
    if (request.avoid_suggestion_id !== undefined) {
      const earlier = await repo.find(userId, songId, request.avoid_suggestion_id);
      for (const direction of earlier?.directions ?? []) {
        avoid.push(direction.lines?.join(" / ") ?? direction.title ?? direction.label);
      }
    }
    const wordplay =
      request.tool === "feedback"
        ? input.engine
            .wordplayCandidates(input.analysis)
            .slice(0, 5)
            .map(
              (candidate) =>
                `"${candidate.word}" in ${context.refs.barRef.get(candidate.bar_id) ?? "?"}: ${candidate.meanings.en} / ${candidate.meanings.ru}`,
            )
        : [];
    const user = `${context.text}\n\n${taskText({
      tool: request.tool,
      options: request.options,
      directions: requested,
      target_refs: (target.bar_ids ?? []).map((id) => context.refs.barRef.get(id) ?? "?"),
      section_ref: section === null ? null : (context.refs.sectionRef.get(section.id) ?? null),
      after_ref:
        target.insert_after_bar_id === undefined
          ? null
          : (context.refs.barRef.get(target.insert_after_bar_id) ?? null),
      bar_count: LINE_TOOLS.has(request.tool) ? null : barCount,
      contract,
      bar_ref_of: (barId) => context.refs.barRef.get(barId) ?? "?",
      mood: request.options.mood ?? input.song.brief.moods[0] ?? null,
      avoid,
      wordplay,
    })}`;
    const now = core.clock.now();
    const original: SuggestionOriginal = {
      bars:
        target.bar_ids !== undefined && section !== null
          ? section.bars
              .filter((bar) => target.bar_ids?.includes(bar.id))
              .map((bar) => ({ bar_id: bar.id, text: bar.text }))
          : null,
      title: request.tool === "titles" ? input.song.title : null,
      brief:
        request.tool === "concept"
          ? {
              theme: input.song.brief.theme,
              story: input.song.brief.story,
              notes: input.song.brief.notes,
            }
          : null,
    };
    const base: Omit<
      NewSuggestion,
      "directions" | "report" | "status" | "model" | "repair_rounds" | "usage" | "cost_micro_usd"
    > = {
      kind: request.tool,
      source: "tool",
      chat_message_id: null,
      parent_id: null,
      target,
      original,
      base_revision: input.revision,
      options: request.options,
      engine_version: input.engine.version,
      now,
    };

    const call: Call = (schema, repair) =>
      claude.structured({
        kind: request.tool,
        userId,
        system: [],
        user,
        schema,
        effort: spec.effort,
        max_tokens: spec.max_tokens,
        timeout_ms: spec.timeout_ms,
        ...repair,
      });

    return {
      input,
      target,
      section,
      spec,
      requested,
      barCount,
      contract,
      context,
      user,
      base,
      call,
    };
  }

  async function runTool(
    userId: string,
    songId: string,
    request: ToolRunRequest,
  ): Promise<Suggestion> {
    const { input, requested, contract, context, base, call } = await prepareRun(
      userId,
      songId,
      request,
    );
    if (request.tool === "feedback" || request.tool === "flow_feedback") {
      const result = await call(feedbackOutput);
      const output = result.value.output;
      const parentId = repo.newId();
      const items: ReportItem[] = [];
      for (const item of output.items) {
        const barIds = mapRefs(item.bars, context.refs) ?? [];
        let child: string | null = null;
        const firstBar = barIds[0];
        const located =
          firstBar === undefined
            ? undefined
            : context.refs.bars.get(context.refs.barRef.get(firstBar) ?? "");
        const childSection =
          located === undefined ? null : sectionOf(input.draft, located.section_id);
        if (
          item.rewrite_lines !== null &&
          item.rewrite_lines.length === barIds.length &&
          barIds.length > 0 &&
          childSection !== null
        ) {
          const childRecord = await repo.insert(userId, songId, {
            ...base,
            kind: "rewrite",
            source: "feedback",
            parent_id: parentId,
            target: { section_id: childSection.id, bar_ids: barIds },
            original: {
              bars: childSection.bars
                .filter((bar) => barIds.includes(bar.id))
                .map((bar) => ({ bar_id: bar.id, text: bar.text })),
              title: null,
              brief: null,
            },
            options: null,
            directions: [{ ...emptyDirection(0, item.kind, item.text), lines: item.rewrite_lines }],
            report: null,
            status: "pending",
            model: result.value.model,
            repair_rounds: 0,
            usage: null,
            cost_micro_usd: 0,
          });
          child = childRecord.id;
        }
        items.push({
          kind: item.kind,
          bar_ids: barIds,
          text: item.text,
          child_suggestion_id: child,
        });
      }
      const record = await repo.insert(userId, songId, {
        ...base,
        id: parentId,
        directions: [],
        report: { summary: output.summary, items },
        status: "info",
        model: result.value.model,
        repair_rounds: 0,
        usage: result.spend.usage,
        cost_micro_usd: result.spend.micro_usd,
      });
      return toSuggestionDto(record, input.draft);
    }

    if (request.tool === "titles" || request.tool === "concept" || request.tool === "structure") {
      const result = await creativeDirections(request.tool, call);
      const directions = result.directions;
      const record = await repo.insert(userId, songId, {
        ...base,
        directions: directions.slice(0, requested),
        report: null,
        status: "pending",
        model: result.model,
        repair_rounds: 0,
        usage: result.spend.usage,
        cost_micro_usd: result.spend.micro_usd,
      });
      return toSuggestionDto(record, input.draft);
    }

    const result = await runLines(input, call, contract, requested);
    const record = await repo.insert(userId, songId, {
      ...base,
      directions: result.directions.slice(0, requested),
      report: null,
      status: "pending",
      model: result.model,
      repair_rounds: result.repairRounds,
      usage: result.spend.usage,
      cost_micro_usd: result.spend.micro_usd,
    });
    return toSuggestionDto(record, input.draft);
  }

  // FR-AI-27: every check and the loop's budget hold happen here, before the stream opens.
  async function prepareWriterLoop(
    userId: string,
    songId: string,
    request: ToolRunRequest,
  ): Promise<WriterRun> {
    const tool = request.tool;
    if (tool !== "verse" && tool !== "hook" && tool !== "chorus") {
      throw new ValidationError({ tool: ["Only verse, hook and chorus can stream."] });
    }
    const prepared = await prepareRun(userId, songId, request);
    return writer.prepare({
      userId,
      tool,
      input: prepared.input,
      contract: prepared.contract,
      barCount: prepared.barCount ?? DEFAULT_BAR_COUNTS[tool] ?? 4,
      user: prepared.user,
      async singlePass(call) {
        const result = await runLines(prepared.input, call, prepared.contract, prepared.requested);
        return { directions: result.directions.slice(0, prepared.requested), model: result.model };
      },
      async store(result) {
        const record = await repo.insert(userId, songId, {
          ...prepared.base,
          directions: result.directions,
          report: null,
          status: "pending",
          model: result.model,
          repair_rounds: 0,
          usage: result.spend.usage,
          cost_micro_usd: result.spend.micro_usd,
          writer_loop: result.report,
        });
        return toSuggestionDto(record, prepared.input.draft);
      },
    });
  }

  async function currentDraft(userId: string, songId: string): Promise<Draft> {
    return (await songs.getDraft(userId, songId)).draft;
  }

  return {
    runTool,
    prepareWriterLoop,

    async list(
      userId: string,
      songId: string,
      query: {
        status?: SuggestionStatus | undefined;
        kind?: SuggestionKind | undefined;
        limit: number;
        cursor?: string | undefined;
      },
    ): Promise<SuggestionPage> {
      const draft = await currentDraft(userId, songId);
      const before = decodeCursor(query.cursor);
      const rows = await repo.list(userId, songId, query, query.limit + 1, before);
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map((record) => toSuggestionDto(record, draft)),
        next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      };
    },

    async get(userId: string, songId: string, suggestionId: string): Promise<Suggestion> {
      const draft = await currentDraft(userId, songId);
      const record = await repo.find(userId, songId, suggestionId);
      if (record === null) {
        throw new NotFoundError();
      }
      return toSuggestionDto(record, draft);
    },

    async accept(
      userId: string,
      songId: string,
      suggestionId: string,
      request: AcceptRequest,
    ): Promise<AcceptResult> {
      await songs.getSongForOwner(userId, songId);
      return core.withTransaction(async (session) => {
        const record = await repo.find(userId, songId, suggestionId, session);
        if (record === null) {
          throw new NotFoundError();
        }
        if (record.status !== "pending") {
          throw new ConflictError("suggestion_resolved", "This suggestion was already decided.");
        }
        const direction = record.directions[request.direction_index];
        if (direction === undefined) {
          throw new ValidationError({
            direction_index: ["There's no direction with that number."],
          });
        }
        const lines = request.edited_lines ?? direction.lines;
        const edited =
          request.edited_lines !== undefined &&
          JSON.stringify(request.edited_lines) !== JSON.stringify(direction.lines);
        const applied = await songs.applySuggestion(
          userId,
          songId,
          changeFor(record, direction, lines),
          request.expected_revision,
          session,
          { suggestion_id: record.id, suggestion_kind: record.kind },
        );
        const decided = await repo.decide(
          userId,
          songId,
          suggestionId,
          {
            status: edited ? "edited" : "accepted",
            chosen_direction: request.direction_index,
            final_lines: lines === null ? null : [...lines],
            reject_reason: null,
            applied_revision: applied.revision,
            now: core.clock.now(),
          },
          session,
        );
        if (decided === null) {
          throw new ConflictError("suggestion_resolved", "This suggestion was already decided.");
        }
        return {
          suggestion: toSuggestionDto(decided, applied.draft),
          draft: applied.draft,
          revision: applied.revision,
        };
      });
    },

    async reject(
      userId: string,
      songId: string,
      suggestionId: string,
      request: RejectRequest,
    ): Promise<Suggestion> {
      const draft = await currentDraft(userId, songId);
      const record = await repo.find(userId, songId, suggestionId);
      if (record === null) {
        throw new NotFoundError();
      }
      if (record.status === "rejected") {
        return toSuggestionDto(record, draft);
      }
      if (record.status !== "pending") {
        throw new ConflictError("suggestion_resolved", "This suggestion was already decided.");
      }
      const decided = await repo.decide(userId, songId, suggestionId, {
        status: "rejected",
        chosen_direction: null,
        final_lines: null,
        reject_reason: request.reason ?? null,
        applied_revision: null,
        now: core.clock.now(),
      });
      if (decided === null) {
        throw new ConflictError("suggestion_resolved", "This suggestion was already decided.");
      }
      return toSuggestionDto(decided, draft);
    },
  };
}

export type SuggestionsService = ReturnType<typeof createSuggestionsService>;
