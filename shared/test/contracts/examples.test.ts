import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import {
  acceptRequest,
  chatSendRequest,
  chatStreamEvent,
  direction,
  feedbackReport,
  rhymeCandidate,
  rhymeRequest,
  SSE_EVENTS,
  structurePlan,
  toolRunRequest,
  type ChatStreamEvent,
} from "../../src/contracts/ai.js";
import { analyzeTakeJobPayload, ingestAudioJobPayload } from "../../src/contracts/analysis.js";
import { passwordChange, signInRequest, signUpRequest } from "../../src/contracts/auth.js";
import { beatListQuery, beatPatch } from "../../src/contracts/beats.js";
import { audioFaultRequest } from "../../src/contracts/core.js";
import { clip, loudnessMeasurements, renderRequest } from "../../src/contracts/mix.js";
import { profilePatch } from "../../src/contracts/profile.js";
import { takeMetadataField, takePatch } from "../../src/contracts/recordings.js";
import { historyQuery } from "../../src/contracts/song-history.js";
import {
  draft,
  draftSaveRequest,
  songCreateRequest,
  songListQuery,
  songPatchRequest,
} from "../../src/contracts/songs.js";

const ID = "65f1c0ffee0123456789abcd";
const OTHER_ID = "65f1c0ffee0123456789abce";
const RLO = String.fromCodePoint(0x202e);
const ZWNJ = String.fromCodePoint(0x200c);
const ZWSP = String.fromCodePoint(0x200b);

