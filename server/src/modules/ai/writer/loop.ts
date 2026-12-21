import { randomInt } from "node:crypto";
import {
  STREAM_ERROR_CODES,
  WRITER_DRAFTS,
  type Direction,
  type Suggestion,
  type WriterLoopReport,
  type WriterStreamEvent,
} from "@barz/shared";
import type { RhymeContract } from "@barz/shared/engine";
import type { z } from "zod";
import type { CoreServices } from "../../../app.js";
import type { AiModel } from "../../../config.js";
import { AppError } from "../../../core/http/errors.js";
import { toProblem } from "../../../core/http/problem.js";
import { AiUnavailableError, type AiPromptKind } from "../../../core/integrations/ai.js";
import type { Budget, Reservation } from "../budget.js";
import type { Claude, Spend } from "../claude.js";
import { linesOutput } from "../prompts/schemas.js";
import { TOOL_SPECS, type ToolSpec } from "../prompts/tools.js";
import type { SongInput } from "../song-input.js";
import type { TokenUsage } from "../pricing.js";
import { verifyLines } from "../verify.js";
import { familiesText, rhymeFamilies, seedWords } from "./families.js";
import {
  ANGLE_SEEDS,
  judgeNote,
  judgeScore as judgeScoreOf,
  rewriteText,
  STAGE_SPECS,
  draftTask,
  judgeOutput,
  judgeTask,
  clampPlan,
  planOutput,
  planTask,
  planText,
  rewriteOutput,
  rewriteTask,
  type PlanOutput,
} from "./prompts.js";
import {
  acceptRewrite,
  combinedScore,
  draftEngineScore,
  rankDrafts,
  scoreLines,
  syllableTarget,
  weakestBars,
  type BarScore,
  type WriterTool,
} from "./score.js";

type EventData<Name extends WriterStreamEvent["event"]> = Extract<
  WriterStreamEvent,
  { event: Name }
>["data"];

export interface WriterSink {
  send<Name extends WriterStreamEvent["event"]>(event: Name, data: EventData<Name>): void;
  comment(text: string): void;
}

export type WriterRun = (sink: WriterSink, requestId: string, closed: AbortSignal) => Promise<void>;

export type HoldCall = <Schema extends z.ZodType>(
  schema: Schema,
  repair?: { assistant: string; repair: string },
) => Promise<{ value: { output: z.output<Schema>; text: string; model: string }; spend: Spend }>;

export interface WriterResult {
  readonly directions: Direction[];
  readonly model: string;
  readonly report: WriterLoopReport;
  readonly spend: Spend;
}

export interface WriterJob {
  readonly userId: string;
  readonly tool: WriterTool;
  readonly input: SongInput;
  readonly contract: RhymeContract | null;
  readonly barCount: number;
  // The song context and the tool's task, exactly as the single pass sends them.
  readonly user: string;
  readonly singlePass: (call: HoldCall) => Promise<{ directions: Direction[]; model: string }>;
  readonly store: (result: WriterResult) => Promise<Suggestion>;
}

const PING_MS = 15_000;
// Room for each stage's own text (plan, drafts to judge) on top of the shared prompt.
const STAGE_EXTRA_CHARACTERS = 6_000;
// What a stage's answer usually costs in output tokens, thinking included. The hold uses these
// rather than max_tokens: the caps would hold half the default daily budget for one verse.
const TYPICAL_OUTPUT_TOKENS = { plan: 1_500, draft: 3_000, judge: 2_000, rewrite: 1_000 } as const;
// A hold never exceeds this, however large the song context is (30% of the default daily cap).
const HOLD_CEILING_MICRO_USD = 300_000;
const LETTERS = ["A", "B", "C"] as const;

type StageFailure = WriterLoopReport["stages_failed"][number];

interface ScoredDraft {
  readonly seed: string;
  readonly label: string;
  readonly explanation: string;
  readonly lines: string[];
  readonly scores: BarScore[];
  readonly judge: ({ score: number; note: string | null } | null)[];
}

function streamCode(code: string): (typeof STREAM_ERROR_CODES)[number] {
  return STREAM_ERROR_CODES.find((known) => known === code) ?? "internal_error";
}

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    const a = out[index];
    const b = out[other];
    if (a !== undefined && b !== undefined) {
      out[index] = b;
      out[other] = a;
    }
  }
  return out;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? null);
}

