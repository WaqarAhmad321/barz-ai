import type { ClientSession } from "mongoose";
import type {
  Brief,
  Draft,
  HistoryEvent,
  SongStatus,
  SongSummary,
  VersionReason,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { NotFoundError } from "../../core/http/errors.js";
import { createHistoryService } from "./history.service.js";
import { createPocketService, type NewSection } from "./pocket.js";
import type { Milestones } from "./progress.js";
import { createSongsContext } from "./song-state.js";
import { toVersionEvent } from "./songs.dto.js";
import { createSongsService } from "./songs.service.js";
import { createSuggestionsService } from "./suggestions.js";
import { createVersionsService, songNotFound } from "./versions.service.js";

export {
  registerBeatLibrary,
  registerHistorySource,
  registerSongDataDeleter,
  type BeatLibrary,
  type BeatLookup,
  type HistoryCursor,
  type HistorySource,
} from "./links.js";
export type { AppliedSuggestion, SuggestionChange, SuggestionSource } from "./suggestions.js";
export type { AppendedSection, ChangeSource, FoundSong, NewSection } from "./pocket.js";

export interface OwnedSong {
  id: string;
  title: string;
  brief: Brief;
  status: SongStatus;
  beat_id: string | null;
  draft_revision: number;
  milestones: Milestones;
  archived_at: Date | null;
}

export interface SongStats {
  by_status: Record<SongStatus, number>;
  archived: number;
  total: number;
  bars_written: number;
}

export interface SongEvent {
  song_id: string;
  event: HistoryEvent;
}

function build(core: CoreServices) {
  const ctx = createSongsContext(core);
  const versions = createVersionsService(ctx);
  const songs = createSongsService(ctx, versions);
  const history = createHistoryService(ctx);
  const suggestions = createSuggestionsService(ctx, versions);
  const pocket = createPocketService(ctx, versions);

  return {
    ctx,
    songs,
    versions,
    history,

    // Every function scopes by the owner first and refuses deleted songs.
    async getSongForOwner(userId: string, songId: string): Promise<OwnedSong> {
      const song = await ctx.songs.findLive(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      return {
        id: song.id,
        title: song.title,
        brief: song.brief,
        status: song.status,
        beat_id: song.beat_id,
        draft_revision: song.draft_revision,
        milestones: song.milestones,
        archived_at: song.archived_at,
      };
    },

    async getDraft(
      userId: string,
      songId: string,
      options: { version_id?: string } = {},
    ): Promise<{ draft: Draft; revision: number | null; version_id: string | null }> {
      const song = await songs.liveWithDraft(userId, songId);
      if (options.version_id === undefined) {
        return { draft: song.draft, revision: song.draft_revision, version_id: null };
      }
      const version = await ctx.versions.find(userId, songId, options.version_id);
      if (version === null) {
        throw new NotFoundError();
      }
      return { draft: version.draft, revision: null, version_id: version.id };
    },

    // The function behind POST /songs, for ideas and whatsapp.
    createSong: (userId: string, input: { title: string; section?: NewSection }) =>
      songs.create(userId, { title: input.title }, input.section),
    appendSection: (...args: Parameters<typeof pocket.appendSection>) =>
      pocket.appendSection(...args),
    findSongsByTitle: (userId: string, query: string) => pocket.findSongsByTitle(userId, query),

    applySuggestion: (...args: Parameters<typeof suggestions.applySuggestion>) =>
      suggestions.applySuggestion(...args),
    snapshotVersion: (
      userId: string,
      songId: string,
      reason: VersionReason,
      session?: ClientSession,
    ) => versions.snapshotVersion(userId, songId, reason, session),
    pinVersion: (...args: Parameters<typeof versions.pinVersion>) => versions.pinVersion(...args),

    async setSongMilestones(userId: string, songId: string, patch: Partial<Milestones>) {
      await songs.setMilestones(userId, songId, patch);
    },

    countSongsByBeat: (userId: string, beatIds: readonly string[]) =>
      ctx.songs.countByBeat(userId, beatIds),

    clearBeatReferences: (userId: string, beatId: string, session?: ClientSession) =>
      ctx.songs.clearBeat(userId, beatId, core.clock.now(), session),

    async listForDashboard(userId: string, options: { limit: number }): Promise<SongSummary[]> {
      const page = await songs.list(userId, {
        limit: options.limit,
        archived: false,
        sort: "recent",
      });
      return page.items;
    },

    async getSongStats(userId: string): Promise<SongStats> {
      const rows = await ctx.songs.statusCounts(userId);
      const by_status: Record<SongStatus, number> = {
        idea: 0,
        writing: 0,
        recording: 0,
        mixing: 0,
        finished: 0,
      };
      let archived = 0;
      let total = 0;
      let bars = 0;
      for (const row of rows) {
        total += row.count;
        bars += row.bars;
        if (row._id.archived) {
          archived += row.count;
        } else {
          by_status[row._id.status] += row.count;
        }
      }
      return { by_status, archived, total, bars_written: bars };
    },

    getSongTitles: (userId: string, songIds: readonly string[]) =>
      ctx.songs.titles(userId, songIds),

    // Newest song creations, status changes and named versions across the artist's live songs.
    async listRecentSongEvents(userId: string, options: { limit: number }): Promise<SongEvent[]> {
      const recent = await ctx.songs.list(userId, {
        archived: false,
        sort: "created",
        limit: options.limit,
        after: null,
      });
      const archivedToo = await ctx.songs.list(userId, {
        archived: true,
        sort: "created",
        limit: options.limit,
        after: null,
      });
      const created: SongEvent[] = [...recent, ...archivedToo].map((song) => ({
        song_id: song.id,
        event: { type: "created", id: song.id, at: song.created_at.toISOString() },
      }));
      const statuses: SongEvent[] = (
        await ctx.songs.recentStatusChanges(userId, options.limit)
      ).map((row) => ({
        song_id: row.song_id.toHexString(),
        event: {
          type: "status",
          id: row.change.id.toHexString(),
          at: row.change.at.toISOString(),
          from: row.change.from,
          to: row.change.to,
          source: row.change.source,
        },
      }));
      const liveIds = [...new Set([...created, ...statuses].map((item) => item.song_id))];
      const allLive = await ctx.songs.titles(userId, liveIds);
      const named: SongEvent[] = (
        await ctx.versions.recentNamed(userId, [...allLive.keys()], options.limit)
      ).map((version) => ({ song_id: version.song_id, event: toVersionEvent(version) }));
      return [...created, ...statuses, ...named]
        .filter((item) => allLive.has(item.song_id))
        .sort((a, b) => {
          const byTime = new Date(b.event.at).getTime() - new Date(a.event.at).getTime();
          return byTime !== 0 ? byTime : a.event.id < b.event.id ? 1 : -1;
        })
        .slice(0, options.limit);
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await ctx.versions.deleteAllForUser(userId);
      await ctx.songs.deleteAllForUser(userId);
    },
  };
}

export type SongsModule = ReturnType<typeof build>;

const modules = new WeakMap<CoreServices, SongsModule>();

// One instance per app, shared by the songs router and every module that calls songs.
export function songsModule(core: CoreServices): SongsModule {
  let module = modules.get(core);
  if (module === undefined) {
    module = build(core);
    modules.set(core, module);
  }
  return module;
}
