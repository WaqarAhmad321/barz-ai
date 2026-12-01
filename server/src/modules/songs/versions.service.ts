import type { ClientSession } from "mongoose";
import {
  NAMED_VERSIONS_MAX,
  type Draft,
  type RestoreResult,
  type VersionDetail,
  type VersionPage,
  type VersionReason,
  type VersionSummary,
} from "@barz/shared";
import { ConflictError, NotFoundError, ValidationError } from "../../core/http/errors.js";
import { contentHash, draftStats } from "./draft.js";
import { toVersionDetail, toVersionSummary } from "./songs.dto.js";
import { autoAdvance, derive, ROLLING_VERSIONS_KEPT, type SongsContext } from "./song-state.js";
import type { SongWithDraft } from "./songs.repository.js";
import type { VersionContext, VersionRecord } from "./versions.repository.js";

const FINISHED_NAME = "Finished";
const CURSOR_PATTERN = /^[1-9]\d{0,9}$/u;

export function songNotFound(): NotFoundError {
  return new NotFoundError("This song isn't in your studio. It may have been deleted.");
}

export function revisionConflict(current: object): ConflictError {
  return new ConflictError(
    "revision_conflict",
    "The lyrics changed in another tab or device. Merge and save again.",
    { extensions: { current } },
  );
}

function versionLimit(): ConflictError {
  return new ConflictError(
    "version_limit_reached",
    `A song keeps at most ${String(NAMED_VERSIONS_MAX)} named versions. Delete or unname one first.`,
  );
}

function encodeNumberCursor(number: number): string {
  return Buffer.from(String(number), "utf8").toString("base64url");
}

function decodeNumberCursor(cursor: string): number {
  const text = Buffer.from(cursor, "base64url").toString("utf8");
  if (!CURSOR_PATTERN.test(text)) {
    throw new ValidationError({ cursor: ["Must be a cursor returned by a previous page."] });
  }
  return Number(text);
}

export interface SnapshotOptions {
  reason: VersionReason;
  name?: string | null;
  context?: VersionContext | null;
  pin?: boolean;
}

