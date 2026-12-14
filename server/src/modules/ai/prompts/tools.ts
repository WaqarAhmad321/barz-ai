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
  verse: {
    effort: "medium",
    max_tokens: 16000,
    timeout_ms: 150 * SECOND_MS,
    default_directions: 2,
  },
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
    "Turn the target bars into a punchline. Set it up early, in the earlier bars or the first half of the bar, and land the twist on the last bar's final words: a double meaning with two real senses (across Urdu and English when the mix allows), an idiom pictured literally, a mirror line that flips its first half, or a callback to an earlier bar. Use a different move in each direction and never explain the joke inside the lyric; the explanation names the move and both senses. Each direction has exactly as many lines as the target.",
  metaphor:
    "Rework the target bars around one image that fits the song: a simile or metaphor from daily life held across all the target lines, an idiom pictured literally, or a word whose two senses both fit the picture. Avoid stock images (broken heart, cold world, lion, fire). Use a different image in each direction and name it in the explanation. Each direction has exactly as many lines as the target.",
  continue:
    "Write the next bars of the section, following its scheme and flow. Close any open rhyme pair first.",
  hook: "Write a hook for the song: short, repeatable, the song's idea in a line or two, and simpler than its verses. Use few, short words and open vowels that can be held or sung; build it on a question, a plea, a promise or a name called out, or on a phrase that could be the title. A repeated phrase or a held refrain is welcome. At least one rhyme per two lines. Make the directions differ in delivery (sung, chanted or spoken) and say which in the label.",
  chorus:
    "Write a chorus for the song, with at least half its lines rhymed. It carries the song's central line and returns to it by repetition or a held refrain; keep it lighter and more singable than the verses, with open vowels on the held words.",
  bridge:
    "Write a bridge that shifts the song before its last section by changing one thing: the energy or mood, who speaks or who is addressed, the tense, or the density (short sung lines after dense bars). It answers or reframes the song's idea instead of repeating it. At least half its lines rhyme.",
  verse:
    "Write a full verse for the song, as many bars as asked (16 by default): rap bars first (QB-00), held to the quality bar (QB-01 to QB-10). Every couplet lands a sound rhyme, multisyllabic where it can, with internal rhymes through the bars and a punchline, twist or quotable line every two to four bars; at least two bars should be worth rewinding. Take the theme and mood from the brief, the pocket from the beat's BPM and from the artist's existing bars when there are any, and the language ratio from the measured mix. It is one train of thought that builds: open inside a specific moment, take a turn, and close on a bar that lands or reframes, never a moral. Vary the scheme and the bar lengths, but no bar may read like prose. Each direction is a complete verse with its own angle, and the directions differ in shape too: one can run as a message to one person, hold one fact back for a late reveal, or give the other side its say. The explanation names the angle in one sentence.",
  titles:
    "Suggest song titles that are short and easy to say. Vary the kind and the language across directions: a word with two meanings, a phrase from the draft or hook, a question, a place, time or object from the song, a single mood word. Each direction is one title with a short reason.",
  concept:
    "Shape the song's concept. Each direction gives a logline, an angle, an emotional arc, a point of view and imagery. The angle is a specific frame, not a topic: a last message, one object, one night, a letter or voice note to one person, a time and a place, a then-and-now, a question the song answers, or one fact held back for the last verse. The arc ends on a turn or a reframe, not more of the start. The point of view says who speaks to whom: first person, a story about someone, an address to one person, a dialogue, or both sides of one story. The imagery names concrete anchors (a place, an object, a sound, a time of day) and one image the song can hold throughout. The directions differ in angle, not just wording.",
  structure:
    "Suggest a song structure: ordered sections with bar counts and a short energy note each, with bar counts that fit the beat's BPM and any length the brief gives. Make the directions differ in shape, not just bar counts: hook first or verse first, a sung hook against dense verses, one long verse with no chorus, two parts split by a beat switch, a second verse from the other person's side, room for a second voice, or a short spoken skit or voice note when it serves the story, such as an outro that reveals who the song was for. Each energy note says what changes there: density, delivery, voice or beat.",
  feedback:
    "Review the bars and give concrete notes tied to bar refs: rhymes, scheme, syllables, repetition, imagery, clarity, consistency and wordplay. Also look for craft: abstract bars a concrete detail would sharpen, stock images or images that change every bar, a held ending that reuses its rhyme word, set-ups never paid off, a hook denser than its verses, preaching where a story or a question would land better, a moral spelled out where the verse could end open, and a confession kept flattering where one petty or unflattering detail would ring truer. Base wordplay notes on the listed wordplay candidates, naming both senses and whether the pun works when heard. Where new wording helps, give it in rewrite_lines for exactly the bars named. Praise what works too, naming the move.",
  flow_feedback:
    "Review the section's flow using the measured syllables and pace. Point at bars that break the section's range, and give rewrite_lines that keep the rhyme and fit the range. First ask whether a break is deliberate: a short line after long ones, a spoken aside, a held or sung line, a set-up repeated before a silent beat, or a sudden double-time run can be the point, so say so instead of flattening it. Name what steadies the flow (a repeated opening, a held refrain, reduplication, a mirror line) and the consonant pile-ups that trip it.",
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
export const PROMPT_VERSION = "2026-12-15.1";
