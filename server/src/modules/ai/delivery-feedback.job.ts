import { deliveryFeedbackJobPayload, type FeedbackResult } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AppError } from "../../core/http/errors.js";
import type { analysisModule } from "../analysis/index.js";
import { AiBudgetExceededError, AiPausedError, type Budget } from "./budget.js";
import { AiInvalidOutputError, AiRefusedError, type Claude } from "./claude.js";
import { DELIVERY_FEEDBACK_SYSTEM, deliveryFeedbackOutput } from "./prompts/delivery-feedback.js";
import { PROMPT_VERSION } from "./prompts/tools.js";

const FEEDBACK_CONCURRENCY = 2;
const FEEDBACK_TIMEOUT_MS = 120_000;
const FEEDBACK_CALL_TIMEOUT_MS = 110_000;
const FEEDBACK_ATTEMPTS = 3;
const FEEDBACK_MAX_TOKENS = 4000;
const FULL_PCT = 100;

type TakeAnalysisService = ReturnType<typeof analysisModule>["takes"];

// A failure the artist should see, or null for one worth retrying.
function failureOf(error: unknown, lastAttempt: boolean): FeedbackResult | null {
  if (error instanceof AiBudgetExceededError) {
    return {
      status: "failed",
      code: "ai_budget_exceeded",
      resets_at: error.resetsAt.toISOString(),
    };
  }
  if (error instanceof AiPausedError) return { status: "failed", code: "ai_paused" };
  if (error instanceof AiRefusedError) return { status: "failed", code: "ai_refused" };
  if (error instanceof AiInvalidOutputError) return { status: "failed", code: "ai_invalid_output" };
  return lastAttempt ? { status: "failed", code: "ai_unavailable" } : null;
}

// Refuses a feedback request up front when the AI is off or the artist's budget is spent.
export function feedbackGate(core: CoreServices, claude: Claude, budget: Budget) {
  return async (userId: string): Promise<void> => {
    if (!claude.available) {
      throw new AppError(
        "ai_unavailable",
        "AI isn't set up on this server. The numbers still work.",
      );
    }
    const now = core.clock.now();
    const state = await budget.state(userId, now);
    if (state.paused) {
      throw new AiPausedError();
    }
    if (state.used_pct >= FULL_PCT) {
      throw new AiBudgetExceededError(new Date(state.resets_at), now);
    }
  };
}

// Turns a take's analysis digest into plain guidance and saves it through analysis.
export function registerDeliveryFeedbackJob(
  core: CoreServices,
  deps: { claude: Claude; takes: TakeAnalysisService },
): void {
  const { claude, takes } = deps;
  core.jobs.register("delivery_feedback", {
    payload_schema: deliveryFeedbackJobPayload,
    concurrency: FEEDBACK_CONCURRENCY,
    timeout_ms: FEEDBACK_TIMEOUT_MS,
    max_attempts: FEEDBACK_ATTEMPTS,
    async handler({ analysis_id }, ctx) {
      const userId = ctx.owner_id;
      if (userId === null) {
        return undefined;
      }
      const input = await takes.feedbackInput(userId, analysis_id);
      if (input === null) {
        return undefined;
      }
      await takes.markFeedbackRunning(userId, analysis_id);
      try {
        const result = await claude.structured({
          kind: "delivery_feedback",
          userId,
          system: [DELIVERY_FEEDBACK_SYSTEM],
          user: input.digest,
          schema: deliveryFeedbackOutput,
          effort: "medium",
          max_tokens: FEEDBACK_MAX_TOKENS,
          timeout_ms: FEEDBACK_CALL_TIMEOUT_MS,
          signal: ctx.signal,
        });
        await takes.saveFeedback(userId, analysis_id, {
          status: "ready",
          feedback: result.value.output,
          model: result.value.model,
          prompt_version: PROMPT_VERSION,
          cost_micro_usd: result.spend.micro_usd,
        });
      } catch (error) {
        const failure = failureOf(error, ctx.attempt >= FEEDBACK_ATTEMPTS);
        if (failure === null) {
          throw error;
        }
        await takes.saveFeedback(userId, analysis_id, failure);
      }
      return undefined;
    },
  });
}
