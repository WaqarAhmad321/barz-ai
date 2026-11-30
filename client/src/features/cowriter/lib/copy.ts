import type { ChatMessage } from "@barz/shared";

const RETRYABLE_CODES: ReadonlySet<string> = new Set([
  "ai_unavailable",
  "ai_invalid_output",
  "server_restarting",
  "internal_error",
  "network_error",
  "request_failed",
]);

export function resetTime(resetsAt: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(resetsAt),
  );
}

export function budgetLeftText(usedPct: number): string {
  return `${String(Math.max(0, Math.round(100 - usedPct)))}% of today's AI left`;
}

// What the artist reads under a reply that didn't finish, by its error code.
export function replyErrorText(code: string, resetsAt: string | null): string {
  switch (code) {
    case "ai_budget_exceeded":
      return resetsAt === null
        ? "Today's AI budget is used up. It resets at midnight UTC."
        : `Today's AI budget is used up. It resets at ${resetTime(resetsAt)}.`;
    case "ai_paused":
      return "AI is paused for the rest of the month. Writing still works.";
    case "ai_refused":
      return "I can't write that one. Rap can be raw and explicit, but I won't write hate or go after real people.";
    case "server_restarting":
      return "The server restarted mid-reply. Retry.";
    case "ai_invalid_output":
      return "The co-writer's answer came back broken. Try again.";
    case "generation_in_progress":
      return "A reply is still being written for this song. Wait for it or stop it.";
    default:
      return "The co-writer is busy right now. Try again in a moment.";
  }
}

export function isRetryableCode(code: string): boolean {
  return RETRYABLE_CODES.has(code);
}

// Retry is offered on the latest reply when it ended without a refusal.
export function canRetry(message: ChatMessage): boolean {
  return (
    message.role === "assistant" &&
    message.status !== "refused" &&
    message.status !== "streaming" &&
    (message.error_code === null || isRetryableCode(message.error_code))
  );
}
