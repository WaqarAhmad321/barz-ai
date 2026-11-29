import type { Draft, ToolTarget } from "@barz/shared";
import type { ContractTarget } from "@barz/shared/engine";
import type { RefMap } from "./prompts/context.js";
import type { ProposeLyricsInput } from "./prompts/schemas.js";
import type { SuggestionOriginal } from "./suggestions.repository.js";
import { NEW_SECTION_RHYMED_SHARE } from "./verify.js";

export interface ResolvedProposal {
  readonly target: ToolTarget;
  readonly original: SuggestionOriginal;
  readonly contract: ContractTarget;
}

const NO_ORIGINAL: SuggestionOriginal = { bars: null, title: null, brief: null };

function unknown(ref: string): { error: string } {
  return { error: `Unknown reference "${ref}". Use only the B and S numbers in the song context.` };
}

// Maps the model's refs back to draft ids; any ref that isn't in the draft rejects the proposal.
export function resolveProposal(
  input: ProposeLyricsInput,
  draft: Draft,
  refs: RefMap,
): ResolvedProposal | { error: string } {
  const barCount = input.directions[0]?.lines.length ?? 1;
  const sectionRef = input.section?.trim().toUpperCase();
  const sectionId = sectionRef === undefined ? undefined : refs.sections.get(sectionRef);
  if (sectionRef !== undefined && sectionId === undefined) {
    return unknown(sectionRef);
  }

  if (input.kind === "rewrite") {
    const located = (input.bars ?? []).map((ref) => ({
      ref,
      bar: refs.bars.get(ref.trim().toUpperCase()),
    }));
    const missing = located.find((entry) => entry.bar === undefined);
    if (missing !== undefined) {
      return unknown(missing.ref);
    }
    const bars = located.flatMap((entry) => (entry.bar === undefined ? [] : [entry.bar]));
    const first = bars[0];
    if (first === undefined) {
      return { error: "A rewrite names the bars it replaces, such as B4 and B5." };
    }
    const section = draft.sections.find((candidate) => candidate.id === first.section_id);
    const start = section?.bars.findIndex((bar) => bar.id === first.bar_id) ?? -1;
    const run = section?.bars.slice(start, start + bars.length) ?? [];
    if (
      section === undefined ||
      run.map((bar) => bar.id).join("|") !== bars.map((bar) => bar.bar_id).join("|")
    ) {
      return { error: "A rewrite replaces bars that follow each other in one section." };
    }
    const barIds = run.map((bar) => bar.id);
    return {
      target: { section_id: section.id, bar_ids: barIds },
      original: { ...NO_ORIGINAL, bars: run.map((bar) => ({ bar_id: bar.id, text: bar.text })) },
      contract: {
        kind: "replace",
        section_id: section.id,
        bar_ids: barIds,
        keep_end_rhyme: true,
        keep_syllables: true,
      },
    };
  }

  if (input.kind === "continue") {
    const afterRef = input.after?.trim().toUpperCase();
    const after = afterRef === undefined ? undefined : refs.bars.get(afterRef);
    if (afterRef !== undefined && after === undefined) {
      return unknown(afterRef);
    }
    const section = draft.sections.find(
      (candidate) => candidate.id === (after?.section_id ?? sectionId),
    );
    if (section === undefined) {
      return { error: "Continue names the section it writes in, such as S2." };
    }
    const afterBarId = after?.bar_id ?? section.bars.at(-1)?.id ?? null;
    return {
      target: {
        section_id: section.id,
        ...(afterBarId === null ? {} : { insert_after_bar_id: afterBarId }),
      },
      original: NO_ORIGINAL,
      contract: {
        kind: "insert",
        section_id: section.id,
        after_bar_id: afterBarId,
        bar_count: barCount,
      },
    };
  }

  return {
    target: sectionId === undefined ? {} : { section_id: sectionId },
    original: NO_ORIGINAL,
    contract: {
      kind: "new_section",
      section_type: input.kind,
      bar_count: barCount,
      min_rhymed_share: NEW_SECTION_RHYMED_SHARE,
    },
  };
}
