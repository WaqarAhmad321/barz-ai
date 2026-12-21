import { SONG_TITLE_MAX } from "@barz/shared";

const WHITESPACE_RUN = /\s+/gu;
const UNTITLED = "Untitled song";

// The first non-empty line, collapsed to one line and cut at the song title limit.
export function titleFromIdea(text: string): string {
  const firstLine = text.split("\n").find((line) => line.trim() !== "") ?? "";
  const title = Array.from(firstLine.replace(WHITESPACE_RUN, " ").trim())
    .slice(0, SONG_TITLE_MAX)
    .join("")
    .trim();
  return title === "" ? UNTITLED : title;
}
