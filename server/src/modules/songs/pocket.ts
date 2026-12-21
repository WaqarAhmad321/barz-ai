import {
  draft as draftSchema,
  POCKET_SONG_MATCHES_MAX,
  SONG_LIMIT,
  type SectionType,
  type SongStatus,
} from "@barz/shared";
import { AppError, ConflictError } from "../../core/http/errors.js";
import { autoAdvance, derive, type SongsContext } from "./song-state.js";
import { applyToDraft } from "./suggestions.js";
import { rankByTitle } from "./title-match.js";
import { revisionConflict, songNotFound, type VersionsService } from "./versions.service.js";

export type ChangeSource = "whatsapp" | "web";

export interface NewSection {
  readonly type: SectionType;
  readonly label: string;
  readonly bars: readonly string[];
}

export interface AppendedSection {
  song_id: string;
  title: string;
  revision: number;
  version_id: string;
  bar_count: number;
}

export interface FoundSong {
  id: string;
  title: string;
  status: SongStatus;
  activity_at: Date;
  exact: boolean;
}

function draftFull(): ConflictError {
  return new ConflictError(
    "draft_limit_reached",
    "This song's draft is full. Make room in the studio before adding more bars.",
  );
}

function songArchived(): ConflictError {
  return new ConflictError(
    "song_archived",
    "This song is archived. Unarchive it in the studio to add bars.",
  );
}

function isRevisionConflict(error: unknown): boolean {
  return error instanceof AppError && error.code === "revision_conflict";
}

// The studio's rules (bounds, revisions, versions) applied to bars that arrive outside the editor.
export function createPocketService(ctx: SongsContext, versionsService: VersionsService) {
  const { core, songs } = ctx;

  async function appendOnce(userId: string, songId: string, section: NewSection) {
    return core.withTransaction(async (session) => {
      const song = await songs.findLiveWithDraft(userId, songId);
      if (song === null) {
        throw songNotFound();
      }
      if (song.archived_at !== null) {
        throw songArchived();
      }
      const applied = applyToDraft(song.draft, {
        kind: "insert_sections",
        after_section_id: null,
        sections: [{ ...section, bars: section.bars.map((text) => ({ text })) }],
      });
      if (!draftSchema.safeParse(applied.draft).success) {
        throw draftFull();
      }
      const now = core.clock.now();
      const advance = autoAdvance(song, { draft: applied.draft, milestones: song.milestones }, now);
      const status = advance?.status ?? song.status;
      const saved = await songs.saveDraft(
        userId,
        songId,
        song.draft_revision,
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
      // Taken after the guarded write: aborting a transaction that already saved a version
      // document trips Mongoose's session reset (strict `__v`), so nothing is created before it.
      const version = await versionsService.snapshotDraft(
        userId,
        song,
        song.draft,
        { reason: "before_import" },
        session,
      );
      return {
        song_id: saved.id,
        title: saved.title,
        revision: saved.draft_revision,
        version_id: version.id,
        bar_count: section.bars.length,
      };
    });
  }

  return {
    // A save from another device between the read and the write costs one retry, not the bars.
    async appendSection(
      userId: string,
      songId: string,
      section: NewSection,
      source: ChangeSource,
    ): Promise<AppendedSection> {
      let appended: AppendedSection;
      try {
        appended = await appendOnce(userId, songId, section);
      } catch (error) {
        if (!isRevisionConflict(error)) throw error;
        appended = await appendOnce(userId, songId, section);
      }
      core.logger.info(
        { song_id: songId, source, bar_count: appended.bar_count },
        "section appended",
      );
      return appended;
    },

    async findSongsByTitle(userId: string, query: string): Promise<FoundSong[]> {
      const living = await songs.list(userId, {
        archived: false,
        sort: "recent",
        limit: SONG_LIMIT,
        after: null,
      });
      return rankByTitle(living, query, POCKET_SONG_MATCHES_MAX).map(({ song, match }) => ({
        id: song.id,
        title: song.title,
        status: song.status,
        activity_at: song.activity_at,
        exact: match === "exact",
      }));
    },
  };
}
