import { POCKET_SONG_QUERY_MAX, type PocketIntent } from "@barz/shared";

const TRAILING_PUNCTUATION = /[.!?,:;]+$/;
const WHITESPACE = /\s+/;

function nonEmptyLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// Keyword commands (FR-WA-11): case-insensitive, matched on the first word of the message.
export function parseKeywordCommand(message: string): PocketIntent {
  const text = message.trim();
  const [firstLine = "", ...following] = text.split("\n");
  const word = (firstLine.trim().split(WHITESPACE)[0] ?? "").toLowerCase();
  const command = word.replace(TRAILING_PUNCTUATION, "");
  const restOfLine = firstLine.trim().slice(word.length).trim();
  const bars = nonEmptyLines(following.join("\n"));

  switch (command) {
    case "idea": {
      const idea = text.slice(word.length).trim();
      return idea === "" ? { intent: "other" } : { intent: "save_idea", text: idea };
    }
    case "new":
      return { intent: "new_song", title: restOfLine === "" ? null : restOfLine, bars };
    case "add": {
      const query = Array.from(restOfLine).slice(0, POCKET_SONG_QUERY_MAX).join("");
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
