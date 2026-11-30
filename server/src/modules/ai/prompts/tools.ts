import type { AiTool, ToolOptions } from "@barz/shared";
import type { RhymeContract } from "@barz/shared/engine";

export type Effort = "low" | "medium";

export interface ToolSpec {
  readonly effort: Effort;
  readonly max_tokens: number;
  readonly timeout_ms: number;
  readonly default_directions: number;
}

const SECOND_MS = 1000;
const LINE_TOOL: ToolSpec = {
  effort: "low",
  max_tokens: 6000,
  timeout_ms: 60 * SECOND_MS,
  default_directions: 3,
};

// Effort is a constant per action: changing it per request would invalidate the cache.
export const TOOL_SPECS: Record<AiTool, ToolSpec> = {
  rewrite: LINE_TOOL,
  punchline: LINE_TOOL,
  metaphor: LINE_TOOL,
  continue: LINE_TOOL,
  hook: LINE_TOOL,
  chorus: { ...LINE_TOOL, default_directions: 2 },
  bridge: { ...LINE_TOOL, default_directions: 2 },
  titles: { effort: "low", max_tokens: 4000, timeout_ms: 60 * SECOND_MS, default_directions: 6 },
  concept: { effort: "low", max_tokens: 4000, timeout_ms: 60 * SECOND_MS, default_directions: 3 },
  structure: { effort: "low", max_tokens: 4000, timeout_ms: 60 * SECOND_MS, default_directions: 2 },
  feedback: {
    effort: "medium",
    max_tokens: 8000,
    timeout_ms: 90 * SECOND_MS,
    default_directions: 1,
  },
  flow_feedback: {
    effort: "medium",
    max_tokens: 8000,
    timeout_ms: 90 * SECOND_MS,
    default_directions: 1,
  },
};

const TASKS: Record<AiTool, string> = {
  rewrite:
    "Rewrite the target bars. Keep their meaning; make them hit harder. Each direction has exactly as many lines as the target.",
  punchline:
    "Turn the target bars into a punchline: a twist, a double meaning or a sharp closer on the last bar. Each direction has exactly as many lines as the target.",
  metaphor:
    "Rework the target bars around a metaphor, simile or double meaning that fits the song. Each direction has exactly as many lines as the target.",
  continue:
    "Write the next bars of the section, following its scheme and flow. Close any open rhyme pair first.",
  hook: "Write a hook for the song: short, repeatable, the song's idea in a line or two, with at least one rhyme per two lines.",
  chorus: "Write a chorus for the song, with at least half its lines rhymed.",
  bridge:
    "Write a bridge that shifts the angle or energy before the last section, with at least half its lines rhymed.",
  titles: "Suggest song titles. Each direction is one title with a short reason.",
  concept:
    "Shape the song's concept. Each direction gives a logline, an angle, an emotional arc, a point of view and imagery.",
  structure:
    "Suggest a song structure: ordered sections with bar counts and a short energy note each.",
  feedback:
    "Review the bars and give concrete notes tied to bar refs: rhymes, scheme, syllables, repetition, imagery, clarity, consistency and wordplay. Where new wording helps, give it in rewrite_lines for exactly the bars named. Praise what works too.",
  flow_feedback:
    "Review the section's flow using the measured syllables and pace. Point at bars that break the section's range, and give rewrite_lines that keep the rhyme and fit the range.",
};

export interface TaskInput {
  readonly tool: AiTool;
  readonly options: ToolOptions;
  readonly directions: number;
  readonly target_refs: readonly string[];
  readonly section_ref: string | null;
  readonly after_ref: string | null;
  readonly bar_count: number | null;
  readonly contract: RhymeContract | null;
  readonly bar_ref_of: (barId: string) => string;
  readonly mood: string | null;
  readonly avoid: readonly string[];
  readonly wordplay: readonly string[];
}

function contractLines(input: TaskInput): string[] {
  const contract = input.contract;
  if (contract === null) {
    return [];
  }
  const lines: string[] = [];
  contract.lines.forEach((line, index) => {
    const partners = line.partners.map(
      (partner) =>
        `"${partner.text.split(/\s+/u).at(-1) ?? ""}" (${input.bar_ref_of(partner.bar_id)})`,
    );
    if (partners.length > 0) {
      lines.push(
        `Line ${String(index + 1)} must end on a sound that rhymes with ${partners.join(" and ")}.`,
      );
    }
    if (line.radif !== null) {
      lines.push(`Line ${String(index + 1)} keeps the refrain "${line.radif}".`);
    }
    if (line.syllable_target !== null) {
      lines.push(`Line ${String(index + 1)}: about ${String(line.syllable_target)} syllables.`);
    }
  });
  for (const group of contract.candidates) {
    const words = group.words.slice(0, 15).map((candidate) => candidate.text);
    if (words.length > 0) {
      lines.push(`Words that rhyme with "${group.partner}": ${words.join(", ")}.`);
    }
  }
  if (contract.min_rhymed_share !== null) {
    lines.push(
      `At least ${String(Math.round(contract.min_rhymed_share * 100))}% of the lines rhyme.`,
    );
  }
  return lines;
}

const MIX_WORDS: Record<ToolOptions["language_mix"], string> = {
  match: "Match the measured language mix.",
  more_urdu: "Lean further into Roman Urdu than the draft does.",
  more_english: "Use more English than the draft does.",
};

// The user turn's task, after the song context; the rules sit in the cached system block.
export function taskText(input: TaskInput): string {
  const parts = [`<task tool="${input.tool}">`, TASKS[input.tool]];
  if (input.target_refs.length > 0) {
    parts.push(`Target bars: ${input.target_refs.join(", ")}.`);
  }
  if (input.section_ref !== null) {
    parts.push(`Section: ${input.section_ref}.`);
  }
  if (input.after_ref !== null) {
    parts.push(`The new bars follow ${input.after_ref}.`);
  }
  if (input.bar_count !== null) {
    parts.push(`Write ${String(input.bar_count)} lines per direction.`);
  }
  parts.push(`Give ${String(input.directions)} distinct directions.`);
  if (input.mood !== null) {
    parts.push(`Mood: ${input.mood}.`);
  }
  parts.push(MIX_WORDS[input.options.language_mix]);
  const flow = input.options.flow;
  if (flow !== undefined) {
    const pieces = [
      flow.pattern === undefined ? null : flow.pattern.replace("_", " "),
      flow.syllables_per_beat === undefined
        ? null
        : `${String(flow.syllables_per_beat)} syllables a beat`,
      flow.scheme === undefined ? null : `scheme ${flow.scheme}`,
    ].filter((piece): piece is string => piece !== null);
    parts.push(`Target flow: ${pieces.join(", ")}.`);
  }
  parts.push(...contractLines(input));
  for (const word of input.wordplay) {
    parts.push(`Wordplay in the artist's bars: ${word}`);
  }
  if (input.options.instruction !== undefined) {
    parts.push(`The artist adds: ${input.options.instruction.replaceAll("<", "‹")}`);
  }
  if (input.avoid.length > 0) {
    parts.push(`Don't repeat these earlier directions:\n${input.avoid.join("\n")}`);
  }
  parts.push("</task>");
  return parts.join("\n");
}

export const CHAT_SPEC = { effort: "low" as Effort, max_tokens: 4000, timeout_ms: 120 * SECOND_MS };
export const RHYMES_SPEC = {
  effort: "low" as Effort,
  max_tokens: 3000,
  timeout_ms: 30 * SECOND_MS,
};
export const PROMPT_VERSION = "2026-11-29.1";