export function createVersionsService(ctx: SongsContext) {
  const { core, songs, versions } = ctx;

  async function liveSong(userId: string, songId: string): Promise<SongWithDraft> {
    const song = await songs.findLiveWithDraft(userId, songId);
    if (song === null) {
      throw songNotFound();
    }
    return song;
  }

  async function ensureNamedRoom(userId: string, songId: string, session?: ClientSession) {
    if ((await versions.countNamed(userId, songId, session)) >= NAMED_VERSIONS_MAX) {
      throw versionLimit();
    }
  }

  // Automatic snapshots reuse the newest version when it already holds the same lyrics.
  async function snapshotDraft(
    userId: string,
    song: SongWithDraft,
    draft: Draft,
    options: SnapshotOptions,
    session?: ClientSession,
  ): Promise<VersionRecord> {
    const name = options.name ?? null;
    const pin = options.pin ?? false;
    const hash = contentHash(draft);
    if (options.reason !== "manual") {
      const newest = await versions.newest(userId, song.id, session);
      if (newest?.content_hash === hash) {
        if (pin && !newest.pinned_by_take) {
          return (await versions.pin(userId, song.id, newest.id, session)) ?? newest;
        }
        return newest;
      }
    }
    if (name !== null) {
      await ensureNamedRoom(userId, song.id, session);
    }
    const number = await songs.nextVersionNumber(userId, song.id, session);
    if (number === null) {
      throw songNotFound();
    }
    const created = await versions.insert(
      userId,
      song.id,
      {
        number,
        name,
        reason: options.reason,
        context: options.context ?? null,
        pinned_by_take: pin,
        draft,
        draft_revision: song.draft_revision,
        stats: draftStats(draft),
        content_hash: hash,
        created_at: core.clock.now(),
      },
      session,
    );
    if (name === null && !pin) {
      await versions.pruneRolling(userId, song.id, ROLLING_VERSIONS_KEPT, session);
    }
    return created;
  }

  // FR-SONG-03: null at the named-version cap, so the status still changes.
  async function snapshotFinished(userId: string, song: SongWithDraft, session?: ClientSession) {
    const newest = await versions.newest(userId, song.id, session);
    const sameLyrics = newest?.content_hash === contentHash(song.draft);
    if (newest !== null && sameLyrics && newest.name !== null) {
      return newest.id;
    }
    if ((await versions.countNamed(userId, song.id, session)) >= NAMED_VERSIONS_MAX) {
      return null;
    }
    if (newest !== null && sameLyrics) {
      return (
        (await versions.setName(userId, song.id, newest.id, FINISHED_NAME, session))?.id ?? null
      );
    }
    const created = await snapshotDraft(
      userId,
      song,
      song.draft,
      { reason: "finished", name: FINISHED_NAME },
      session,
    );
    return created.id;
  }

  return {
    snapshotDraft,
    snapshotFinished,

    async snapshotVersion(
      userId: string,
      songId: string,
      reason: VersionReason,
      session?: ClientSession,
    ): Promise<{ version_id: string; number: number }> {
      const run = async (active?: ClientSession) => {
        const song = await songs.findLiveWithDraft(userId, songId);
        if (song === null) {
          throw songNotFound();
        }
        const version = await snapshotDraft(
          userId,
          song,
          song.draft,
          { reason, pin: reason === "take" },
          active,
        );
        return { version_id: version.id, number: version.number };
      };
      return session === undefined ? core.withTransaction(run) : run(session);
    },

    async pinVersion(userId: string, songId: string, versionId: string, session?: ClientSession) {
      await liveSong(userId, songId);
      const pinned = await versions.pin(userId, songId, versionId, session);
      if (pinned === null) {
        throw new NotFoundError();
      }
    },

    async list(
      userId: string,
      songId: string,
      limit: number,
      cursor?: string,
    ): Promise<VersionPage> {
      await liveSong(userId, songId);
      const before = cursor === undefined ? null : decodeNumberCursor(cursor);
      const rows = await versions.list(userId, songId, limit + 1, before);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(toVersionSummary),
        next_cursor:
          rows.length > limit && last !== undefined ? encodeNumberCursor(last.number) : null,
      };
    },

    async create(
      userId: string,
      songId: string,
      request: { name: string; base_revision: number },
    ): Promise<VersionSummary> {
      const version = await core.withTransaction(async (session) => {
        const song = await songs.findLiveWithDraft(userId, songId);
        if (song === null) {
          throw songNotFound();
        }
        if (song.draft_revision !== request.base_revision) {
          throw revisionConflict({ revision: song.draft_revision });
        }
        return snapshotDraft(
          userId,
          song,
          song.draft,
          { reason: "manual", name: request.name },
          session,
        );
      });
      return toVersionSummary(version);
    },

    async get(userId: string, songId: string, versionId: string): Promise<VersionDetail> {
      await liveSong(userId, songId);
      const version = await versions.find(userId, songId, versionId);
      if (version === null) {
        throw new NotFoundError();
      }
      return toVersionDetail(version);
    },

    async rename(
      userId: string,
      songId: string,
      versionId: string,
      name: string | null | undefined,
    ): Promise<VersionSummary> {
      await liveSong(userId, songId);
      const updated = await core.withTransaction(async (session) => {
        const version = await versions.find(userId, songId, versionId, session);
        if (version === null) {
          throw new NotFoundError();
        }
        if (name === undefined || name === version.name) {
          return version;
        }
        if (name === null && (version.reason === "manual" || version.reason === "finished")) {
          throw new ValidationError({ name: ["A version you saved by name keeps a name."] });
        }
        if (name !== null && version.name === null) {
          await ensureNamedRoom(userId, songId, session);
        }
        const renamed = await versions.setName(userId, songId, versionId, name, session);
        if (renamed === null) {
          throw new NotFoundError();
        }
        if (name === null) {
          await versions.pruneRolling(userId, songId, ROLLING_VERSIONS_KEPT, session);
        }
        return renamed;
      });
      return toVersionSummary(updated);
    },

    async remove(userId: string, songId: string, versionId: string): Promise<void> {
      await liveSong(userId, songId);
      const version = await versions.find(userId, songId, versionId);
      if (version === null) {
        throw new NotFoundError();
      }
      if (version.pinned_by_take) {
        throw new ConflictError(
          "version_in_use",
          "A take was recorded against this version, so it stays until the take is deleted.",
        );
      }
      await versions.remove(userId, songId, versionId);
    },

    async restore(
      userId: string,
      songId: string,
      versionId: string,
      baseRevision: number,
    ): Promise<RestoreResult> {
      return core.withTransaction(async (session) => {
        const song = await songs.findLiveWithDraft(userId, songId);
        if (song === null) {
          throw songNotFound();
        }
        const version = await versions.find(userId, songId, versionId, session);
        if (version === null) {
          throw new NotFoundError();
        }
        if (song.draft_revision !== baseRevision) {
          throw revisionConflict({ revision: song.draft_revision });
        }
        const snapshot = await snapshotDraft(
          userId,
          song,
          song.draft,
          { reason: "before_restore", context: { restored_from_version_id: version.id } },
          session,
        );
        const now = core.clock.now();
        const advance = autoAdvance(
          song,
          { draft: version.draft, milestones: song.milestones },
          now,
        );
        const status = advance?.status ?? song.status;
        const saved = await songs.saveDraft(
          userId,
          songId,
          baseRevision,
          {
            draft: version.draft,
            ...derive({ ...song, draft: version.draft, status }),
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
          snapshot_version_id: snapshot.id,
        };
      });
    },
  };
}

export type VersionsService = ReturnType<typeof createVersionsService>;
