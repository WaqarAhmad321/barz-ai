import { POCKET_SONG_QUERY_MAX, type PocketIntent } from "@barz/shared";
import { splitBars } from "./bars.js";

const TRAILING_PUNCTUATION = /[.!?,:;]+$/;
const WHITESPACE = /\s+/;

// "new Shehar: raat ki train / khaali platform": the name before the colon, bars after it and on
// the following lines.
function nameAndBars(restOfLine: string, following: readonly string[]) {
  const colon = restOfLine.indexOf(":");
  const name = (colon < 0 ? restOfLine : restOfLine.slice(0, colon)).trim();
  const inline = colon < 0 ? "" : restOfLine.slice(colon + 1);
  return { name, bars: splitBars([inline, ...following].join("\n")) };
}

// Keyword commands (FR-WA-11): case-insensitive, matched on the first word of the message.
export function parseKeywordCommand(message: string): PocketIntent {
  const text = message.trim();
  const [firstLine = "", ...following] = text.split("\n");
  const word = (firstLine.trim().split(WHITESPACE)[0] ?? "").toLowerCase();
  const command = word.replace(TRAILING_PUNCTUATION, "");
  const restOfLine = firstLine.trim().slice(word.length).trim();
  // "new: bar one / bar two" has no name; keep the colon so the bars stay bars.
  const named = word.endsWith(":") ? `:${restOfLine}` : restOfLine;

  switch (command) {
    case "idea": {
      const idea = text.slice(word.length).trim();
      return idea === "" ? { intent: "other" } : { intent: "save_idea", text: idea };
    }
    case "new": {
      const { name, bars } = nameAndBars(named, following);
      return { intent: "new_song", title: name === "" ? null : name, bars };
    }
    case "add": {
      const { name, bars } = nameAndBars(named, following);
      const query = Array.from(name).slice(0, POCKET_SONG_QUERY_MAX).join("");
      return query === ""
        ? { intent: "other" }
        : { intent: "add_to_song", song_query: query, bars };
    }
    case "list":
    case "songs":
      return { intent: "list_songs" };
    case "ideas":
      return { intent: "list_ideas" };
    case "help":
      return { intent: "help" };
    case "beat": {
      const url = restOfLine.split(WHITESPACE)[0] ?? "";
      return url === "" ? { intent: "other" } : { intent: "beat_link", url, title: null };
    }
    default:
      return { intent: "other" };
  }
}
