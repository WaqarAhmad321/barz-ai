import type { ClientSession } from "mongoose";
import { draft as draftSchema, type Draft, type Section, type SectionType } from "@barz/shared";
import { ConflictError } from "../../core/http/errors.js";
import { newDraftId } from "./draft.js";
import { autoAdvance, derive, type SongsContext } from "./song-state.js";
import type { SongWithDraft } from "./songs.repository.js";
import { revisionConflict, songNotFound, type VersionsService } from "./versions.service.js";

interface NewBar {
  text: string;
}

export type SuggestionChange =
  | {
      kind: "replace_bars";
      section_id: string;
      bar_ids: readonly string[];
      original_texts: readonly string[];
      new_bars: readonly NewBar[];
    }
  | {
      kind: "insert_bars";
      section_id: string;
      after_bar_id: string | null;
      new_bars: readonly NewBar[];
    }
  | {
      kind: "insert_sections";
      after_section_id: string | null;
      sections: readonly { type: SectionType; label: string; bars: readonly NewBar[] }[];
    }
  | { kind: "set_title"; title: string }
  | { kind: "update_brief"; theme?: string; story?: string; notes_append?: string };

export interface SuggestionSource {
  suggestion_id: string;
  suggestion_kind: string;
}

export interface AppliedSuggestion {
  draft: Draft;
  revision: number;
  version_id: string;
  applied_bar_ids: string[];
}

function targetChanged(): ConflictError {
  return new ConflictError(
    "draft_target_changed",
    "Those bars changed since the suggestion was made, so it wasn't applied. Ask again.",
  );
}

function limitReached(): ConflictError {
  return new ConflictError(
    "draft_limit_reached",
    "Accepting this would make the song longer than a draft can hold.",
  );
}

function withNewIds(bars: readonly NewBar[]) {
  return bars.map((bar) => ({ id: newDraftId(), text: bar.text.normalize("NFC") }));
}

function sectionAt(draft: Draft, sectionId: string): { section: Section; index: number } {
  const index = draft.sections.findIndex((section) => section.id === sectionId);
  const section = draft.sections[index];
  if (section === undefined) {
    throw targetChanged();
  }
  return { section, index };
}

function replaceSection(draft: Draft, index: number, section: Section): Draft {
  return { sections: draft.sections.map((current, at) => (at === index ? section : current)) };
}

// The new draft and the ids of the bars the change wrote; checks every target against the
// draft as it is now, so a suggestion never lands on different words.
export function applyToDraft(
  draft: Draft,
  change: Extract<SuggestionChange, { kind: "replace_bars" | "insert_bars" | "insert_sections" }>,
): { draft: Draft; applied: string[] } {
  if (change.kind === "replace_bars") {
    const { section, index } = sectionAt(draft, change.section_id);
    const start = section.bars.findIndex((bar) => bar.id === change.bar_ids[0]);
    const targets = section.bars.slice(start, start + change.bar_ids.length);
    const matches =
      start >= 0 &&
      change.bar_ids.length === change.original_texts.length &&
      targets.length === change.bar_ids.length &&
      targets.every(
        (bar, at) =>
          bar.id === change.bar_ids[at] &&
          bar.text.normalize("NFC") === change.original_texts[at]?.normalize("NFC"),
      );
    if (!matches) {
      throw targetChanged();
    }
    const fresh = withNewIds(change.new_bars);
    const bars = [
      ...section.bars.slice(0, start),
      ...fresh,
      ...section.bars.slice(start + targets.length),
    ];
    return {
      draft: replaceSection(draft, index, { ...section, bars }),
      applied: fresh.map((b) => b.id),
    };
  }
  if (change.kind === "insert_bars") {
    const { section, index } = sectionAt(draft, change.section_id);
    const after =
      change.after_bar_id === null
        ? -1
        : section.bars.findIndex((bar) => bar.id === change.after_bar_id);
    if (change.after_bar_id !== null && after < 0) {
      throw targetChanged();
    }
    const fresh = withNewIds(change.new_bars);
    const bars = [...section.bars.slice(0, after + 1), ...fresh, ...section.bars.slice(after + 1)];
    return {
      draft: replaceSection(draft, index, { ...section, bars }),
      applied: fresh.map((b) => b.id),
    };
  }
  const after =
    change.after_section_id === null
      ? draft.sections.length - 1
      : draft.sections.findIndex((section) => section.id === change.after_section_id);
  if (change.after_section_id !== null && after < 0) {
    throw targetChanged();
  }
  const fresh: Section[] = change.sections.map((section) => ({
    id: newDraftId(),
    type: section.type,
    label: section.label.normalize("NFC"),
    bars: withNewIds(section.bars),
  }));
  return {
    draft: {
      sections: [
        ...draft.sections.slice(0, after + 1),
        ...fresh,
        ...draft.sections.slice(after + 1),
      ],
    },
    applied: fresh.flatMap((section) => section.bars.map((bar) => bar.id)),
  };
}

