import { suggestion, type Suggestion } from "@barz/shared";

const STAMP = "2026-12-01T10:00:00.000Z";

function direction(index: number, label: string, lines: string[]) {
  return {
    index,
    label,
    lines,
    title: null,
    concept: null,
    structure: null,
    explanation: `${label} angle.`,
    checks: null,
    flags: [],
  };
}

// A streamed verse as the server stores it: the winner first, two runners-up, one bar fixed.
export function loopSuggestion(): Suggestion {
  return suggestion.parse({
    id: "65a000000000000000000001",
    song_id: "65a000000000000000000002",
    kind: "verse",
    source: "tool",
    chat_message_id: null,
    parent_id: null,
    target: {},
    original: { bars: [], title: null, brief: null },
    base_revision: 1,
    options: null,
    directions: [
      direction(0, "Voice note", ["Seene mein aag hai", "Mic pe jo bola"]),
      direction(1, "Half", ["Main ghar gaya", "Sab theek tha"]),
      direction(2, "Diary", ["Main subah utha", "Phir college gaya"]),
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
    engine_version: "test",
    writer_loop: {
      plan: { angle: "A voice note", turn: "The flex costs sleep", closing_image: "A house key" },
      drafts: [
        {
          direction_index: 0,
          seed: "a",
          engine_score: 0.8,
          judge_score: 0.7,
          total: 0.76,
          bars: [
            { bar: 1, engine: 0.9, judge: 0.8, note: null },
            { bar: 2, engine: 0.6, judge: 0.4, note: "Reads like a diary line." },
          ],
        },
        {
          direction_index: 1,
          seed: "b",
          engine_score: 0.5,
          judge_score: 0.5,
          total: 0.5,
          bars: [],
        },
        {
          direction_index: 2,
          seed: "c",
          engine_score: 0.3,
          judge_score: 0.3,
          total: 0.3,
          bars: [],
        },
      ],
      winner: 0,
      rewritten: [{ bar: 2, before: "Sab theek tha", after: "Mic pe jo bola", kept: true }],
      judge_model: "claude-sonnet-5-5",
      stages_failed: [],
    },
    created_at: STAMP,
    updated_at: STAMP,
  });
}