// Rejects as a timeout once the loop's signal fires, whether or not the call honours it.
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new AiUnavailableError("timeout"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new AiUnavailableError("timeout"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new AiUnavailableError("server"));
      },
    );
  });
}

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cache_read: a.cache_read + b.cache_read,
    cache_write: a.cache_write + b.cache_write,
  };
}

function judgeMean(draft: ScoredDraft): number | null {
  const scores = draft.judge.flatMap((bar) => (bar === null ? [] : [bar.score]));
  return scores.length === 0 ? null : scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

export function createWriterLoop(deps: {
  core: CoreServices;
  claude: Claude;
  budget: Budget;
  judgeModel: AiModel;
  timeoutMs: number;
}) {
  const { core, claude, budget, judgeModel, timeoutMs } = deps;

  function estimate(job: WriterJob): number {
    const stage = (outputTokens: number, model?: AiModel) =>
      claude.maxCost({
        system: [],
        user: `${job.user}${" ".repeat(STAGE_EXTRA_CHARACTERS)}`,
        output_tokens: outputTokens,
        ...(model === undefined ? {} : { model }),
      });
    return Math.min(
      HOLD_CEILING_MICRO_USD,
      stage(TYPICAL_OUTPUT_TOKENS.plan) +
        stage(TYPICAL_OUTPUT_TOKENS.draft) * WRITER_DRAFTS +
        stage(TYPICAL_OUTPUT_TOKENS.judge, judgeModel) +
        stage(TYPICAL_OUTPUT_TOKENS.rewrite),
    );
  }

  async function runStages(
    job: WriterJob,
    sink: WriterSink,
    signal: AbortSignal,
    timedOut: () => boolean,
    spent: (spend: Spend) => void,
  ): Promise<Omit<WriterResult, "spend">> {
    const { input, tool, contract, barCount } = job;
    const engine = input.engine;
    const failed: StageFailure[] = [];
    const markTimeout = () => {
      if (timedOut() && !failed.includes("timeout")) {
        failed.push("timeout");
      }
    };

    async function stage<Schema extends z.ZodType>(
      kind: AiPromptKind,
      schema: Schema,
      task: string,
      spec: ToolSpec,
      model?: AiModel,
    ) {
      const result = await untilAborted(
        claude.structuredUnderHold({
          kind,
          userId: job.userId,
          system: [],
          context: job.user,
          user: task,
          schema,
          effort: spec.effort,
          max_tokens: spec.max_tokens,
          timeout_ms: spec.timeout_ms,
          signal,
          ...(model === undefined ? {} : { model }),
        }),
        signal,
      );
      spent(result.spend);
      return result.value;
    }

    const holdCall: HoldCall = async (schema, repair) => {
      const spec = TOOL_SPECS[tool];
      const result = await untilAborted(
        claude.structuredUnderHold({
          kind: tool,
          userId: job.userId,
          system: [],
          user: job.user,
          schema,
          effort: spec.effort,
          max_tokens: spec.max_tokens,
          timeout_ms: spec.timeout_ms,
          signal,
          ...repair,
        }),
        signal,
      );
      spent(result.spend);
      return result;
    };

    const draftBars = input.draft.sections.flatMap((section) =>
      section.bars.map((bar) => bar.text).filter((text) => text.trim() !== ""),
    );
    const target = syllableTarget(
      tool,
      input.song.beat?.bpm ?? null,
      median(draftBars.map((text) => engine.syllables(text).count)),
    );

    sink.send("planning", {});
    const families = rhymeFamilies(
      engine,
      seedWords({
        title: input.song.title,
        theme: input.song.brief.theme,
        story: input.song.brief.story,
        bars: draftBars,
      }),
    );
    let plan: PlanOutput;
    try {
      plan = clampPlan(
        (
          await stage(
            "writer_plan",
            planOutput,
            planTask({ tool, barCount, syllableTarget: target, families: familiesText(families) }),
            STAGE_SPECS.plan,
          )
        ).output,
      );
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      core.logger.warn(
        { code: error instanceof AppError ? error.code : null },
        "writer plan failed",
      );
      const single = await job.singlePass(holdCall);
      return {
        directions: single.directions,
        model: single.model,
        report: {
          plan: null,
          drafts: [],
          winner: 0,
          rewritten: [],
          judge_model: null,
          stages_failed: ["plan"],
        },
      };
    }

    const planned = planText(plan);
    let done = 0;
    sink.send("writing", { done, total: WRITER_DRAFTS });
    const settled = await Promise.allSettled(
      ANGLE_SEEDS.slice(0, WRITER_DRAFTS).map(async (seed) => {
        const value = await stage(
          "writer_draft",
          linesOutput,
          draftTask({ plan: planned, seed, syllableTarget: target }),
          STAGE_SPECS.draft,
        );
        done += 1;
        sink.send("writing", { done, total: WRITER_DRAFTS });
        return { seed, model: value.model, direction: value.output.directions[0] };
      }),
    );
    const drafts: ScoredDraft[] = [];
    let firstError: Error | null = null;
    let model: string = claude.model;
    for (const result of settled) {
      if (result.status === "rejected") {
        firstError ??=
          result.reason instanceof Error ? result.reason : new AiUnavailableError("server");
        continue;
      }
      const direction = result.value.direction;
      if (direction === undefined || direction.lines.length === 0) {
        continue;
      }
      if (drafts.length === 0) {
        model = result.value.model;
      }
      drafts.push({
        seed: result.value.seed,
        label: direction.label,
        explanation: direction.explanation,
        lines: [...direction.lines],
        scores: scoreLines(engine, tool, direction.lines, target),
        judge: direction.lines.map(() => null),
      });
    }
    markTimeout();
    if (drafts.length === 0) {
      throw firstError ?? new AiUnavailableError("server");
    }
    if (drafts.length < WRITER_DRAFTS && !failed.includes("timeout")) {
      failed.push("write");
    }

    let judged = false;
    if (!timedOut()) {
      sink.send("judging", {});
      const order = shuffled(drafts.map((_, index) => index));
      try {
        const verdict = await stage(
          "writer_judge",
          judgeOutput,
          judgeTask(
            order.map((draftIndex, position) => ({
              letter: LETTERS[position] ?? "?",
              lines: drafts[draftIndex]?.lines ?? [],
            })),
          ),
          STAGE_SPECS.judge,
          judgeModel,
        );
        for (const entry of verdict.output.drafts) {
          const position = LETTERS.findIndex((letter) => letter === entry.draft.toUpperCase());
          const draft = drafts[order[position] ?? -1];
          if (draft === undefined) {
            continue;
          }
          for (const bar of entry.bars) {
            if (bar.bar >= 1 && bar.bar <= draft.lines.length) {
              draft.judge[bar.bar - 1] = {
                score: judgeScoreOf(bar.score),
                note: judgeNote(bar.note),
              };
            }
          }
        }
        judged = true;
      } catch (error) {
        if (signal.aborted && !timedOut()) {
          throw error;
        }
        failed.push("judge");
        markTimeout();
      }
    }

    const ranked = rankDrafts(
      drafts.map((draft, index) => {
        const engineScore = draftEngineScore(draft.scores, barCount);
        return { index, engine: engineScore, total: combinedScore(engineScore, judgeMean(draft)) };
      }),
    );
    const winnerIndex = ranked[0]?.index ?? 0;
    const winner = drafts[winnerIndex];
    const rewritten: WriterLoopReport["rewritten"] = [];
    if (winner !== undefined && !timedOut()) {
      const weak = weakestBars(
        winner.scores.map((score, index) => ({
          bar: score.bar,
          engine: score.total,
          judge: winner.judge[index]?.score ?? null,
        })),
      );
      if (weak.length > 0) {
        sink.send("rewriting", { bars: weak });
        try {
          const answer = await stage(
            "writer_rewrite",
            rewriteOutput,
            rewriteTask({
              lines: winner.lines,
              weak: weak.map((bar) => ({
                bar,
                engine: winner.scores[bar - 1],
                note: winner.judge[bar - 1]?.note ?? null,
              })),
              syllableTarget: target,
            }),
            STAGE_SPECS.rewrite,
          );
          const seen = new Set<number>();
          for (const bar of answer.output.bars) {
            const index = bar.bar - 1;
            const before = winner.lines[index];
            if (!weak.includes(bar.bar) || seen.has(bar.bar) || before === undefined) {
              continue;
            }
            seen.add(bar.bar);
            const after = rewriteText(bar.text);
            if (after === "") {
              continue;
            }
            const kept = acceptRewrite(engine, tool, winner.lines, index, after, target);
            rewritten.push({ bar: bar.bar, before, after, kept });
            if (kept) {
              winner.lines[index] = after;
              winner.judge[index] = null;
            }
          }
          winner.scores.splice(
            0,
            winner.scores.length,
            ...scoreLines(engine, tool, winner.lines, target),
          );
        } catch (error) {
          if (signal.aborted && !timedOut()) {
            throw error;
          }
          failed.push("rewrite");
          markTimeout();
        }
      }
    }

    const directions: Direction[] = [];
    const report: WriterLoopReport["drafts"] = [];
    ranked.forEach((rank, position) => {
      const draft = drafts[rank.index];
      if (draft === undefined) {
        return;
      }
      const verified =
        contract === null
          ? null
          : verifyLines(engine, contract, draft.lines, input.analysis.language_mix);
      directions.push({
        index: position,
        label: draft.label,
        lines: draft.lines,
        title: null,
        concept: null,
        structure: null,
        explanation: draft.explanation,
        checks: verified?.checks ?? null,
        flags: verified?.flags ?? [],
      });
      const engineScore = draftEngineScore(draft.scores, barCount);
      const judgeScore = judgeMean(draft);
      report.push({
        direction_index: position,
        seed: draft.seed,
        engine_score: engineScore,
        judge_score: judgeScore === null ? null : Math.round(judgeScore * 1000) / 1000,
        total: combinedScore(engineScore, judgeScore),
        bars: draft.scores.map((score, index) => ({
          bar: score.bar,
          engine: score.total,
          judge: draft.judge[index]?.score ?? null,
          note: draft.judge[index]?.note ?? null,
        })),
      });
    });

    return {
      directions,
      model,
      report: {
        plan: { angle: plan.angle, turn: plan.turn, closing_image: plan.closing_image },
        drafts: report,
        winner: 0,
        rewritten,
        judge_model: judged ? judgeModel : null,
        stages_failed: failed,
      },
    };
  }

  // Checks availability and holds the whole loop's estimate before the stream opens.
  async function prepare(job: WriterJob): Promise<WriterRun> {
    if (!claude.available) {
      throw new AiUnavailableError("unconfigured");
    }
    const reservation: Reservation = await budget.reserve(
      job.userId,
      estimate(job),
      core.clock.now(),
    );

    return async (sink, requestId, closed) => {
      const abort = new AbortController();
      let timedOut = false;
      let spend: Spend = {
        micro_usd: 0,
        usage: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      };
      let calls = 0;
      const onClose = () => {
        abort.abort();
      };
      closed.addEventListener("abort", onClose, { once: true });
      if (closed.aborted) {
        abort.abort();
      }
      const timer = setTimeout(() => {
        timedOut = true;
        abort.abort();
      }, timeoutMs);
      const ping = setInterval(() => {
        sink.comment("ping");
      }, PING_MS);
      try {
        const result = await runStages(
          job,
          sink,
          abort.signal,
          () => timedOut,
          (more) => {
            calls += 1;
            spend = {
              micro_usd: spend.micro_usd + more.micro_usd,
              usage: addUsage(spend.usage, more.usage),
            };
          },
        );
        if (closed.aborted) {
          return;
        }
        const suggestion = await job.store({ ...result, spend });
        sink.send("done", { suggestion });
      } catch (error) {
        if (closed.aborted) {
          return;
        }
        if (!(error instanceof AppError)) {
          core.logger.error({ err: error }, "writer loop failed");
        }
        const body = toProblem(error, requestId).body;
        sink.send("error", { ...body, code: streamCode(body.code) });
      } finally {
        clearTimeout(timer);
        clearInterval(ping);
        closed.removeEventListener("abort", onClose);
        if (calls > 0) {
          await budget.settle(reservation, job.tool, spend.micro_usd);
        } else {
          await budget.release(reservation);
        }
      }
    };
  }

  return { prepare, estimate };
}

export type WriterLoop = ReturnType<typeof createWriterLoop>;
