import { describe, expect, it } from "vitest";
import { matchTitle, normaliseTitle, rankByTitle } from "./title-match.js";

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

describe("normaliseTitle", () => {
  it("drops case, accents, punctuation and extra spaces", () => {
    expect(normaliseTitle("  Café—Raat!!  Ki   BAAT ")).toBe("cafe raat ki baat");
    expect(normaliseTitle("شہر کی رات")).toBe("شہر کی رات");
  });
});

describe("matchTitle", () => {
  it("tells an exact title from a token match", () => {
    expect(matchTitle("Shehar ki Raat", "shehar ki raat")).toBe("exact");
    expect(matchTitle("Shehar ki Raat", "raat shehar")).toBe("tokens");
    expect(matchTitle("Shehar ki Raat", "sheh")).toBe("tokens");
    expect(matchTitle("Shehar ki Raat", "din")).toBeNull();
  });

  it("tolerates doubled letters in Roman Urdu spellings", () => {
    expect(matchTitle("Raat", "rat")).toBe("exact");
    expect(matchTitle("Dil ki baat", "dill")).toBe("tokens");
  });

  it("matches regex characters literally and refuses an empty query", () => {
    expect(matchTitle("Raat", ".*")).toBeNull();
    expect(matchTitle("a.*b", "a.*b")).toBe("exact");
    expect(matchTitle("Raat", "  !! ")).toBeNull();
  });
});

describe("rankByTitle", () => {
  it("puts exact matches first, then newest, and stops at the limit", () => {
    const songs = [
      { id: "old-exact", title: "Raat", activity_at: at(1) },
      { id: "new-partial", title: "Raat ki baat", activity_at: at(9) },
      { id: "mid-partial", title: "Lambi raat", activity_at: at(5) },
      { id: "other", title: "Din", activity_at: at(10) },
    ];
    expect(rankByTitle(songs, "raat", 5).map((item) => item.song.id)).toEqual([
      "old-exact",
      "new-partial",
      "mid-partial",
    ]);
    expect(rankByTitle(songs, "raat", 2)).toHaveLength(2);
  });
});
