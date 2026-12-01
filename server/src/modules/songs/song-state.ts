import { Types } from "mongoose";
import type { Brief, Draft, SongStatus } from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { draftStats, hasText, searchText } from "./draft.js";
import { automaticStatus, computeProgress, type Milestones } from "./progress.js";
import { createSongsRepository, type DerivedFields, type SongRecord } from "./songs.repository.js";
import { createVersionsRepository } from "./versions.repository.js";

export const STATUS_HISTORY_KEPT = 50;
export const ROLLING_VERSIONS_KEPT = 50;

export type SongsCore = CoreServices;

export interface SongsContext {
  core: SongsCore;
  songs: ReturnType<typeof createSongsRepository>;
  versions: ReturnType<typeof createVersionsRepository>;
}

export function createSongsContext(core: SongsCore): SongsContext {
  return {
    core,
    songs: createSongsRepository(core.db),
    versions: createVersionsRepository(core.db),
  };
}

export interface SongShape {
  title: string;
  brief: Brief;
  draft: Draft;
  beat_id: string | null;
  milestones: Milestones;
  status: SongStatus;
}

export function ideaDescribed(brief: Brief): boolean {
  return brief.theme !== null || brief.story !== null || brief.notes !== null;
}

export function derive(song: SongShape): DerivedFields {
  const stats = draftStats(song.draft);
  return {
    draft_stats: stats,
    search_text: searchText(song.title, song.brief, song.draft),
    ...computeProgress({
      idea_described: ideaDescribed(song.brief),
      bar_count: stats.bar_count,
      has_beat: song.beat_id !== null,
      milestones: song.milestones,
      status: song.status,
    }),
  };
}

// The status_history push and status for an automatic move, or nothing when there is none.
export function autoAdvance(
  song: Pick<SongRecord, "status" | "status_source">,
  evidence: { draft: Draft; milestones: Milestones },
  now: Date,
): { status: SongStatus; push: Record<string, unknown> } | null {
  if (song.status_source === "artist") {
    return null;
  }
  const next = automaticStatus(song.status, {
    has_text: hasText(evidence.draft),
    milestones: evidence.milestones,
  });
  if (next === song.status) {
    return null;
  }
  return { status: next, push: statusPush(song.status, next, "auto", now) };
}

export function statusPush(
  from: SongStatus,
  to: SongStatus,
  source: "auto" | "artist",
  now: Date,
): Record<string, unknown> {
  return {
    status_history: {
      $each: [{ id: new Types.ObjectId(), from, to, source, at: now }],
      $slice: -STATUS_HISTORY_KEPT,
    },
  };
}
