import {
  LINE_TOOLS,
  TARGET_BAR_LIMITS,
  type AiTool,
  type Brief,
  type Draft,
  type ToolTarget,
} from "@barz/shared";

export interface Selection {
  readonly section_id: string;
  readonly bar_ids: readonly string[];
}

export interface ToolChoice {
  readonly key: string;
  readonly tool: AiTool;
  readonly label: string;
  readonly target: ToolTarget;
}

const SELECTION_TOOLS: readonly { tool: AiTool; label: string }[] = [
  { tool: "rewrite", label: "Rewrite" },
  { tool: "punchline", label: "Punch up" },
  { tool: "metaphor", label: "Double meaning" },
];

const SONG_TOOLS: readonly { tool: AiTool; label: string }[] = [
  { tool: "verse", label: "Verse" },
  { tool: "hook", label: "Hook" },
  { tool: "chorus", label: "Chorus" },
  { tool: "bridge", label: "Bridge" },
  { tool: "titles", label: "Titles" },
  { tool: "concept", label: "Concept" },
  { tool: "structure", label: "Structure" },
];

// The tools that fit what is selected: bar tools need bars (within each tool's limit), section
// tools a section; the rest work on the whole song.
export function toolsFor(selection: Selection | null): ToolChoice[] {
  const choices: ToolChoice[] = [];
  if (selection !== null && selection.bar_ids.length > 0) {
    for (const { tool, label } of SELECTION_TOOLS) {
      const limit = TARGET_BAR_LIMITS[tool] ?? 0;
      if (LINE_TOOLS.has(tool) && selection.bar_ids.length <= limit) {
        choices.push({
          key: tool,
          tool,
          label,
          target: { section_id: selection.section_id, bar_ids: [...selection.bar_ids] },
        });
      }
    }
  }
  if (selection !== null) {
    const lastBar = selection.bar_ids.at(-1);
    choices.push({
      key: "continue",
      tool: "continue",
      label: "Continue",
      target: {
        section_id: selection.section_id,
        ...(lastBar === undefined ? {} : { insert_after_bar_id: lastBar }),
      },
    });
    choices.push({
      key: "flow_feedback",
      tool: "flow_feedback",
      label: "Flow notes",
      target: { section_id: selection.section_id },
    });
    choices.push({
      key: "feedback:section",
      tool: "feedback",
      label: "Section feedback",
      target: { scope: "section", section_id: selection.section_id },
    });
  }
  for (const { tool, label } of SONG_TOOLS) {
    choices.push({ key: tool, tool, label, target: {} });
  }
  choices.push({
    key: "feedback:song",
    tool: "feedback",
    label: "Song feedback",
    target: { scope: "song" },
  });
  return choices;
}

// "B5–B6": the refs the artist sees, counted through the whole draft as the co-writer counts them.
export function barRange(draft: Draft, barIds: readonly string[]): string {
  const numbers = new Map(
    draft.sections
      .flatMap((section) => section.bars)
      .map((bar, index) => [bar.id, index + 1] as const),
  );
  const found = barIds.flatMap((id) => numbers.get(id) ?? []);
  const first = found[0];
  const last = found.at(-1);
  if (first === undefined || last === undefined) {
    return "";
  }
  return first === last ? `B${String(first)}` : `B${String(first)}–B${String(last)}`;
}

// Starter prompts from the song's own brief.
export function startersFor(brief: Brief): string[] {
  const starters: string[] = [];
  if (brief.theme !== null && brief.theme.trim() !== "") {
    starters.push(`Shape the concept: ${brief.theme.trim()}`);
  }
  const mood = brief.moods[0];
  if (mood !== undefined) {
    const article = /^[aeiou]/iu.test(mood) ? "an" : "a";
    starters.push(`Hook ideas for ${article} ${mood} track`);
  }
  if (starters.length > 0) {
    starters.push("Title ideas");
  }
  return starters;
}