function issuePaths(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

function bar(id: string, text: string) {
  return { id, text };
}

function section(id: string, bars: { id: string; text: string }[]) {
  return { id, type: "verse", label: "", bars };
}

describe("auth", () => {
  it("accepts a sign-up and refuses short or email-like passwords", () => {
    expect(
      signUpRequest.parse({ email: " Artist@Example.com ", password: "dil-se-likha-1" }),
    ).toEqual({
      email: "Artist@Example.com",
      password: "dil-se-likha-1",
    });
    expect(issuePaths(signUpRequest, { email: "a@example.com", password: "short" })).toEqual([
      "password",
    ]);
    expect(
      issuePaths(signUpRequest, { email: "rapperboy1@example.com", password: "RapperBoy1" }),
    ).toEqual(["password"]);
  });

  it("refuses an operator object as the email (J-AUTH-12)", () => {
    expect(signInRequest.safeParse({ email: { $ne: null }, password: "x" }).success).toBe(false);
  });

  it("puts a reused password on new_password", () => {
    expect(
      issuePaths(passwordChange, {
        current_password: "same-password",
        new_password: "same-password",
      }),
    ).toEqual(["new_password"]);
  });
});

describe("profile", () => {
  it("normalises custom entries and keeps Urdu zero-width non-joiners in names", () => {
    expect(profilePatch.parse({ custom_genres: ["  qawwali   trap "] })).toEqual({
      custom_genres: ["qawwali trap"],
    });
    expect(profilePatch.safeParse({ artist_name: `نو${ZWNJ}ر` }).success).toBe(true);
  });

  it.each([
    [{ artist_name: `Ali${RLO}` }, "artist_name"],
    [{ artist_name: `Ali${ZWSP}` }, "artist_name"],
    [{ artist_name: "   " }, "artist_name"],
    [{ bio: Array.from({ length: 14 }, () => "line").join("\n") }, "bio"],
    [{ custom_genres: ["a"] }, "custom_genres.0"],
    [{ custom_genres: ["trap!"] }, "custom_genres.0"],
    [{ genres: ["trap", "trap"] }, "genres"],
    [{ genres: ["polka"] }, "genres.0"],
  ])("refuses %j", (patch, path) => {
    expect(issuePaths(profilePatch, patch)).toContain(path);
  });

  it("refuses unknown fields", () => {
    expect(profilePatch.safeParse({ role: "admin" }).success).toBe(false);
  });
});

describe("songs", () => {
  it("creates from an empty body and from a title and theme", () => {
    expect(songCreateRequest.parse({})).toEqual({});
    expect(songCreateRequest.parse({ title: " Dhoka ", brief: { theme: "trust broken" } })).toEqual(
      {
        title: "Dhoka",
        brief: { theme: "trust broken" },
      },
    );
  });

  it.each([
    [{ title: "x".repeat(121) }, "title"],
    [{ brief: { moods: ["dark", "hype", "chill", "playful"] } }, "brief.moods"],
    [{ brief: { moods: ["sleepy"] } }, "brief.moods.0"],
    [{ brief: { bpm_min: 120, bpm_max: 90 } }, "brief.bpm_min"],
    [{ brief: { bpm_min: 39 } }, "brief.bpm_min"],
  ])("names the broken field in %j", (body, path) => {
    expect(issuePaths(songCreateRequest, body)).toEqual([path]);
  });

  it("flags duplicate ids and line breaks by JSON path", () => {
    const sent = {
      sections: [
        section("sec_aaaa1", [bar("bar_aaaa1", "pehli line"), bar("bar_aaaa2", "do\nlines")]),
        section("sec_aaaa2", [bar("bar_aaaa1", "copy")]),
      ],
    };
    expect(issuePaths(draft, sent)).toEqual(
      expect.arrayContaining(["sections.0.bars.1.text", "sections.1.bars.0.id"]),
    );
  });

  it.each([
    ["a vertical tab", "do\vlines"],
    ["a form feed", "do\flines"],
    ["a next-line character", "do\u0085lines"],
    ["a bell", "ding\u0007"],
    ["a direction override", `seedha ${RLO}ulta`],
  ])("refuses %s in a bar", (_, text) => {
    expect(
      issuePaths(draft, { sections: [section("sec_aaaa1", [bar("bar_aaaa1", text)])] }),
    ).toEqual(["sections.0.bars.0.text"]);
  });

  it("stores a whitespace-only brief field as null", () => {
    expect(songCreateRequest.parse({ brief: { theme: "   ", story: " \n " } }).brief).toEqual({
      theme: null,
      story: null,
    });
    expect(songPatchRequest.parse({ brief: { tone: "  " } }).brief).toEqual({ tone: null });
  });

  it("caps the draft at 400 bars and keeps bar text as sent", () => {
    const bars = (prefix: string) =>
      Array.from({ length: 64 }, (_, index) =>
        bar(`${prefix}${String(index).padStart(4, "0")}`, "x"),
      );
    const sections = Array.from({ length: 7 }, (_, index) =>
      section(`section_${index}`, bars(`b${index}___`)),
    );
    expect(issuePaths(draft, { sections })).toEqual(["sections"]);
    const saved = draftSaveRequest.parse({
      base_revision: 3,
      draft: { sections: [section("sec_aaaa1", [bar("bar_aaaa1", "  space at the end ")])] },
    });
    expect(saved.draft.sections[0]?.bars[0]?.text).toBe("  space at the end ");
  });

  it("parses list filters and refuses one-character search", () => {
    expect(songListQuery.parse({ status: "writing,mixing", archived: "true" })).toMatchObject({
      status: ["writing", "mixing"],
      archived: true,
      sort: "recent",
      limit: 20,
    });
    expect(songListQuery.safeParse({ q: "a" }).success).toBe(false);
    expect(songListQuery.parse({ q: "cafe\u0301" }).q).toBe("caf\u00e9");
    expect(songListQuery.safeParse({ sort: "recent", page: "2" }).success).toBe(false);
    expect(songListQuery.safeParse({ status: "writing,done" }).success).toBe(false);
    expect(historyQuery.parse({ types: "version,take" }).types).toEqual(["version", "take"]);
  });
});

describe("beats", () => {
  it("accepts a two-decimal BPM and normalises custom tags", () => {
    expect(beatPatch.parse({ bpm_confirmed: 92.5, custom_tags: ["  Lo   Fi ", "lo fi"] })).toEqual({
      bpm_confirmed: 92.5,
      custom_tags: ["lo fi"],
    });
  });

  it.each([
    { bpm_confirmed: 241 },
    { bpm_confirmed: 92.123 },
    { downbeat_shift: 4 },
    { key_confirmed: { pitch_class: 12, mode: "major" } },
    { moods: ["dark", "hype", "chill", "playful"] },
    { title: "" },
  ])("refuses %j", (patch) => {
    expect(beatPatch.safeParse(patch).success).toBe(false);
  });

  it("refuses unknown filters", () => {
    expect(beatListQuery.safeParse({ colour: "red" }).success).toBe(false);
    expect(beatListQuery.parse({ moods: "dark,hype", include_half_double: "true" })).toMatchObject({
      moods: ["dark", "hype"],
      include_half_double: true,
      sort: "created_at",
      order: "desc",
    });
  });

  it("normalises tag filters and wants ordered, capped ranges", () => {
    expect(beatListQuery.parse({ tags: " Lo   Fi ,Drill" }).tags).toEqual(["lo fi", "drill"]);
    expect(issuePaths(beatListQuery, { tags: "lo fi,<b>" })).toEqual(["tags.1"]);
    expect(issuePaths(beatListQuery, { bpm_min: "140", bpm_max: "90" })).toEqual(["bpm_min"]);
    expect(
      issuePaths(beatListQuery, { duration_min_ms: "60000", duration_max_ms: "30000" }),
    ).toEqual(["duration_min_ms"]);
    expect(issuePaths(beatListQuery, { duration_max_ms: "600001" })).toEqual(["duration_max_ms"]);
    expect(beatListQuery.parse({ q: " cafe\u0301 " }).q).toBe("caf\u00e9");
  });
});

describe("recordings", () => {
  const recorded = {
    source: "recorded",
    beat_id: ID,
    draft_revision: 12,
    lyric_scope: null,
    timing: {
      beat_anchor_ms: 2000,
      latency_ms: 38,
      latency_source: "calibrated",
      start_measure: 1,
    },
    capture: {
      browser_family: "chrome",
      context_sample_rate_hz: 48_000,
      input_kind: "usb",
      applied: {
        echo_cancellation: false,
        noise_suppression: false,
        auto_gain_control: false,
        channel_count: 1,
      },
      count_in_measures: 1,
      click: true,
    },
  };

  it("parses recorded and uploaded metadata from the JSON field", () => {
    expect(takeMetadataField.parse(JSON.stringify(recorded))).toMatchObject({
      source: "recorded",
      role: "main",
    });
    expect(
      takeMetadataField.parse(
        JSON.stringify({ source: "uploaded", beat_id: null, timing_hint: "no_beat" }),
      ),
    ).toMatchObject({
      timing_hint: "no_beat",
    });
  });

  it("refuses broken metadata", () => {
    expect(takeMetadataField.safeParse("{not json").success).toBe(false);
    expect(
      takeMetadataField.safeParse(
        JSON.stringify({ source: "uploaded", beat_id: ID, timing_hint: "no_beat" }),
      ).success,
    ).toBe(false);
    expect(
      takeMetadataField.safeParse(
        JSON.stringify({ ...recorded, timing: { ...recorded.timing, latency_ms: 1001 } }),
      ).success,
    ).toBe(false);
  });

  it("bounds the nudge", () => {
    expect(takePatch.safeParse({ nudge_ms: -2000 }).success).toBe(true);
    expect(takePatch.safeParse({ nudge_ms: 2001 }).success).toBe(false);
  });

  it("bounds lyric scope indexes and the start measure", () => {
    expect(takePatch.safeParse({ lyric_scope: { section_indexes: [0, 39] } }).success).toBe(true);
    expect(takePatch.safeParse({ lyric_scope: { section_indexes: [40] } }).success).toBe(false);
    expect(
      takeMetadataField.safeParse(
        JSON.stringify({ ...recorded, timing: { ...recorded.timing, start_measure: 601 } }),
      ).success,
    ).toBe(false);
  });
});

describe("analysis", () => {
  it("parses the job payloads and refuses an owner in them", () => {
    expect(ingestAudioJobPayload.parse({ subject: { kind: "take", id: ID } })).toEqual({
      subject: { kind: "take", id: ID },
    });
    expect(
      analyzeTakeJobPayload.safeParse({ take_id: ID, analysis_id: OTHER_ID, user_id: ID }).success,
    ).toBe(false);
  });
});

const suggestionExample = {
  id: ID,
  song_id: OTHER_ID,
  kind: "chat",
  source: "chat",
  chat_message_id: OTHER_ID,
  parent_id: null,
  target: { section_id: "sec_aaaa1", insert_after_bar_id: "bar_aaaa6" },
  original: { bars: null, title: null, brief: null },
  base_revision: 7,
  options: null,
  directions: [
    {
      index: 0,
      label: "Street",
      lines: ["Haar ka swaad chakha, tabhi to haq hai jeet pe"],
      title: null,
      concept: null,
      structure: null,
      explanation: "Keeps street and jeet before the radif.",
      checks: null,
      flags: ["rare_word"],
    },
  ],
  report: null,
  status: "pending",
  chosen_direction: null,
  final_lines: null,
  reject_reason: null,
  applied_revision: null,
  decided_at: null,
  is_stale: false,
  model: "claude-sonnet-5-5",
  engine_version: "1.0.0",
  writer_loop: null,
  created_at: "2026-11-26T10:15:00.000Z",
  updated_at: "2026-11-26T10:15:00.000Z",
};

describe("ai", () => {
  it("checks tool targets and options per tool", () => {
    expect(
      toolRunRequest.safeParse({
        tool: "rewrite",
        target: { section_id: "sec_aaaa1", bar_ids: ["bar_aaaa5", "bar_aaaa6"] },
      }).success,
    ).toBe(true);
    expect(issuePaths(toolRunRequest, { tool: "rewrite", target: {} })).toEqual(["target.bar_ids"]);
    expect(
      issuePaths(toolRunRequest, { tool: "titles", target: {}, options: { directions: 8 } }),
    ).toEqual([]);
    expect(
      issuePaths(toolRunRequest, {
        tool: "rewrite",
        target: { section_id: "sec_aaaa1", bar_ids: ["bar_aaaa5"] },
        options: { directions: 5 },
      }),
    ).toEqual(["options.directions"]);
    expect(
      issuePaths(toolRunRequest, {
        tool: "continue",
        target: { section_id: "sec_aaaa1" },
        options: { bar_count: 3 },
      }),
    ).toEqual(["options.bar_count"]);
    expect(
      issuePaths(toolRunRequest, {
        tool: "titles",
        target: {},
        options: { flow: { pattern: "triplet" } },
      }),
    ).toEqual(["options.flow"]);
  });

  it("applies the text rules to instructions, chat and rhyme queries", () => {
    const target = { section_id: "sec_aaaa1", bar_ids: ["bar_aaaa5"] };
    expect(
      toolRunRequest.parse({ tool: "rewrite", target, options: { instruction: " cafe\u0301 " } })
        .options.instruction,
    ).toBe("caf\u00e9");
    expect(
      issuePaths(toolRunRequest, {
        tool: "rewrite",
        target,
        options: { instruction: `ulta ${RLO}seedha` },
      }),
    ).toEqual(["options.instruction"]);
    expect(chatSendRequest.safeParse({ text: "pehli line\ndoosri line" }).success).toBe(true);
    expect(chatSendRequest.safeParse({ text: "ding\u0007" }).success).toBe(false);
    expect(rhymeRequest.safeParse({ query: `jeet${ZWSP}` }).success).toBe(false);
  });

  it("bounds what Claude's output may hold", () => {
    const plan = { type: "verse", label: "Verse 1", bar_count: 16, energy_note: "Builds up." };
    expect(structurePlan.safeParse({ sections: [plan] }).success).toBe(true);
    expect(structurePlan.safeParse({ sections: [{ ...plan, bar_count: 65 }] }).success).toBe(false);
    expect(
      structurePlan.safeParse({ sections: [{ ...plan, label: "x".repeat(41) }] }).success,
    ).toBe(false);
    expect(direction.shape.title.safeParse("x".repeat(121)).success).toBe(false);
    expect(direction.shape.flags.parse(["suffix_only", "syllable_drift"])).toHaveLength(2);
    expect(feedbackReport.shape.items.element.shape.kind.safeParse("vibes").success).toBe(false);
    expect(feedbackReport.shape.items.element.shape.kind.parse("other")).toBe("other");
  });

  it("parses a rhyme candidate with its dialect and chain", () => {
    const candidate = {
      text: "kudi",
      lang: "ru",
      dialect: "pa",
      kind: "perfect",
      score: 0.97,
      chain: 2,
      syllables: 2,
    };
    expect(rhymeCandidate.safeParse(candidate).success).toBe(true);
    expect(rhymeCandidate.safeParse({ ...candidate, chain: 5 }).success).toBe(false);
  });

  it("refuses whitespace-only chat and too many edited lines", () => {
    expect(chatSendRequest.safeParse({ text: "   " }).success).toBe(false);
    expect(
      acceptRequest.safeParse({
        direction_index: 0,
        expected_revision: 4,
        edited_lines: Array.from({ length: 17 }, () => "line"),
      }).success,
    ).toBe(false);
  });

  it("parses every SSE event shape", () => {
    const message = {
      id: ID,
      role: "assistant",
      text: "Yeh hook",
      status: "complete",
      reply_to: OTHER_ID,
      selection: null,
      suggestion_ids: [],
      model: "claude-sonnet-5-5",
      error_code: null,
      created_at: "2026-11-26T10:15:00.000Z",
    };
    const events = [
      {
        event: "start",
        id: 0,
        data: {
          user_message: { ...message, role: "user", reply_to: null, model: null },
          assistant_message_id: OTHER_ID,
          model: "claude-sonnet-5-5",
          provider: "anthropic",
        },
      },
      { event: "delta", id: 1, data: { text: "Yeh hook" } },
      { event: "drafting", id: 2, data: { kind: "propose_lyrics" } },
      { event: "suggestion", id: 3, data: { suggestion: suggestionExample } },
      { event: "notice", id: 4, data: { code: "tool_input_truncated", detail: "Cut off." } },
      {
        event: "done",
        id: 5,
        data: {
          assistant_message: message,
          budget: { used_pct: 12, resets_at: "2026-11-27T00:00:00.000Z" },
        },
      },
      {
        event: "error",
        id: 6,
        data: {
          type: "urn:barz:problem:server_restarting",
          title: "Server restarting",
          status: 503,
          detail: "The server restarted mid-reply. Retry.",
          code: "server_restarting",
          request_id: "req-12345678",
          assistant_message: null,
        },
      },
    ];
    for (const event of events) {
      const result = chatStreamEvent.safeParse(event);
      expect(result.error?.issues ?? [], event.event).toEqual([]);
    }
    expect(events.map((event) => event.event)).toEqual([...SSE_EVENTS]);
    expect(chatStreamEvent.safeParse({ event: "typing", id: 7, data: {} }).success).toBe(false);
  });

  it("ties SSE_EVENTS to the event union", () => {
    expectTypeOf<ChatStreamEvent["event"]>().toEqualTypeOf<(typeof SSE_EVENTS)[number]>();
    expect(chatStreamEvent.options.map((option) => option.shape.event.value)).toEqual([
      ...SSE_EVENTS,
    ]);
  });
});

describe("mix", () => {
  it("checks render requests by kind", () => {
    expect(
      renderRequest.parse({ kind: "mix", range: { start_ms: 10_000, end_ms: 30_000 } }),
    ).toMatchObject({
      variant: "processed",
      solo: [],
    });
    expect(issuePaths(renderRequest, { kind: "stem" })).toEqual(["track_id"]);
    expect(
      issuePaths(renderRequest, { kind: "master", range: { start_ms: 0, end_ms: 10_000 } }),
    ).toEqual(["range"]);
    expect(issuePaths(renderRequest, { kind: "mix", format: "mp3_320" })).toEqual(["format"]);
    expect(issuePaths(renderRequest, { kind: "mix", track_id: ID })).toEqual(["track_id"]);
    expect(issuePaths(renderRequest, { kind: "master", variant: "bypass" })).toEqual(["variant"]);
    expect(issuePaths(renderRequest, { kind: "stem", track_id: ID, variant: "bypass" })).toEqual(
      [],
    );
    expect(issuePaths(renderRequest, { kind: "mix", solo: [ID, "beat", ID] })).toEqual(["solo"]);
  });

  it("bounds a clip to at least 100 ms inside the mix limit", () => {
    expect(clip.safeParse({ start_ms: 500, end_ms: 400 }).success).toBe(false);
    expect(clip.safeParse({ start_ms: 500, end_ms: 599 }).success).toBe(false);
    expect(clip.safeParse({ start_ms: 500, end_ms: 600 }).success).toBe(true);
    expect(clip.safeParse({ start_ms: 0, end_ms: 600_001 }).success).toBe(false);
  });

  it("takes null peaks for a silent render", () => {
    expect(
      loudnessMeasurements.safeParse({
        integrated_lufs: null,
        short_term_max_lufs: null,
        lra_lu: null,
        true_peak_dbtp: null,
        sample_peak_dbfs: null,
        plr_db: null,
        correlation: null,
        silent: true,
      }).success,
    ).toBe(true);
  });

  it("refuses audio faults outside 1–10", () => {
    expect(audioFaultRequest.safeParse({ mode: "unavailable", count: 11 }).success).toBe(false);
  });

  it("keeps songs' beat link clearable", () => {
    expect(songPatchRequest.parse({ beat_id: null })).toEqual({ beat_id: null });
  });
});
