import { DIRECTION_FLAGS, type Direction } from "@barz/shared";
import type { Engine, RhymeCheck, RhymeContract } from "@barz/shared/engine";

type DirectionFlag = (typeof DIRECTION_FLAGS)[number];
type Checks = NonNullable<Direction["checks"]>;

const MIX_DRIFT_POINTS = 25;
export const NEW_SECTION_RHYMED_SHARE = 0.5;
// A verse is bars, so nearly every line must rhyme; two bars in sixteen may breathe.
export const VERSE_RHYMED_SHARE = 0.85;

function isDirectionFlag(flag: string): flag is DirectionFlag {
  return DIRECTION_FLAGS.some((known) => known === flag);
}

function lastWord(text: string): string {
  return text.trim().split(/\s+/u).at(-1) ?? "";
}

function clampScore(score: number): number {
  return Math.min(1, Math.max(0, score));
}

export interface VerifiedLines {
  readonly checks: Checks;
  readonly flags: DirectionFlag[];
  readonly passed: boolean;
}

// The engine checks every line against the contract; mix and script are checked beside it.
export function verifyLines(
  engine: Engine,
  contract: RhymeContract,
  lines: readonly string[],
  contextMix: { en_pct: number } | null,
): VerifiedLines {
  const check: RhymeCheck = engine.checkRhymes({ contract, lines: [...lines] });
  const mix = engine.languageMix([...lines]);
  const script = engine.detectScript(lines.join(" "));
  const flags = new Set<DirectionFlag>();
  for (const flag of check.flags) {
    if (isDirectionFlag(flag)) {
      flags.add(flag);
    }
  }
  for (const line of check.lines) {
    for (const flag of line.flags) {
      if (isDirectionFlag(flag)) {
        flags.add(flag);
      }
    }
  }
  if (
    contextMix !== null &&
    script !== "urdu" &&
    Math.abs(mix.en_pct - contextMix.en_pct) > MIX_DRIFT_POINTS
  ) {
    flags.add("mix_drift");
  }
  const checks: Checks = {
    contract_met: check.contract_met,
    rhyme_pairs: check.lines.flatMap((line) =>
      line.pairs.map((pair) => ({
        line_index: line.position,
        word: line.end_word ?? lastWord(line.text),
        partner_word: lastWord(pair.with.text),
        partner_bar_id: pair.with.bar_id ?? null,
        partner_line_index: pair.with.position ?? null,
        kind: pair.kind,
        score: clampScore(pair.score),
      })),
    ),
    syllables: check.lines.map((line, index) => ({
      line_index: line.position,
      count: line.syllables,
      original: contract.lines[index]?.original?.syllables ?? null,
    })),
    language_mix:
      script === "urdu" ? null : { en_pct: mix.en_pct, ru_pct: mix.ru_pct, ur_pct: mix.ur_pct },
    script,
    flow_target:
      check.flow_target === null
        ? null
        : {
            syllables_per_beat_target: check.flow_target.syllables_per_beat,
            syllables_per_beat_measured: [...check.flow_target.measured],
            scheme_target: check.flow_target.scheme,
            scheme_measured: check.flow_target.letters === "" ? null : check.flow_target.letters,
            met: check.flow_target.met,
          },
  };
  const passed = check.contract_met && !flags.has("not_a_rhyme") && !flags.has("flow_missed");
  return { checks, flags: [...flags], passed };
}

// Plain-language lines for the one repair round: which line failed and how.
export function repairNotes(
  index: number,
  verified: VerifiedLines,
  lines: readonly string[],
): string[] {
  const notes: string[] = [];
  for (const pair of verified.checks.rhyme_pairs) {
    if (pair.kind === "weak" || pair.kind === "none" || pair.kind === "identical") {
      notes.push(
        `Direction ${String(index + 1)}, line ${String(pair.line_index + 1)} ("${lines[pair.line_index] ?? ""}"): "${pair.word}" scores ${pair.score.toFixed(2)} against "${pair.partner_word}", not a real rhyme.`,
      );
    }
  }
  const flow = verified.checks.flow_target;
  if (flow !== null && !flow.met) {
    notes.push(
      `Direction ${String(index + 1)} misses the target flow: measured ${flow.syllables_per_beat_measured.map((v) => v.toFixed(1)).join(", ")} a beat, asked ${String(flow.syllables_per_beat_target ?? "-")}; scheme ${flow.scheme_measured ?? "-"}, asked ${flow.scheme_target ?? "-"}.`,
    );
  }
  if (notes.length === 0 && !verified.passed) {
    notes.push(`Direction ${String(index + 1)} doesn't keep the rhyme the section needs.`);
  }
  return notes;
}
