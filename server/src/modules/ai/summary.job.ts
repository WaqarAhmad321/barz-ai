import { aiChatSummaryJobPayload } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { AiBudgetExceededError, AiPausedError } from "./budget.js";
import type { ChatRepository } from "./chat.repository.js";
import type { Claude } from "./claude.js";
import { chatSummaryOutput } from "./prompts/schemas.js";
import { PROMPT_VERSION } from "./prompts/tools.js";

const SUMMARY_CONCURRENCY = 2;
const SUMMARY_TIMEOUT_MS = 90_000;
const SUMMARY_CALL_TIMEOUT_MS = 80_000;
const SUMMARY_ATTEMPTS = 3;
const SUMMARY_MAX_TOKENS = 4000;

const SUMMARY_SYSTEM = `<summary_task>
Fold the previous summary and the messages below into a new summary of the songwriting session. Keep decisions the artist made (title, theme, mood, agreed lines and structure), directions they rejected and why, and open threads still to write. Quote agreed lines exactly. Leave out small talk.
</summary_task>`;

// Folds older chat turns into a rolling summary; a spent budget ends the job and chat trims instead.
export function registerChatSummaryJob(
  core: CoreServices,
  deps: { chat: ChatRepository; claude: Claude },
): void {
  const { chat, claude } = deps;
  core.jobs.register("ai_chat_summary", {
    payload_schema: aiChatSummaryJobPayload,
    concurrency: SUMMARY_CONCURRENCY,
    timeout_ms: SUMMARY_TIMEOUT_MS,
    max_attempts: SUMMARY_ATTEMPTS,
    async handler({ song_id, upto_message_id }, ctx) {
      const userId = ctx.owner_id;
      if (userId === null) {
        return undefined;
      }
      const previous = await chat.latestSummary(userId, song_id);
      if (previous !== null && previous.covers_until_id >= upto_message_id) {
        return undefined;
      }
      const messages = (
        await chat.replayable(userId, song_id, previous?.covers_until_id ?? null)
      ).filter((message) => message.id <= upto_message_id);
      if (messages.length === 0) {
        return undefined;
      }
      const transcript = messages
        .map(
          (message) =>
            `${message.role === "user" ? "Artist" : "Co-writer"}: ${message.text.replaceAll("<", "‹")}`,
        )
        .join("\n\n");
      const earlier =
        previous === null
          ? ""
          : `Previous summary: ${previous.summary_text}\nDecisions: ${previous.decisions.join(" | ")}\nRejected: ${previous.rejected.join(" | ")}\nOpen threads: ${previous.open_threads.join(" | ")}\n\n`;
      try {
        const result = await claude.structured({
          kind: "chat_summary",
          userId,
          system: [SUMMARY_SYSTEM],
          user: `${earlier}<messages>\n${transcript}\n</messages>`,
          schema: chatSummaryOutput,
          effort: "low",
          max_tokens: SUMMARY_MAX_TOKENS,
          timeout_ms: SUMMARY_CALL_TIMEOUT_MS,
          signal: ctx.signal,
        });
        await chat.saveSummary(
          userId,
          song_id,
          { ...result.value.output, covers_until_id: upto_message_id },
          {
            model: result.value.model,
            usage: result.spend.usage,
            cost_micro_usd: result.spend.micro_usd,
            prompt_version: PROMPT_VERSION,
            now: core.clock.now(),
          },
        );
      } catch (error) {
        if (error instanceof AiBudgetExceededError || error instanceof AiPausedError) {
          return undefined;
        }
        throw error;
      }
      return undefined;
    },
  });
}