const NOTES_SEPARATOR = "\n\n";

export function createSuggestionsService(ctx: SongsContext, versionsService: VersionsService) {
  const { core, songs } = ctx;

  async function applyBriefOrTitle(
    userId: string,
    song: SongWithDraft,
    change: Extract<SuggestionChange, { kind: "set_title" | "update_brief" }>,
    session: ClientSession,
  ): Promise<SongWithDraft> {
    const now = core.clock.now();
    const set: Record<string, unknown> = {};
    const next = { ...song, brief: { ...song.brief } };
    if (change.kind === "set_title") {
      next.title = change.title;
      set.title = change.title;
    } else {
      if (change.theme !== undefined) {
        next.brief.theme = change.theme;
        set["brief.theme"] = change.theme;
      }
      if (change.story !== undefined) {
        next.brief.story = change.story;
        set["brief.story"] = change.story;
      }
      if (change.notes_append !== undefined) {
        const notes =
          song.brief.notes === null
            ? change.notes_append
            : `${song.brief.notes}${NOTES_SEPARATOR}${change.notes_append}`;
        next.brief.notes = notes;
        set["brief.notes"] = notes;
      }
    }
    const updated = await songs.update(
      userId,
      song.id,
      { set: { ...set, ...derive(next), activity_at: now, updated_at: now } },
      session,
    );
    if (updated === null) {
      throw songNotFound();
    }
    return updated;
  }

  return {
    // Runs inside the caller's transaction and never commits it (ai accepts a suggestion).
    async applySuggestion(
      userId: string,
      songId: string,
      change: SuggestionChange,
      expectedRevision: number,
      session: ClientSession,
      source?: SuggestionSource,
    ): Promise<AppliedSuggestion> {
      const song = await songs.findLiveWithDraft(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      if (song.draft_revision !== expectedRevision) {
        throw revisionConflict({ revision: song.draft_revision });
      }
      const snapshot = await versionsService.snapshotDraft(
        userId,
        song,
        song.draft,
        { reason: "ai_accept", context: source ?? null },
        session,
      );
      if (change.kind === "set_title" || change.kind === "update_brief") {
        const updated = await applyBriefOrTitle(userId, song, change, session);
        return {
          draft: updated.draft,
          revision: updated.draft_revision,
          version_id: snapshot.id,
          applied_bar_ids: [],
        };
      }
      const applied = applyToDraft(song.draft, change);
      if (!draftSchema.safeParse(applied.draft).success) {
        throw limitReached();
      }
      const now = core.clock.now();
      const advance = autoAdvance(song, { draft: applied.draft, milestones: song.milestones }, now);
      const status = advance?.status ?? song.status;
      const saved = await songs.saveDraft(
        userId,
        songId,
        expectedRevision,
        {
          draft: applied.draft,
          ...derive({ ...song, draft: applied.draft, status }),
          status,
          draft_updated_at: now,
          activity_at: now,
          updated_at: now,
        },
        advance?.push ?? {},
        session,
      );
      if (saved === null) {
        throw revisionConflict({ revision: song.draft_revision });
      }
      return {
        draft: saved.draft,
        revision: saved.draft_revision,
        version_id: snapshot.id,
        applied_bar_ids: applied.applied,
      };
    },
  };
}
