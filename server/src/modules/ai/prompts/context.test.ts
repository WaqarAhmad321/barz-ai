import { describe, expect, it } from "vitest";
import type { Brief, Draft } from "@barz/shared";
import { lyricEngine } from "../../../core/text/lyric-engine.js";
import { buildSongContext } from "./context.js";

const DRAFT: Draft = {
  sections: [
    {
      id: "verse-001",
      type: "verse",
      label: "",
      bars: [
        { id: "verse-bar-1", text: "Raaste mushkil the, par maine seekha street pe" },
        { id: "verse-bar-2", text: "Haar ke baad hi milti hai khushi jeet pe" },
        { id: "verse-bar-3", text: "" },
      ],
    },
    {
      id: "hook-0001",
      type: "hook",
      label: "Jeet hook",
      bars: [{ id: "hook-bar-1", text: "Jeet pe <b>jeet</b>" }],
    },
  ],
};

const BRIEF: Brief = {
  theme: "Winning after losing",
  moods: ["aggressive"],
  tone: null,
  story: null,
  notes: null,
  bpm_min: 88,
  bpm_max: 96,
  language_mix: { languages: ["roman_urdu", "english"], balance: "balanced" },
};

async function contextFor(draft: Draft = DRAFT) {
  const engine = await lyricEngine();
  return buildSongContext({
    artist: { name: "MC Test", languages: ["roman_urdu"], genres: ["desi_hip_hop"] },
    song: {
      title: "Jeet Pe",
      status: "writing",
      brief: BRIEF,
      beat: {
        id: "65a000000000000000000001",
        title: "beat.wav",
        bpm: 92,
        key: { pitch_class: 9, mode: "minor" },
        archived_at: null,
      },
    },
    draft,
    analysis: engine.analyzeLyrics(draft, { bpm: 92 }),
    selection: { section_id: "verse-001", bar_ids: ["verse-bar-2"] },
    recent_outcomes: ["rewrite rejected (forced rhyme)"],
  });
}

describe("song context", () => {
  it("numbers bars and sections and maps the refs back to ids", async () => {
    const { text, refs } = await contextFor();
    expect(text).toContain("S1 Verse 1");
    expect(text).toContain("S2 Jeet hook");
    expect(text).toMatch(/B2 \[.*\] Haar ke baad hi milti hai khushi jeet pe/u);
    expect(text).toContain("B3 (empty)");
    expect(text).toContain("The artist selected B2.");
    expect(text).toContain("Moods: aggressive");
    expect(text).toContain("Beat: 92 BPM, key A minor");
    expect(text).toContain("Recent suggestion: rewrite rejected (forced rhyme)");
    expect(refs.bars.get("B4")).toEqual({ section_id: "hook-0001", bar_id: "hook-bar-1" });
    expect(refs.sections.get("S2")).toBe("hook-0001");
  });

  it("never shows ids, the beat's file name or markup from the lyrics", async () => {
    const { text } = await contextFor();
    for (const hidden of [
      "verse-001",
      "verse-bar-1",
      "hook-bar-1",
      "65a000000000000000000001",
      "beat.wav",
      "<b>",
    ]) {
      expect(text).not.toContain(hidden);
    }
    expect(text.startsWith("<song_context>")).toBe(true);
    expect(text.match(/<\/?song_context>/gu)).toHaveLength(2);
  });

  it("says when the draft is empty and builds the same text for the same input", async () => {
    const empty = await contextFor({ sections: [] });
    expect(empty.text).toContain("The draft is empty.");
    expect((await contextFor()).text).toBe((await contextFor()).text);
  });
});
