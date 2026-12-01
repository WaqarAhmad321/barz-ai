import type {
  HistoryEvent,
  SongBeat,
  SongDetail,
  SongSummary,
  VersionDetail,
  VersionSummary,
} from "@barz/shared";
import type { SongRecord } from "./songs.repository.js";
import type { VersionRecord, VersionWithDraft } from "./versions.repository.js";

const iso = (date: Date): string => date.toISOString();

export function toSongDetail(song: SongRecord, beat: SongBeat | null): SongDetail {
  return {
    id: song.id,
    title: song.title,
    brief: song.brief,
    status: song.status,
    status_source: song.status_source,
    milestones: song.milestones,
    progress: song.progress,
    next_step: song.next_step,
    beat,
    revision: song.draft_revision,
    draft_stats: song.draft_stats,
    draft_updated_at: song.draft_updated_at === null ? null : iso(song.draft_updated_at),
    archived_at: song.archived_at === null ? null : iso(song.archived_at),
    activity_at: iso(song.activity_at),
    created_at: iso(song.created_at),
    updated_at: iso(song.updated_at),
  };
}

export function toSongSummary(song: SongRecord, beat: SongBeat | null): SongSummary {
  return {
    id: song.id,
    title: song.title,
    status: song.status,
    progress: song.progress,
    next_step: song.next_step,
    milestones: song.milestones,
    stats: song.draft_stats,
    moods: song.brief.moods,
    theme: song.brief.theme,
    beat,
    archived_at: song.archived_at === null ? null : iso(song.archived_at),
    activity_at: iso(song.activity_at),
    created_at: iso(song.created_at),
    updated_at: iso(song.updated_at),
  };
}

export function toVersionSummary(version: VersionRecord): VersionSummary {
  return {
    id: version.id,
    number: version.number,
    name: version.name,
    reason: version.reason,
    context: version.context,
    pinned_by_take: version.pinned_by_take,
    stats: version.stats,
    created_at: iso(version.created_at),
  };
}

export function toVersionDetail(version: VersionWithDraft): VersionDetail {
  return {
    ...toVersionSummary(version),
    draft: version.draft,
    draft_revision: version.draft_revision,
  };
}

export function toVersionEvent(version: VersionRecord): HistoryEvent {
  return {
    type: "version",
    id: version.id,
    at: iso(version.created_at),
    version_id: version.id,
    number: version.number,
    name: version.name,
    reason: version.reason,
  };
}
