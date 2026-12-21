import {
  BAR_TEXT_MAX,
  DRAFT_BARS_PER_SECTION_MAX,
  POCKET_PARSE_TEXT_MAX,
  POCKET_SONG_QUERY_MAX,
  POCKET_SONG_TITLES_MAX,
  SONG_TITLE_MAX,
  type PocketIntent,
} from "@barz/shared";
import { ValidationError } from "../../core/http/errors.js";
import type { Limits } from "../../core/rate-limit/limits.js";
import type { Claude } from "./claude.js";
import {
  POCKET_SYSTEM,
  pocketParseOutput,
  pocketUserTurn,
  type PocketParseOutput,
} from "./prompts/pocket.js";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const POCKET_MAX_TOKENS = 1000;
const POCKET_TIMEOUT_MS = 20_000;
export const POCKET_POLICIES = [
  { name: "ai_pocket_minute", limit: 30, window_ms: MINUTE_MS },
  { name: "ai_pocket_day", limit: 300, window_ms: DAY_MS },
] as const;
const LINE_BREAKS = /\r\n|[\n\r\u2028\u2029]/u;

function cut(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}

function nullIfBlank(text: string | null, max: number): string | null {
  const trimmed = text?.trim() ?? "";
  return trimmed === "" ? null : cut(trimmed, max);
}

// A section holds at most 64 bars; whatsapp cuts further to 16 and tells the artist.
function barsOf(raw: readonly string[]): string[] {
  return raw
    .flatMap((item) => item.split(LINE_BREAKS))
    .map((bar) => bar.trim())
    .filter((bar) => bar !== "")
    .map((bar) => cut(bar, BAR_TEXT_MAX))
    .slice(0, DRAFT_BARS_PER_SECTION_MAX);
}

function httpsUrl(raw: string | null): string | null {
  const candidate = raw?.trim() ?? "";
  if (!URL.canParse(candidate)) return null;
  return new URL(candidate).protocol === "https:" ? candidate : null;
}

// Bounds are cut, not refused: a long answer still carries what the artist meant.
export function toPocketIntent(output: PocketParseOutput): PocketIntent {
  switch (output.intent) {
    case "save_idea": {
      const text = output.text?.trim() ?? "";
      return text === "" ? { intent: "other" } : { intent: "save_idea", text };
    }
    case "new_song":
      return {
        intent: "new_song",
        title: nullIfBlank(output.title, SONG_TITLE_MAX),
        bars: barsOf(output.bars),
      };
    case "add_to_song": {
      const query = nullIfBlank(output.song_query, POCKET_SONG_QUERY_MAX);
      return query === null
        ? { intent: "other" }
        : { intent: "add_to_song", song_query: query, bars: barsOf(output.bars) };
    }
    case "beat_link": {
      const url = httpsUrl(output.url);
      return url === null
        ? { intent: "other" }
        : { intent: "beat_link", url, title: nullIfBlank(output.title, SONG_TITLE_MAX) };
    }
    case "list_songs":
    case "list_ideas":
    case "help":
    case "other":
      return { intent: output.intent };
  }
}

// One cheap call that writes nothing; whatsapp acts on the intent and falls back to keywords.
export async function parsePocketMessage(
  deps: { claude: Claude; limits: Limits },
  userId: string,
  text: string,
  songTitles: readonly string[],
): Promise<PocketIntent> {
  if (
    Array.from(text).length > POCKET_PARSE_TEXT_MAX ||
    songTitles.length > POCKET_SONG_TITLES_MAX
  ) {
    throw new ValidationError({
      text: [
        `Parse at most ${String(POCKET_PARSE_TEXT_MAX)} characters with ${String(POCKET_SONG_TITLES_MAX)} song titles.`,
      ],
    });
  }
  for (const policy of POCKET_POLICIES) {
    await deps.limits.hit(policy, userId);
  }
  const result = await deps.claude.structured({
    kind: "pocket_parse",
    userId,
    system: [POCKET_SYSTEM],
    user: pocketUserTurn(text, songTitles),
    schema: pocketParseOutput,
    effort: "low",
    max_tokens: POCKET_MAX_TOKENS,
    timeout_ms: POCKET_TIMEOUT_MS,
  });
  return toPocketIntent(result.value.output);
}
