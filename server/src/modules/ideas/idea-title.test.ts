import { describe, expect, it } from "vitest";
import { SONG_TITLE_MAX } from "@barz/shared";
import { titleFromIdea } from "./idea-title.js";

describe("titleFromIdea", () => {
  it("uses the first line", () => {
    expect(titleFromIdea("Sheher ki raat\nsecond line")).toBe("Sheher ki raat");
  });

  it("skips empty leading lines", () => {
    expect(titleFromIdea("\n  \n\tHook idea\nrest")).toBe("Hook idea");
  });

  it("cuts at the title limit by characters, not bytes", () => {
    const title = titleFromIdea("د".repeat(SONG_TITLE_MAX + 30));
    expect(Array.from(title)).toHaveLength(SONG_TITLE_MAX);
  });

  it("collapses inner whitespace", () => {
    expect(titleFromIdea("a \t  b")).toBe("a b");
  });

  it("falls back when there is no text", () => {
    expect(titleFromIdea("  \n ")).toBe("Untitled song");
  });
});
