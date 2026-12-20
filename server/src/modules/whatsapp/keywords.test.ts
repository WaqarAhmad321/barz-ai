import { describe, expect, it } from "vitest";
import { parseKeywordCommand } from "./keywords.js";

describe("parseKeywordCommand", () => {
  it("saves the rest of the message as an idea, line breaks kept", () => {
    expect(parseKeywordCommand("Idea raat ki train\nkhaali platform")).toEqual({
      intent: "save_idea",
      text: "raat ki train\nkhaali platform",
    });
    expect(parseKeywordCommand("idea")).toEqual({ intent: "other" });
    expect(parseKeywordCommand("idea   ")).toEqual({ intent: "other" });
  });

  it("reads list commands case-insensitively, with trailing punctuation", () => {
    expect(parseKeywordCommand("LIST")).toEqual({ intent: "list_songs" });
    expect(parseKeywordCommand("songs?")).toEqual({ intent: "list_songs" });
    expect(parseKeywordCommand("ideas")).toEqual({ intent: "list_ideas" });
    expect(parseKeywordCommand(" Help! ")).toEqual({ intent: "help" });
  });

  it("reads a new song: title on the first line, bars on the next lines", () => {
    expect(parseKeywordCommand("new Shehar ki raat\nbar one\n\n  bar two ")).toEqual({
      intent: "new_song",
      title: "Shehar ki raat",
      bars: ["bar one", "bar two"],
    });
    expect(parseKeywordCommand("new")).toEqual({ intent: "new_song", title: null, bars: [] });
  });

  it("reads add with a song name, and needs the name", () => {
    expect(parseKeywordCommand("add shehar\nnaya bar")).toEqual({
      intent: "add_to_song",
      song_query: "shehar",
      bars: ["naya bar"],
    });
    expect(parseKeywordCommand("add\nnaya bar")).toEqual({ intent: "other" });
  });

  it("reads the colon forms, with bars split on line breaks and slashes", () => {
    expect(parseKeywordCommand("new Shehar: raat ki train / khaali platform\n24/7 jaagta")).toEqual(
      {
        intent: "new_song",
        title: "Shehar",
        bars: ["raat ki train", "khaali platform", "24/7 jaagta"],
      },
    );
    expect(parseKeywordCommand("new: ek bar/do bar")).toEqual({
      intent: "new_song",
      title: null,
      bars: ["ek bar", "do bar"],
    });
    expect(parseKeywordCommand("Add Dhoop : sooraj sar pe")).toEqual({
      intent: "add_to_song",
      song_query: "Dhoop",
      bars: ["sooraj sar pe"],
    });
    expect(parseKeywordCommand("add : bar")).toEqual({ intent: "other" });
  });

  it("reads a beat link and needs the link", () => {
    expect(parseKeywordCommand("beat https://example.com/a.mp3 dope")).toEqual({
      intent: "beat_link",
      url: "https://example.com/a.mp3",
      title: null,
    });
    expect(parseKeywordCommand("beat")).toEqual({ intent: "other" });
  });

  it("matches the first word only", () => {
    expect(parseKeywordCommand("ideaa something")).toEqual({ intent: "other" });
    expect(parseKeywordCommand("mera idea ye hai")).toEqual({ intent: "other" });
    expect(parseKeywordCommand("")).toEqual({ intent: "other" });
  });
});
