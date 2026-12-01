import type { Claude } from "./claude.js";
import { MIX_ADVICE_SYSTEM, mixAdviceOutput, type MixAdvice } from "./prompts/mix-advice.js";

const ADVICE_MAX_TOKENS = 3000;
const ADVICE_TIMEOUT_MS = 90_000;

// The engineer notes for a mix: plain words for each measured problem and action, and control
// suggestions mix checks before storing.
export async function mixAdvice(claude: Claude, userId: string, facts: string): Promise<MixAdvice> {
  const result = await claude.structured({
    kind: "mix_advice",
    userId,
    system: [MIX_ADVICE_SYSTEM],
    user: facts,
    schema: mixAdviceOutput,
    effort: "low",
    max_tokens: ADVICE_MAX_TOKENS,
    timeout_ms: ADVICE_TIMEOUT_MS,
  });
  return result.value.output;
}
